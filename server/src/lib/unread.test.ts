import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});

import { prismaMock, resetPrismaMock } from '../test/prismaMock';
import { siteUnreadCounts, UNREAD_CAP } from './unread';

const ME = 'me-id';

beforeEach(resetPrismaMock);

/**
 * These pin the shape of the queries, not just the answer. Site counts are
 * recomputed on every read flush, dismiss and restore, and the bookmark badges
 * they replaced once issued one COUNT per bookmark in a sequential loop, which
 * a test that only checks the numbers would never notice.
 */
describe('siteUnreadCounts', () => {
  function setup(sites: { id: string; url: string }[]) {
    prismaMock.feedSubscription.findMany.mockResolvedValue(sites);
    prismaMock.feed.findMany.mockResolvedValue([
      { id: 'feed-a', canonicalKey: 'a.example/feed' },
      { id: 'feed-b', canonicalKey: 'b.example/feed' },
    ]);
  }

  it('counts every feed in one grouped query, not one per site', async () => {
    setup([
      { id: 's-1', url: 'https://a.example/feed' },
      { id: 's-2', url: 'https://www.b.example/feed/' },
    ]);
    prismaMock.feedItem.groupBy.mockResolvedValue([
      { feedId: 'feed-a', _count: { _all: 3 } },
      { feedId: 'feed-b', _count: { _all: 7 } },
    ]);

    const counts = await siteUnreadCounts(ME, ['feed-a', 'feed-b']);

    expect(prismaMock.feedItem.groupBy).toHaveBeenCalledTimes(1);
    expect(prismaMock.feedItem.count).not.toHaveBeenCalled();
    // The second site's URL is spelled differently from the feed's key; the
    // match is canonical, as everywhere else feeds are matched.
    expect(counts).toEqual([
      { id: 's-1', unreadCount: 3 },
      { id: 's-2', unreadCount: 7 },
    ]);
  });

  it("only looks at the caller's sites, and counts only the caller's reads and dismissals", async () => {
    setup([{ id: 's-1', url: 'https://a.example/feed' }]);
    prismaMock.feedItem.groupBy.mockResolvedValue([{ feedId: 'feed-a', _count: { _all: 1 } }]);

    await siteUnreadCounts(ME, ['feed-a']);

    expect(prismaMock.feedSubscription.findMany.mock.calls[0][0].where).toEqual({ userId: ME });
    const where = prismaMock.feedItem.groupBy.mock.calls[0][0].where;
    expect(where.reads).toEqual({ none: { userId: ME } });
    expect(where.dismissals).toEqual({ none: { userId: ME } });
  });

  // GROUP BY returns no row for a feed with nothing unread, which is exactly
  // the case that matters: the reader just cleared the last one.
  it('reads a missing group as zero, so the last article clears the badge', async () => {
    setup([{ id: 's-1', url: 'https://a.example/feed' }]);
    prismaMock.feedItem.groupBy.mockResolvedValue([]);
    expect(await siteUnreadCounts(ME, ['feed-a'])).toEqual([{ id: 's-1', unreadCount: 0 }]);
  });

  it('caps the count, since the sidebar shows anything past 99 as 99+', async () => {
    setup([{ id: 's-1', url: 'https://a.example/feed' }]);
    prismaMock.feedItem.groupBy.mockResolvedValue([{ feedId: 'feed-a', _count: { _all: 5000 } }]);
    expect(await siteUnreadCounts(ME, ['feed-a'])).toEqual([{ id: 's-1', unreadCount: UNREAD_CAP }]);
  });

  it('leaves out sites whose feed is not in the changed set', async () => {
    setup([
      { id: 's-1', url: 'https://a.example/feed' },
      { id: 's-other', url: 'https://elsewhere.example/feed' },
    ]);
    prismaMock.feed.findMany.mockResolvedValue([{ id: 'feed-a', canonicalKey: 'a.example/feed' }]);
    prismaMock.feedItem.groupBy.mockResolvedValue([{ feedId: 'feed-a', _count: { _all: 2 } }]);
    expect(await siteUnreadCounts(ME, ['feed-a'])).toEqual([{ id: 's-1', unreadCount: 2 }]);
  });

  it('asks nothing of the database when no feed changed', async () => {
    expect(await siteUnreadCounts(ME, [])).toEqual([]);
    expect(prismaMock.feedSubscription.findMany).not.toHaveBeenCalled();
  });
});
