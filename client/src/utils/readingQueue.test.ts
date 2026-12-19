import { describe, it, expect } from 'vitest';
import {
  parseMinutes, buildQueue, staleCandidates, QUEUE_CAPACITIES, STALE_AFTER_DAYS,
} from './readingQueue';
import type { ReadingListItem } from '../types';

// A pile row with just the fields these functions weigh.
function item(over: Partial<ReadingListItem> & { id: string }): ReadingListItem {
  return {
    url: `https://e/${over.id}`, title: over.id, source: 'example.com', readTime: '',
    tag: '', notes: '', snippet: '', imageUrl: '', inLibrary: false, folderId: null,
    savedAt: '2026-11-01T09:00:00Z', openedAt: null, duplicate: undefined,
    ...over,
  } as ReadingListItem;
}

const ids = (list: ReadingListItem[]) => list.map(i => i.id);

describe('parseMinutes', () => {
  it('reads the feed\'s "N min" strings and nothing else', () => {
    expect(parseMinutes('4 min')).toBe(4);
    expect(parseMinutes('12 minutes read')).toBe(12);
    expect(parseMinutes('')).toBeNull();
    expect(parseMinutes(null)).toBeNull();
    expect(parseMinutes('about a coffee')).toBeNull();
    expect(parseMinutes('-3')).toBeNull();
  });
});

describe('buildQueue', () => {
  const PILE = [
    item({ id: 'a', readTime: '6 min' }),
    item({ id: 'b', readTime: '' }),            // never estimated
    item({ id: 'c', readTime: '4 min' }),
    item({ id: 'd', readTime: '2 min' }),
    item({ id: 'e', readTime: '20 min' }),
  ];

  it('fills a window by skipping what is too big, not by stopping at it', () => {
    // 5-minute window: a(6) skipped for being big, b unknown so out, c(4) in,
    // d(2) would overrun (4+2 > 5) so skipped, e far too big. One story fits.
    const q = buildQueue(PILE, '5');
    expect(ids(q.items)).toEqual(['c']);
    expect(q.usedMinutes).toBe(4);
  });

  it('packs a 15-minute window across the whole pile', () => {
    const q = buildQueue(PILE, '15');
    expect(ids(q.items)).toEqual(['a', 'c', 'd']);
    expect(q.totalMinutes).toBe(12);
  });

  it('never promises an unmeasured story into a window', () => {
    for (const key of ['5', '15', '30']) {
      expect(ids(buildQueue(PILE, key).items)).not.toContain('b');
    }
  });

  it('All carries everything, measured or not', () => {
    const q = buildQueue(PILE, 'all');
    expect(ids(q.items)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(q.totalMinutes).toBe(32);   // b contributes no measurable time
  });

  it('keeps the input order inside the queue', () => {
    const rev = [...PILE].reverse();
    expect(ids(buildQueue(rev, 'all').items)).toEqual(ids(rev));
  });

  it('falls back to All on an unknown capacity key', () => {
    expect(ids(buildQueue(PILE, '90').items)).toEqual(ids(PILE));
  });

  it('handles an empty pile', () => {
    const q = buildQueue([], '15');
    expect(q.items).toEqual([]);
    expect(q.usedMinutes).toBe(0);
  });
});

describe('staleCandidates', () => {
  const NOW = new Date('2026-12-18T12:00:00Z');
  const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000).toISOString();

  it('names only the month-old and never-opened', () => {
    const pile = [
      item({ id: 'fresh-old-read-time', savedAt: daysAgo(40), openedAt: daysAgo(35) }), // read - keep
      item({ id: 'fresh', savedAt: daysAgo(10) }),                                       // too new
      item({ id: 'stale-unopened', savedAt: daysAgo(40) }),                              // name it
      item({ id: 'edge-exact', savedAt: daysAgo(STALE_AFTER_DAYS) }),                    // exactly 30d: kept (strictly older only)
    ];
    expect(ids(staleCandidates(pile, NOW))).toEqual(['stale-unopened']);
  });

  it('counts everything unopened past the threshold when nothing was ever stamped', () => {
    // The pre-column world: every old row counts as never-opened, which the
    // confirmation dialog absorbs and use shrinks.
    const pile = [item({ id: 'old1', savedAt: daysAgo(45) }), item({ id: 'old2', savedAt: daysAgo(60) })];
    expect(ids(staleCandidates(pile, NOW))).toEqual(['old1', 'old2']);
  });

  it('passes an empty pile through silently', () => {
    expect(staleCandidates([], NOW)).toEqual([]);
  });
});

describe('QUEUE_CAPACITIES', () => {
  it('ends in All, whose budget is infinite', () => {
    const last = QUEUE_CAPACITIES[QUEUE_CAPACITIES.length - 1];
    expect(last.key).toBe('all');
    expect(last.minutes).toBe(Infinity);
  });
});