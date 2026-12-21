import prisma from './prisma';
import { SUGGESTED_FEEDS, directoryEntryFor, type SuggestedFeed } from './suggestedFeeds';
import { canonicalFeedKey } from './feedUtils';
import { eligibleAuthorIds } from './recent';
import { blockWallOf } from './blocks';
import { PUBLIC_USER_SELECT, displayNameOf } from './friends';
import { blogFeedUrlFor } from './blogFeed';
import { SHARED_FEED_MIN_FOLLOWERS } from './discover';

// What Explore shows before anything is typed, besides the directory itself:
// starter packs, how busy each site is, what is being followed this week, and
// the people writing here. The directory is still /feeds/suggested, sent whole;
// this is the layer of judgment over it.
//
// Everything here reads rows already stored. Nothing is fetched from a
// publisher on behalf of a page view - a site nobody on this instance follows
// simply has no rate, and the card says nothing rather than guessing.

// ── Starter packs ──

/**
 * A handful of directory sites that make sense followed together, for the
 * reader who would rather take a shelf than pick ten tiles.
 *
 * Named by directory entry rather than by URL so a pack can never point at
 * something the directory does not vouch for: the follow goes through the
 * batch route, which skips discovery only for vouched addresses, and a pack
 * entry that fell off the directory would quietly become a fetch. The test
 * beside this file fails if a name stops resolving.
 */
const PACK_DEFS: { id: string; title: string; sites: string[] }[] = [
  {
    id: 'indie-tech',
    title: 'Indie tech blogs',
    sites: ['Daring Fireball', 'Stratechery', '404 Media', 'Simon Willison', 'Julia Evans', 'Kottke'],
  },
  {
    id: 'ai-research',
    title: 'AI research, no hype',
    sites: ['Import AI', 'Interconnects', 'The Gradient', 'Simon Willison', 'Microsoft Research'],
  },
  {
    id: 'world-news',
    title: 'World news, slower',
    sites: ['NPR News', 'BBC News', 'The Guardian', 'The Economist'],
  },
  {
    id: 'long-reads',
    title: 'Long reads for the weekend',
    sites: ['Aeon', 'Longreads', 'The Marginalian', 'Quanta Magazine', 'Nautilus'],
  },
  {
    id: 'design-daily',
    title: 'A little design every day',
    sites: ['Colossal', 'swissmiss', 'Core77', 'Sidebar', 'Dezeen'],
  },
];

export interface StarterPack {
  id: string;
  title: string;
  feeds: SuggestedFeed[];
}

export function starterPacks(): StarterPack[] {
  const byName = new Map(SUGGESTED_FEEDS.map(f => [f.name, f]));
  return PACK_DEFS.map(p => ({
    id: p.id,
    title: p.title,
    feeds: p.sites.map(n => byName.get(n)).filter((f): f is SuggestedFeed => !!f),
  }));
}

/** Exported for the test: every pack name must be a directory entry. */
export const PACK_SITE_NAMES = PACK_DEFS.flatMap(p => p.sites);

// ── How busy a site is ──

/** The window a rate is averaged over. Two weeks smooths out a quiet weekend. */
export const RATE_WINDOW_DAYS = 14;

/**
 * Posts a day for each directory site this instance already polls, keyed by
 * the directory's own feed URL - the string the client already holds.
 *
 * Counted by publication date, not by when the item was first seen: following
 * a site backfills its whole feed in one fetch, and counting by arrival would
 * make every newly followed site look like it posts forty times a day.
 */
export async function directoryRates(now: Date = new Date()): Promise<Map<string, number>> {
  const keys = SUGGESTED_FEEDS.map(f => canonicalFeedKey(f.url));
  const feeds = await prisma.feed.findMany({
    where: { canonicalKey: { in: keys } },
    select: { id: true, canonicalKey: true },
  });
  if (feeds.length === 0) return new Map();
  const since = new Date(now.getTime() - RATE_WINDOW_DAYS * 86_400_000);
  const counts = await prisma.feedItem.groupBy({
    by: ['feedId'],
    where: { feedId: { in: feeds.map(f => f.id) }, pubDate: { gte: since, lte: now } },
    _count: { _all: true },
  });
  const urlByKey = new Map(SUGGESTED_FEEDS.map(f => [canonicalFeedKey(f.url), f.url]));
  const urlById = new Map(feeds.map(f => [f.id, urlByKey.get(f.canonicalKey)]));
  const out = new Map<string, number>();
  for (const c of counts) {
    const url = urlById.get(c.feedId);
    if (url) out.set(url, Math.round((c._count._all / RATE_WINDOW_DAYS) * 10) / 10);
  }
  return out;
}

// ── Popular this week ──

export const POPULAR_WINDOW_DAYS = 7;

