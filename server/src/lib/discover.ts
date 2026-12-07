/**
 * Explore's search: discovery across the instance, not just your own feeds.
 *
 * The search page (lib/search, lib/articleSearch) answers "where did I see
 * that": your feeds, your posts, posts you can see. This answers "what is out
 * there about this", which is a different question with a different corpus.
 *
 * Results come back in three tiers, in this order, and by relevance then
 * recency inside each:
 *
 *   1. sites      Articles from sites. Publishers first, because that is what
 *                 Newt is a reader of.
 *   2. following  Posts by people you follow: authors whose blog feed you
 *                 subscribe to, and accepted friends.
 *   3. everyone   Posts by everyone else you're allowed to see.
 *
 * The tiers are concatenated and then paged as one list, so the reader sees
 * one ranking with a heading where each tier starts, rather than three lists
 * that each have their own "more".
 *
 * ── Which sites count ──
 * Not every feed on the instance. Feed rows are shared, and some are not meant
 * for anyone but the person who added them: a paid newsletter's or a podcast's
 * private feed, with the subscriber's token in its URL. A feed one account added
 * is also the cheapest way to put spam in front of everybody. So a feed is
 * searched only if it is:
 *
 *   - one the reader subscribes to themselves, or
 *   - in the suggested directory, which was picked by hand, or
 *   - followed by at least two accounts that aren't banned. A private feed is
 *     very nearly always one subscriber; a feed two people chose independently
 *     is a public one.
 *
 * And never one the admin blocklist covers, or one of Newt's own blog feeds.
 * Those carry posts, which are searched as posts (below) with their visibility
 * rules, and a friends-only post must never surface as a "site" article
 * because someone's personal feed happened to carry it. That is also how a
 * followed author's posts stay out of tier 1: they arrive there only through
 * their blog feed, and an article with the same address as a post is dropped
 * from tier 1 whatever feed carried it.
 *
 * ── Where the authorisation happens ──
 * Posts go through `viewerScope`, the same tiers-and-blocks rule the search
 * page uses, applied after ranking in one place. The ranking SQL narrows the
 * candidates (public and friends-only, nobody's own) only to waste fewer of
 * them; it is not what keeps a post private. Drafts (private posts) are never
 * shown here, including your own. Explore is for finding other people's
 * writing, and /search is where you find yours.
 */

import prisma from './prisma';
import { canonicalFeedKey } from './feedUtils';
import { toTsQuery, MIN_QUERY_LEN } from './feedSearch';
import { parseBlogFeedUrl } from './blogFeed';
import { loadBlockRules, matchRule, hostOf } from './feedBlocklist';
import { SUGGESTED_FEEDS } from './suggestedFeeds';
import { friendIdsOf, toPublicUser, PUBLIC_USER_SELECT, PublicUser } from './friends';
import { viewerScope, clamp } from './exploredPaths';
import { candidateWindow, type PostHit } from './search';

const SNIPPET_CHARS = 220;

/** How many accounts must follow a feed before it is searchable by everyone. */
export const SHARED_FEED_MIN_FOLLOWERS = 2;

export type DiscoverTier = 'sites' | 'following' | 'everyone';

export interface DiscoverArticle {
  kind: 'article';
  tier: 'sites';
  id: string;
  title: string;
  url: string;
  source: string;
  /** The feed it came from, for Follow site. */
  feedUrl: string;
  /** Whether the reader already follows that feed. */
  following: boolean;
  categories: string[];
  pubDate: string | null;
  snippet: string | null;
  imageUrl: string | null;
}

export type DiscoverPost = PostHit & { tier: 'following' | 'everyone' };
export type DiscoverHit = DiscoverArticle | DiscoverPost;

// ── The instance-wide half of "which sites count" ──
//
// The directory and the shared feeds are the same for every reader and change
// slowly, so they are worked out once a minute rather than on every keystroke
// that reaches the server. The reader's own subscriptions are not cached: they
// change when the reader follows something, and the result has to say so.

const VETTED_TTL_MS = 60_000;
let vettedCache: { keys: Set<string>; at: number } | null = null;

/** Drops the cache. For tests. */
export function clearDiscoverCache(): void {
  vettedCache = null;
}

async function vettedFeedKeys(): Promise<Set<string>> {
  if (vettedCache && Date.now() - vettedCache.at < VETTED_TTL_MS) return vettedCache.keys;

  // Grouped on the stored URL. Subscriptions are stored normalized (see
  // lib/siteAddress), so two people following one feed agree on its spelling;
  // where they don't, the feed counts as less shared than it is, which is the
  // safe direction to be wrong in.
  const shared = await prisma.$queryRaw<{ url: string }[]>`
    SELECT s."url"
    FROM "FeedSubscription" s
    JOIN "User" u ON u."id" = s."userId"
    WHERE u."bannedAt" IS NULL
    GROUP BY s."url"
    HAVING COUNT(DISTINCT s."userId") >= ${SHARED_FEED_MIN_FOLLOWERS}`;

  const keys = new Set<string>([
    ...SUGGESTED_FEEDS.map(f => canonicalFeedKey(f.url)),
    ...shared.map(r => canonicalFeedKey(r.url)),
  ]);
  vettedCache = { keys, at: Date.now() };
  return keys;
}

