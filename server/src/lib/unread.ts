import prisma from './prisma';
import { canonicalFeedKey } from './feedUtils';

// A site's unread count = how many items in its feed the user has neither
// read nor dismissed. It reads from the very same ReadFeedItem /
// DismissedFeedItem state the RSS reader writes, so the badge and the feed's
// "new" outlines are always the same set: marking read in one place shows up in
// the other, and a background feed check can no longer resurrect a count the
// user already cleared. Capped at 100 (the tile renders ∞ past 99).
export const UNREAD_CAP = 100;

/**
 * The same count, for many feeds at once.
 *
 * One grouped query rather than one COUNT per feed: it runs on every read
 * flush, dismiss and restore, and a loop of forty sequential counts per scroll
 * is what the old bookmark badges cost.
 *
 * A feed with nothing unread produces no row (that is what GROUP BY does), so
 * callers must read a missing entry as zero rather than as "unknown".
 */
export async function feedUnreadCounts(
  userId: string,
  feedIds: string[],
): Promise<Map<string, number>> {
  if (feedIds.length === 0) return new Map();
  const rows = await prisma.feedItem.groupBy({
    by: ['feedId'],
    where: {
      feedId: { in: feedIds },
      reads: { none: { userId } },
      dismissals: { none: { userId } },
    },
    _count: { _all: true },
  });
  return new Map(rows.map(r => [r.feedId, Math.min(r._count._all, UNREAD_CAP)]));
}

/**
 * Unread counts for this user's sites whose feed is in `feedIds`, as
 * `{ id: subscriptionId, unreadCount }`. The sidebar's badges in v2, sent back
 * by every endpoint that changes read state so the client can update without
 * refetching the list.
 *
 * Nothing is persisted: there is no cached count to drift, because the count
 * is computed when asked, the same way GET /feeds computes it.
 */
export async function siteUnreadCounts(
  userId: string,
  feedIds: string[],
): Promise<{ id: string; unreadCount: number }[]> {
  if (feedIds.length === 0) return [];
  const subs = await prisma.feedSubscription.findMany({ where: { userId }, select: { id: true, url: true } });
  if (subs.length === 0) return [];
  const feeds = await prisma.feed.findMany({
    where: { id: { in: feedIds } },
    select: { id: true, canonicalKey: true },
  });
  const feedIdByKey = new Map(feeds.map(f => [f.canonicalKey, f.id]));
  const targets = subs
    .map(s => ({ id: s.id, feedId: feedIdByKey.get(canonicalFeedKey(s.url)) }))
    .filter((t): t is { id: string; feedId: string } => t.feedId !== undefined);
  if (targets.length === 0) return [];
  const counts = await feedUnreadCounts(userId, [...new Set(targets.map(t => t.feedId))]);
  return targets.map(t => ({ id: t.id, unreadCount: counts.get(t.feedId) ?? 0 }));
}
