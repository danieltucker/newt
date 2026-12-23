import crypto from 'crypto';
import prisma from './prisma';
import logger from './logger';

// First-party analytics: what an operator needs to know about their instance
// (is anyone visiting, does the front page turn visitors into accounts, which
// sites do readers get sent to) and nothing that would let anyone follow a
// person around.
//
// ── The rules, and where each is enforced ──
//   - No cookie, no fingerprint that lasts. A visitor is sha256(daily salt + IP
//     + user agent). The salt is random, one per UTC day (AnalyticsSalt), and
//     is deleted once the day is over, so yesterday's hashes can't be
//     recomputed from anybody's IP, and today's visitor is a stranger tomorrow.
//     Hence no consent banner: nothing is stored on the visitor's device.
//   - No raw addresses. A page is a route template from PATH_TEMPLATES, and an
//     event naming anything else is refused (validateEvent). A referrer is
//     reduced to its host. A search records the result tab and a count, never
//     the words.
//   - Do Not Track and Global Privacy Control are honored on the server (here)
//     as well as in the client, so a browser that sends either is never
//     recorded, whatever the page did.
//   - Bots are dropped by user agent before anything is written.
//   - ANALYTICS=false switches ingestion off for a self-hoster who wants none
//     of it. The admin panel says it is off.
//   - Raw events are kept 90 days. The daily rollup (AnalyticsDaily) has no
//     visitor hashes and no accounts in it, and is kept.
//   - Admin-only. There is no per-user view, and the report is aggregates.

export const RAW_RETENTION_DAYS = 90;
/** Events per request. A page batches a second or so of events into one. */
export const MAX_BATCH = 20;

export const EVENT_TYPES = [
  'page_view',
  'article_click',     // followed an article out to its site
  'cards_shown',       // a page of cards was drawn; `count` is how many (the CTR denominator)
  'site_follow',
  'site_unfollow',
  'site_favorite',
  'search',            // `tab` and `count`, never the query
  'about_open',        // retired with the "What is Newt?" box; kept so stored rows still read
  'signup_prompt',     // a "Create a Newt" dialog was opened from the front page
  'signup_start',      // the signup form was shown
  'signup_complete',
  'onboarding_complete', // the site picker after signup was finished; `count` = sites picked
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const SURFACES = [
  'feed', 'front', 'explore', 'favorites', 'search', 'site', 'sidebar',
  'onboarding', 'manager', 'opml', 'auto', 'header',
] as const;
// The four views Today and the front page draw, after the three that search and
// site pages still offer. A name missing here is stored as null, not refused.
export const LAYOUTS = ['list', 'cards', 'magazine', 'mosaic', 'reader', 'headlines', 'paper'] as const;
export const SEARCH_TABS = ['all', 'articles', 'posts', 'explores', 'saved', 'sites', 'notes'] as const;

// Every page a page_view may name. Templates for anything that carries an id,
// a name or a domain; the literal path for the fixed marketing pages, whose
// names are part of the product rather than of anybody's data.
//
// Mirrored in client/src/utils/analytics.ts, which turns a real path into one
// of these. analytics.test.ts reads that file and fails if the two drift.
export const PATH_TEMPLATES = [
  '/', '/about', '/self-hosting', '/signin', '/signup',
  '/features/sites', '/features/feeds', '/features/explore', '/features/reading',
  '/features/notes', '/features/blog', '/features/together', '/features/ask',
  '/explore', '/ask', '/ask/:id', '/search', '/settings', '/admin',
  '/blog', '/blog/new', '/blog/:id',
  '/u/:user', '/u/:user/:post', '/s/:domain', '/s/:domain/:article', '/a/:article',
  '/e/:id', '/t/:tag', '/recent', '/other',
] as const;

const TYPE_SET = new Set<string>(EVENT_TYPES);
const SURFACE_SET = new Set<string>(SURFACES);
const LAYOUT_SET = new Set<string>(LAYOUTS);
const TAB_SET = new Set<string>(SEARCH_TABS);
const PATH_SET = new Set<string>(PATH_TEMPLATES);

// A hostname, lowercase, at most 253 characters, labels of letters, digits and
// hyphens. Anything else is not a site somebody was sent to.
const HOST = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
// A FeedItem id is a cuid. Shape-checked rather than looked up: a wrong id is
// harmless, and a lookup per event is a query an anonymous caller could make
// us run at will.
const ITEM_ID = /^[a-z0-9]{8,40}$/;
const MAX_COUNT = 100_000;

export interface CleanEvent {
  type: EventType;
  path: string;
  referrerHost: string | null;
  surface: string | null;
  layout: string | null;
  domain: string | null;
  feedItemId: string | null;
  tab: string | null;
  count: number | null;
}

function hostOrNull(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw) return null;
  const h = raw.trim().toLowerCase().replace(/^www\./, '');
  return HOST.test(h) ? h : null;
}

