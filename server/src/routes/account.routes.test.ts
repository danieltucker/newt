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
import { canonicalArticleKey } from '../lib/comments';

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
    prismaMock.articleOpen.findMany.mockResolvedValue([
      { openedAt: new Date(eveningUtc), readTime: 4 },   // Dec 18 locally
      { openedAt: new Date(nightUtc), readTime: null },     // Dec 18 locally too, once shifted
      { openedAt: new Date('2026-12-10T12:00:00Z') }, // Dec 10 either way
    ]);

    const res = await request(app).get('/api/v1/account/reading-activity?tzOff=300')
      .set(auth);

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    expect(res.body.days).toEqual([
      { date: '2026-12-10', count: 1, minutes: 0 },
      { date: '2026-12-18', count: 2, minutes: 4 },
    ]);
    // The window is measured against now, not hardcoded into the response.
    expect(res.body.windowDays).toBe(161);
  });

  it('falls back to UTC when the offset is missing or absurd', async () => {
    prismaMock.articleOpen.findMany.mockResolvedValue([
      { openedAt: new Date('2026-12-19T02:00:00Z') },
    ]);

    const bogus = await request(app).get('/api/v1/account/reading-activity?tzOff=99999')
      .set(auth);
    expect(bogus.status).toBe(200);
    // Unshifted: the stamp keeps its UTC day.
    expect(bogus.body.days).toEqual([{ date: '2026-12-19', count: 1, minutes: 0 }]);

    const absent = await request(app).get('/api/v1/account/reading-activity')
      .set(auth);
    expect(absent.body.days).toEqual([{ date: '2026-12-19', count: 1, minutes: 0 }]);
  });

  it('answers an empty history with empty days, not an error', async () => {
    prismaMock.articleOpen.findMany.mockResolvedValue([]);

    const res = await request(app).get('/api/v1/account/reading-activity?tzOff=0')
      .set(auth);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ days: [], total: 0 });
  });
});

describe('POST /account/reading-activity', () => {
  it('files the article under its own key, with the length the server knows', async () => {
    prismaMock.feedItem.findFirst.mockResolvedValue({ readTime: 6 });
    const res = await request(app).post('/api/v1/account/reading-activity').set(auth)
      .send({ url: 'https://www.example.com/story?utm_source=rss', readTime: 9000 });
    expect(res.status).toBe(200);
    const { data, skipDuplicates } = prismaMock.articleOpen.createMany.mock.calls[0]![0];
    expect(data).toEqual([{ userId: expect.any(String), articleKey: canonicalArticleKey('https://www.example.com/story'), readTime: 6 }]);
    // The first open stands, so opening it again tomorrow is not a second article.
    expect(skipDuplicates).toBe(true);
  });

  it('refuses anything that is not a web address', async () => {
    const res = await request(app).post('/api/v1/account/reading-activity').set(auth).send({ url: 'javascript:alert(1)' });
    expect(res.status).toBe(400);
    expect(prismaMock.articleOpen.createMany).not.toHaveBeenCalled();
  });
});

describe('what counts as reading', () => {
  it('is not scrolling past: marking feed stories read opens nothing', async () => {
    prismaMock.feedSubscription.findMany.mockResolvedValue([{ id: 's', url: 'https://a.example/rss' }]);
    prismaMock.feed.findMany.mockResolvedValue([{ id: 'f', canonicalKey: 'a.example/rss' }]);
    prismaMock.feedItem.findMany.mockResolvedValue([{ id: 'i1', feedId: 'f', linkKey: 'k' }]);
    prismaMock.feedItem.groupBy.mockResolvedValue([]);
    const res = await request(app).post('/api/v1/feeds/articles/read').set(auth).send({ itemIds: ['i1'] });
    expect(res.status).toBe(200);
    expect(prismaMock.readFeedItem.createMany).toHaveBeenCalled();
    expect(prismaMock.articleOpen.createMany).not.toHaveBeenCalled();
  });
});

// ── Range mode: the month view asks for one month at a time ───────────────────
describe('GET /account/reading-activity?from&to', () => {
  it('counts only the days inside the requested month', async () => {
    prismaMock.articleOpen.findMany.mockResolvedValue([
      { openedAt: new Date('2026-12-03T12:00:00Z') },
      { openedAt: new Date('2026-12-31T23:00:00Z') },
      { openedAt: new Date('2027-01-02T08:00:00Z') }, // next month: not this grid's business
      { openedAt: new Date('2026-11-28T08:00:00Z') }, // before the lower bound: never fetched
    ]);

    const res = await request(app)
      .get('/api/v1/account/reading-activity?tzOff=0&from=2026-12-01&to=2026-12-31')
      .set(auth);

    expect(res.status).toBe(200);
    expect(res.body.days).toEqual([
      { date: '2026-12-03', count: 1, minutes: 0 },
      { date: '2026-12-31', count: 1, minutes: 0 },
    ]);
    // The total is what is being reported, not everything the lower bound caught.
    expect(res.body.total).toBe(2);
    expect(res.body.windowDays).toBeUndefined();
  });

  it('shifts by the reader offset before slicing the day', async () => {
    // 02:00 UTC on the 1st is the 28th of November in New York - outside the
    // December range, so it must not appear even though its stamp is after the
    // lower bound once shifted.
    prismaMock.articleOpen.findMany.mockResolvedValue([
      { openedAt: new Date('2026-12-01T02:00:00Z') },
    ]);

    const res = await request(app)
      .get('/api/v1/account/reading-activity?tzOff=300&from=2026-12-01&to=2026-12-31')
      .set(auth);

    expect(res.body.days).toEqual([]);
    expect(res.body.total).toBe(0);
  });

  it('refuses malformed or inverted ranges without touching the database', async () => {
    const bad = await request(app)
      .get('/api/v1/account/reading-activity?from=12-2026&to=2026-12-31').set(auth);
    expect(bad.status).toBe(400);

    const inverted = await request(app)
      .get('/api/v1/account/reading-activity?from=2026-12-31&to=2026-12-01').set(auth);
    expect(inverted.status).toBe(400);

    expect(prismaMock.articleOpen.findMany).not.toHaveBeenCalled();
  });
});
