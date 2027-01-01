/**
 * The triage arithmetic behind "How long have you got?".
 *
 * A pile of 116 saved stories is not a plan. Pick how long you actually have
 * and this file answers what fits in it: greedy packing over the pile in
 * the order given, skipping anything too big for the remainder rather than
 * stopping at it, so a 30-minute window still gets filled by the two-minute
 * pieces scattered through it. Stories whose length the feed never estimated
 * cannot be promised into a window - they sit the timed queues out and ride
 * along only under All, where no promise is being made.
 *
 * And the cleanup rule lives here too, next to the numbers it argues with:
 * stale means saved more than a month ago AND never opened, which is exactly
 * the claim the confirmation dialog makes on the reader's behalf. Nothing
 * here archives anything; every press in that card is the reader's. */

import type { ReadingListItem } from '../types';

/** '4 min' / '12 min read' -> 4 / 12; '' or junk -> null (never estimated). */
export function parseMinutes(readTime: string | null | undefined): number | null {
  if (!readTime) return null;
  const m = parseInt(readTime, 10);
  return isNaN(m) || m < 0 ? null : m;
}

export interface QueueCapacity {
  /** Chip key; 'all' packs everything. */
  key: string;
  label: string;
  /** Minutes of budget; Infinity for 'all'. */
  minutes: number;
}

export const QUEUE_CAPACITIES: readonly QueueCapacity[] = [
  { key: '5', label: '5 min', minutes: 5 },
  { key: '15', label: '15 min', minutes: 15 },
  { key: '30', label: '30 min', minutes: 30 },
  { key: 'all', label: 'All', minutes: Infinity },
];

export interface Queue<T = ReadingListItem> {
  items: T[];
  /** Total packed reading time, for the "N articles · M min" line. */
  totalMinutes: number;
  /** How much of the budget the pack actually used. */
  usedMinutes: number;
}

/**
 * Pack a window. Input comes in the order it should be read (readingOrder.ts);
 * the pass keeps that order inside the queue. A story with an unknown length
 * never joins a timed window - promising "fits in 15 minutes" about a piece
 * whose length nobody measured would be the one lie this screen could not
 * afford - but rides along under All.
 */
export function buildQueue<T extends { readTime: string }>(items: readonly T[], capacityKey: string): Queue<T> {
  const cap = QUEUE_CAPACITIES.find(c => c.key === capacityKey) ?? QUEUE_CAPACITIES[QUEUE_CAPACITIES.length - 1];
  const packed: T[] = [];
  let used = 0;
  for (const item of items) {
    const mins = parseMinutes(item.readTime);
    if (cap.minutes === Infinity) {
      packed.push(item);
      used += mins ?? 0;
      continue;
    }
    if (mins == null) continue;               // no estimate, no promise
    if (used + mins <= cap.minutes) {
      packed.push(item);
      used += mins;
    }
    // Too big for what's left: skipped, and the scan goes on - the small
    // things after it still fit.
  }
  return { items: packed, totalMinutes: packed.reduce((sum, i) => sum + (parseMinutes(i.readTime) ?? 0), 0), usedMinutes: used };
}

/** Saved-longer-than threshold for a cleanup suggestion, in days. */
export const STALE_AFTER_DAYS = 30;

/**
 * Who the Pond cleanup card would name: on the pile, saved more than a month
 * ago, and never opened since it was saved. Confirmation is the reader's and
 * the card's business - this only assembles the list honestly.
 */
export function staleCandidates(
  pile: readonly ReadingListItem[],
  now: Date = new Date(),
  days: number = STALE_AFTER_DAYS,
): ReadingListItem[] {
  const cutoff = now.getTime() - days * 24 * 60 * 60 * 1000;
  return pile.filter(i => {
    const saved = Date.parse(i.savedAt);
    // STRICTLY older than the threshold - "over a month" means over, and the
    // dialog claims it on the reader's behalf, so the boundary stays out.
    if (isNaN(saved) || saved >= cutoff) return false;
    // Never opened: no stamp at all. (A stamp older than the save can't exist
    // - opening precedes archiving - so one boolean covers it.)
    return !i.openedAt;
  });
}