import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';

// Must be registered before app.ts is imported, so every route module resolves
// './lib/prisma' to the mock.
vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});

import app from '../app';
import { prismaMock, resetPrismaMock } from '../test/prismaMock';
import { signAccess } from '../lib/jwt';
import { clearTrustCache } from '../lib/trust';
import { clearDiscoverCache, SHARED_FEED_MIN_FOLLOWERS } from '../lib/discover';
import { invalidateBlockCache } from '../lib/feedBlocklist';
import { blogFeedUrlFor, personalFeedUrlFor } from '../lib/blogFeed';
import { SUGGESTED_FEEDS } from '../lib/suggestedFeeds';
import { canonicalFeedKey } from '../lib/feedUtils';

const USER = 'user-id';
const tokenFor = (id: string) => ({ Authorization: `Bearer ${signAccess(id)}` });
const auth = tokenFor(USER);

const MY_FEED = 'https://mysite.test/feed';
const SHARED_FEED = 'https://popular.test/feed';

beforeEach(() => {
  resetPrismaMock();
  clearTrustCache();
  clearDiscoverCache();
  invalidateBlockCache();
  prismaMock.user.findUnique.mockResolvedValue({
    id: USER, bannedAt: null, isAdmin: false,
    createdAt: new Date('2020-01-01'), totpEnabled: false, username: 'reader',
  });
  prismaMock.blockedDomain.findMany.mockResolvedValue([]);
});

/**
 * Raw queries, told apart by their SQL. The mock is one function for every
 * $queryRaw, and lib/discover issues three that run concurrently, so the
 * answer is chosen by what is being asked rather than by call order.
 */
function rawAnswers(a: { shared?: string[]; articles?: unknown[]; posts?: string[] }) {
  prismaMock.$queryRaw.mockImplementation((strings: TemplateStringsArray) => {
    const sql = strings.join('?');
    if (sql.includes('HAVING COUNT')) return Promise.resolve((a.shared ?? []).map(url => ({ url })));
    if (sql.includes('"ArticleArchive"')) return Promise.resolve(a.articles ?? []);
    if (sql.includes('FROM "BlogPost"')) return Promise.resolve((a.posts ?? []).map(id => ({ id })));
    return Promise.resolve([]);
  });
}

/** The SQL text and bound values of the raw query whose text includes `marker`. */
function rawCall(marker: string): { sql: string; values: unknown[] } | null {
  for (const call of prismaMock.$queryRaw.mock.calls) {
    const sql = (call[0] as string[]).join('?');
    if (sql.includes(marker)) return { sql, values: call.slice(1) };
  }
  return null;
}

/** The reader's subscriptions, and a Feed row for each URL given in `feeds`. */
function withFeeds(subs: { url: string; name?: string }[], feeds: string[]) {
  prismaMock.feedSubscription.findMany.mockResolvedValue(subs.map(s => ({ name: '', ...s })));
  prismaMock.feed.findMany.mockResolvedValue(feeds.map((url, i) => ({
    id: `feed-${i}`, fetchUrl: url, title: `Feed ${i}`, canonicalKey: canonicalFeedKey(url),
  })));
}

function article(id: string, feedId: string) {
  return {
    id, title: `Article ${id}`, link: `https://x.test/${id}`, feedId,
    pubDate: new Date('2026-11-01'), categories: [], snippet: null, imageUrl: null,
  };
}

function post(id: string, userId: string, username: string, visibility = 'public') {
  return {
    id, title: `Post ${id}`, slug: id, excerpt: '', tags: [], heroImage: '',
    visibility, publishedAt: new Date('2026-11-01'), userId, url: `https://newt.test/u/${username}/${id}`,
    user: { id: userId, username, firstName: '', lastName: '', avatar: '' },
  };
}

