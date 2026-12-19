/**
 * "4 more from The Verge" - collapsing a run of one source.
 *
 * A river pulled from twenty feeds arrives interleaved, and sometimes four
 * stories from the same publisher land back to back. The board's answer is a
 * slim row between them: the run's head stays a full story, the rest fold
 * behind "N more from <source>" until the reader wants them. This file is the
 * rule that finds those runs; drawing the fold is FeedPanel's business.
 *
 * Two guard rails, both learned the hard way elsewhere in this app:
 *
 *   - Only real sources cluster. Articles without a subscription id (the
 *     account's own blog, anything imported without one) never join a run -
 *     two anonymous articles are not "two more from somewhere".
 *
 *   - Adjacency means adjacency. The pass looks at neighbours in the order it
 *     was given them and never reaches further, so an interleaved
 *     A-B-A-B-A river keeps every card exactly where the server put it. Only
 *     true back-to-back runs collapse, which is also why a run of fewer than
 *     CLUSTER_MIN stays whole: a pair of same-source stories side by side is
 *     a pairing, not a pile.
 */

/** Below this a same-source run is a coincidence; at or above, a pile. */
export const CLUSTER_MIN = 3;

export interface ClusterRun<T> {
  /** The run's articles, in feed order. Head first. */
  items: T[];
  /** Stable identity for expand/collapse state: the head article's id-ish key. */
  key: string;
  /** What the folded bar names - only set for runs worth folding. */
  foldable: boolean;
}

/**
 * Cut a sequence into runs of adjacent same-source items. Singletons come back
 * as one-item runs too, so callers can map the result straight back to a list
 * without re-joining anything.
 */
export function clusterAdjacentRuns<T>(
  items: readonly T[],
  getSourceId: (item: T) => string | null | undefined,
  getKey: (item: T) => string,
  minRun = CLUSTER_MIN,
): ClusterRun<T>[] {
  const runs: ClusterRun<T>[] = [];
  let current: ClusterRun<T> | null = null;
  let currentSource: string | null = null;

  for (const item of items) {
    const source = getSourceId(item) ?? null;
    // Null sources are their own singleton always: two unnamed things side by
    // side prove nothing about being "from" the same place.
    if (current && source !== null && source === currentSource) {
      current.items.push(item);
    } else {
      current = { items: [item], key: getKey(item), foldable: false };
      runs.push(current);
    }
    currentSource = source;
  }

  for (const run of runs) run.foldable = run.items.length >= minRun;
  return runs;
}