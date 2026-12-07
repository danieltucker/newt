import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';

// v2: a subscription is a "site". These cover the rules that came with that:
// every way in must resolve to a real feed, a site can be favorited and
// tinted, and the list carries unread counts for the sidebar.

vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});
vi.mock('../lib/feedDiscovery', () => ({ resolveFeedUrl: vi.fn() }));
vi.mock('../lib/feedRefresh', () => ({
  ensureFeeds: vi.fn().mockResolvedValue([]),
  refreshStaleFeeds: vi.fn().mockResolvedValue(undefined),
}));
// The vouched path checks the address without discovery. Stubbed so these
// tests never resolve real DNS; the gate itself has its own tests.
vi.mock('../lib/isSafeUrl', async importOriginal => ({
  ...(await importOriginal<typeof import('../lib/isSafeUrl')>()),
  isSafeUrl: vi.fn().mockResolvedValue(true),
}));

import app from '../app';
import { prismaMock, resetPrismaMock } from '../test/prismaMock';
import { signAccess } from '../lib/jwt';
import { clearTrustCache } from '../lib/trust';
import { invalidateBlockCache } from '../lib/feedBlocklist';
import { resolveFeedUrl as resolveFeedUrlImport } from '../lib/feedDiscovery';

const resolveFeedUrl = vi.mocked(resolveFeedUrlImport);
const ME = 'me-id';
const auth = { Authorization: `Bearer ${signAccess(ME)}` };
const SUGGESTED = 'https://www.theverge.com/rss/index.xml';

function echoSubscription() {
  prismaMock.feedSubscription.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: `s-${data.url}`, name: '', position: 0, feedFolderId: null,
    favorite: false, favoritedAt: null, color: null, ...data,
  }));
}

beforeEach(() => {
  resetPrismaMock();
  clearTrustCache();
  invalidateBlockCache();
  resolveFeedUrl.mockReset();
  prismaMock.user.findUnique.mockResolvedValue({
    id: ME, bannedAt: null, isAdmin: false, createdAt: new Date('2020-01-01'), totpEnabled: false,
  });
  prismaMock.blockedDomain.findMany.mockResolvedValue([]);
  prismaMock.feedItem.groupBy.mockResolvedValue([]);
});

describe('POST /feeds: a site must have a feed', () => {
  it('refuses an address with no feed, saying why, and saves nothing', async () => {
    resolveFeedUrl.mockResolvedValue({ ok: false, reason: 'no-feed', error: 'No RSS or Atom feed found at figma.com' });
    const res = await request(app).post('/api/v1/feeds').set(auth).send({ url: 'figma.com' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'No RSS or Atom feed found at figma.com', reason: 'no-feed' });
    expect(prismaMock.feedSubscription.create).not.toHaveBeenCalled();
  });

  it('no longer lets skipValidation skip discovery for an address the server does not know', async () => {
    resolveFeedUrl.mockResolvedValue({ ok: true, url: 'https://random.example/feed', title: 'R', itemCount: 3 });
    echoSubscription();
    const res = await request(app).post('/api/v1/feeds').set(auth)
      .send({ url: 'https://random.example/feed', skipValidation: true });
    expect(res.status).toBe(201);
    expect(resolveFeedUrl).toHaveBeenCalledTimes(1);
  });

  it('skips discovery for a feed from the suggested directory', async () => {
    echoSubscription();
    const res = await request(app).post('/api/v1/feeds').set(auth).send({ url: SUGGESTED });
    expect(res.status).toBe(201);
    expect(resolveFeedUrl).not.toHaveBeenCalled();
  });

  it('skips discovery for a feed this instance already polls successfully', async () => {
    prismaMock.feed.findMany.mockResolvedValue([{ canonicalKey: 'known.example/feed' }]);
    echoSubscription();
    const res = await request(app).post('/api/v1/feeds').set(auth).send({ url: 'https://known.example/feed' });
    expect(res.status).toBe(201);
    expect(resolveFeedUrl).not.toHaveBeenCalled();
  });

  it('records the typed address as the site, not the feed host', async () => {
    // feeds.feedburner.com on a tile for The Atlantic would be wrong.
    resolveFeedUrl.mockResolvedValue({ ok: true, url: 'https://feeds.feedburner.com/TheAtlantic', title: '', itemCount: 5 });
    echoSubscription();
    const res = await request(app).post('/api/v1/feeds').set(auth).send({ url: 'https://www.theatlantic.com/' });
    expect(res.status).toBe(201);
    expect(prismaMock.feedSubscription.create.mock.calls[0][0].data.siteDomain).toBe('theatlantic.com');
  });

  it('requires sign-in', async () => {
    const res = await request(app).post('/api/v1/feeds').send({ url: 'a.com' });
    expect(res.status).toBe(401);
  });
});

