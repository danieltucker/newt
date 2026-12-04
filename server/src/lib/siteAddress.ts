import prisma from './prisma';
import { canonicalFeedKey } from './feedUtils';
import { resolveFeedUrl, ResolvedFeed } from './feedDiscovery';
import { isSafeUrl } from './isSafeUrl';
import { SUGGESTED_FEEDS } from './suggestedFeeds';
import { MAX_FEED_URL } from './feedSubscriptions';

// Everything about turning "an address somebody gave us" into a site, in one
// place, because in v2 there's one rule and four ways in (the add dialog, OPML
// import, the first-run picker, re-pointing a site) that all have to apply it:
//
//   **A site must have a feed.**
//
// Before v2 the batch route and the URL edit only checked that the string
// parsed as http(s), so an OPML file could fill a sidebar with subscriptions
// that never produced an article. They weren't a security hole (polling goes
// through safeFetch), just broken rows. Now every path either resolves the
// address to a real feed or refuses it.

/**
 * An http(s) URL, trimmed, or null. Deliberately not a "fix it up" function:
 * bare hostnames go to resolveFeedUrl, which knows how to read them.
 */
export function normalizeFeedUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const url = raw.trim();
  if (!url || url.length > MAX_FEED_URL) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? url : null;
  } catch { return null; }
}

const SUGGESTED_KEYS = new Set(SUGGESTED_FEEDS.map(f => canonicalFeedKey(f.url)));

/**
 * Which of these feed URLs the server can vouch for without fetching them.
 *
 * Two sources: the suggested directory, which ships with the code, and feeds
 * this instance already polls successfully (a Feed row with a success on
 * record that isn't disabled). Fetching those again on every add would only
 * cost time, and a 50-feed first-run pick would spend most of a minute
 * re-confirming the directory.
 *
 * Vouching skips *discovery*, never the address check or the blocklist; the
 * callers still do both.
 */
export async function vouchedFeedKeys(urls: string[]): Promise<Set<string>> {
  const keys = [...new Set(urls.map(u => canonicalFeedKey(u)))];
  const vouched = new Set(keys.filter(k => SUGGESTED_KEYS.has(k)));
  const unknown = keys.filter(k => !vouched.has(k));
  if (unknown.length > 0) {
    const known = await prisma.feed.findMany({
      where: { canonicalKey: { in: unknown }, lastSuccessAt: { not: null }, disabledAt: null },
      select: { canonicalKey: true },
    });
    for (const f of known) vouched.add(f.canonicalKey);
  }
  return vouched;
}

/**
 * An address, as a feed: the URL as given when it's vouched for, otherwise
 * whatever discovery makes of it.
 */
export async function resolveSiteFeed(raw: string, vouched: Set<string>): Promise<ResolvedFeed> {
  const url = normalizeFeedUrl(raw);
  if (url && vouched.has(canonicalFeedKey(url))) {
    if (!(await isSafeUrl(url))) {
      return { ok: false, reason: 'private-address', error: "That address can't be reached" };
    }
    return { ok: true, url, title: '', itemCount: 0 };
  }
  return resolveFeedUrl(raw);
}

// ── How a site looks ─────────────────────────────────────────────────────────
// Server-side twins of client/src/utils/color.ts. The client derives a tile's
// tint from its domain; the bookmark migration needs the same answer to tell a
// colour somebody picked (carried over to the site) from the derived default
// (left null, so it keeps following the domain).

export const PALETTE = [
  '#5E6AD2', '#FF4500', '#EA4C89', '#1DB954', '#F48024', '#A259FF',
  '#E0479E', '#00A8E8', '#FF6600', '#24A0ED', '#7C5CFC', '#0FB57B',
];

/** Same hash, same palette, same answer as the client's deriveColor. */
export function deriveColor(host: string): string {
  let h = 0;
  for (const c of host) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

/**
 * The host a site is shown as: lowercase, no scheme, no `www.`, no path, port
 * kept. Accepts a bare host, a host with a path (`github.com/someone`), or a
 * full URL. Null when there's nothing host-shaped in it.
 */
export function siteHostOf(input: string): string | null {
  const s = input.trim().toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split(/[/?#]/)[0];
  if (!s || /[^a-z0-9.:_[\]-]/.test(s)) return null;
  return s;
}

/**
 * Where a site lives, in the form bookmarks always used for `domain`: host
 * (lowercase, no `www.`) plus any path, no query or fragment, no trailing
 * slash, and no scheme unless it's plain http, which can't be inferred. So
 * `github.com/someone`, `theatlantic.com`, `http://192.168.1.5:8080`.
 *
 * The path is the point. Clicking a site opens it, and a GitHub profile or a
 * Substack under a path is that page, not the host's front door. Favicon and
 * tint come from the host part alone (siteHostOf).
 */
export function siteAddressOf(input: string): string | null {
  const trimmed = input.trim().slice(0, 500);
  const insecure = /^http:\/\//i.test(trimmed);
  const stripped = trimmed.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  const q = stripped.search(/[?#]/);
  const noQuery = q === -1 ? stripped : stripped.slice(0, q);
  const slash = noQuery.indexOf('/');
  const host = (slash === -1 ? noQuery : noQuery.slice(0, slash)).toLowerCase();
  if (!host || /[^a-z0-9.:_[\]-]/.test(host)) return null;
  const path = (slash === -1 ? '' : noQuery.slice(slash)).replace(/\/+$/, '');
  return (insecure ? 'http://' : '') + host + path;
}

/** Where a bookmark's `domain` points: scheme-less means https. */
export function bookmarkHref(domain: string): string {
  return /^https?:\/\//i.test(domain) ? domain : `https://${domain}`;
}

/**
 * `items.map(fn)`, with at most `limit` calls in flight, results in input
 * order. For resolving a batch of addresses without opening fifty outbound
 * fetches at once.
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
