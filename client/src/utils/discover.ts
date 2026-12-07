/**
 * Explore's results, and the small amount of logic the page needs around them.
 *
 * The server decides the order (lib/discover: site articles, then posts by
 * people you follow, then everyone else's). The page's job is to make that
 * order visible, with a heading where each tier starts, so a stranger's post
 * under a pile of articles reads as "the next tier" rather than as a ranking
 * that put it there for no reason.
 */

import { canonicalFeedUrl } from './feedKey';
import type { SearchAuthor } from '../hooks/useSiteSearch';

export type DiscoverTier = 'sites' | 'following' | 'everyone';

export interface DiscoverArticle {
  kind: 'article';
  tier: 'sites';
  id: string;
  title: string;
  url: string;
  source: string;
  feedUrl: string;
  following: boolean;
  categories: string[];
  pubDate: string | null;
  snippet: string | null;
  imageUrl: string | null;
}

export interface DiscoverPost {
  kind: 'post';
  tier: 'following' | 'everyone';
  id: string;
  title: string;
  href: string;
  snippet: string;
  tags: string[];
  visibility: string;
  author: SearchAuthor | null;
  at: string | null;
  imageUrl: string;
}

export type DiscoverHit = DiscoverArticle | DiscoverPost;

export const TIER_HEADINGS: Record<DiscoverTier, string> = {
  sites: 'From sites',
  following: 'From people you follow',
  everyone: 'From everyone else',
};

export interface TierSection {
  tier: DiscoverTier;
  heading: string;
  hits: DiscoverHit[];
}

/**
 * Consecutive results grouped under their tier, in the order they arrived.
 *
 * Grouped by run rather than by bucket, so the page draws exactly what the
 * server sent: if a later page ever brought a tier back after another had
 * started, it would get a second heading rather than being quietly moved up
 * to sit with the first.
 */
export function tierSections(hits: DiscoverHit[]): TierSection[] {
  const out: TierSection[] = [];
  for (const hit of hits) {
    const last = out[out.length - 1];
    if (last && last.tier === hit.tier) last.hits.push(hit);
    else out.push({ tier: hit.tier, heading: TIER_HEADINGS[hit.tier], hits: [hit] });
  }
  return out;
}

/**
 * The canonical keys of the feeds the reader follows, for "is this followed".
 *
 * The server says whether an article's feed was followed *when it answered*.
 * This is what keeps that answer true afterwards: follow a site from one
 * result, and every other result from it flips to Following without searching
 * again.
 */
export function followedFeedKeys(subscriptions: { url: string }[]): Set<string> {
  return new Set(subscriptions.map(s => canonicalFeedUrl(s.url)));
}

export function isFollowedFeed(feedUrl: string, followed: Set<string>, serverSaid = false): boolean {
  return serverSaid || (!!feedUrl && followed.has(canonicalFeedUrl(feedUrl)));
}

/** "Ada Lovelace", or the handle when there is no name. */
export function authorName(author: SearchAuthor): string {
  const full = `${author.firstName ?? ''} ${author.lastName ?? ''}`.trim();
  return full || `@${author.username}`;
}
