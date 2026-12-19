/**
 * Cutting one river into one front page - the Paper style's whole arithmetic.
 *
 * A newspaper edition is three decisions made once: which story leads, which
 * handful are quick enough to read between meetings, and what else arrived.
 * This file makes those decisions from whatever page of the river is loaded,
 * in pure functions, so the composition can be tested without a DOM and the
 * renderer can stay nothing but markup.
 *
 * The rules, plainly:
 *   - The lead is the newest story that brought a picture; with none, the
 *     newest story stands. A front page wants art up top when it can have it.
 *   - Quick reads are the shortest stories under six minutes, four of them at
 *     most. A story whose length the feed never estimated is not a quick read:
 *     promising "two minutes" you cannot know would be lying on a masthead.
 *   - Latest is everything else, newest first, capped so the column stays a
 *     column rather than becoming the whole river again.
 *   - No story appears twice.
 */

export interface Editionable {
  imageUrl?: string | null;
  readTime?: number | null;
}

const QUICK_MAX_MINUTES = 5;   // "under five" per the desk-side board copy
const QUICK_COUNT = 4;
const LATEST_COUNT = 10;

export interface Edition<T> {
  /** morning / afternoon / evening - which edition this is, by the clock. */
  word: 'morning' | 'afternoon' | 'evening';
  lead: T | null;
  quick: T[];
  latest: T[];
}

export function buildEdition<T extends Editionable>(items: readonly T[], now: Date = new Date()): Edition<T> {
  const h = now.getHours();
  const word = h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';

  const leadIndex = (() => {
    const pic = items.findIndex(s => !!s.imageUrl);
    return pic === -1 ? 0 : pic;
  })();
  const lead: T | null = items.length > 0 ? items[leadIndex] : null;

  const rest = items.filter((_, i) => i !== leadIndex);

  const quick = rest
    .filter(s => s.readTime != null && s.readTime <= QUICK_MAX_MINUTES)
    .sort((a, b) => (a.readTime as number) - (b.readTime as number))
    .slice(0, QUICK_COUNT);
  const quickSet = new Set(quick);

  const latest = rest.filter(s => !quickSet.has(s)).slice(0, LATEST_COUNT);

  return { word, lead, quick, latest };
}