/**
 * Cutting one river into one front page - the Paper view's whole arithmetic.
 *
 * A newspaper edition is a handful of decisions made once: which story leads,
 * which two sit under it, which are quick enough to read between meetings,
 * whether there is a comic for the corner, and what else arrived. This file
 * makes those decisions from whatever page of the river is loaded, in pure
 * functions, so the composition can be tested without a DOM and the renderer
 * can stay nothing but markup.
 *
 * The rules, plainly:
 *   - The lead is the newest story that brought a picture; with none, the
 *     newest story stands. A front page wants art up top when it can have it.
 *   - The comic is the newest story tagged as one (a "Comics" category, an
 *     "xkcd" tag...). There is no comic source in this app - it is whatever
 *     the reader's own feeds call a comic, and with none the box is absent
 *     rather than a placeholder.
 *   - Quick reads are the shortest stories of five minutes or under, four at
 *     most. A story whose length the feed never estimated is not a quick read:
 *     promising "two minutes" you cannot know would be lying on a masthead.
 *   - Under the lead go the next two stories, the paper's second tier.
 *   - Latest is the next five, newest first.
 *   - Everything left is `rest`, which the page runs as a plain list below the
 *     fold so nothing loaded is unreachable.
 *   - No story appears twice.
 */

export interface Editionable {
  imageUrl?: string | null;
  readTime?: number | null;
  categories?: readonly string[];
}

const QUICK_MAX_MINUTES = 5;
const QUICK_COUNT = 4;
const SECOND_COUNT = 2;
const LATEST_COUNT = 5;

const COMIC = /\b(comics?|xkcd|cartoons?|strips?)\b/i;

export interface Edition<T> {
  /** morning / afternoon / evening - which edition this is, by the clock. */
  word: 'morning' | 'afternoon' | 'evening';
  lead: T | null;
  seconds: T[];
  latest: T[];
  quick: T[];
  comic: T | null;
  rest: T[];
}

export function isComic(s: Editionable): boolean {
  return (s.categories ?? []).some(c => COMIC.test(c));
}

/**
 * `setFrom` is how many stories the front page was composed from. The rest came
 * with "load more" and are only ever added to the end: composing again from the
 * longer list swapped the quick reads, pulled a comic in and moved stories
 * between sections, above a reader who was by then a long way below them.
 */
export function buildEdition<T extends Editionable>(all: readonly T[], now: Date = new Date(), setFrom = all.length): Edition<T> {
  const items = all.slice(0, setFrom);
  const later = all.slice(setFrom);
  const h = now.getHours();
  const word = h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';

  const taken = new Set<T>();
  const take = (list: T[]) => { for (const s of list) taken.add(s); return list; };
  const free = () => items.filter(s => !taken.has(s));

  const comicPick = items.find(isComic) ?? null;
  if (comicPick) taken.add(comicPick);

  const leadPick = free().find(s => !!s.imageUrl) ?? free()[0] ?? null;
  if (leadPick) taken.add(leadPick);

  const quick = take(free()
    .filter(s => s.readTime != null && s.readTime <= QUICK_MAX_MINUTES)
    .sort((a, b) => (a.readTime as number) - (b.readTime as number))
    .slice(0, QUICK_COUNT));
  const seconds = take(free().slice(0, SECOND_COUNT));
  const latest = take(free().slice(0, LATEST_COUNT));

  // A comic with nothing else on the page is the lead, not a corner box.
  if (!leadPick && comicPick) {
    return { word, lead: comicPick, seconds, latest, quick, comic: null, rest: later };
  }
  return { word, lead: leadPick, seconds, latest, quick, comic: comicPick, rest: [...free(), ...later] };
}
