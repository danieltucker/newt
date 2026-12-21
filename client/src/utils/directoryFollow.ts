import type { SuggestedFeed } from '../types';
import { canonicalFeedUrl } from './feedKey';

/**
 * Whether you already follow a directory site, which is not the same question
 * as whether you follow its directory feed.
 *
 * A publisher usually has more than one feed address. Ars Technica's directory
 * entry is feeds.arstechnica.com/arstechnica/index; following "arstechnica.com"
 * by hand resolves to arstechnica.com/feed. Same site, same stories, different
 * URL - and Explore matched on the URL alone, so it offered to follow a site you
 * already had, and a starter pack's Follow all would have added it a second
 * time. So a site also counts as followed when one of your subscriptions is on
 * its host.
 *
 * Only where the host names one directory entry. BBC News and BBC Sport are
 * both bbc.co.uk, as are the Guardian's two and NASA's two; following one of
 * those says nothing about the other, so those still need the feed itself.
 *
 * Mirrors isDirectoryFeedFollowed in server/src/lib/suggestedFeeds.ts, which
 * sets the `subscribed` flag the add-only surfaces filter on.
 */
export function siteHostKey(raw: string): string {
  const host = raw.trim().toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .split(/[/?#]/)[0]
    .replace(/:\d+$/, '');
  return host.replace(/^(?:www|feeds?|rss)\./, '');
}

export function directoryFollowCheck(
  directory: SuggestedFeed[],
  subscriptions: { url: string; siteDomain?: string | null }[],
): (f: SuggestedFeed) => boolean {
  const urls = new Set(subscriptions.map(s => canonicalFeedUrl(s.url)));
  const hosts = new Set<string>();
  for (const s of subscriptions) {
    hosts.add(siteHostKey(s.url));
    if (s.siteDomain) hosts.add(siteHostKey(s.siteDomain));
  }
  const count = new Map<string, number>();
  for (const f of directory) {
    const k = siteHostKey(f.site);
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  return f => {
    if (urls.has(canonicalFeedUrl(f.url))) return true;
    const k = siteHostKey(f.site);
    return count.get(k) === 1 && hosts.has(k);
  };
}