/**
 * Directory sites by how many accounts started following them this week.
 *
 * Directory only, deliberately. A subscription's URL is whatever its owner
 * followed, and some of those are private by construction - a friend's
 * personal feed carries its token in the address - so ranking arbitrary URLs
 * would publish them. The directory is already public.
 *
 * And a site needs SHARED_FEED_MIN_FOLLOWERS new followers to be listed, the
 * same floor Explore's search uses before a feed counts as shared: on a small
 * instance "1 new follower" is not a trend, it is a person, and the list would
 * say who had just followed what. Personas and banned accounts are not
 * counted; neither is anyone's opinion.
 */
export async function popularThisWeek(limit = 4, now: Date = new Date()): Promise<{ feed: SuggestedFeed; newFollowers: number }[]> {
  const since = new Date(now.getTime() - POPULAR_WINDOW_DAYS * 86_400_000);
  // People, not rows: matching by site (see directoryFollowCheck - someone who
  // followed arstechnica.com/feed followed Ars Technica) means one person can
  // hold two subscriptions to one site, and counting rows would let a single
  // account clear the two-follower floor on its own. A week of new follows is
  // small enough to read as rows.
  const rows = await prisma.feedSubscription.findMany({
    where: { createdAt: { gte: since }, user: { bannedAt: null, isPersona: false } },
    select: { userId: true, url: true },
  });
  const people = new Map<SuggestedFeed, Set<string>>();
  for (const r of rows) {
    const feed = directoryEntryFor(r.url, canonicalFeedKey);
    if (!feed) continue;
    const set = people.get(feed) ?? new Set<string>();
    set.add(r.userId);
    people.set(feed, set);
  }
  const totals = new Map([...people].map(([f, ids]) => [f, ids.size] as const));
  return [...totals]
    .filter(([, n]) => n >= SHARED_FEED_MIN_FOLLOWERS)
    .sort((a, b) => b[1] - a[1] || a[0].name.localeCompare(b[0].name))
    .slice(0, limit)
    .map(([feed, newFollowers]) => ({ feed, newFollowers }));
}

// ── Writers ──

export interface Writer {
  username: string;
  displayName: string;
  avatar: string | null;
  posts: number;
  /** The tag they use most, if any - a one-word answer to "about what". */
  topTag: string | null;
  following: boolean;
}

/**
 * The people writing here, newest post first.
 *
 * Drawn from the same set the global /recent page lists (lib/recent - 2FA,
 * two public posts, no upheld report lately), and nobody else. That set is
 * already public, which is what lets `q` be a substring match: the friends
 * search is prefix-only because a substring match over every account is a
 * harvestable directory of the userbase, and this is not every account. The
 * block wall applies in both directions, and you are not suggested to yourself.
 */
export async function writersOnNewt(
  viewerId: string,
  opts: { q?: string; limit?: number } = {},
): Promise<Writer[]> {
  const limit = Math.min(50, Math.max(1, opts.limit ?? 3));
  const [eligible, wall] = await Promise.all([eligibleAuthorIds(), blockWallOf(viewerId)]);
  const ids = eligible.filter(id => id !== viewerId && !wall.has(id));
  if (ids.length === 0) return [];

  const [users, posts] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids }, bannedAt: null }, select: PUBLIC_USER_SELECT }),
    prisma.blogPost.findMany({
      where: { userId: { in: ids }, visibility: 'public' },
      select: { userId: true, tags: true, publishedAt: true },
      orderBy: { publishedAt: 'desc' },
      take: 2000,
    }),
  ]);

  const stats = new Map<string, { posts: number; latest: number; tags: Map<string, number> }>();
  for (const p of posts) {
    const s = stats.get(p.userId) ?? { posts: 0, latest: 0, tags: new Map() };
    s.posts += 1;
    s.latest = Math.max(s.latest, p.publishedAt.getTime());
    for (const t of p.tags) s.tags.set(t.toLowerCase(), (s.tags.get(t.toLowerCase()) ?? 0) + 1);
    stats.set(p.userId, s);
  }

  const needle = (opts.q ?? '').trim().toLowerCase();
  const matched = users
    .filter(u => !needle
      || u.username.toLowerCase().includes(needle)
      || displayNameOf(u).toLowerCase().includes(needle))
    .sort((a, b) => (stats.get(b.id)?.latest ?? 0) - (stats.get(a.id)?.latest ?? 0))
    .slice(0, limit);
  if (matched.length === 0) return [];

  const followed = new Set((await prisma.feedSubscription.findMany({
    where: { userId: viewerId, url: { in: matched.map(u => blogFeedUrlFor(u.username)) } },
    select: { url: true },
  })).map(s => s.url));

  return matched.map(u => {
    const s = stats.get(u.id);
    const top = s ? [...s.tags].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] : undefined;
    return {
      username: u.username,
      displayName: displayNameOf(u),
      avatar: u.avatar,
      posts: s?.posts ?? 0,
      topTag: top ? top[0] : null,
      following: followed.has(blogFeedUrlFor(u.username)),
    };
  });
}
