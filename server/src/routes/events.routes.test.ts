import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';

vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});

import app from '../app';
import { prismaMock, resetPrismaMock } from '../test/prismaMock';
import { signAccess } from '../lib/jwt';
import { clearTrustCache } from '../lib/trust';
import { runNightly, resetEventBudgets, DAILY_EVENTS_PER_NETWORK } from '../lib/analytics';

const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

function post(body: unknown, headers: Record<string, string> = {}) {
  return request(app).post('/api/v1/events').set('User-Agent', BROWSER).set(headers).send(body as object);
}

/** What was written, if anything. */
function stored(): Record<string, unknown>[] {
  const call = prismaMock.analyticsEvent.createMany.mock.calls[0];
  return call ? call[0].data : [];
}

beforeEach(() => {
  resetPrismaMock();
  clearTrustCache();
  resetEventBudgets();
  delete process.env.ANALYTICS;
  prismaMock.analyticsSalt.findUnique.mockResolvedValue({ day: 'x', salt: 'test-salt' });
});

afterEach(() => { delete process.env.ANALYTICS; });

describe('POST /api/v1/events', () => {
  it('stores a valid event from a signed-out visitor, with a hash and no account', async () => {
    const res = await post({ events: [{ type: 'page_view', path: '/', referrer: 'https://news.ycombinator.com/' }] });
    expect(res.status).toBe(204);
    const [e] = stored();
    expect(e).toMatchObject({ type: 'page_view', path: '/', referrerHost: 'news.ycombinator.com', userId: null });
    expect(e.visitor).toMatch(/^[0-9a-f]{32}$/);
    // Nothing that identifies the visitor directly.
    expect(JSON.stringify(e)).not.toMatch(/Chrome|127\.0\.0\.1|::ffff/);
  });

  it('attaches the account when signed in', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'u1', bannedAt: null, isAdmin: false, createdAt: new Date('2020-01-01'), totpEnabled: false, username: 'maren',
    });
    await post({ events: [{ type: 'page_view', path: '/' }] }, { Authorization: `Bearer ${signAccess('u1')}` });
    expect(stored()[0].userId).toBe('u1');
  });

  it('drops invalid events and keeps the rest of the batch', async () => {
    await post({ events: [
      { type: 'page_view', path: '/u/maren' },
      { type: 'nonsense', path: '/' },
      { type: 'search', path: '/search', tab: 'posts', count: 3 },
    ] });
    expect(stored()).toHaveLength(1);
    expect(stored()[0]).toMatchObject({ type: 'search', tab: 'posts', count: 3 });
  });

  it('takes at most twenty events from one request', async () => {
    const events = Array.from({ length: 50 }, () => ({ type: 'page_view', path: '/' }));
    await post({ events });
    expect(stored()).toHaveLength(20);
  });

  it('stops recording a network once its daily allowance is spent', async () => {
    const batch = { events: Array.from({ length: 20 }, () => ({ type: 'page_view', path: '/' })) };
    const full = DAILY_EVENTS_PER_NETWORK / 20;
    for (let i = 0; i < full; i++) await post(batch);
    expect(prismaMock.analyticsEvent.createMany).toHaveBeenCalledTimes(full);
    // Still 204: the answer says nothing about what was kept.
    expect((await post(batch)).status).toBe(204);
    expect(prismaMock.analyticsEvent.createMany).toHaveBeenCalledTimes(full);
  });

  it('stores nothing for a browser sending Do Not Track or Global Privacy Control', async () => {
    expect((await post({ events: [{ type: 'page_view', path: '/' }] }, { DNT: '1' })).status).toBe(204);
    expect((await post({ events: [{ type: 'page_view', path: '/' }] }, { 'Sec-GPC': '1' })).status).toBe(204);
    expect(prismaMock.analyticsEvent.createMany).not.toHaveBeenCalled();
  });

  it('stores nothing from a bot', async () => {
    await request(app).post('/api/v1/events').set('User-Agent', 'Googlebot/2.1').send({ events: [{ type: 'page_view', path: '/' }] });
    await request(app).post('/api/v1/events').send({ events: [{ type: 'page_view', path: '/' }] });
    expect(prismaMock.analyticsEvent.createMany).not.toHaveBeenCalled();
  });

  it('stores nothing when ANALYTICS=false', async () => {
    process.env.ANALYTICS = 'false';
    expect((await post({ events: [{ type: 'page_view', path: '/' }] })).status).toBe(204);
    expect(prismaMock.analyticsEvent.createMany).not.toHaveBeenCalled();
  });

  it('answers 204 for a body that isn’t a batch', async () => {
    expect((await post({ nope: true })).status).toBe(204);
    expect(prismaMock.analyticsEvent.createMany).not.toHaveBeenCalled();
  });

  it('is rate limited per address', async () => {
    let limited = false;
    for (let i = 0; i < 140 && !limited; i++) limited = (await post({ events: [] })).status === 429;
    expect(limited).toBe(true);
  });
});

describe('the nightly pass', () => {
  const NOW = new Date('2026-12-08T03:00:00Z');

  it('rolls up yesterday and every finished day still missing a rollup', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ day: '2026-12-01' }, { day: '2026-12-05' }]) // days with raw events
      .mockResolvedValue([]);                                              // each day's aggregates
    prismaMock.analyticsDaily.findMany.mockResolvedValue([
      { day: '2026-12-05', metric: 'view' },
      { day: '2026-12-05', metric: 'user' }, // the DAU metric is there: this day is done
    ]);
    await runNightly(NOW);
    const rolled = prismaMock.analyticsDaily.deleteMany.mock.calls.map(c => c[0].where.day);
    expect(rolled).toEqual(['2026-12-01', '2026-12-07']);
  });

  it('re-rolls a day whose rollup predates the DAU metric, while its raw events remain', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ day: '2026-12-05' }])
      .mockResolvedValue([]);
    // A rollup written before lib/analytics.ts grew the user metric: present,
    // but without it. Left alone it would read as zero active users forever.
    prismaMock.analyticsDaily.findMany.mockResolvedValue([{ day: '2026-12-05', metric: 'view' }]);
    await runNightly(NOW);
    const rolled = prismaMock.analyticsDaily.deleteMany.mock.calls.map(c => c[0].where.day);
    expect(rolled).toEqual(['2026-12-05', '2026-12-07']);
  });

  it('deletes raw events past 90 days, and every salt before today', async () => {
    prismaMock.$queryRaw.mockResolvedValue([]);
    await runNightly(NOW);
    expect(prismaMock.analyticsEvent.deleteMany).toHaveBeenCalledWith({
      where: { createdAt: { lt: new Date('2026-09-09T00:00:00.000Z') } },
    });
    expect(prismaMock.analyticsSalt.deleteMany).toHaveBeenCalledWith({ where: { day: { lt: '2026-12-08' } } });
  });
});
