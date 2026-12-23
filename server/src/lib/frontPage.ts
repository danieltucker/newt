import prisma from './prisma';
import logger from './logger';
import { SUGGESTED_FEEDS, SuggestedFeed } from './suggestedFeeds';
import { canonicalFeedKey } from './feedUtils';
import { ensureFeeds, refreshStaleFeeds } from './feedRefresh';
import { loadBlockRules, matchRule, hostOf } from './feedBlocklist';

// The signed-out front page: a public river of articles from the suggested
// directory, so a visitor sees what Newt *is* (a feed of good writing) before
// being asked to sign up.
//
// ── Why only the directory ──
// This is the one place the instance shows feed content to people with no
// account, so what it may show is decided by people, twice: every directory
// entry was fetched and reviewed before it went into lib/suggestedFeeds.ts, and
// an admin then picks which of those lead the front page (FrontPageFeed). A feed
// somebody subscribed to is never a candidate, however popular, because feed
// rows are shared and a subscription says nothing about whether the feed is fit
// to put in front of strangers.
//
// ── Why the whole directory when nothing is flagged ──
// A fresh self-hosted instance has no flags, and an empty front page is the
// worst first impression there is. Flags that no longer match a directory entry
// (it was removed in a later release) count as no flag.

/**
 * How many stories one feed may put on any one day of the front page.
 *
 * Per day rather than in total. The cap exists so a wire service posting forty
 * times a day can't be the whole of the first three screens, and a cap on the
 * day does that job just as well. In total, it also meant the page ran dry
 * after four stories a site - about fifty cards for a two-topic edition - and
 * the page's promise is the reader's own endless scroll.
 */
export const PER_FEED_DAILY_CAP = 4;
export const PAGE_MAX = 30;
export const OFFSET_MAX = 600;
/** The window behind "212 new today". A rolling day, so it needs no timezone. */
const TODAY_MS = 24 * 60 * 60 * 1000;
/**
 * How long one page of the front page is reused for. Anonymous traffic is the
 * one kind with no account to meter, so the work behind a page (a query across
 * every front-page feed, and possibly a refresh) happens at most once a minute
 * per page, however many visitors arrive. The response's Cache-Control matches.
 */
export const CACHE_MS = 60_000;
/**
 * How long a page waits for feeds that have never been fetched. Only a brand
 * new instance hits this, on its first visitor. Long enough for a handful of
 * fast feeds to land, short enough that a slow origin can't hold the page.
 */
const WARMUP_MS = 6000;

export interface FrontPageArticle {
  id: string;
  /** The directory's address for the feed, so the client can match it to a site. */
  feedUrl: string;
  title: string;
  link: string;
  source: string;
  pubDate: Date | null;
  fetchedAt: Date;
  readTime: number | null;
  snippet: string | null;
  imageUrl: string | null;
  categories: string[];
}

export interface FrontPageSite {
  name: string;
  url: string;
  site: string;
  blurb: string;
  category: string;
  access?: SuggestedFeed['access'];
}

/** What this edition is made of. First page only: later pages don't redraw it. */
export interface FrontPageEdition {
  /** Directory categories this instance can fill a front page from. */
  available: string[];
  /** The topics applied. Empty means everything. */
  topics: string[];
  /** Stories dated in the last day, and how many sites they came from. */
  today: number;
  todaySites: number;
  /**
   * Every feed this edition draws on, by directory address. Handed to the site
   * picker after signup, so "your picks come with you" means these sites.
   */
  feeds: string[];
}

export interface FrontPage {
  edition: FrontPageEdition | null;
  articles: FrontPageArticle[];
  /** The sites with an article on this page, in first-appearance order. */
  sites: FrontPageSite[];
  hasMore: boolean;
}

/**
 * The directory entries the front page draws from, and whether an admin chose
 * them (`curated`) or it fell back to everything. Blocked hosts are dropped
 * either way: a block is the admin saying "never fetch this", and the front
 * page fetching it for strangers would be the loudest way to ignore that.
 */
