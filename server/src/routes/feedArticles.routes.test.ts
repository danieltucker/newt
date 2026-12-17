import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';

vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});
vi.mock('../lib/feedRefresh', () => ({
  ensureFeeds: vi.fn(async () => [{ id: 'feed-a', fetchUrl: 'https://a.example/feed', title: 'A', lastCheckedAt: new Date() }]),
  refreshStaleFeeds: vi.fn(async () => {}),
}));

import app from '../app';
import { prismaMock, resetPrismaMock } from '../test/prismaMock';
import { signAccess } from '../lib/jwt';
import { clearTrustCache } from '../lib/trust';
import { canonicalFeedKey } from '../lib/feedUtils';

const ME = 'me-id';
const auth = { Authorization: `Bearer ${signAccess(ME)}` };

beforeEach(() => {
  resetPrismaMock();
  clearTrustCache();
  prismaMock.user.findUnique.mockResolvedValue({
    id: ME, bannedAt: null, isAdmin: false,
    createdAt: new Date('2020-01-01'), totpEnabled: false,
  });
  prismaMock.feedSubscription.findMany.mockResolvedValue([
    { url: 'https://a.example/feed', name: 'A', feedFolderId: null },
  ]);
  prismaMock.readFeedItem.findMany.mockResolvedValue([]);
});

/**
 * The river's page query and its two totals are raw SQL, so a route test is the
 * only place the *shape* of what they are asked for gets checked. These assert
 * the properties that make it correct and cheap - not the SQL text, which is
 * free to change.
 */
describe('GET /feeds/articles — the story page query', () => {
  function rawResults(page: unknown[], counts: { total: number; unread: number }) {
    // The route fires the page query and the count query; order is not
    // guaranteed by Promise.all, so answer on the shape of the statement.
    prismaMock.$queryRaw.mockImplementation((strings: TemplateStringsArray) => {
      const sql = strings.join(' ');
      if (/DISTINCT ON/.test(sql)) return Promise.resolve(page);
      return Promise.resolve([{ total: BigInt(counts.total), unread: BigInt(counts.unread) }]);
    });
  }

  const ITEM = {
    id: 'i1', feedId: 'feed-a', title: 'Headline', link: 'https://a.example/1',
    pubDate: new Date('2026-08-01'), fetchedAt: new Date('2026-08-02'),
    firstSeenAt: new Date('2026-08-01'), readTime: 4, snippet: 's',
    imageUrl: null, categories: ['tech'],
  };

  it('returns the page and both totals', async () => {
    rawResults([ITEM], { total: 42, unread: 7 });
    const res = await request(app).get('/api/v1/feeds/articles').set(auth).expect(200);
    expect(res.body.articles).toHaveLength(1);
    expect(res.body.articles[0].title).toBe('Headline');
    expect(res.body.total).toBe(42);
    expect(res.body.unread).toBe(7);
    expect(res.body.hasMore).toBe(true);
  });

  // The whole point of the rewrite: the database returns one page, not the
  // whole river for the process to slice. If LIMIT ever leaves this statement,
  // rendering ten cards goes back to shipping every item the user subscribes to.
  it('pushes dedupe, offset and limit into SQL', async () => {
    rawResults([ITEM], { total: 1, unread: 1 });
    await request(app).get('/api/v1/feeds/articles?offset=20&limit=5').set(auth).expect(200);

    const call = prismaMock.$queryRaw.mock.calls
      .map(c => (c[0] as TemplateStringsArray).join(' ?? '))
      .find(sql => /DISTINCT ON/.test(sql));
    expect(call).toBeDefined();
    expect(call).toMatch(/DISTINCT ON \(i\."linkKey"\)/);
    expect(call).toMatch(/OFFSET/);
    expect(call).toMatch(/LIMIT/);
    // The offset and limit travel as parameters, not interpolated text.
    const params = prismaMock.$queryRaw.mock.calls
      .find(c => /DISTINCT ON/.test((c[0] as TemplateStringsArray).join(' ')))!
      .slice(1);
    expect(params).toContain(20);
    expect(params).toContain(5);
  });

  // fetchedAt is rewritten on every poll and en masse on a 304. Ordering the
  // river by it reshuffles the cards under the reader each time the scheduler
  // runs, and flips which copy of a duplicated story wins.
  it('never orders by fetchedAt', async () => {
    rawResults([ITEM], { total: 1, unread: 1 });
    await request(app).get('/api/v1/feeds/articles').set(auth).expect(200);

    const sql = prismaMock.$queryRaw.mock.calls
      .map(c => (c[0] as TemplateStringsArray).join(' '))
      .find(s => /DISTINCT ON/.test(s))!;
    const orderClauses = sql.match(/ORDER BY[^)]*/g) ?? [];
    expect(orderClauses.length).toBeGreaterThan(0);
    for (const clause of orderClauses) expect(clause).not.toMatch(/fetchedAt/);
    // Both sorts are present and lead correctly: the inner one by linkKey (a
    // DISTINCT ON requirement), the outer by publication date.
    expect(sql).toMatch(/ORDER BY i\."linkKey", i\."pubDate" DESC, i\."firstSeenAt" DESC/);
    expect(sql).toMatch(/ORDER BY s\."pubDate" DESC, s\."firstSeenAt" DESC/);
  });

  // The endpoint never returns article bodies, and selecting them was 7.3MB of
  // the 11.7MB the old query moved.
  it('does not select the content column', async () => {
    rawResults([ITEM], { total: 1, unread: 1 });
    await request(app).get('/api/v1/feeds/articles').set(auth).expect(200);

    const sql = prismaMock.$queryRaw.mock.calls
      .map(c => (c[0] as TemplateStringsArray).join(' '))
      .find(s => /DISTINCT ON/.test(s))!;
    expect(sql).not.toMatch(/"content"/);
  });

  // Two scans of every item in every subscribed feed became one.
  it('asks for total and unread in a single statement', async () => {
    rawResults([ITEM], { total: 9, unread: 3 });
    await request(app).get('/api/v1/feeds/articles').set(auth).expect(200);

    const counting = prismaMock.$queryRaw.mock.calls
      .map(c => (c[0] as TemplateStringsArray).join(' '))
      .filter(s => /COUNT\(DISTINCT/.test(s));
    expect(counting).toHaveLength(1);
    expect(counting[0]).toMatch(/FILTER/);
  });

  it('serves an empty river without touching the database', async () => {
    prismaMock.feedSubscription.findMany.mockResolvedValue([]);
    const res = await request(app).get('/api/v1/feeds/articles').set(auth).expect(200);
    expect(res.body).toMatchObject({ articles: [], total: 0, unread: 0, hasMore: false });
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });
});