describe('POST /feeds/batch: every address resolves', () => {
  it('imports what resolves, reports what does not, and never fetches vouched feeds', async () => {
    resolveFeedUrl.mockImplementation(async (u: string) => u.includes('nofeed')
      ? { ok: false, reason: 'no-feed', error: 'No RSS or Atom feed found at nofeed.com' }
      : { ok: true, url: u, title: '', itemCount: 1 });
    echoSubscription();

    const res = await request(app).post('/api/v1/feeds/batch').set(auth).send({
      feeds: [
        { url: SUGGESTED },
        { url: 'https://good.com/feed' },
        { url: 'https://nofeed.com/' },
        { url: 'not a url' },
      ],
    });

    expect(res.status).toBe(201);
    expect(res.body.added).toHaveLength(2);
    expect(res.body.skipped).toEqual([
      { url: 'https://nofeed.com/', reason: 'No RSS or Atom feed found at nofeed.com' },
      { url: 'not a url', reason: 'Not a valid address' },
    ]);
    // The directory feed was vouched for; only good.com and nofeed.com were fetched.
    expect(resolveFeedUrl.mock.calls.map(c => c[0])).toEqual(['https://good.com/feed', 'https://nofeed.com/']);
  });

  it('adds one site when two addresses resolve to the same feed', async () => {
    resolveFeedUrl.mockResolvedValue({ ok: true, url: 'https://same.com/feed', title: '', itemCount: 1 });
    echoSubscription();
    const res = await request(app).post('/api/v1/feeds/batch').set(auth).send({
      feeds: [{ url: 'https://same.com/' }, { url: 'https://www.same.com/blog' }],
    });
    expect(res.body.added).toHaveLength(1);
    expect(res.body.skipped).toEqual([{ url: 'https://www.same.com/blog', reason: 'Already following' }]);
  });

  it('takes the site from an OPML htmlUrl when one is sent', async () => {
    resolveFeedUrl.mockResolvedValue({ ok: true, url: 'https://feeds.example-cdn.net/x', title: '', itemCount: 1 });
    echoSubscription();
    await request(app).post('/api/v1/feeds/batch').set(auth).send({
      feeds: [{ url: 'https://feeds.example-cdn.net/x', siteUrl: 'https://www.publisher.org/' }],
    });
    expect(prismaMock.feedSubscription.create.mock.calls[0][0].data.siteDomain).toBe('publisher.org');
  });
});