interface FeedInfo { id: string; fetchUrl: string; title: string }

/**
 * The feeds tier 1 may search for this reader, with what's needed to label a
 * result: the reader's own name for a site they follow, and which feeds those
 * are.
 */
export async function discoverableFeeds(userId: string) {
  const [subs, vetted, rules] = await Promise.all([
    prisma.feedSubscription.findMany({ where: { userId }, select: { url: true, name: true } }),
    vettedFeedKeys(),
    loadBlockRules(),
  ]);
  const subByKey = new Map(subs.map(s => [canonicalFeedKey(s.url), s]));
  const keys = new Set([...vetted, ...subByKey.keys()]);
  if (keys.size === 0) return { feeds: new Map<string, FeedInfo>(), ownIds: new Set<string>(), subByKey };

  const rows = await prisma.feed.findMany({
    where: { canonicalKey: { in: [...keys] } },
    select: { id: true, fetchUrl: true, title: true, canonicalKey: true },
  });

  const feeds = new Map<string, FeedInfo>();
  const ownIds = new Set<string>();
  for (const f of rows) {
    // Newt's own blog feeds, public and personal alike: posts are searched as
    // posts, where their visibility applies. See the header.
    if (parseBlogFeedUrl(f.fetchUrl)) continue;
    const host = hostOf(f.fetchUrl);
    if (host && matchRule(rules, host)) continue;
    feeds.set(f.id, { id: f.id, fetchUrl: f.fetchUrl, title: f.title });
    if (subByKey.has(f.canonicalKey)) ownIds.add(f.id);
  }
  return { feeds, ownIds, subByKey };
}

type ArticleRow = {
  id: string;
  title: string;
  link: string;
  feedId: string;
  pubDate: Date | null;
  categories: string[];
  snippet: string | null;
  imageUrl: string | null;
};

function hostLabel(url: string): string {
  return (hostOf(url) ?? '').replace(/^www\./, '');
}

/** Tier 1, the first `through` of it. */
async function siteArticles(userId: string, tsq: string, through: number): Promise<DiscoverArticle[]> {
  const { feeds, ownIds, subByKey } = await discoverableFeeds(userId);
  if (feeds.size === 0) return [];
  const feedIds = [...feeds.keys()];
  const own = [...ownIds];

  // The same shape as articleSearch's text query, over a wider set of feeds.
  // The attribution subquery prefers one of the reader's own feeds, so an
  // article they could already see is labelled the way their river labels it
  // and correctly reads as followed.
  const rows = await prisma.$queryRaw<ArticleRow[]>`
    SELECT a."articleKey" AS "id", a."title", a."link", a."pubDate", a."categories",
           a."snippet", a."imageUrl",
           (SELECT f."feedId" FROM "ArticleArchiveFeed" f
             WHERE f."articleKey" = a."articleKey"
               AND f."feedId" = ANY(${feedIds}::text[])
             ORDER BY (f."feedId" = ANY(${own}::text[])) DESC, f."feedId"
             LIMIT 1) AS "feedId"
    FROM "ArticleArchive" a
    WHERE EXISTS (SELECT 1 FROM "ArticleArchiveFeed" f
                   WHERE f."articleKey" = a."articleKey"
                     AND f."feedId" = ANY(${feedIds}::text[]))
      AND a."searchVector" @@ to_tsquery('english', ${tsq})
      -- A post that some outside feed also carries is a post, and belongs in
      -- the post tiers where its visibility and its author's tier apply.
      AND NOT EXISTS (SELECT 1 FROM "BlogPost" b WHERE b."articleKey" = a."articleKey")
    ORDER BY ts_rank(a."searchVector", to_tsquery('english', ${tsq})) DESC,
             a."pubDate" DESC NULLS LAST, a."articleKey"
    LIMIT ${through}`;

  return rows.map(r => {
    const feed = feeds.get(r.feedId);
    const sub = feed ? subByKey.get(canonicalFeedKey(feed.fetchUrl)) : undefined;
    return {
      kind: 'article' as const,
      tier: 'sites' as const,
      id: r.id,
      title: r.title,
      url: r.link,
      source: sub?.name || feed?.title || hostLabel(feed?.fetchUrl ?? r.link),
      feedUrl: feed?.fetchUrl ?? '',
      following: ownIds.has(r.feedId),
      categories: r.categories,
      pubDate: r.pubDate?.toISOString() ?? null,
      snippet: r.snippet,
      imageUrl: r.imageUrl,
    };
  });
}