export async function frontPageFeeds(): Promise<{ feeds: SuggestedFeed[]; curated: boolean }> {
  const [flags, rules] = await Promise.all([
    prisma.frontPageFeed.findMany({ select: { feedKey: true } }),
    loadBlockRules(),
  ]);
  const allowed = SUGGESTED_FEEDS.filter(f => {
    const host = hostOf(f.url);
    return !host || !matchRule(rules, host);
  });
  const flagged = new Set(flags.map(f => f.feedKey));
  const chosen = allowed.filter(f => flagged.has(canonicalFeedKey(f.url)));
  return chosen.length > 0
    ? { feeds: chosen, curated: true }
    : { feeds: allowed, curated: false };
}

interface StoryRow {
  id: string;
  feedId: string;
  title: string;
  link: string;
  pubDate: Date | null;
  fetchedAt: Date;
  readTime: number | null;
  snippet: string | null;
  imageUrl: string | null;
  categories: string[];
}

const cache = new Map<string, { at: number; page: Promise<FrontPage> }>();

/** Forget every cached page. Called when an admin changes the flags. */
export function clearFrontPageCache(): void {
  cache.clear();
}

// The key is (offset, limit), and a caller picks both, so up to ~9,000 pages
// could be cached at once, and an expired one was only ever replaced, never
// dropped. Before each insert, expired pages go, and past CACHE_PAGES the
// oldest go too (a Map iterates in insertion order). The page's own "load
// more" only ever asks for a few keys, so this never touches real traffic.
const CACHE_PAGES = 100;

function sweep(): void {
  const now = Date.now();
  for (const [k, v] of cache) if (now - v.at >= CACHE_MS) cache.delete(k);
  for (const k of cache.keys()) {
    if (cache.size < CACHE_PAGES) break;
    cache.delete(k);
  }
}

/** How many pages are cached. For tests. */
export function frontPageCacheSize(): number {
  return cache.size;
}

const CATEGORIES = new Set(SUGGESTED_FEEDS.map(f => f.category));

/**
 * Topics out of a query string: known directory categories, once each, sorted.
 * Sorted because the list is part of the cache key, and "Tech,AI" and "AI,Tech"
 * are the same page. Unknown names are dropped rather than refused, so a link
 * from before a category was renamed still opens a front page.
 */
export function parseTopics(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  return [...new Set(raw.split(',').map(t => t.trim()))].filter(t => CATEGORIES.has(t)).sort();
}