/** The host of a referrer URL, unless it is this site itself. */
export function referrerHostOf(raw: unknown, ownHost: string | null): string | null {
  if (typeof raw !== 'string' || !raw || raw.length > 2048) return null;
  let host: string;
  try { host = new URL(raw).hostname; } catch { return null; }
  const h = hostOrNull(host);
  if (!h) return null;
  if (ownHost && h === ownHost.toLowerCase().replace(/^www\./, '')) return null;
  return h;
}

/**
 * One event from the client, made safe to store, or null to drop it. Strict
 * rather than forgiving: anything not on the lists is discarded instead of
 * stored "as received", because what is stored is the whole privacy promise.
 */
export function validateEvent(raw: unknown, ownHost: string | null): CleanEvent | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const e = raw as Record<string, unknown>;
  if (typeof e.type !== 'string' || !TYPE_SET.has(e.type)) return null;
  if (typeof e.path !== 'string' || !PATH_SET.has(e.path)) return null;
  const type = e.type as EventType;
  const count = typeof e.count === 'number' && Number.isInteger(e.count) && e.count >= 0 && e.count <= MAX_COUNT
    ? e.count : null;
  return {
    type,
    path: e.path,
    // Only page views carry where they came from; on anything else it would
    // just be the same page's referrer again.
    referrerHost: type === 'page_view' ? referrerHostOf(e.referrer, ownHost) : null,
    surface: typeof e.surface === 'string' && SURFACE_SET.has(e.surface) ? e.surface : null,
    layout: typeof e.layout === 'string' && LAYOUT_SET.has(e.layout) ? e.layout : null,
    domain: hostOrNull(e.domain),
    feedItemId: typeof e.feedItemId === 'string' && ITEM_ID.test(e.feedItemId) ? e.feedItemId : null,
    tab: type === 'search' && typeof e.tab === 'string' && TAB_SET.has(e.tab) ? e.tab : null,
    count,
  };
}

// Crawlers, link unfurlers, monitors, headless browsers and plain HTTP
// clients. A person's browser says none of these. Generous on purpose: a
// missed human costs one page view, a counted bot inflates every number.
const BOT_UA = /bot|crawl|spider|slurp|scrape|fetch|monitor|uptime|preview|headless|lighthouse|pagespeed|phantom|puppeteer|playwright|selenium|curl|wget|python|httpclient|okhttp|axios|go-http|java\/|libwww|facebookexternalhit|embedly|whatsapp|telegram|discord|slack/i;

export function isBot(ua: string): boolean {
  return !ua || BOT_UA.test(ua);
}

/** DNT: 1 or Sec-GPC: 1. Either one means nothing is recorded. */
export function optedOut(header: (name: string) => string | undefined): boolean {
  return header('dnt') === '1' || header('sec-gpc') === '1';
}

export function analyticsEnabled(): boolean {
  return process.env.ANALYTICS !== 'false';
}

