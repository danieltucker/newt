import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';

// GET /feeds/suggested/articles - the preview an Explore directory tile opens.
// The rules these cover are the ones the route's comment states out loud:
// directory addresses only (no fetch-the-URL-i-chose surface), served from
// rows already in the database, newest story first.

vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});
// ensureFeeds/refreshStaleFeeds are stubbed so no test resolves real DNS or
// touches the fetch pipeline; the warm-up race is exercised through a resolved
// promise, not a timer.
vi.mock('../lib/feedRefresh', () => ({
  ensureFeeds: vi.fn().mockResolvedValue([]),
  refreshStaleFeeds: vi.fn().mockResolvedValue(undefined),
}));

import app from '../app';
import { prismaMock, resetPrismaMock } from '../test/prismaMock';
import { signAccess } from '../lib/jwt';
import { clearTrustCache } from '../lib/trust';
import { invalidateBlockCache } from '../lib/feedBlocklist';
import { ensureFeeds as ensureFeedsImport } from '../lib/feedRefresh';

const ensureFeeds = vi.mocked(ensureFeedsImport);
const ME = 'me-id';
const auth = { Authorization: `Bearer ${signAccess(ME)}` };
// A real directory entry (The Verge), and something that is definitely not one.
const VERGE = 'https://www.theverge.com/rss/index.xml';
const OUTSIDER = 'https://evil.example.com/rss.xml';

function story(over: Partial<{ id: string; title: string; link: string }> = {}) {
  return {
    id: 'item-1',
    title: 'A story',
    link: 'https://www.theverge.com/story',
    pubDate: new Date('2026-12-01T09:00:00Z'),
    fetchedAt: new Date('2026-12-01T09:05:00Z'),
    readTime: 4,
    snippet: 'Something worth reading.',
    imageUrl: null,
    ...over,
  };
}

beforeEach(() => {
  resetPrismaMock();
  clearTrustCache();
  invalidateBlockCache();
  prismaMock.user.findUnique.mockResolvedValue({
    id: ME, bannedAt: null, isAdmin: false, createdAt: new Date('2020-01-01'), totpEnabled: false,
  });
  prismaMock.blockedDomain.findMany.mockResolvedValue([]);
  ensureFeeds.mockReset().mockResolvedValue([{ id: 'feed-1', lastCheckedAt: new Date('2026-12-01T08:00:00Z') }]);
  prismaMock.$queryRaw.mockResolvedValue([story()]);
});

describe('GET /feeds/suggested/articles', () => {
  it('answers with the stories a directory feed has already brought in', async () => {
    const res = await request(app).get('/api/v1/feeds/suggested/articles').query({ url: VERGE }).set(auth);
    expect(res.status).toBe(200);
    expect(res.body.articles).toHaveLength(1);
    expect(res.body.articles[0]).toMatchObject({
      id: 'item-1', title: 'A story', link: 'https://www.theverge.com/story', readTime: 4,
    });
    // ensureFeeds ran against the directory's own address, so the demand stamp
    // keeps the scheduler polling this feed while anyone is previewing it.
    expect(ensureFeeds).toHaveBeenCalledWith([VERGE]);
  });

  it('refuses an address outside the directory, and fetches nothing for it', async () => {
    const res = await request(app).get('/api/v1/feeds/suggested/articles').query({ url: OUTSIDER }).set(auth);
    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/suggested directory/);
    // The whole security posture of this route: an unknown URL must never get
    // as far as a feed row or a query.
    expect(ensureFeeds).not.toHaveBeenCalled();
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });

  it('refuses a request with no address at all', async () => {
    const res = await request(app).get('/api/v1/feeds/suggested/articles').set(auth);
    expect(res.status).toBe(404);
    expect(ensureFeeds).not.toHaveBeenCalled();
  });

  it('recognises the same feed spelled differently', async () => {
    const res = await request(app).get('/api/v1/feeds/suggested/articles')
      .query({ url: 'http://theverge.com/rss/index.xml' }).set(auth);
    expect(res.status).toBe(200);
    // Matched canonically, but whatever is fetched is the directory's spelling.
    expect(ensureFeeds).toHaveBeenCalledWith([VERGE]);
  });

  it('waits for the first fetch on a feed nobody has ever checked, then answers anyway', async () => {
    ensureFeeds.mockResolvedValue([{ id: 'feed-9', lastCheckedAt: null }]);
    const res = await request(app).get('/api/v1/feeds/suggested/articles').query({ url: VERGE }).set(auth);
    expect(res.status).toBe(200);
    expect(res.body.articles).toHaveLength(1);
  });

  it('answers empty when the instance has no row for it yet', async () => {
    ensureFeeds.mockResolvedValue([]);
    const res = await request(app).get('/api/v1/feeds/suggested/articles').query({ url: VERGE }).set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ articles: [] });
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });

  it('needs an account like the rest of the router', async () => {
    const res = await request(app).get('/api/v1/feeds/suggested/articles').query({ url: VERGE });
    expect(res.status).toBe(401);
    expect(ensureFeeds).not.toHaveBeenCalled();
  });
});