/**
 * The Site filter narrows the query, not the response.
 *
 * It used to sift the loaded page in the client, which meant it could only ever
 * offer a site it had already dealt a card from - so filtering down to a
 * publisher that had been quiet for a few pages meant paging the river until one
 * of its articles appeared, at which point the filter had nothing left to do.
 *
 * These assert the scope reaches the subscription lookup, because that is what
 * everything downstream is derived from: the feed ids the page query runs
 * against, and the totals the client pages by.
 */
describe('feed scope — the Site filter', () => {
  const scopeArg = () => prismaMock.feedSubscription.findMany.mock.calls.at(-1)![0].where;

  function rawResults() {
    prismaMock.$queryRaw.mockImplementation((strings: TemplateStringsArray) => {
      const sql = strings.join(' ');
      if (/DISTINCT ON/.test(sql)) return Promise.resolve([]);
      return Promise.resolve([{ total: BigInt(0), unread: BigInt(0) }]);
    });
  }

  it('narrows the subscriptions to the requested feed', async () => {
    rawResults();
    await request(app).get('/api/v1/feeds/articles?feed=sub-7').set(auth).expect(200);
    expect(scopeArg()).toMatchObject({ userId: ME, id: 'sub-7' });
  });

  // A site lives inside a category rather than beside one, so the two filters
  // intersect. Dropping either would answer a question nobody asked.
  it('composes with the category filter', async () => {
    rawResults();
    await request(app).get('/api/v1/feeds/articles?folder=f1&feed=sub-7').set(auth).expect(200);
    expect(scopeArg()).toMatchObject({ userId: ME, feedFolderId: 'f1', id: 'sub-7' });
  });

  // The scope is always tied to the signed-in user, so a subscription id
  // belonging to someone else matches nothing rather than leaking their feed.
  // That is why there is no separate ownership check to forget.
  it('keeps the scope bound to the caller', async () => {
    rawResults();
    await request(app).get('/api/v1/feeds/articles?feed=someone-elses-sub').set(auth).expect(200);
    expect(scopeArg().userId).toBe(ME);
  });

  it('leaves the whole river unscoped when no site is picked', async () => {
    rawResults();
    await request(app).get('/api/v1/feeds/articles').set(auth).expect(200);
    expect(scopeArg()).not.toHaveProperty('id');
  });

  // 'all' is what the client sends for "no site", the same sentinel `folder`
  // already uses. Treating it as an id would filter to a subscription that
  // cannot exist and answer with an empty feed.
  it('treats "all" as no site at all', async () => {
    rawResults();
    await request(app).get('/api/v1/feeds/articles?feed=all').set(auth).expect(200);
    expect(scopeArg()).not.toHaveProperty('id');
  });

  // A filter that narrows what you are reading has to narrow what a button does
  // to it: "mark all read" from inside one site must not clear every other one.
  it('scopes mark-all-read to the site as well as the category', async () => {
    prismaMock.feedItem.findMany.mockResolvedValue([]);
    await request(app)
      .post('/api/v1/feeds/articles/read-all')
      .set(auth)
      .send({ folder: 'f1', feed: 'sub-7' })
      .expect(200);
    expect(scopeArg()).toMatchObject({ userId: ME, feedFolderId: 'f1', id: 'sub-7' });
  });

  it('scopes the new-article count to the site', async () => {
    prismaMock.$queryRaw.mockResolvedValue([{ count: BigInt(0) }]);
    await request(app)
      .get('/api/v1/feeds/articles/new-count?since=2026-08-01T00:00:00.000Z&feed=sub-7')
      .set(auth)
      .expect(200);
    expect(scopeArg()).toMatchObject({ userId: ME, id: 'sub-7' });
  });
});

