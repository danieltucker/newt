import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';

vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});

import app from '../app';
import { prismaMock, resetPrismaMock } from '../test/prismaMock';
import { invalidateBlockCache } from '../lib/feedBlocklist';
import { clearFrontPageCache, PER_FEED_DAILY_CAP, publicFeedPage, parseTopics, frontPageCacheSize, OFFSET_MAX } from '../lib/frontPage';
import { SUGGESTED_FEEDS } from '../lib/suggestedFeeds';
import { canonicalFeedKey } from '../lib/feedUtils';

// The signed-out front page. What matters here is what it may read: the
// reviewed directory and nothing else, filtered by the blocklist, with no
// account in sight. These tests pin the feeds a page is built from and the
// values handed to the story query, which is where that scoping lives.

const [A, B, C] = SUGGESTED_FEEDS;

/**
 * Feed rows for whatever keys ensureFeeds asks about. Every feed was checked a
 * moment ago, so nothing is due a refresh and no test makes a network call.
 */
function withFeedRows() {
  prismaMock.feed.findMany.mockImplementation(async (args: { where: { canonicalKey: { in: string[] } } }) =>
    args.where.canonicalKey.in.map(k => ({
      id: `feed:${k}`, canonicalKey: k, fetchUrl: `https://${k}`,
      lastCheckedAt: new Date(), lastRequestedAt: new Date(),
    })));
}

/** The canonical keys of the feeds a page was built from. */
function requestedKeys(): string[] {
  return prismaMock.feed.findMany.mock.calls[0][0].where.canonicalKey.in;
}

/** The value list of the story query: [feedIds, PER_FEED_DAILY_CAP, offset, limit]. */
function storyValues(): unknown[] {
  return prismaMock.$queryRaw.mock.calls[0].slice(1);
}

function story(feedUrl: string, n: number) {
  return {
    id: `item-${n}`, feedId: `feed:${canonicalFeedKey(feedUrl)}`, title: `Story ${n}`,
    link: `https://example.org/${n}`, pubDate: new Date(2026, 11, 7 - n), fetchedAt: new Date(),
    readTime: 3, snippet: 'A snippet', imageUrl: null, categories: [],
  };
}

beforeEach(() => {
  resetPrismaMock();
  invalidateBlockCache();
  clearFrontPageCache();
  prismaMock.blockedDomain.findMany.mockResolvedValue([]);
  withFeedRows();
});