/**
 * Who this reader follows, as user ids: accepted friends, and the authors
 * whose blog feed they subscribe to. Following someone's posts *is* following
 * their blog feed (see POST /blogs/:username/follow), so the subscription list
 * is the record of it.
 */
export async function followedAuthorIds(userId: string): Promise<Set<string>> {
  const [friends, subs] = await Promise.all([
    friendIdsOf(userId),
    prisma.feedSubscription.findMany({ where: { userId }, select: { url: true } }),
  ]);
  const usernames = new Set<string>();
  for (const s of subs) {
    const target = parseBlogFeedUrl(s.url);
    if (target?.kind === 'user') usernames.add(target.username);
  }
  const ids = new Set(friends);
  if (usernames.size > 0) {
    const authors = await prisma.user.findMany({
      where: { username: { in: [...usernames] } },
      select: { id: true },
    });
    for (const a of authors) ids.add(a.id);
  }
  return ids;
}

/** Tiers 2 and 3, the first `through` of each. */
async function posts(
  userId: string,
  tsq: string,
  through: number,
): Promise<{ following: DiscoverPost[]; everyone: DiscoverPost[] }> {
  const ranked = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id"
    FROM "BlogPost"
    WHERE "searchVector" @@ to_tsquery('english', ${tsq})
      AND "visibility" IN ('public', 'friends')
      AND "userId" <> ${userId}
    ORDER BY ts_rank("searchVector", to_tsquery('english', ${tsq})) DESC, "publishedAt" DESC, "id"
    LIMIT ${candidateWindow(through)}`;
  if (ranked.length === 0) return { following: [], everyone: [] };

  const order = new Map(ranked.map((r, i) => [r.id, i]));
  const [{ tiers, notWalled }, followed] = await Promise.all([
    viewerScope(userId),
    followedAuthorIds(userId),
  ]);

  const rows = await prisma.blogPost.findMany({
    where: {
      AND: [
        { id: { in: ranked.map(r => r.id) } },
        // The authoritative visibility rule, the same one /search applies.
        { OR: tiers },
        ...(Object.keys(notWalled).length ? [notWalled] : []),
        // Never a draft, and never the reader's own: see the header.
        { visibility: { in: ['public', 'friends'] } },
        { userId: { not: userId } },
        // A banned author's writing is not served anywhere else either.
        { user: { bannedAt: null } },
      ],
    },
    select: {
      id: true, title: true, slug: true, excerpt: true, tags: true, heroImage: true,
      visibility: true, publishedAt: true, userId: true, url: true,
      user: { select: PUBLIC_USER_SELECT },
    },
  });

  const following: DiscoverPost[] = [];
  const everyone: DiscoverPost[] = [];
  rows
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
    .forEach(p => {
      const tier = followed.has(p.userId) ? 'following' as const : 'everyone' as const;
      const hit: DiscoverPost = {
        kind: 'post',
        tier,
        id: p.id,
        title: p.title,
        href: p.user ? `/u/${encodeURIComponent(p.user.username)}/${p.slug}` : p.url,
        snippet: clamp(p.excerpt ?? '', SNIPPET_CHARS),
        tags: p.tags,
        visibility: p.visibility,
        author: p.user ? toPublicUser(p.user as PublicUser) : null,
        own: false,
        at: p.publishedAt.toISOString(),
        imageUrl: p.heroImage,
      };
      (tier === 'following' ? following : everyone).push(hit);
    });
  return { following: following.slice(0, through), everyone: everyone.slice(0, through) };
}

/**
 * One page of the tiered list, and whether there is another.
 *
 * Every tier is drawn to the end of the page being asked for and the three are
 * concatenated before slicing, because a page can straddle a tier boundary
 * (the last six articles and the first fourteen posts). That makes a deep page
 * cost more than a shallow one; the route caps the offset for that reason.
 */
export async function discover(
  userId: string,
  raw: string,
  { limit, offset = 0 }: { limit: number; offset?: number },
): Promise<{ results: DiscoverHit[]; more: boolean }> {
  const trimmed = raw.trim();
  if (trimmed.length < MIN_QUERY_LEN) return { results: [], more: false };
  const tsq = toTsQuery(trimmed);
  if (!tsq) return { results: [], more: false };

  // One past the page, so `more` is known without a count.
  const through = offset + limit + 1;
  const [articles, { following, everyone }] = await Promise.all([
    siteArticles(userId, tsq, through),
    posts(userId, tsq, through),
  ]);

  const all: DiscoverHit[] = [...articles, ...following, ...everyone];
  return {
    results: all.slice(offset, offset + limit),
    more: all.length > offset + limit,
  };
}
