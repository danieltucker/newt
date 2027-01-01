/**
 * What the reader put off until the next batch, and the order that gives it.
 *
 * "Read later" takes an article out of the sitting without taking it off the
 * list, and promises it comes round again next time. The pile is packed in
 * whatever order the reader chose (readingOrder.ts), so left to itself an
 * article put off today could sit behind a hundred others tomorrow. These ids go to the front instead, in the order
 * they were put off, and stay there until the article is read or removed.
 *
 * Kept in this browser rather than on the account: the next batch may be after
 * a reload or tomorrow morning, which memory would not survive, but it is an
 * order over a list the account already holds, and losing it loses no article.
 */

const KEY = 'newt:readLater';

export function loadReadLater(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function storeReadLater(ids: readonly string[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* it still holds until the page closes */ }
}

/** Put one off. Last in line, wherever it stood before; ids no longer on the pile go. */
export function putOff(ids: readonly string[], id: string, pile: readonly { id: string }[]): string[] {
  const waiting = new Set(pile.map(i => i.id));
  return [...ids.filter(x => x !== id && waiting.has(x)), id];
}

/** The pile with what was put off at the front. The rest keeps its order. */
export function laterFirst<T extends { id: string }>(pile: readonly T[], ids: readonly string[]): T[] {
  const byId = new Map(pile.map(i => [i.id, i]));
  const front = ids.map(id => byId.get(id)).filter((i): i is T => !!i);
  const taken = new Set(front);
  return [...front, ...pile.filter(i => !taken.has(i))];
}