/** The `AND` list the post read was filtered with. */
function postFilters(): unknown[] {
  const where = (prismaMock.blogPost.findMany.mock.calls[0]?.[0] as { where: { AND: unknown[] } })?.where;
  return where?.AND ?? [];
}

describe('GET /api/v1/discover — access', () => {
  it('requires auth', async () => {
    const res = await request(app).get('/api/v1/discover?q=looms');
    expect(res.status).toBe(401);
  });

  it('answers a one-character query without touching the database', async () => {
    const res = await request(app).get('/api/v1/discover?q=a').set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ results: [], more: false, offset: 0 });
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });

  it('is rate limited per account', async () => {
    // Its own account, so the bucket it empties is not one the other tests use.
    const flood = tokenFor('flood-user');
    let last = 0;
    for (let i = 0; i < 61; i++) {
      last = (await request(app).get('/api/v1/discover?q=a').set(flood)).status;
    }
    expect(last).toBe(429);
  });
});

describe('GET /api/v1/discover — tier order', () => {
  it('puts site articles first, then people you follow, then everyone else', async () => {
    withFeeds([{ url: MY_FEED, name: 'My site' }, { url: blogFeedUrlFor('followed') }], [MY_FEED]);
    prismaMock.friendship.findMany.mockResolvedValue([
      { requesterId: USER, addresseeId: 'friend-id', status: 'accepted' },
    ]);
    // The username in the reader's blog subscription, resolved to an id.
    prismaMock.user.findMany.mockResolvedValue([{ id: 'followed-id' }]);
    rawAnswers({
      articles: [article('a1', 'feed-0')],
      // Ranked with the stranger first: tiers outrank relevance.
      posts: ['p-stranger', 'p-friend', 'p-followed'],
    });
    prismaMock.blogPost.findMany.mockResolvedValue([
      post('p-followed', 'followed-id', 'followed'),
      post('p-stranger', 'stranger-id', 'stranger'),
      post('p-friend', 'friend-id', 'friend', 'friends'),
    ]);

    const res = await request(app).get('/api/v1/discover?q=looms').set(auth);

    expect(res.status).toBe(200);
    expect(res.body.results.map((r: { id: string; tier: string }) => [r.id, r.tier])).toEqual([
      ['a1', 'sites'],
      // Inside a tier, the ranking query's order.
      ['p-friend', 'following'],
      ['p-followed', 'following'],
      ['p-stranger', 'everyone'],
    ]);
  });

  it('labels an article from a followed site as followed, under the reader’s own name for it', async () => {
    withFeeds([{ url: MY_FEED, name: 'My site' }], [MY_FEED]);
    rawAnswers({ articles: [article('a1', 'feed-0')] });

    const res = await request(app).get('/api/v1/discover?q=looms').set(auth);
    expect(res.body.results[0]).toMatchObject({
      kind: 'article', source: 'My site', following: true, feedUrl: MY_FEED,
    });
  });

  it('offers Follow site for an article from a site the reader doesn’t follow', async () => {
    withFeeds([], [SHARED_FEED]);
    rawAnswers({ shared: [SHARED_FEED], articles: [article('a1', 'feed-0')] });

    const res = await request(app).get('/api/v1/discover?q=looms').set(auth);
    expect(res.body.results[0]).toMatchObject({
      kind: 'article', source: 'Feed 0', following: false, feedUrl: SHARED_FEED,
    });
  });
});

