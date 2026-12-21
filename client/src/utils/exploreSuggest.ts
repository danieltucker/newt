import type { SuggestedFeed } from '../types';
import { canonicalFeedUrl } from './feedKey';

/**
 * Explore's "Suggested for you": directory sites from the shelves you already
 * read from, with the sites that put you there named.
 *
 * Read entirely off what the page already has - the directory and your
 * subscriptions - rather than a recommendation service: "because you follow
 * The Verge" is a reason a person can check, and the only data it needs is
 * on the screen. A shelf's weight is how many of its sites you follow; the
 * top two shelves are drawn from, best-followed first, in directory order
 * within a shelf (the directory is ordered by how well-known a site is).
 *
 * Somebody who follows nothing in the directory (only their own finds, or
 * nothing yet) gets the head of each of the first few shelves instead, with no
 * "because" - there is nothing to be because of.
 */
export interface Suggestions {
  /** Followed directory sites the suggestion leans on - at most two names. */
  because: string[];
  feeds: SuggestedFeed[];
}

export function suggestFor(
  directory: SuggestedFeed[],
  followed: Set<string>,
  limit = 6,
): Suggestions {
  const isFollowed = (f: SuggestedFeed) => !!f.subscribed || followed.has(canonicalFeedUrl(f.url));
  const weight = new Map<string, number>();
  const followedIn = new Map<string, string[]>();
  for (const f of directory) {
    if (!isFollowed(f)) continue;
    weight.set(f.category, (weight.get(f.category) ?? 0) + 1);
    followedIn.set(f.category, [...(followedIn.get(f.category) ?? []), f.name]);
  }

  const order = [...new Set(directory.map(f => f.category))];
  const unfollowed = directory.filter(f => !isFollowed(f));

  if (weight.size === 0) {
    const firsts = order.map(c => unfollowed.find(f => f.category === c)).filter((f): f is SuggestedFeed => !!f);
    return { because: [], feeds: firsts.slice(0, limit) };
  }

  const shelves = [...weight.keys()]
    .sort((a, b) => (weight.get(b)! - weight.get(a)!) || order.indexOf(a) - order.indexOf(b))
    .slice(0, 2);
  const feeds = shelves.flatMap(c => unfollowed.filter(f => f.category === c)).slice(0, limit);
  // Only the shelves that actually contributed a site get to be the reason.
  const used = shelves.filter(c => feeds.some(f => f.category === c));
  const because = [...new Set(used.flatMap(c => followedIn.get(c) ?? []))].slice(0, 2);
  return { because, feeds };
}

/** "Because you follow The Verge and Daring Fireball" */
export function becauseLine(names: string[]): string {
  if (names.length === 0) return 'A few good places to start';
  return `Because you follow ${names.join(' and ')}`;
}

/**
 * How busy a site is, in words: "about 25 a day", "3 a week", "weekly".
 * Undefined when there is no count - a site nobody here follows has none, and
 * saying nothing is better than guessing.
 */
export function rateLabel(perDay: number | undefined): string | undefined {
  if (perDay === undefined) return undefined;
  if (perDay >= 1.5) return `about ${Math.round(perDay)} a day`;
  if (perDay >= 0.9) return 'about 1 a day';
  const perWeek = Math.round(perDay * 7);
  if (perWeek >= 2) return `${perWeek} a week`;
  if (perWeek === 1) return 'weekly';
  return 'rarely';
}

/** A pack's total, for "about 8 posts a day". Counts only sites with a rate. */
export function packRate(feeds: SuggestedFeed[], rates: Record<string, number>): string | undefined {
  const known = feeds.map(f => rates[f.url]).filter((n): n is number => typeof n === 'number');
  if (known.length === 0) return undefined;
  const total = known.reduce((a, b) => a + b, 0);
  if (total >= 1.5) return `about ${Math.round(total)} posts a day`;
  const perWeek = Math.max(1, Math.round(total * 7));
  return `about ${perWeek} post${perWeek === 1 ? '' : 's'} a week`;
}

/**
 * The Sites tab's search: the directory itself, by name, address, blurb and
 * shelf. Every word has to match somewhere, so "indie games" finds a gaming
 * site that calls itself indie rather than every site with either word.
 */
export function searchDirectory(directory: SuggestedFeed[], query: string): SuggestedFeed[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const scored = directory.map(f => {
    const name = f.name.toLowerCase();
    const hay = `${name} ${f.site.toLowerCase()} ${f.blurb.toLowerCase()} ${f.category.toLowerCase()}`;
    if (!words.every(w => hay.includes(w))) return null;
    // Names first: someone typing "verge" means The Verge, not a blurb that
    // mentions it.
    const score = words.filter(w => name.includes(w)).length * 2 + (name.startsWith(words[0]) ? 1 : 0);
    return { f, score };
  }).filter((x): x is { f: SuggestedFeed; score: number } => !!x);
  return scored.sort((a, b) => b.score - a.score).map(x => x.f);
}
