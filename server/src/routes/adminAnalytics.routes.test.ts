import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';

vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});

import app from '../app';
import { prismaMock, resetPrismaMock } from '../test/prismaMock';
import { signAccess } from '../lib/jwt';
import { clearTrustCache } from '../lib/trust';
import { dayOf } from '../lib/analytics';

const ADMIN = 'admin-id';
const auth = { Authorization: `Bearer ${signAccess(ADMIN)}` };

function signedIn(isAdmin = true) {
  prismaMock.user.findUnique.mockResolvedValue({
    id: ADMIN, bannedAt: null, isAdmin, createdAt: new Date('2020-01-01'), totpEnabled: false, username: 'root',
  });
}

const today = dayOf(new Date());
const yesterday = dayOf(new Date(Date.now() - 86_400_000));

beforeEach(() => {
  resetPrismaMock();
  clearTrustCache();
  signedIn();
});

describe('access', () => {
  it('refuses a signed-out caller and a non-admin', async () => {
    expect((await request(app).get('/api/v1/admin/analytics')).status).toBe(401);
    signedIn(false);
    expect((await request(app).get('/api/v1/admin/analytics').set(auth)).status).toBe(403);
  });
});

describe('GET /api/v1/admin/analytics', () => {
  it('defaults to 30 days and accepts only the offered ranges', async () => {
    expect((await request(app).get('/api/v1/admin/analytics').set(auth)).body.days).toBe(30);
    expect((await request(app).get('/api/v1/admin/analytics?days=7').set(auth)).body.series).toHaveLength(7);
    expect((await request(app).get('/api/v1/admin/analytics?days=9999').set(auth)).body.days).toBe(30);
  });

  it('joins the stored days to today’s live numbers', async () => {
    prismaMock.analyticsDaily.findMany.mockResolvedValue([
      { day: yesterday, metric: 'view', key: 'all', events: 40, visitors: 12 },
      { day: yesterday, metric: 'path', key: '/', events: 30, visitors: 10 },
      { day: yesterday, metric: 'out', key: 'theverge.com', events: 5, visitors: 4 },
      { day: yesterday, metric: 'click', key: 'feed|magazine', events: 6, visitors: 3 },
      { day: yesterday, metric: 'shown', key: 'feed|magazine', events: 120, visitors: 3 },
      { day: yesterday, metric: 'type', key: 'signup_prompt', events: 9, visitors: 8 },
      { day: yesterday, metric: 'type', key: 'signup_complete', events: 2, visitors: 2 },
      { day: yesterday, metric: 'user', key: 'all', events: 30, visitors: 9 },
    ]);
    prismaMock.$queryRaw.mockResolvedValue([
      { metric: 'view', key: 'all', events: 10n, visitors: 4n },
      { metric: 'path', key: '/', events: 5n, visitors: 3n },
      { metric: 'type', key: 'signup_prompt', events: 1n, visitors: 1n },
      { metric: 'user', key: 'all', events: 8n, visitors: 3n },
    ]);
    const { body } = await request(app).get('/api/v1/admin/analytics?days=7').set(auth);
    expect(body.series.at(-1)).toMatchObject({ date: today, views: 10, visitors: 4, activeUsers: 3 });
    expect(body.series.at(-2)).toMatchObject({ date: yesterday, views: 40, visitors: 12, activeUsers: 9 });
    expect(body.totals).toMatchObject({ views: 50, visitorDays: 16 });
    expect(body.topPages[0]).toEqual({ key: '/', events: 35, visitors: 13 });
    expect(body.outbound[0].key).toBe('theverge.com');
    expect(body.ctr[0]).toEqual({ surface: 'feed', layout: 'magazine', clicks: 6, shown: 120 });
    expect(body.funnel.map((f: { step: string; visitors: number }) => [f.step, f.visitors])).toEqual([
      ['signup_prompt', 9], ['signup_start', 0], ['signup_complete', 2], ['onboarding_complete', 0],
    ]);
  });

  it('reads stored days only up to yesterday, so today is never counted twice', async () => {
    await request(app).get('/api/v1/admin/analytics?days=30').set(auth);
    expect(prismaMock.analyticsDaily.findMany.mock.calls[0][0].where.day.lt).toBe(today);
  });

  it('never returns a visitor hash or an account', async () => {
    prismaMock.analyticsDaily.findMany.mockResolvedValue([
      { day: yesterday, metric: 'view', key: 'all', events: 1, visitors: 1 },
      // The DAU count is allowed through — it is a number, not an identity.
      { day: yesterday, metric: 'user', key: 'all', events: 3, visitors: 2 },
    ]);
    const res = await request(app).get('/api/v1/admin/analytics').set(auth);
    // The stored row is yesterday's; today is live-aggregated and mocked empty.
    expect(res.body.series.at(-2).activeUsers).toBe(2);
    expect(res.text).not.toMatch(/visitor"\s*:\s*"|userId/);
  });
});