describe('GET /api/v1/public/feed', () => {
  it('keeps a bounded number of pages in its cache, whatever pages are asked for', async () => {
    // The caller picks offset and limit, so each pair is its own cache entry.
    for (let offset = 0; offset < 150; offset++) await publicFeedPage(offset, 1);
    expect(frontPageCacheSize()).toBeLessThanOrEqual(100);
  });

  it('needs no account', async () => {
    const res = await request(app).get('/api/v1/public/feed');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ articles: [], sites: [], hasMore: false });
  });

  it('never reads anything that belongs to an account', async () => {
    await request(app).get('/api/v1/public/feed');
    expect(prismaMock.feedSubscription.findMany).not.toHaveBeenCalled();
    expect(prismaMock.readFeedItem.findMany).not.toHaveBeenCalled();
    expect(prismaMock.dismissedFeedItem.findMany).not.toHaveBeenCalled();
  });

  it('uses the whole directory when nothing is flagged', async () => {
    await request(app).get('/api/v1/public/feed');
    expect(new Set(requestedKeys())).toEqual(new Set(SUGGESTED_FEEDS.map(f => canonicalFeedKey(f.url))));
  });

  it('uses only the flagged feeds when an admin has chosen some', async () => {
    prismaMock.frontPageFeed.findMany.mockResolvedValue([
      { feedKey: canonicalFeedKey(A.url) }, { feedKey: canonicalFeedKey(B.url) },
    ]);
    await request(app).get('/api/v1/public/feed');
    expect(requestedKeys().sort()).toEqual([canonicalFeedKey(A.url), canonicalFeedKey(B.url)].sort());
  });

  it('ignores a flag that no longer matches a directory entry', async () => {
    // A feed removed from the directory in a later release keeps its row, and
    // must not come back onto the front page through it.
    prismaMock.frontPageFeed.findMany.mockResolvedValue([{ feedKey: 'gone.example/rss' }]);
    await request(app).get('/api/v1/public/feed');
    expect(requestedKeys()).not.toContain('gone.example/rss');
    expect(requestedKeys()).toHaveLength(SUGGESTED_FEEDS.length);
  });

  it('leaves out a feed on a blocked domain, flagged or not', async () => {
    const host = new URL(A.url).hostname.replace(/^www\./, '');
    prismaMock.blockedDomain.findMany.mockResolvedValue([{ id: 'r1', pattern: host, kind: 'domain', note: '' }]);
    prismaMock.frontPageFeed.findMany.mockResolvedValue([
      { feedKey: canonicalFeedKey(A.url) }, { feedKey: canonicalFeedKey(B.url) },
    ]);
    await request(app).get('/api/v1/public/feed');
    expect(requestedKeys()).toEqual([canonicalFeedKey(B.url)]);
  });

  it('queries only the front page feeds, capped per feed', async () => {
    prismaMock.frontPageFeed.findMany.mockResolvedValue([{ feedKey: canonicalFeedKey(C.url) }]);
    await request(app).get('/api/v1/public/feed');
    const [feedIds, cap] = storyValues();
    expect(feedIds).toEqual([`feed:${canonicalFeedKey(C.url)}`]);
    expect(cap).toBe(PER_FEED_DAILY_CAP);
  });

  it('credits each article to its directory entry and lists the sites on the page', async () => {
    prismaMock.$queryRaw.mockResolvedValue([story(A.url, 1), story(B.url, 2), story(A.url, 3)]);
    const res = await request(app).get('/api/v1/public/feed?limit=12');
    expect(res.body.articles.map((a: { source: string }) => a.source)).toEqual([A.name, B.name, A.name]);
    expect(res.body.articles[0].feedUrl).toBe(A.url);
    expect(res.body.sites.map((s: { url: string }) => s.url)).toEqual([A.url, B.url]);
    expect(res.body.hasMore).toBe(false);
  });

  it('reads one extra row to answer hasMore', async () => {
    prismaMock.$queryRaw.mockResolvedValue([story(A.url, 1), story(A.url, 2), story(B.url, 3)]);
    const res = await request(app).get('/api/v1/public/feed?limit=2');
    expect(storyValues().slice(2)).toEqual([0, 3]);
    expect(res.body.articles).toHaveLength(2);
    expect(res.body.hasMore).toBe(true);
  });

  it('clamps the page size and the offset', async () => {
    await request(app).get('/api/v1/public/feed?limit=500&offset=99999');
    expect(storyValues().slice(2)).toEqual([OFFSET_MAX, 31]);
  });

  it('can be cached for a minute, and is', async () => {
    const first = await request(app).get('/api/v1/public/feed');
    expect(first.headers['cache-control']).toBe('public, max-age=60');
    const queries = prismaMock.$queryRaw.mock.calls.length;
    await request(app).get('/api/v1/public/feed');
    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(queries);
  });

  describe('topics', () => {
    const keysIn = (...cats: string[]) =>
      SUGGESTED_FEEDS.filter(f => cats.includes(f.category)).map(f => canonicalFeedKey(f.url)).sort();

    it('reads only known names, once each, in one order', () => {
      expect(parseTopics('Tech,AI,Tech, Nonsense')).toEqual(['AI', 'Tech']);
      expect(parseTopics(undefined)).toEqual([]);
      expect(parseTopics(['Tech'])).toEqual([]);
    });

    it('narrows the page to the sites in those topics, and says which', async () => {
      const res = await request(app).get('/api/v1/public/feed?topics=Tech,AI');
      expect(requestedKeys().sort()).toEqual(keysIn('Tech', 'AI'));
      expect(res.body.edition.topics).toEqual(['AI', 'Tech']);
      expect(res.body.edition.feeds.map(canonicalFeedKey).sort()).toEqual(keysIn('Tech', 'AI'));
      expect(res.body.edition.available).toContain('Gaming');
    });

    it('shows the whole page when no feed on it covers the topics asked for', async () => {
      prismaMock.frontPageFeed.findMany.mockResolvedValue([{ feedKey: canonicalFeedKey(A.url) }]);
      const other = SUGGESTED_FEEDS.find(f => f.category !== A.category)!.category;
      const res = await request(app).get(`/api/v1/public/feed?topics=${encodeURIComponent(other)}`);
      expect(requestedKeys()).toEqual([canonicalFeedKey(A.url)]);
      expect(res.body.edition).toMatchObject({ topics: [], available: [A.category] });
    });

    it('keeps one topic’s page out of another’s cache, and shares it across spellings', async () => {
      await request(app).get('/api/v1/public/feed?topics=Tech,AI');
      const queries = prismaMock.$queryRaw.mock.calls.length;
      await request(app).get('/api/v1/public/feed?topics=AI,Tech');
      expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(queries);
      await request(app).get('/api/v1/public/feed?topics=Gaming');
      expect(prismaMock.$queryRaw.mock.calls.length).toBeGreaterThan(queries);
    });
  });

  it('counts the last day on the first page, and leaves the edition off later ones', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([story(A.url, 1)]).mockResolvedValueOnce([{ stories: 212, sites: 14 }]);
    const first = await request(app).get('/api/v1/public/feed');
    expect(first.body.edition).toMatchObject({ today: 212, todaySites: 14 });
    const later = await request(app).get('/api/v1/public/feed?offset=12');
    expect(later.body.edition).toBeNull();
  });

  it('is rate limited per address', async () => {
    let limited = false;
    for (let i = 0; i < 70 && !limited; i++) {
      const res = await request(app).get(`/api/v1/public/feed?offset=${i}`);
      limited = res.status === 429;
    }
    expect(limited).toBe(true);
  });
});