describe('GET /api/v1/discover — which sites are searched', () => {
  it('searches the reader’s own feeds, the directory, and feeds two accounts follow', async () => {
    withFeeds([{ url: MY_FEED }], []);
    rawAnswers({ shared: [SHARED_FEED] });

    await request(app).get('/api/v1/discover?q=looms').set(auth);

    const asked = (prismaMock.feed.findMany.mock.calls[0][0] as { where: { canonicalKey: { in: string[] } } })
      .where.canonicalKey.in;
    expect(asked).toContain(canonicalFeedKey(MY_FEED));
    expect(asked).toContain(canonicalFeedKey(SHARED_FEED));
    expect(asked).toContain(canonicalFeedKey(SUGGESTED_FEEDS[0].url));
  });

  // The query that decides "shared" is the whole defence against one account's
  // private-token feed reaching everyone, so its threshold and its exclusion
  // of banned accounts are pinned here.
  it('counts distinct, unbanned followers against the threshold', async () => {
    withFeeds([], []);
    rawAnswers({});

    await request(app).get('/api/v1/discover?q=looms').set(auth);

    const shared = rawCall('HAVING COUNT');
    expect(shared?.sql).toContain('COUNT(DISTINCT s."userId")');
    expect(shared?.sql).toContain('"bannedAt" IS NULL');
    expect(shared?.values).toEqual([SHARED_FEED_MIN_FOLLOWERS]);
    expect(SHARED_FEED_MIN_FOLLOWERS).toBeGreaterThanOrEqual(2);
  });

  it('never searches Newt’s own blog feeds as sites', async () => {
    // Personal feeds carry friends-only posts. Posts are searched as posts,
    // through the visibility rule; a feed copy of one must never be tier 1.
    withFeeds(
      [{ url: MY_FEED }, { url: personalFeedUrlFor('secret-token') }, { url: blogFeedUrlFor('someone') }],
      [MY_FEED, personalFeedUrlFor('secret-token'), blogFeedUrlFor('someone')],
    );
    rawAnswers({});

    await request(app).get('/api/v1/discover?q=looms').set(auth);

    const values = rawCall('"ArticleArchive"')?.values ?? [];
    expect(values).toContainEqual(['feed-0']);
    expect(JSON.stringify(values)).not.toContain('feed-1');
    expect(JSON.stringify(values)).not.toContain('feed-2');
  });

  it('never searches a feed on a blocked domain', async () => {
    prismaMock.blockedDomain.findMany.mockResolvedValue([
      { id: 'r1', pattern: 'popular.test', kind: 'domain', note: '' },
    ]);
    withFeeds([{ url: MY_FEED }], [MY_FEED, SHARED_FEED]);
    rawAnswers({ shared: [SHARED_FEED] });

    await request(app).get('/api/v1/discover?q=looms').set(auth);

    const values = rawCall('"ArticleArchive"')?.values ?? [];
    expect(JSON.stringify(values)).not.toContain('feed-1');
  });

  it('drops an article that is also a post, whatever feed carried it', async () => {
    withFeeds([{ url: MY_FEED }], [MY_FEED]);
    rawAnswers({});
    await request(app).get('/api/v1/discover?q=looms').set(auth);
    expect(rawCall('"ArticleArchive"')?.sql)
      .toContain('NOT EXISTS (SELECT 1 FROM "BlogPost" b WHERE b."articleKey" = a."articleKey")');
  });

  it('skips the archive entirely when there is no feed to search', async () => {
    withFeeds([], []);
    rawAnswers({});
    await request(app).get('/api/v1/discover?q=looms').set(auth);
    expect(rawCall('"ArticleArchive"')).toBeNull();
  });
});