describe('PATCH /feeds/:id', () => {
  function existing(over: Record<string, unknown> = {}) {
    prismaMock.feedSubscription.findFirst.mockResolvedValue({ id: 's1', url: 'https://a.com/feed', favorite: false, ...over });
    prismaMock.feedSubscription.update.mockImplementation(async ({ data }: { data: object }) => ({ id: 's1', ...data }));
  }

  it('favorites a site and stamps when', async () => {
    existing();
    const res = await request(app).patch('/api/v1/feeds/s1').set(auth).send({ favorite: true });
    expect(res.status).toBe(200);
    const data = prismaMock.feedSubscription.update.mock.calls[0][0].data;
    expect(data.favorite).toBe(true);
    expect(data.favoritedAt).toBeInstanceOf(Date);
  });

  it('does not re-stamp a site that is already a favorite', async () => {
    // favoritedAt orders the favorites; a retry mustn't move the site to the end.
    existing({ favorite: true });
    const res = await request(app).patch('/api/v1/feeds/s1').set(auth).send({ favorite: true });
    expect(res.body).toEqual({ ok: true });
    expect(prismaMock.feedSubscription.update).not.toHaveBeenCalled();
  });

  it('clears favoritedAt when unfavorited', async () => {
    existing({ favorite: true });
    await request(app).patch('/api/v1/feeds/s1').set(auth).send({ favorite: false });
    expect(prismaMock.feedSubscription.update.mock.calls[0][0].data).toEqual({ favorite: false, favoritedAt: null });
  });

  it('accepts #RRGGBB or null as a colour and nothing else', async () => {
    existing();
    expect((await request(app).patch('/api/v1/feeds/s1').set(auth).send({ color: '#ff4500' })).status).toBe(200);
    expect(prismaMock.feedSubscription.update.mock.calls[0][0].data.color).toBe('#FF4500');
    expect((await request(app).patch('/api/v1/feeds/s1').set(auth).send({ color: null })).status).toBe(200);
    for (const bad of ['red', '#fff', 'url(x)', 12]) {
      expect((await request(app).patch('/api/v1/feeds/s1').set(auth).send({ color: bad })).status).toBe(400);
    }
  });

  it('rejects a non-boolean favorite', async () => {
    existing();
    expect((await request(app).patch('/api/v1/feeds/s1').set(auth).send({ favorite: 'yes' })).status).toBe(400);
  });

  it("can't touch another person's site", async () => {
    // findFirst is scoped to the caller; someone else's id finds nothing.
    prismaMock.feedSubscription.findFirst.mockResolvedValue(null);
    const res = await request(app).patch('/api/v1/feeds/theirs').set(auth).send({ favorite: true });
    expect(res.status).toBe(404);
    expect(prismaMock.feedSubscription.findFirst.mock.calls[0][0].where).toEqual({ id: 'theirs', userId: ME });
  });

  it('resolves a new URL to a real feed before re-pointing', async () => {
    existing();
    resolveFeedUrl.mockResolvedValue({ ok: false, reason: 'no-feed', error: 'No RSS or Atom feed found at b.com' });
    const res = await request(app).patch('/api/v1/feeds/s1').set(auth).send({ url: 'https://b.com/' });
    expect(res.status).toBe(400);
    expect(res.body.reason).toBe('no-feed');
    expect(prismaMock.feedSubscription.update).not.toHaveBeenCalled();
  });

  it('applies the blocklist when re-pointing, which it did not before v2', async () => {
    existing();
    prismaMock.blockedDomain.findMany.mockResolvedValue([{ id: 'r1', pattern: 'spam.example', kind: 'domain', note: '' }]);
    invalidateBlockCache();
    resolveFeedUrl.mockResolvedValue({ ok: true, url: 'https://spam.example/feed', title: '', itemCount: 1 });
    const res = await request(app).patch('/api/v1/feeds/s1').set(auth).send({ url: 'https://tidy.link/x' });
    expect(res.status).toBe(403);
    expect(prismaMock.feedSubscription.update).not.toHaveBeenCalled();
  });

  it('refuses to re-point onto a feed already followed as another site', async () => {
    existing();
    resolveFeedUrl.mockResolvedValue({ ok: true, url: 'https://b.com/feed', title: '', itemCount: 1 });
    prismaMock.feedSubscription.findMany.mockResolvedValue([{ url: 'https://www.b.com/feed/' }]);
    const res = await request(app).patch('/api/v1/feeds/s1').set(auth).send({ url: 'https://b.com/' });
    expect(res.status).toBe(409);
  });

  it('treats the same feed spelled differently as no change of feed', async () => {
    existing();
    const res = await request(app).patch('/api/v1/feeds/s1').set(auth).send({ url: 'https://www.a.com/feed/' });
    expect(res.status).toBe(200);
    expect(resolveFeedUrl).not.toHaveBeenCalled();
  });
});

describe('GET /feeds', () => {
  it("gives each site its unread count, and 0 where there's no row", async () => {
    prismaMock.feedSubscription.findMany.mockResolvedValue([
      { id: 's1', url: 'https://a.com/feed', name: '', position: 0, feedFolderId: null },
      { id: 's2', url: 'https://b.com/feed', name: '', position: 1, feedFolderId: null },
      { id: 's3', url: 'https://never-fetched.com/feed', name: '', position: 2, feedFolderId: null },
    ]);
    prismaMock.feed.findMany.mockResolvedValue([
      { id: 'f1', canonicalKey: 'a.com/feed', title: 'A', lastCheckedAt: null },
      { id: 'f2', canonicalKey: 'b.com/feed', title: 'B', lastCheckedAt: null },
    ]);
    prismaMock.feedItem.groupBy.mockResolvedValue([{ feedId: 'f1', _count: { _all: 7 } }]);

    const res = await request(app).get('/api/v1/feeds').set(auth);
    expect(res.status).toBe(200);
    expect(res.body.subscriptions.map((s: { unreadCount: number }) => s.unreadCount)).toEqual([7, 0, 0]);
    // Counted for this user only.
    expect(JSON.stringify(prismaMock.feedItem.groupBy.mock.calls[0][0].where)).toContain(ME);
  });
});