describe('feed scope — the Favorites filter', () => {
  const scopeArg = () => prismaMock.feedSubscription.findMany.mock.calls.at(-1)![0].where;
  function rawResults(page: unknown[] = []) {
    prismaMock.$queryRaw.mockImplementation((strings: TemplateStringsArray) => {
      const sql = strings.join(' ');
      if (/DISTINCT ON/.test(sql)) return Promise.resolve(page);
      return Promise.resolve([{ total: BigInt(page.length), unread: BigInt(page.length) }]);
    });
  }

  it('narrows to favorite sites, composing with folder', async () => {
    rawResults();
    await request(app).get('/api/v1/feeds/articles?favorites=1&folder=f1').set(auth).expect(200);
    expect(scopeArg()).toMatchObject({ userId: ME, favorite: true, feedFolderId: 'f1' });
  });

  it('leaves favorites out of the scope when not asked', async () => {
    rawResults();
    await request(app).get('/api/v1/feeds/articles').set(auth).expect(200);
    expect(scopeArg()).not.toHaveProperty('favorite');
  });

  it('scopes mark-all-read and the new count to favorites too', async () => {
    rawResults();
    await request(app).post('/api/v1/feeds/articles/read-all').set(auth).send({ favorites: true }).expect(200);
    expect(scopeArg()).toMatchObject({ favorite: true });
    await request(app).get(`/api/v1/feeds/articles/new-count?since=${new Date().toISOString()}&favorites=1`).set(auth);
    expect(scopeArg()).toMatchObject({ favorite: true });
  });

  it('marks each article with its site and whether that site is a favorite', async () => {
    prismaMock.feedSubscription.findMany.mockResolvedValue([
      { id: 'sub-a', url: 'https://a.example/feed', name: 'A', feedFolderId: null, favorite: true },
    ]);
    rawResults([{
      id: 'i1', feedId: 'feed-a', title: 'T', link: 'https://a.example/1', pubDate: new Date(),
      fetchedAt: new Date(), firstSeenAt: new Date(), readTime: 1, snippet: null, imageUrl: null, categories: [],
    }]);
    const res = await request(app).get('/api/v1/feeds/articles').set(auth).expect(200);
    expect(res.body.articles[0]).toMatchObject({ subscriptionId: 'sub-a', favorite: true });
  });
});

/**
 * The favorite-site rule, given words to spend: a favorite's article whose
 * snippet was cut gets more of the piece, re-extracted from the stored
 * content at a longer budget (LONG_SNIPPET_CHARS). These assert *who* gets
 * one and what it costs to ask - the extraction itself is extractSnippet's,
 * tested in feedUtils.test.ts.
 */