describe('GET /api/v1/discover — visibility', () => {
  beforeEach(() => {
    withFeeds([], []);
    rawAnswers({ posts: ['p1'] });
    prismaMock.blogPost.findMany.mockResolvedValue([]);
  });

  // The ranking query ranks every matching row it is allowed to narrow to, so
  // the only thing between a search and a post the reader may not see is the
  // filter on the second read. These pin it.
  it('hides a friends-only post unless its author is a friend', async () => {
    prismaMock.friendship.findMany.mockResolvedValue([
      { requesterId: USER, addresseeId: 'friend-1', status: 'accepted' },
    ]);
    await request(app).get('/api/v1/discover?q=looms').set(auth);
    expect(postFilters()).toContainEqual({
      OR: [
        { visibility: 'public' },
        { visibility: 'friends', userId: { in: ['friend-1'] } },
        { userId: USER },
      ],
    });
  });

  it('admits no friends-only posts at all for a reader with no friends', async () => {
    await request(app).get('/api/v1/discover?q=looms').set(auth);
    expect(postFilters()).toContainEqual({ OR: [{ visibility: 'public' }, { userId: USER }] });
  });

  it('hides a blocked author, in either direction', async () => {
    prismaMock.block.findMany.mockResolvedValue([
      { blockerId: USER, blockedId: 'blocked-1' },
      { blockerId: 'blocker-1', blockedId: USER },
    ]);
    await request(app).get('/api/v1/discover?q=looms').set(auth);
    const wall = postFilters().find(f => (f as { userId?: { notIn?: string[] } }).userId?.notIn) as
      { userId: { notIn: string[] } } | undefined;
    expect(wall?.userId.notIn.sort()).toEqual(['blocked-1', 'blocker-1']);
  });

  it('never shows a draft or the reader’s own posts', async () => {
    await request(app).get('/api/v1/discover?q=looms').set(auth);
    expect(postFilters()).toContainEqual({ visibility: { in: ['public', 'friends'] } });
    expect(postFilters()).toContainEqual({ userId: { not: USER } });
    // Also narrowed in the ranking query, so drafts don't use up candidates.
    const ranking = rawCall('FROM "BlogPost"');
    expect(ranking?.sql).toContain(`"visibility" IN ('public', 'friends')`);
    expect(ranking?.values).toContain(USER);
  });

  it('hides a banned author', async () => {
    await request(app).get('/api/v1/discover?q=looms').set(auth);
    expect(postFilters()).toContainEqual({ user: { bannedAt: null } });
  });

  it('never asks for a post by id alone', async () => {
    await request(app).get('/api/v1/discover?q=looms').set(auth);
    expect(postFilters().length).toBeGreaterThan(1);
  });
});

describe('GET /api/v1/discover — paging', () => {
  beforeEach(() => {
    withFeeds([{ url: MY_FEED }], [MY_FEED]);
    prismaMock.blogPost.findMany.mockResolvedValue([
      post('p1', 'u1', 'one'), post('p2', 'u2', 'two'),
    ]);
  });

  it('pages one list across a tier boundary', async () => {
    rawAnswers({ articles: [article('a1', 'feed-0'), article('a2', 'feed-0')], posts: ['p1', 'p2'] });

    const res = await request(app).get('/api/v1/discover?q=looms&limit=2&offset=1').set(auth);

    expect(res.body.results.map((r: { id: string }) => r.id)).toEqual(['a2', 'p1']);
    expect(res.body.more).toBe(true);
    expect(res.body.offset).toBe(1);
  });

  it('reports no next page when the list ends on the boundary', async () => {
    rawAnswers({ articles: [article('a1', 'feed-0')], posts: ['p1', 'p2'] });
    const res = await request(app).get('/api/v1/discover?q=looms&limit=3').set(auth);
    expect(res.body.results).toHaveLength(3);
    expect(res.body.more).toBe(false);
  });

  it('draws every tier to the end of the page asked for', async () => {
    rawAnswers({});
    await request(app).get('/api/v1/discover?q=looms&limit=10&offset=20').set(auth);
    // offset + limit + 1, so `more` is known without a count.
    expect(rawCall('"ArticleArchive"')?.values).toContain(31);
  });

  it('caps how deep paging can go', async () => {
    rawAnswers({});
    const res = await request(app).get('/api/v1/discover?q=looms&limit=10&offset=99999').set(auth);
    expect(res.body.offset).toBe(400);
  });

  it('caps the page size', async () => {
    rawAnswers({});
    await request(app).get('/api/v1/discover?q=looms&limit=5000').set(auth);
    expect(rawCall('"ArticleArchive"')?.values).toContain(51);
  });
});
