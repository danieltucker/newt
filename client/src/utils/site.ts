import { FeedSubscription } from '../types';
import { bookmarkHref, deriveColor, deriveName, faviconUrl } from './color';

// How a site looks and where it goes. v2 replaced bookmarks with sites (feed
// subscriptions), and a site is drawn exactly the way a bookmark tile was: the
// favicon of its host, a tint derived from that host unless one was chosen,
// and a click that opens the site itself. Everything here reads off
// `siteDomain`, which keeps the form bookmarks stored (host plus any path, no
// scheme unless http), so the helpers in ./color work on it unchanged.

type Site = Pick<FeedSubscription, 'url' | 'name' | 'title' | 'color' | 'siteDomain'>;

/** The feed URL's host, for a site that has no siteDomain of its own. */
function feedHost(url: string): string {
  try { return new URL(url).host.replace(/^www\./, '').toLowerCase(); } catch { return url; }
}

/** Host plus path, as stored. Falls back to the feed's host. */
export function siteAddress(site: Pick<Site, 'url' | 'siteDomain'>): string {
  return site.siteDomain || feedHost(site.url);
}

/** Just the host: what the favicon, the tint and /s/<domain> are keyed on. */
export function siteHost(site: Pick<Site, 'url' | 'siteDomain'>): string {
  return siteAddress(site).replace(/^https?:\/\//i, '').split(/[/?#]/)[0];
}

/** Where clicking the site goes: the site itself, not its feed. */
export function siteHref(site: Pick<Site, 'url' | 'siteDomain'>): string {
  return bookmarkHref(siteAddress(site));
}

export function siteColor(site: Pick<Site, 'url' | 'siteDomain' | 'color'>): string {
  return site.color || deriveColor(siteHost(site));
}

/** The name you gave it, else the publisher's title, else one made from the host. */
export function siteName(site: Pick<Site, 'url' | 'siteDomain' | 'name' | 'title'>): string {
  return site.name?.trim() || site.title?.trim() || deriveName(siteHost(site));
}

/** The site's favicon, or for a person you follow, their avatar. */
export function siteFavicon(site: Pick<Site, 'url' | 'siteDomain'> & { iconUrl?: string | null }): string {
  return site.iconUrl || faviconUrl(siteHost(site));
}

/**
 * The favorites, in the order they were favorited: a new one joins the end of
 * the grid rather than reshuffling the tiles someone already knows the place of.
 */
export function favoriteSites<T extends Pick<FeedSubscription, 'favorite' | 'favoritedAt' | 'position'>>(sites: T[]): T[] {
  return sites
    .filter(s => s.favorite)
    .sort((a, b) => (a.favoritedAt ?? '').localeCompare(b.favoritedAt ?? '') || a.position - b.position);
}

/** Sites grouped by folder id (null is unfiled), each group in position order. */
export function sitesByFolder<T extends Pick<FeedSubscription, 'feedFolderId' | 'position'>>(sites: T[]): Map<string | null, T[]> {
  const groups = new Map<string | null, T[]>();
  for (const s of [...sites].sort((a, b) => a.position - b.position)) {
    const key = s.feedFolderId ?? null;
    const list = groups.get(key);
    if (list) list.push(s); else groups.set(key, [s]);
  }
  return groups;
}

/**
 * Positions for a folder's sites after a drag, as the rows PUT /feeds/reorder
 * takes.
 *
 * Positions are one sequence across all of a person's sites (the feed manager
 * lists them all in that order), so a reorder inside one folder re-deals the
 * positions that folder already held rather than numbering it from 0. That way
 * reordering Tech can't jump one of its sites ahead of something in News.
 */
export function reorderedPositions(
  before: Pick<FeedSubscription, 'id' | 'position'>[],
  after: Pick<FeedSubscription, 'id'>[],
): { id: string; position: number }[] {
  const slots = before.map(s => s.position).sort((a, b) => a - b);
  // Duplicate positions (two sites added in the same instant) would make the
  // new order ambiguous, so they're spread out to distinct values first.
  for (let i = 1; i < slots.length; i++) if (slots[i] <= slots[i - 1]) slots[i] = slots[i - 1] + 1;
  return after.map((s, i) => ({ id: s.id, position: slots[i] }));
}