describe('GET /feeds/articles — the favorite longSnippet', () => {
  const FAV_SUB = { id: 'sub-a', url: 'https://a.example/feed', name: 'A', feedFolderId: null, favorite: true };
  // A snippet cut at the ingest budget: the trailing ellipsis is what says
  // there is more behind it.
  const CUT = 'The first two hundred characters of a long piece, cut off mid-thought…';
  // Under the longer budget once stripped, so the extraction comes back
  // complete rather than cut a second time.
  const LONG_BODY = `<p>${'Word '.repeat(100)}ending.</p>`;

  function page(items: Record<string, unknown>[], sub: Record<string, unknown> = FAV_SUB) {
    prismaMock.feedSubscription.findMany.mockResolvedValue([sub]);
    prismaMock.$queryRaw.mockImplementation((strings: TemplateStringsArray) => {
      const sql = strings.join(' ');
      if (/DISTINCT ON/.test(sql)) return Promise.resolve(items);
      return Promise.resolve([{ total: BigInt(items.length), unread: BigInt(items.length) }]);
    });
  }

  const baseItem = {
    id: 'i1', feedId: 'feed-a', title: 'Headline', link: 'https://a.example/1',
    pubDate: new Date('2026-08-01'), fetchedAt: new Date('2026-08-02'),
    firstSeenAt: new Date('2026-08-01'), readTime: 6, snippet: CUT,
    imageUrl: null, categories: ['tech'],
  };

  it('re-extracts more of the piece for a favorite whose snippet was cut', async () => {
    page([baseItem]);
    prismaMock.feedItem.findMany.mockResolvedValue([{ id: 'i1', content: LONG_BODY }]);
    const res = await request(app).get('/api/v1/feeds/articles').set(auth).expect(200);
    const a = res.body.articles[0];
    expect(a.longSnippet).toBeTruthy();
    expect(a.longSnippet.length).toBeGreaterThan(CUT.length);
    // The whole lead, not another cut.
    expect(a.longSnippet.endsWith('…')).toBe(false);
    // The bodies are fetched for exactly the rows that need them, by id.
    expect(prismaMock.feedItem.findMany.mock.calls.at(-1)![0].where)
      .toMatchObject({ id: { in: ['i1'] } });
  });

  // A complete snippet has no "more" to give, and the page pays nothing for
  // asking: no favorites on it means no content query at all.
  it('asks no favorite for more when the snippet was never cut', async () => {
    page([{ ...baseItem, snippet: 'A complete short lead with nothing cut.' }]);
    const res = await request(app).get('/api/v1/feeds/articles').set(auth).expect(200);
    expect(res.body.articles[0].longSnippet).toBeNull();
    expect(prismaMock.feedItem.findMany).not.toHaveBeenCalled();
  });

  it('leaves a non-favorite on the plain snippet', async () => {
    page([baseItem], { id: 'sub-b', url: 'https://a.example/feed', name: 'A', feedFolderId: null, favorite: false });
    const res = await request(app).get('/api/v1/feeds/articles').set(auth).expect(200);
    expect(res.body.articles[0].longSnippet).toBeNull();
    expect(prismaMock.feedItem.findMany).not.toHaveBeenCalled();
  });

  // The archive's retention decides what it keeps; a favorite's article whose
  // content has since gone falls back to the snippet it already has, which is
  // what every card showed before this rule existed.
  it('falls back to the snippet when the stored content is gone', async () => {
    page([baseItem]);
    prismaMock.feedItem.findMany.mockResolvedValue([{ id: 'i1', content: null }]);
    const res = await request(app).get('/api/v1/feeds/articles').set(auth).expect(200);
    expect(res.body.articles[0].longSnippet).toBeNull();
    expect(res.body.articles[0].snippet).toBe(CUT);
  });
});

/**
 * Read-state writes act on item ids the client sends up, and those ids travel
 * through public endpoints too - so the writes anchor them to feeds the caller
 * actually follows before widening to story siblings. Without the anchor an
 * authenticated caller could pre-mark a publisher's future arrivals read or
 * dismissed before ever subscribing, and their news would show up already
 * invisible, on rows the reader cannot audit. See ownedFeedIds in routes/feeds.
 */