export function publicFeedPage(offset: number, limit: number, topics: string[] = []): Promise<FrontPage> {
  const key = `${offset}:${limit}:${topics.join(',')}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.page;
  // The promise is cached, not the result, so a burst of visitors arriving
  // together while the first is still being answered share that one query
  // rather than each starting their own.
  const page = buildPage(offset, limit, topics);
  sweep();
  cache.set(key, { at: Date.now(), page });
  // A failure must not be reused for a minute.
  page.catch(() => { if (cache.get(key)?.page === page) cache.delete(key); });
  return page;
}

async function buildPage(offset: number, limit: number, wanted: string[]): Promise<FrontPage> {
  const { feeds: all } = await frontPageFeeds();
  const available = [...new Set(all.map(e => e.category))];
  // Topics this instance's front page has no site for are dropped, and with
  // none left it is the whole page: an admin's picks may not include Tech, and
  // "nothing here" is the wrong answer to a default the visitor didn't choose.
  const topics = wanted.filter(t => available.includes(t));
  const entries = topics.length > 0 ? all.filter(e => topics.includes(e.category)) : all;
  const edition = (today = 0, todaySites = 0): FrontPageEdition | null => offset > 0 ? null : {
    available, topics, today, todaySites, feeds: entries.map(e => e.url),
  };
  if (entries.length === 0) return { edition: edition(), articles: [], sites: [], hasMore: false };

  // ensureFeeds creates the Feed rows a fresh instance doesn't have yet, and
  // stamps demand, which is what keeps the scheduler polling these feeds while
  // people are visiting and lets them go quiet when nobody is.
  const feeds = await ensureFeeds(entries.map(e => e.url));
  const refresh = refreshStaleFeeds(feeds).catch(err => {
    logger.warn({ err }, 'Front page refresh failed');
  });
  if (feeds.length > 0 && feeds.every(f => !f.lastCheckedAt)) {
    await Promise.race([refresh, new Promise(r => setTimeout(r, WARMUP_MS))]);
  }

  const entryByKey = new Map(entries.map(e => [canonicalFeedKey(e.url), e]));
  const entryByFeedId = new Map<string, SuggestedFeed>();
  for (const f of feeds) {
    const entry = entryByKey.get(f.canonicalKey);
    if (entry) entryByFeedId.set(f.id, entry);
  }
  const feedIds = [...entryByFeedId.keys()];
  if (feedIds.length === 0) return { edition: edition(), articles: [], sites: [], hasMore: false };

  // One card per story, as the signed-in river does (DISTINCT ON linkKey), and
  // at most PER_FEED_DAILY_CAP stories per feed per day. Without the cap the
  // page is whoever publishes most often: a car-news wire posting forty times a
  // day would be the whole of the first three screens, and the point of the
  // page is to show the range of what can be followed.
  //
  // NULLS LAST, where the signed-in river doesn't say: an undated item sorts
  // first under a plain DESC, and the top of a front page is the wrong place
  // for the one article nobody can date. One extra row is read to answer
  // hasMore without a count.
  const rows = await prisma.$queryRaw<StoryRow[]>`
    SELECT r."id", r."feedId", r."title", r."link", r."pubDate", r."fetchedAt",
           r."readTime", r."snippet", r."imageUrl", r."categories"
    FROM (
      SELECT s.*, ROW_NUMBER() OVER (
               PARTITION BY s."feedId", s."pubDate"::date
               ORDER BY s."pubDate" DESC NULLS LAST, s."firstSeenAt" DESC, s."id" ASC
             ) AS n
      FROM (
        SELECT DISTINCT ON (i."linkKey")
               i."id", i."feedId", i."title", i."link", i."pubDate", i."fetchedAt",
               i."firstSeenAt", i."readTime", i."snippet", i."imageUrl", i."categories"
        FROM "FeedItem" i
        WHERE i."feedId" = ANY(${feedIds}::text[])
        ORDER BY i."linkKey", i."pubDate" DESC, i."firstSeenAt" DESC, i."id" ASC
      ) s
    ) r
    WHERE r.n <= ${PER_FEED_DAILY_CAP}
    ORDER BY r."pubDate" DESC NULLS LAST, r."firstSeenAt" DESC, r."id" ASC
    OFFSET ${offset} LIMIT ${limit + 1}
  `;

  // Counted without the cap: it is how much these sites published, not how
  // much of it this page chose to show.
  let counts = { stories: 0, sites: 0 };
  if (offset === 0) {
    const now = new Date();
    const [row] = await prisma.$queryRaw<{ stories: number; sites: number }[]>`
      SELECT COUNT(DISTINCT i."linkKey")::int AS stories, COUNT(DISTINCT i."feedId")::int AS sites
      FROM "FeedItem" i
      WHERE i."feedId" = ANY(${feedIds}::text[])
        AND i."pubDate" > ${new Date(now.getTime() - TODAY_MS)} AND i."pubDate" <= ${now}
    `;
    if (row) counts = row;
  }

  const page = rows.slice(0, limit);
  const sites: FrontPageSite[] = [];
  const seen = new Set<string>();
  const articles = page.map(r => {
    const entry = entryByFeedId.get(r.feedId)!;
    if (!seen.has(entry.url)) {
      seen.add(entry.url);
      sites.push({
        name: entry.name, url: entry.url, site: entry.site, blurb: entry.blurb,
        category: entry.category, ...(entry.access ? { access: entry.access } : {}),
      });
    }
    return {
      id: r.id,
      feedUrl: entry.url,
      title: r.title,
      link: r.link,
      source: entry.name,
      pubDate: r.pubDate,
      fetchedAt: r.fetchedAt,
      readTime: r.readTime,
      snippet: r.snippet,
      imageUrl: r.imageUrl,
      categories: r.categories,
    };
  });

  return { edition: edition(counts.stories, counts.sites), articles, sites, hasMore: rows.length > limit };
}
