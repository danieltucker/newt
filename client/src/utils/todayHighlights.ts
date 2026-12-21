/**
 * The welcome's picks: one story to lead Today and three to follow it.
 *
 * Today opens on a greeting and a few highlights before the chosen view takes
 * over. The highlights are a small editorial decision made from the loaded
 * page alone - this is decoration over what is already on screen, not a
 * ranking of the feed:
 *
 *   - The lead is the newest story the reader has said they care about (a
 *     favorite site or tag) that brought a picture, then any favorite, then
 *     the newest with a picture, then simply the newest. A welcome with art
 *     up top reads as a front page; a favorite reads as "for you".
 *   - The three after it prefer unread to read and, within each, favorites
 *     to the rest - never the lead again.
 *   - Read stories are passed over while there are unread ones to show: a
 *     highlight you have already read is not a highlight. But they fill the
 *     three when the unread run short, because a welcome with one story and
 *     no rows under it reads as broken, not as caught up.
 *
 * The view underneath skips whatever this picked, so nothing shows twice.
 */

export interface Highlightable {
  id: string;
  imageUrl?: string | null;
}

export interface Highlights<T> {
  lead: T | null;
  more: T[];
}

export const HIGHLIGHT_MORE = 3;

export function pickHighlights<T extends Highlightable>(
  items: readonly T[],
  opts: { isFavorite: (item: T) => boolean; isRead: (item: T) => boolean },
): Highlights<T> {
  const unread = items.filter(i => !opts.isRead(i));
  const pool = unread.length > 0 ? unread : items;
  if (pool.length === 0) return { lead: null, more: [] };

  const lead =
    pool.find(i => opts.isFavorite(i) && !!i.imageUrl)
    ?? pool.find(i => opts.isFavorite(i))
    ?? pool.find(i => !!i.imageUrl)
    ?? pool[0];

  const rest = items.filter(i => i !== lead);
  const rank = (i: T) => (opts.isRead(i) ? 2 : 0) + (opts.isFavorite(i) ? 0 : 1);
  const more = [...rest]
    .sort((a, b) => rank(a) - rank(b))   // stable: river order within a rank
    .slice(0, HIGHLIGHT_MORE);
  // Back in river order: the welcome reads newest first like everything else.
  const order = new Map(items.map((i, n) => [i, n]));
  more.sort((a, b) => order.get(a)! - order.get(b)!);

  return { lead, more };
}
