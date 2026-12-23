import { describe, it, expect } from 'vitest';
import {
  startSession, restartIfEmpty, recordOutcome, clearOutcome, viewSession,
  positionOf, capacityPhrase,
} from './readingSession';
import type { ReadingListItem } from '../types';

function item(over: Partial<ReadingListItem> & { id: string }): ReadingListItem {
  return {
    url: `https://e/${over.id}`, title: over.id, source: 'example.com', readTime: '',
    tag: '', notes: '', snippet: '', imageUrl: '', inLibrary: false, folderId: null,
    savedAt: '2026-11-01T09:00:00Z', openedAt: null, duplicate: undefined,
    ...over,
  } as ReadingListItem;
}

const ids = (list: ReadingListItem[]) => list.map(i => i.id);

// A pile that packs to four under 15: a(6) c(4) d(2) e(2) = 14, b never estimated.
const PILE = [
  item({ id: 'a', readTime: '6 min' }),
  item({ id: 'b', readTime: '' }),
  item({ id: 'c', readTime: '4 min' }),
  item({ id: 'd', readTime: '2 min' }),
  item({ id: 'e', readTime: '2 min' }),
  item({ id: 'f', readTime: '20 min' }),
];

describe('startSession', () => {
  it('freezes the packed order and remembers the pile it came from', () => {
    const s = startSession(PILE, '15');
    expect(s.ids).toEqual(['a', 'c', 'd', 'e']);
    expect(s.packedFrom).toBe(6);
    expect(s.outcomes).toEqual({});
  });
});

describe('viewSession', () => {
  it('counts the sitting the way the board says it: N of total done', () => {
    let s = startSession(PILE, '15');
    let v = viewSession(s, PILE);
    expect(v.total).toBe(4);
    expect(v.done).toBe(0);
    expect(v.upNext?.id).toBe('a');
    expect(v.remainingMinutes).toBe(14);
    expect(v.finished).toBe(false);

    s = recordOutcome(s, 'a', 'done');
    v = viewSession(s, PILE);
    expect(v.done).toBe(1);
    expect(v.total).toBe(4);
    expect(v.upNext?.id).toBe('c');
    expect(v.doneMinutes).toBe(6);
    expect(v.remainingMinutes).toBe(8);
    // The done row stays in its place for the desktop list to strike through.
    expect(ids(v.rows)).toEqual(['a', 'c', 'd', 'e']);
    expect(ids(v.remaining)).toEqual(['c', 'd', 'e']);
  });

  it('does not refill the window when the pile changes underneath it', () => {
    const s = startSession(PILE, '15');
    const grown = [item({ id: 'z', readTime: '1 min' }), ...PILE];
    expect(viewSession(s, grown).total).toBe(4);
  });

  it('a removed row leaves the sitting rather than counting as read', () => {
    const s = recordOutcome(startSession(PILE, '15'), 'c', 'removed');
    const v = viewSession(s, PILE);
    expect(v.total).toBe(3);
    expect(ids(v.rows)).toEqual(['a', 'd', 'e']);
  });

  it('a row that left the pile without this page knowing is treated as removed, not done', () => {
    const s = startSession(PILE, '15');
    const elsewhere = PILE.map(i => (i.id === 'd' ? { ...i, inLibrary: true } : i));
    const v = viewSession(s, elsewhere);
    expect(v.done).toBe(0);
    expect(v.total).toBe(3);
  });

  it('a row deleted elsewhere simply drops out', () => {
    const s = startSession(PILE, '15');
    const v = viewSession(s, PILE.filter(i => i.id !== 'e'));
    expect(v.total).toBe(3);
  });

  it('finishes only once something was packed and nothing is left waiting', () => {
    let s = startSession(PILE, '15');
    for (const id of ['a', 'c', 'd']) s = recordOutcome(s, id, 'done');
    expect(viewSession(s, PILE).finished).toBe(false);
    s = recordOutcome(s, 'e', 'removed');
    const v = viewSession(s, PILE);
    expect(v.finished).toBe(true);
    expect(v.done).toBe(3);
    expect(v.total).toBe(3);
    expect(v.upNext).toBeNull();

    // An empty pack is not a finished sitting - it is nothing to do.
    expect(viewSession(startSession([], '15'), []).finished).toBe(false);
  });

  it('a done row that comes back into the pile is waiting again', () => {
    let s = recordOutcome(startSession(PILE, '15'), 'a', 'done');
    s = clearOutcome(s, 'a');
    const v = viewSession(s, PILE);
    expect(v.done).toBe(0);
    expect(v.upNext?.id).toBe('a');
  });
});

describe('read later', () => {
  it('leaves the sitting without being read or removed', () => {
    const s = recordOutcome(startSession(PILE, '15'), 'a', 'later');
    const v = viewSession(s, PILE);
    expect(v.upNext?.id).toBe('c');
    expect(ids(v.rows)).toEqual(['c', 'd', 'e']);
    expect(v).toMatchObject({ done: 0, later: 1, total: 3, doneMinutes: 0, remainingMinutes: 8 });
    expect(viewSession(clearOutcome(s, 'a'), PILE).upNext?.id).toBe('a');
  });

  it('does not hold the finish up', () => {
    let s = recordOutcome(startSession(PILE, '15'), 'a', 'later');
    for (const id of ['c', 'd', 'e']) s = recordOutcome(s, id, 'done');
    expect(viewSession(s, PILE)).toMatchObject({ finished: true, done: 3, later: 1 });
  });

  it('opens the next batch, ahead of anything newer, whatever its window', () => {
    expect(startSession(PILE, '15', ['e', 'd']).ids).toEqual(['e', 'd', 'a', 'c']);
    // Twenty minutes does not fit in fifteen: it waits for a window it fits.
    expect(startSession(PILE, '15', ['f']).ids).toEqual(['a', 'c', 'd', 'e']);
    expect(startSession(PILE, '30', ['f']).ids[0]).toBe('f');
  });
});

describe('restartIfEmpty', () => {
  it('repacks a session that was built before the pile had loaded', () => {
    const empty = startSession([], '15');
    expect(restartIfEmpty(empty, [])).toBe(empty);
    const re = restartIfEmpty(empty, PILE);
    expect(re.ids).toEqual(['a', 'c', 'd', 'e']);
  });

  it('leaves a sitting with rows in it alone', () => {
    const s = startSession(PILE, '15');
    expect(restartIfEmpty(s, [...PILE, item({ id: 'z', readTime: '1 min' })])).toBe(s);
  });

  it('does not loop on a pile where nothing fits', () => {
    const big = [item({ id: 'f', readTime: '20 min' })];
    const s = startSession(big, '5');
    expect(s.ids).toEqual([]);
    expect(restartIfEmpty(s, big)).toBe(s);
  });
});

describe('positionOf / capacityPhrase', () => {
  it('names where a row stands', () => {
    const v = viewSession(startSession(PILE, '15'), PILE);
    expect(positionOf(v, 'a')).toBe('1 of 4');
    expect(positionOf(v, 'e')).toBe('4 of 4');
    expect(positionOf(v, 'zz')).toBeNull();
  });

  it('spells the window out, and has nothing to say about All', () => {
    expect(capacityPhrase('15')).toBe('15 minute');
    expect(capacityPhrase('all')).toBeNull();
  });
});
