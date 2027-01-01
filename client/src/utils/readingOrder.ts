/**
 * Which end of the pile the reading list starts from.
 *
 * Oldest first unless the reader says otherwise. The list used to lead with
 * the newest save, and since people save faster than they read, each new
 * article pushed the older ones further from a turn until they were too stale
 * to bother with. Oldest first, everything saved comes round eventually.
 *
 * The choice is kept in this browser, beside what was put off (readLater.ts)
 * and for the same reason: it is an order over a list the account already
 * holds, and losing it loses no article.
 */

export type ReadingOrderKey = 'oldest' | 'newest' | 'random';

export interface ReadingOrder {
  key: ReadingOrderKey;
  /** Which shuffle, for 'random'. Today's rail and the reading page both order
      the pile, and have to come out with the same article on top; it also
      keeps the shuffle still while the list around it changes. */
  seed: number;
}

export const READING_ORDERS: readonly { key: ReadingOrderKey; label: string }[] = [
  { key: 'oldest', label: 'Oldest' },
  { key: 'newest', label: 'Newest' },
  { key: 'random', label: 'Random' },
];

const KEY = 'newt:readingOrder';

/** An order with a shuffle of its own, so pressing Random again deals again. */
export function newOrder(key: ReadingOrderKey): ReadingOrder {
  return { key, seed: Math.floor(Math.random() * 0x100000000) };
}

export function loadReadingOrder(): ReadingOrder {
  let saved: string | null = null;
  try { saved = localStorage.getItem(KEY); } catch { /* the default, then */ }
  return newOrder(READING_ORDERS.find(o => o.key === saved)?.key ?? 'oldest');
}

export function storeReadingOrder(key: ReadingOrderKey): void {
  try { localStorage.setItem(KEY, key); } catch { /* it still holds until the page closes */ }
}

/** Where an article falls in a given shuffle. Hashed from its id rather than
    dealt by position, so one leaving the pile does not move the others. */
function shuffleRank(id: string, seed: number): number {
  let h = (seed ^ 0x811c9dc5) >>> 0;
  for (let i = 0; i < id.length; i += 1) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  // Ids made moments apart differ only in their last characters; without this
  // they would land side by side.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export function orderPile<T extends { id: string; savedAt: string }>(
  pile: readonly T[], order: ReadingOrder,
): T[] {
  const rank = (i: T) => (order.key === 'random' ? shuffleRank(i.id, order.seed) : Date.parse(i.savedAt) || 0);
  const sign = order.key === 'newest' ? -1 : 1;
  return [...pile].sort((a, b) => sign * (rank(a) - rank(b)));
}
