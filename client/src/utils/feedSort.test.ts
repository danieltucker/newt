import { describe, it, expect } from 'vitest';
import { sortEntries, nextSort } from './feedSort';

interface Row { id: string; source?: string | null; readTime?: number | null; pubDate?: string | null }
const ids = (rows: Row[]) => rows.map(r => r.id);

const ROWS: Row[] = [
  { id: 'a', source: 'The Verge', readTime: 4, pubDate: '2026-12-18T09:00:00Z' },
  { id: 'b', source: 'ars technica', readTime: null, pubDate: '2026-12-17T09:00:00Z' },
  { id: 'c', source: 'Ars Technica', readTime: 2, pubDate: '2026-12-18T05:00:00Z' },
  { id: 'd', source: null, pubDate: null },
];

describe('sortEntries', () => {
  it('returns the arrival order untouched when no key is set', () => {
    expect(ids(sortEntries(ROWS, null, 'asc'))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('sorts by source case-insensitively, missing names to one end', () => {
    // 'ars technica' and 'Ars Technica' file together - a tie the stable sort
    // keeps in arrival order through both directions; the null source goes
    // first ascending (empty sorts before everything) - one documented end.
    expect(ids(sortEntries(ROWS, 'source', 'asc'))).toEqual(['d', 'b', 'c', 'a']);
    expect(ids(sortEntries(ROWS, 'source', 'desc'))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('parks unknown lengths at the back going up', () => {
    expect(ids(sortEntries(ROWS, 'length', 'asc'))).toEqual(['c', 'a', 'b', 'd']);
  });

  it('sorts by age, treating unparseable dates as ancient', () => {
    expect(ids(sortEntries(ROWS, 'age', 'asc'))).toEqual(['d', 'b', 'c', 'a']);
  });

  it('is stable - ties keep their arrival order through every direction', () => {
    const tied: Row[] = [
      { id: 't1', source: 'same' }, { id: 't2', source: 'same' }, { id: 't3', source: 'same' },
    ];
    expect(ids(sortEntries(tied, 'source', 'asc'))).toEqual(['t1', 't2', 't3']);
    expect(ids(sortEntries(tied, 'source', 'desc'))).toEqual(['t1', 't2', 't3']);
  });

  it('never mutates the input', () => {
    const input = [...ROWS];
    sortEntries(input, 'length', 'desc');
    expect(ids(input)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('nextSort', () => {
  it('cycles a column through asc, desc, and back to the river', () => {
    let s = nextSort('source', null, 'asc');
    expect(s).toEqual({ key: 'source', dir: 'asc' });
    s = nextSort('source', s.key, s.dir);
    expect(s).toEqual({ key: 'source', dir: 'desc' });
    s = nextSort('source', s.key, s.dir);
    expect(s).toEqual({ key: null, dir: 'asc' });
  });

  it('starting another column opens it ascending, whatever the last was', () => {
    expect(nextSort('age', 'source', 'desc')).toEqual({ key: 'age', dir: 'asc' });
  });
});