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

const ME = 'me-id';
const auth = { Authorization: `Bearer ${signAccess(ME)}` };

beforeEach(() => {
  resetPrismaMock();
  clearTrustCache();
  prismaMock.user.findUnique.mockResolvedValue({
    id: ME, bannedAt: null, isAdmin: false,
    createdAt: new Date('2020-01-01'), totpEnabled: false,
  });
});

// The reading-activity counts are only honest if the days they name are the
// reader's own days: a stamp late on the 18th UTC is the 18th locally for
// anyone east of Greenwich and still-the-18th for New York at 19:00 EST - but
// 02:00 UTC on the 19th is the 18th for New York, and that shift is the point.
describe('GET /account/reading-activity', () => {
  it('counts rows per reader-local day, shifted by the tz offset', async () => {
    // 2026-12-19T02:00Z is 2026-12-18T21:00 in New York (tzOff=300).
    const eveningUtc = new Date('2026-12-18T21:00:00Z').toISOString();
    const nightUtc = new Date('2026-12-19T02:00:00Z').toISOString();
    prismaMock.readFeedItem.findMany.mockResolvedValue([
      { readAt: new Date(eveningUtc) },   // Dec 18 locally
      { readAt: new Date(nightUtc) },     // Dec 18 locally too, once shifted
      { readAt: new Date('2026-12-10T12:00:00Z') }, // Dec 10 either way
    ]);

    const res = await request(app).get('/api/v1/account/reading-activity?tzOff=300')
      .set(auth);

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    expect(res.body.days).toEqual([
      { date: '2026-12-10', count: 1 },
      { date: '2026-12-18', count: 2 },
    ]);
    // The window is measured against now, not hardcoded into the response.
    expect(res.body.windowDays).toBe(161);
  });

  it('falls back to UTC when the offset is missing or absurd', async () => {
    prismaMock.readFeedItem.findMany.mockResolvedValue([
      { readAt: new Date('2026-12-19T02:00:00Z') },
    ]);

    const bogus = await request(app).get('/api/v1/account/reading-activity?tzOff=99999')
      .set(auth);
    expect(bogus.status).toBe(200);
    // Unshifted: the stamp keeps its UTC day.
    expect(bogus.body.days).toEqual([{ date: '2026-12-19', count: 1 }]);

    const absent = await request(app).get('/api/v1/account/reading-activity')
      .set(auth);
    expect(absent.body.days).toEqual([{ date: '2026-12-19', count: 1 }]);
  });

  it('answers an empty history with empty days, not an error', async () => {
    prismaMock.readFeedItem.findMany.mockResolvedValue([]);

    const res = await request(app).get('/api/v1/account/reading-activity?tzOff=0')
      .set(auth);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ days: [], total: 0 });
  });
});