import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { laterFirst, loadReadLater, putOff, storeReadLater } from './readLater';

const pile = ['a', 'b', 'c', 'd'].map(id => ({ id }));
const ids = (list: { id: string }[]) => list.map(i => i.id);

describe('laterFirst', () => {
  it('leads with what was put off, in that order, and leaves the rest alone', () => {
    expect(ids(laterFirst(pile, ['d', 'b']))).toEqual(['d', 'b', 'a', 'c']);
    expect(ids(laterFirst(pile, []))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('skips anything read or removed since', () => {
    expect(ids(laterFirst(pile, ['gone', 'c']))).toEqual(['c', 'a', 'b', 'd']);
  });
});

describe('putOff', () => {
  it('joins the end of the line, once, and forgets what left the pile', () => {
    expect(putOff(['gone', 'a', 'b'], 'a', pile)).toEqual(['b', 'a']);
  });
});

describe('storage', () => {
  beforeEach(() => {
    const map = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('comes back after a reload, and reads garbage as nothing', () => {
    expect(loadReadLater()).toEqual([]);
    storeReadLater(['a', 'b']);
    expect(loadReadLater()).toEqual(['a', 'b']);
    localStorage.setItem('newt:readLater', '{no');
    expect(loadReadLater()).toEqual([]);
  });
});