/** The UTC calendar day of a moment, as YYYY-MM-DD. */
export function dayOf(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** The first instant of a YYYY-MM-DD day, UTC. */
function startOf(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

function addDays(day: string, n: number): string {
  return dayOf(new Date(startOf(day).getTime() + n * 86_400_000));
}

const saltCache = new Map<string, string>();

/**
 * Today's salt. Created on first use, and shared through the table so a
 * restart, or a second server process, hashes the same visitor the same way.
 * createMany with skipDuplicates and a re-read is the race-free form: two
 * processes inventing a salt at once both end up with whichever was written.
 */
export async function saltFor(day: string): Promise<string> {
  const cached = saltCache.get(day);
  if (cached) return cached;
  await prisma.analyticsSalt.createMany({
    data: [{ day, salt: crypto.randomBytes(32).toString('hex') }],
    skipDuplicates: true,
  });
  const row = await prisma.analyticsSalt.findUnique({ where: { day } });
  if (!row) throw new Error('analytics salt missing after create');
  saltCache.clear(); // only today's is ever wanted again
  saltCache.set(day, row.salt);
  return row.salt;
}

export function visitorHash(salt: string, ip: string, ua: string): string {
  return crypto.createHash('sha256').update(`${salt}\n${ip}\n${ua}`).digest('hex').slice(0, 32);
}

// ── How much one network may add ──
//
// The per-minute limit on the route stops a burst, not a slow fill: at twenty
// events a request and 120 requests a minute, one address could add over three
// million rows a day, each kept for 90 days. So each network also gets a daily
// allowance, sized well past any real reader (a busy day of reading is a few
// hundred events) and well short of a table that matters.
//
// Keyed the way the rate limiter keys anonymous callers (ipKeyGenerator): an
// IPv4 address, or an IPv6 /56, because one IPv6 customer holds billions of
// addresses and an allowance per address would be no allowance at all. Kept in
// memory and forgotten at the end of the UTC day. A restart hands every
// network a fresh allowance, which is fine: the point is to bound the table,
// not to be exact.
export const DAILY_EVENTS_PER_NETWORK = 2000;
// One entry per network seen today. Past this many, a network not already
// counted gets nothing recorded today: the alternative is memory that grows
// with however many addresses a caller can bring.
const MAX_NETWORKS = 200_000;
let budgetDay = '';
const spentToday = new Map<string, number>();

/** How many of `wanted` events this network may still add today, and spends them. */
export function spendEventBudget(network: string, wanted: number, now = new Date()): number {
  const day = dayOf(now);
  if (day !== budgetDay) { spentToday.clear(); budgetDay = day; }
  const used = spentToday.get(network);
  if (used === undefined && spentToday.size >= MAX_NETWORKS) return 0;
  const granted = Math.max(0, Math.min(wanted, DAILY_EVENTS_PER_NETWORK - (used ?? 0)));
  if (granted > 0) spentToday.set(network, (used ?? 0) + granted);
  return granted;
}

/** Forgets every allowance. For tests. */
export function resetEventBudgets(): void {
  spentToday.clear();
  budgetDay = '';
}

export async function recordEvents(
  events: CleanEvent[],
  ctx: { ip: string; ua: string; userId: string | null; now?: Date },
): Promise<void> {
  if (events.length === 0) return;
  const now = ctx.now ?? new Date();
  const salt = await saltFor(dayOf(now));
  const visitor = visitorHash(salt, ctx.ip, ctx.ua);
  await prisma.analyticsEvent.createMany({
    data: events.map(e => ({ ...e, userId: ctx.userId, visitor, createdAt: now })),
  });
}

// ── Rollup ──────────────────────────────────────────────────────────────────

export interface RollupRow {
  metric: string;
  key: string;
  events: number;
  visitors: number;
}

/**
 * One day's aggregates, straight from the raw events. Used to write the rollup
 * for a finished day, and to answer "today so far" live, so the two can never
 * count differently. See AnalyticsDaily in schema.prisma for the metrics.
 */
export async function aggregateDay(day: string): Promise<RollupRow[]> {
  const start = startOf(day);
  const end = startOf(addDays(day, 1));
  const rows = await prisma.$queryRaw<{ metric: string; key: string; events: bigint | number; visitors: bigint | number }[]>`
    WITH e AS (
      SELECT * FROM "AnalyticsEvent" WHERE "createdAt" >= ${start} AND "createdAt" < ${end}
    )
    SELECT 'type' AS metric, "type" AS key, COUNT(*) AS events, COUNT(DISTINCT "visitor") AS visitors
      FROM e GROUP BY "type"
    UNION ALL
    SELECT 'view', 'all', COUNT(*), COUNT(DISTINCT "visitor")
      FROM e WHERE "type" = 'page_view' HAVING COUNT(*) > 0
    UNION ALL
    SELECT 'view', CASE WHEN "userId" IS NULL THEN 'out' ELSE 'in' END, COUNT(*), COUNT(DISTINCT "visitor")
      FROM e WHERE "type" = 'page_view' GROUP BY 2
    UNION ALL
    SELECT 'path', "path", COUNT(*), COUNT(DISTINCT "visitor")
      FROM e WHERE "type" = 'page_view' GROUP BY "path"
    UNION ALL
    SELECT 'ref', "referrerHost", COUNT(*), COUNT(DISTINCT "visitor")
      FROM e WHERE "type" = 'page_view' AND "referrerHost" IS NOT NULL GROUP BY "referrerHost"
    UNION ALL
    SELECT 'click', COALESCE("surface", '') || '|' || COALESCE("layout", ''), COUNT(*), COUNT(DISTINCT "visitor")
      FROM e WHERE "type" = 'article_click' GROUP BY 2
    UNION ALL
    SELECT 'shown', COALESCE("surface", '') || '|' || COALESCE("layout", ''), COALESCE(SUM("count"), 0), COUNT(DISTINCT "visitor")
      FROM e WHERE "type" = 'cards_shown' GROUP BY 2
    UNION ALL
    SELECT 'out', "domain", COUNT(*), COUNT(DISTINCT "visitor")
      FROM e WHERE "type" = 'article_click' AND "domain" IS NOT NULL GROUP BY "domain"
    UNION ALL
    SELECT 'follow', COALESCE("surface", ''), COUNT(*), COUNT(DISTINCT "visitor")
      FROM e WHERE "type" = 'site_follow' GROUP BY 2
    UNION ALL
    SELECT 'user', 'all', COUNT(*), COUNT(DISTINCT "userId")
      FROM e WHERE "userId" IS NOT NULL
  `;
  return rows.map(r => ({ metric: r.metric, key: r.key, events: Number(r.events), visitors: Number(r.visitors) }));
}

/** Write (or rewrite) the rollup for one finished day. Idempotent. */
export async function rollupDay(day: string): Promise<number> {
  const rows = await aggregateDay(day);
  await prisma.$transaction([
    prisma.analyticsDaily.deleteMany({ where: { day } }),
    prisma.analyticsDaily.createMany({ data: rows.map(r => ({ day, ...r })) }),
  ]);
  return rows.length;
}

/**
 * The nightly pass. Rolls up every finished day that has raw events and no
 * complete rollup yet (so a server that was down for a week catches up),
 * always re-rolls yesterday, then applies the retention rules: raw events
 * past RAW_RETENTION_DAYS go, and every salt older than today goes.
 *
 * "Complete" means the rollup holds every metric the report reads, not merely
 * that a rollup exists: a day rolled up before a metric was added would
 * otherwise read as zero activity for it forever, and after
 * RAW_RETENTION_DAYS there is nothing left to recompute it from. The raw
 * events are what every metric is computed from, so a day only counts as
 * done while its rollup could still have been written from them.
 *
 * Run from the feed scheduler once per UTC day (see feedScheduler.ts).
 */
export async function runNightly(now: Date = new Date()): Promise<void> {
  const today = dayOf(now);
  const yesterday = addDays(today, -1);
  const since = startOf(addDays(today, -RAW_RETENTION_DAYS));

  const pending = await prisma.$queryRaw<{ day: string }[]>`
    SELECT DISTINCT to_char("createdAt", 'YYYY-MM-DD') AS day
    FROM "AnalyticsEvent"
    WHERE "createdAt" >= ${since} AND "createdAt" < ${startOf(today)}
  `;
  const rolled = await prisma.analyticsDaily.findMany({
    where: { day: { in: pending.map(p => p.day) } },
    select: { day: true, metric: true },
  });
  // A day is done when its rollup includes the DAU metric, which every
  // aggregateDay run writes; a rollup missing it predates the metric.
  const done = new Set(rolled.filter(r => r.metric === 'user').map(r => r.day));
  const days = new Set(pending.map(p => p.day).filter(d => !done.has(d)));
  days.add(yesterday);
  for (const day of [...days].sort()) await rollupDay(day);

  const pruned = await prisma.analyticsEvent.deleteMany({ where: { createdAt: { lt: since } } });
  await prisma.analyticsSalt.deleteMany({ where: { day: { lt: today } } });
  logger.info({ rolledUp: days.size, pruned: pruned.count }, 'Analytics nightly pass');
}

// ── Report ──────────────────────────────────────────────────────────────────

export const REPORT_RANGES = [7, 30, 90, 365] as const;
const TOP_N = 10;

export interface SeriesPoint {
  date: string;
  views: number;
  visitors: number;
  /** Distinct signed-in accounts that fired at least one event this day. */
  activeUsers: number;
  signedIn: number;
  signedOut: number;
  clicks: number;
  follows: number;
  unfollows: number;
  favorites: number;
}

export interface Ranked { key: string; events: number; visitors: number }

export interface AnalyticsReport {
  enabled: boolean;
  days: number;
  from: string;
  to: string;
  rawRetentionDays: number;
  series: SeriesPoint[];
  topPages: Ranked[];
  referrers: Ranked[];
  outbound: Ranked[];
  ctr: { surface: string; layout: string; clicks: number; shown: number }[];
  followSources: Ranked[];
  funnel: { step: string; visitors: number }[];
  totals: { views: number; visitorDays: number; clicks: number; follows: number };
}

const FUNNEL = ['signup_prompt', 'signup_start', 'signup_complete', 'onboarding_complete'] as const;

function rank(rows: (RollupRow & { day: string })[], metric: string): Ranked[] {
  const by = new Map<string, Ranked>();
  for (const r of rows) {
    if (r.metric !== metric) continue;
    const cur = by.get(r.key) ?? { key: r.key, events: 0, visitors: 0 };
    cur.events += r.events;
    cur.visitors += r.visitors;
    by.set(r.key, cur);
  }
  return [...by.values()].sort((a, b) => b.events - a.events || a.key.localeCompare(b.key));
}

/**
 * The last `days` days, today included. Finished days come from the rollup,
 * today from the raw events, through the same aggregation.
 */
export async function analyticsReport(days: number, now: Date = new Date()): Promise<AnalyticsReport> {
  const today = dayOf(now);
  const from = addDays(today, -(days - 1));
  const [stored, live] = await Promise.all([
    prisma.analyticsDaily.findMany({ where: { day: { gte: from, lt: today } } }),
    aggregateDay(today),
  ]);
  const rows = [...stored, ...live.map(r => ({ day: today, ...r }))];

  const byDay = new Map<string, SeriesPoint>();
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    byDay.set(date, { date, views: 0, visitors: 0, activeUsers: 0, signedIn: 0, signedOut: 0, clicks: 0, follows: 0, unfollows: 0, favorites: 0 });
  }
  for (const r of rows) {
    const p = byDay.get(r.day);
    if (!p) continue;
    if (r.metric === 'view' && r.key === 'all') { p.views = r.events; p.visitors = r.visitors; }
    else if (r.metric === 'user') p.activeUsers = r.visitors;
    else if (r.metric === 'view' && r.key === 'in') p.signedIn = r.events;
    else if (r.metric === 'view' && r.key === 'out') p.signedOut = r.events;
    else if (r.metric === 'type' && r.key === 'article_click') p.clicks = r.events;
    else if (r.metric === 'type' && r.key === 'site_follow') p.follows = r.events;
    else if (r.metric === 'type' && r.key === 'site_unfollow') p.unfollows = r.events;
    else if (r.metric === 'type' && r.key === 'site_favorite') p.favorites = r.events;
  }
  const series = [...byDay.values()];

  const clicks = rank(rows, 'click');
  const shown = new Map(rank(rows, 'shown').map(r => [r.key, r.events]));
  const ctrKeys = new Set([...clicks.map(c => c.key), ...shown.keys()]);
  const clickBy = new Map(clicks.map(c => [c.key, c.events]));
  const ctr = [...ctrKeys].map(k => {
    const [surface, layout] = k.split('|');
    return { surface, layout, clicks: clickBy.get(k) ?? 0, shown: shown.get(k) ?? 0 };
  }).sort((a, b) => b.shown - a.shown || b.clicks - a.clicks);

  const types = new Map(rank(rows, 'type').map(r => [r.key, r]));

  return {
    enabled: analyticsEnabled(),
    days,
    from,
    to: today,
    rawRetentionDays: RAW_RETENTION_DAYS,
    series,
    topPages: rank(rows, 'path').slice(0, TOP_N),
    referrers: rank(rows, 'ref').slice(0, TOP_N),
    outbound: rank(rows, 'out').slice(0, TOP_N),
    ctr,
    followSources: rank(rows, 'follow'),
    // Visitors per step, summed over the days. A visitor is only recognisable
    // within a day, so this is "visitor-days" at each step, which is the
    // honest unit for a funnel that mostly happens in one sitting.
    funnel: FUNNEL.map(step => ({ step, visitors: types.get(step)?.visitors ?? 0 })),
    totals: {
      views: series.reduce((n, p) => n + p.views, 0),
      visitorDays: series.reduce((n, p) => n + p.visitors, 0),
      clicks: series.reduce((n, p) => n + p.clicks, 0),
      follows: series.reduce((n, p) => n + p.follows, 0),
    },
  };
}
