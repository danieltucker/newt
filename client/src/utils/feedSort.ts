/**
 * Sorting the Headlines table - within a day, never across the river.
 *
 * The board drew the table with columns that look steerable, and pretending
 * they were decorative felt worse than making them true: clicking a head
 * sorts what is on screen, by source name, story length, or age. What it must
 * not do is reorder the river itself - so sorting lives here, scoped to the
 * rows it was handed (one day's section), and the river's order returns whole
 * when the sort is cleared.
 *
 * Stability is the quiet half of the contract: JavaScript's sort is stable,
 * and ties (same source, unknown lengths sharing an hour) keep their arrival
 * order through every direction, so a sort never looks like a shuffle.
 */

export type HeadlineSortKey = 'source' | 'length' | 'age';
export type SortDir = 'asc' | 'desc';

export interface SortableArticle {
  source?: string | null;
  readTime?: number | null;
  pubDate?: string | null;
}

const valueOf = <T extends SortableArticle>(item: T, key: HeadlineSortKey): number | string => {
  switch (key) {
    case 'source':
      // Case-folded so "Ars Technica" files beside "ars technica", and a
      // missing name sorts as empty rather than crashing the comparator.
      return (item.source ?? '').toLowerCase();
    case 'length':
      // Unknown lengths go to the back on the way up; descending puts them
      // wherever ascending did, reversed - documented, not hidden.
      return item.readTime ?? Number.MAX_SAFE_INTEGER;
    case 'age':
      // Unparseable dates count as ancient, so they gather at one end.
      return item.pubDate ? (Date.parse(item.pubDate) || 0) : 0;
  }
};

/** A copy, sorted; null key returns the arrival order untouched. */
export function sortEntries<T extends SortableArticle>(
  items: readonly T[],
  key: HeadlineSortKey | null,
  dir: SortDir,
): T[] {
  if (!key) return [...items];
  // Descending negates the comparator rather than reversing the result:
  // reversing would flip ties too, and a tie that shuffles on every click
  // reads as a table that cannot decide anything.
  return [...items].sort((a, b) => {
    const av = valueOf(a, key);
    const bv = valueOf(b, key);
    let cmp = 0;
    if (av < bv) cmp = -1;
    else if (av > bv) cmp = 1;
    return dir === 'desc' ? -cmp : cmp;
  });
}

/** The next state of a column head: unsorted -> ascending -> descending -> unsorted. */
export function nextSort(key: HeadlineSortKey | null, current: HeadlineSortKey | null, dir: SortDir): { key: HeadlineSortKey | null; dir: SortDir } {
  if (current !== key) return { key, dir: 'asc' };
  if (dir === 'asc') return { key, dir: 'desc' };
  return { key: null, dir: 'asc' };
}