describe('read-state writes are anchored to the caller\'s feeds', () => {
  // ownedFeedIds resolves subscriptions through canonical keys into shared Feed
  // ids; both lookups are stubbed so "owned" is simply feed-mine.
  function ownFeeds() {
    prismaMock.feedSubscription.findMany.mockResolvedValue([
      { id: 'sub-mine', url: 'https://a.example/feed', name: 'A' },
    ]);
    // One stub answering both shapes the route asks of the shared Feed table:
    // ids by canonical key (the anchor), and canonical keys by id (the badge
    // recompute). The key must be the real normalization or the bridge between
    // subscription URL and feed id doesn't close.
    const key = canonicalFeedKey('https://a.example/feed');
    prismaMock.feed.findMany.mockResolvedValue([{ id: 'feed-mine', canonicalKey: key }]);
    // The badge recompute groups items per feed; unstubbed it answers {} and
    // the route's error branch would swallow the very assertion being made.
    prismaMock.feedItem.groupBy.mockResolvedValue([]);
  }

  // The read route asks feedItem.findMany four different questions in sequence
  // (anchor, siblings-resolution, sibling-ids, fresh lookup); the select clause
  // is what tells them apart.
  function readRouteQueries(anchorRows: { id: string }[], siblings: { id: string }[]) {
    prismaMock.feedItem.findMany.mockImplementation((args: { where?: Record<string, unknown>; select?: Record<string, unknown> }) => {
      const sel = args?.select ?? {};
      if (sel.linkKey) return Promise.resolve([{ linkKey: 'https://a.example/1' }]);
      if (sel.id && args.where?.linkKey) return Promise.resolve(siblings);
      if (sel.feedId) return Promise.resolve(siblings.map(s => ({ ...s, feedId: 'feed-mine' })));
      if (args.where?.feedId && args.where?.id) return Promise.resolve(anchorRows);
      return Promise.resolve([]);
    });
  }

  it('ignores item ids that belong to no feed the caller follows', async () => {
    ownFeeds();
    readRouteQueries([], []);
    const res = await request(app)
      .post('/api/v1/feeds/articles/read')
      .set(auth)
      .send({ itemIds: ['theirs-1'] })
      .expect(200);
    expect(res.body).toEqual({ sites: [] });
    expect(prismaMock.readFeedItem.createMany).not.toHaveBeenCalled();
  });

  it('marks every copy of a story the caller\'s feeds deal', async () => {
    ownFeeds();
    readRouteQueries([{ id: 'mine-1' }], [{ id: 'mine-1' }, { id: 'mine-2' }]);
    const res = await request(app)
      .post('/api/v1/feeds/articles/read')
      .set(auth)
      .send({ itemIds: ['mine-1'] })
      .expect(200);
    const call = prismaMock.readFeedItem.createMany.mock.calls[0]![0] as { data: { userId: string; itemId: string }[] };
    expect(call.data.map(d => d.itemId)).toEqual(expect.arrayContaining(['mine-1', 'mine-2']));
    expect(call.data.every(d => d.userId === ME)).toBe(true);
    expect(res.body.sites).toHaveLength(1);
  });

  // Dismiss and restore carry the same anchor: an undo that accepted ids the
  // dismissal refused would only move the poisoning somewhere quieter.
  it('refuses to dismiss an article none of the caller\'s feeds carries', async () => {
    ownFeeds();
    prismaMock.feedItem.findUnique.mockResolvedValue({ id: 'theirs-1', linkKey: 'https://b.example/9' });
    prismaMock.feedItem.findFirst.mockResolvedValue(null);
    await request(app).delete('/api/v1/feeds/articles/theirs-1').set(auth).expect(404);
    expect(prismaMock.dismissedFeedItem.createMany).not.toHaveBeenCalled();
  });

  it('dismisses every copy once one of the caller\'s feeds carries the story', async () => {
    ownFeeds();
    prismaMock.feedItem.findUnique.mockResolvedValue({ id: 'twin-1', linkKey: 'https://shared.example/1' });
    prismaMock.feedItem.findFirst.mockResolvedValue({ id: 'mine-9' });
    prismaMock.feedItem.findMany.mockImplementation((args: { where?: Record<string, unknown>; select?: Record<string, unknown> }) => {
      const sel = args?.select ?? {};
      if (sel.linkKey) return Promise.resolve([{ linkKey: 'https://shared.example/1' }]);
      if (sel.id && args.where?.linkKey) return Promise.resolve([{ id: 'twin-1' }, { id: 'mine-9' }]);
      if (sel.feedId) return Promise.resolve([{ feedId: 'feed-mine' }]);
      return Promise.resolve([]);
    });
    const res = await request(app).delete('/api/v1/feeds/articles/twin-1').set(auth).expect(200);
    expect(res.body.ok).toBe(true);
    const created = prismaMock.dismissedFeedItem.createMany.mock.calls[0]![0] as { data: { itemId: string }[] };
    expect(created.data.map(d => d.itemId)).toEqual(expect.arrayContaining(['twin-1', 'mine-9']));
  });

  it('restores exactly what the dismissal covered, under the same anchor', async () => {
    ownFeeds();
    prismaMock.feedItem.findUnique.mockResolvedValue({ id: 'twin-1', linkKey: 'https://shared.example/1' });
    prismaMock.feedItem.findFirst.mockResolvedValue({ id: 'mine-9' });
    prismaMock.feedItem.findMany.mockImplementation((args: { where?: Record<string, unknown>; select?: Record<string, unknown> }) => {
      const sel = args?.select ?? {};
      if (sel.linkKey) return Promise.resolve([{ linkKey: 'https://shared.example/1' }]);
      if (sel.id && args.where?.linkKey) return Promise.resolve([{ id: 'twin-1' }, { id: 'mine-9' }]);
      return Promise.resolve([]);
    });
    await request(app).post('/api/v1/feeds/articles/twin-1/restore').set(auth).expect(200);
    const undone = prismaMock.dismissedFeedItem.deleteMany.mock.calls[0]![0] as { where: { userId: string; itemId: { in: string[] } } };
    expect(undone.where.userId).toBe(ME);
    expect(undone.where.itemId.in).toEqual(expect.arrayContaining(['twin-1', 'mine-9']));
  });
});