describe('PUT /feeds/reorder', () => {
  it('reorders and moves sites, scoped to the caller', async () => {
    prismaMock.feedFolder.findMany.mockResolvedValue([{ id: 'f1' }]);
    const res = await request(app).put('/api/v1/feeds/reorder').set(auth).send([
      { id: 's1', position: 0, feedFolderId: 'f1' },
      { id: 's2', position: 1 },
      { id: 's3', position: 2, feedFolderId: null },
    ]);
    expect(res.status).toBe(200);
    const calls = prismaMock.feedSubscription.updateMany.mock.calls.map(c => c[0]);
    expect(calls).toEqual([
      { where: { id: 's1', userId: ME }, data: { position: 0, feedFolderId: 'f1' } },
      { where: { id: 's2', userId: ME }, data: { position: 1 } },
      { where: { id: 's3', userId: ME }, data: { position: 2, feedFolderId: null } },
    ]);
  });

  it("refuses to file a site into a folder that isn't the caller's", async () => {
    // findMany is scoped to userId, so someone else's folder comes back missing.
    prismaMock.feedFolder.findMany.mockResolvedValue([]);
    const res = await request(app).put('/api/v1/feeds/reorder').set(auth).send([{ id: 's1', position: 0, feedFolderId: 'theirs' }]);
    expect(res.status).toBe(404);
    expect(prismaMock.feedSubscription.updateMany).not.toHaveBeenCalled();
  });

  it('rejects malformed rows', async () => {
    for (const body of [{}, [{ id: 's1' }], [{ id: 's1', position: -1 }], [{ id: 1, position: 0 }], [{ id: 's1', position: 0, feedFolderId: 5 }]]) {
      expect((await request(app).put('/api/v1/feeds/reorder').set(auth).send(body)).status).toBe(400);
    }
  });
});

describe('POST /blogs/:username/follow', () => {
  beforeEach(() => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'author-id', username: 'ann', firstName: 'Ann', lastName: 'Lee', avatar: null });
    prismaMock.block.findFirst.mockResolvedValue(null);
  });

  it('follows the person as a site pointing at their profile, and makes no bookmark', async () => {
    prismaMock.feedFolder.findFirst.mockResolvedValue({ id: 'f1' });
    const res = await request(app).post('/api/v1/blogs/ann/follow').set(auth).send({ feedFolderId: 'f1' });
    expect(res.status).toBe(200);
    const data = prismaMock.feedSubscription.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ userId: ME, feedFolderId: 'f1' });
    expect(data.url).toMatch(/\/api\/v1\/blogs\/ann\/feed\.xml$/);
    expect(data.siteDomain).toMatch(/\/u\/ann$/);
    expect(prismaMock.bookmark.create).not.toHaveBeenCalled();
  });

  it('files it unfiled when no folder is given', async () => {
    const res = await request(app).post('/api/v1/blogs/ann/follow').set(auth).send({});
    expect(res.status).toBe(200);
    expect(prismaMock.feedSubscription.create.mock.calls[0][0].data.feedFolderId).toBeNull();
  });

  it("refuses a folder that isn't the caller's", async () => {
    prismaMock.feedFolder.findFirst.mockResolvedValue(null);
    const res = await request(app).post('/api/v1/blogs/ann/follow').set(auth).send({ feedFolderId: 'theirs' });
    expect(res.status).toBe(404);
    expect(prismaMock.feedFolder.findFirst.mock.calls[0][0].where).toEqual({ id: 'theirs', userId: ME });
    expect(prismaMock.feedSubscription.create).not.toHaveBeenCalled();
  });
});

describe('GET /feeds: people', () => {
  it("gives a followed person's site their avatar as its icon", async () => {
    const { blogFeedUrlFor } = await import('../lib/blogFeed');
    prismaMock.feedSubscription.findMany.mockResolvedValue([
      { id: 's-ann', url: blogFeedUrlFor('ann'), name: '', position: 0, feedFolderId: null },
      { id: 's-site', url: 'https://a.com/feed', name: '', position: 1, feedFolderId: null },
      // Our path, someone else's host: not one of ours, so no avatar.
      { id: 's-fake', url: 'https://evil.example/api/v1/blogs/ann/feed.xml', name: '', position: 2, feedFolderId: null },
    ]);
    prismaMock.user.findMany.mockResolvedValue([{ username: 'Ann', avatar: '/api/v1/images/abc' }]);

    const res = await request(app).get('/api/v1/feeds').set(auth);
    expect(res.body.subscriptions.map((s: { iconUrl: string | null }) => s.iconUrl))
      .toEqual(['/api/v1/images/abc', null, null]);
    expect(prismaMock.user.findMany.mock.calls[0][0].where.bannedAt).toBeNull();
  });
});
