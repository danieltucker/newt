import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadReadingOrder, newOrder, orderPile, storeReadingOrder } from './readingOrder';

const pile = Array.from({ length: 12 }, (_, i) => ({
  id: `item-${i}`, savedAt: new Date(Date.UTC(2026, 10, 20 - i)).toISOString(),
}));
const ids = (list: { id: string }[]) => list.map(i => i.id);

describe('orderPile', () => {
  it('starts from either end, whatever order the pile came in', () => {
    const jumbled = [pile[5], pile[0], pile[11]];
    expect(ids(orderPile(jumbled, { key: 'oldest', seed: 1 }))).toEqual(['item-11', 'item-5', 'item-0']);
    expect(ids(orderPile(jumbled, { key: 'newest', seed: 1 }))).toEqual(['item-0', 'item-5', 'item-11']);
  });

  it('shuffles the same way for the same seed, and another way for another', () => {
    const one = ids(orderPile(pile, { key: 'random', seed: 1 }));
    expect(ids(orderPile([...pile].reverse(), { key: 'random', seed: 1 }))).toEqual(one);
    expect(ids(orderPile(pile, { key: 'random', seed: 2 }))).not.toEqual(one);
    expect([...one].sort()).toEqual(ids(pile).sort());
  });

  it('keeps a shuffle still when an article leaves it', () => {
    const order = { key: 'random' as const, seed: 7 };
    const before = ids(orderPile(pile, order));
    const after = ids(orderPile(pile.filter(i => i.id !== before[0]), order));
    expect(after).toEqual(before.slice(1));
  });

  it('gives every article a turn at the front of a shuffle', () => {
    const leads = new Set(Array.from({ length: 400 }, (_, seed) => orderPile(pile, { key: 'random', seed })[0].id));
    expect(leads.size).toBe(pile.length);
  });
});

describe('the saved choice', () => {
  beforeEach(() => {
    const map = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is oldest first until something else is picked, and survives a reload', () => {
    expect(loadReadingOrder().key).toBe('oldest');
    storeReadingOrder('random');
    expect(loadReadingOrder().key).toBe('random');
    localStorage.setItem('newt:readingOrder', 'sideways');
    expect(loadReadingOrder().key).toBe('oldest');
  });

  it('deals a new shuffle each time Random is picked', () => {
    expect(newOrder('random').seed).not.toBe(newOrder('random').seed);
  });
});