/**
 * The pagination guardrails: totals are counted once per session, not once per
 * request, and the offset axis is capped the way the limit axis always was.
 */
describe('GET /feeds/articles — paging guardrails', () => {
  function rawResults(page: unknown[], counts?: { total: number; unread: number }) {
    prismaMock.$queryRaw.mockImplementation((strings: TemplateStringsArray) => {
      const sql = strings.join(' ');
      if (/DISTINCT ON/.test(sql)) return Promise.resolve(page);
      const c = counts ?? { total: page.length, unread: page.length };
      return Promise.resolve([{ total: BigInt(c.total), unread: BigInt(c.unread) }]);
    });
  }
  const ITEM = {
    id: 'i1', feedId: 'feed-a', title: 'Headline', link: 'https://a.example/1',
    pubDate: new Date('2026-08-01'), fetchedAt: new Date('2026-08-02'),
    firstSeenAt: new Date('2026-08-01'), readTime: 4, snippet: 's',
    imageUrl: null, categories: ['tech'],
  };

  // A "load more" cannot change what page one measured within a session, and
  // the totals scan is one of three full-archive queries per page. Deeper pages
  // answer without it; the client keeps page one's numbers.
  it('skips the totals scan on load-more pages', async () => {
    rawResults([ITEM]);
    const res = await request(app).get('/api/v1/feeds/articles?offset=10&limit=5').set(auth).expect(200);
    expect(res.body.total).toBeUndefined();
    expect(res.body.unread).toBeUndefined();
    const counting = prismaMock.$queryRaw.mock.calls
      .filter(c => /COUNT\(DISTINCT/.test((c[0] as TemplateStringsArray).join(' ')));
    expect(counting).toHaveLength(0);
  });

  it('counts the totals on the first page', async () => {
    rawResults([ITEM], { total: 42, unread: 7 });
    const res = await request(app).get('/api/v1/feeds/articles').set(auth).expect(200);
    expect(res.body.total).toBe(42);
    expect(res.body.unread).toBe(7);
    expect(res.body.hasMore).toBe(true);
  });

  // The limit axis was always clamped; the offset axis now is too. A hand-built
  // deep offset should cost one bounded query, not the shape of a cheap DoS.
  it('caps how deep a page may be requested', async () => {
    rawResults([ITEM]);
    await request(app).get('/api/v1/feeds/articles?offset=99999&limit=5').set(auth).expect(200);
    const params = prismaMock.$queryRaw.mock.calls
      .find(c => /DISTINCT ON/.test((c[0] as TemplateStringsArray).join(' ')))!
      .slice(1);
    expect(params).toContain(5000);
  });
});
