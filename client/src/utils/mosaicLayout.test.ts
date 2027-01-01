import { describe, it, expect } from 'vitest';
import { mosaicColumns, mosaicCells, mosaicRows, placeMosaic, type MosaicInput } from './mosaicLayout';

const story = (id: string, extra: Partial<MosaicInput> = {}): MosaicInput => ({ id, snippet: 'A lead.', ...extra });

describe('mosaicColumns', () => {
  it('holds two columns on a phone and up to four on a desk', () => {
    expect(mosaicColumns(0)).toBe(1);
    expect(mosaicColumns(300)).toBe(1);
    expect(mosaicColumns(366)).toBe(2);
    expect(mosaicColumns(640)).toBe(2);
    expect(mosaicColumns(740)).toBe(3);
    expect(mosaicColumns(1000)).toBe(4);
    expect(mosaicColumns(2400)).toBe(4);
  });
});

describe('mosaicCells', () => {
  const interestOf = (map: Record<string, 0 | 1 | 2>) => (s: MosaicInput) => map[s.id] ?? 0;

  it('gives favorites the width: both signals three, one signal two', () => {
    const items = [story('both'), story('a'), story('b'), story('c'), story('d'), story('one')];
    const cells = mosaicCells(items, { cols: 3, images: true, interest: interestOf({ both: 2, one: 1 }) });
    expect(cells.map(c => c.span)).toEqual([3, 1, 1, 1, 1, 2]);
  });

  it('falls back a size when the grid is too narrow for it', () => {
    const cells = mosaicCells([story('both')], { cols: 2, images: true, interest: () => 2 });
    expect(cells[0].span).toBe(2);
    const single = mosaicCells([story('both')], { cols: 1, images: true, interest: () => 2 });
    expect(single[0].span).toBe(1);
  });

  it('spaces wide cards out so a favorites-only page stays a mixture', () => {
    const items = Array.from({ length: 9 }, (_, i) => story(`f${i}`));
    const cells = mosaicCells(items, { cols: 3, images: true, interest: () => 1 });
    expect(cells.map(c => c.span)).toEqual([2, 1, 1, 1, 2, 1, 1, 1, 2]);
  });

  it('draws art only when there is a picture and images are on', () => {
    const items = [story('pic', { imageUrl: 'https://x/y.jpg' }), story('none')];
    expect(mosaicCells(items, { cols: 3, images: true, interest: () => 0 }).map(c => c.art)).toEqual([true, false]);
    expect(mosaicCells(items, { cols: 3, images: false, interest: () => 0 }).map(c => c.art)).toEqual([false, false]);
  });

  it('shows the lead on long reads, text-only cards and anything wide', () => {
    const items = [
      story('short-pic', { imageUrl: 'x', readTime: 2 }),
      story('long-pic', { imageUrl: 'x', readTime: 7 }),
      story('text', { readTime: 1 }),
      story('no-lead', { snippet: null }),
    ];
    const cells = mosaicCells(items, { cols: 3, images: true, interest: () => 0 });
    expect(cells.map(c => c.lead)).toEqual([false, true, true, false]);
  });
});

describe('placeMosaic', () => {
  const cards = (...list: [string, number][]) => list.map(([id, span]) => ({ id, span }));
  const colsOf = (l: ReturnType<typeof placeMosaic>) => Object.fromEntries(l.places.map(p => [p.id, p.col]));

  it('fills the shortest column, and covers nothing twice', () => {
    const h: Record<string, number> = { a: 10, b: 4, c: 6, d: 5, wide: 8, e: 3 };
    const layout = placeMosaic(cards(['a', 1], ['b', 1], ['c', 1], ['d', 1], ['wide', 2], ['e', 1]), 3, id => h[id], null);
    const at = [...mosaicRows(layout, id => h[id]).values()];
    for (const p of at) for (const q of at) {
      if (p === q) continue;
      const sideBySide = p.col + p.span <= q.col || q.col + q.span <= p.col;
      expect(sideBySide || p.row + h[p.id] <= q.row || q.row + h[q.id] <= p.row, `${p.id} over ${q.id}`).toBe(true);
    }
  });

  it('puts a card in the gap a wide one left, when it fits', () => {
    const h: Record<string, number> = { a: 20, wide: 8, small: 10, tall: 15 };
    const layout = placeMosaic(cards(['a', 1], ['wide', 2], ['small', 1]), 2, id => h[id], null);
    expect(mosaicRows(layout, id => h[id]).get('small')).toMatchObject({ col: 1, row: 0 });
    const no = placeMosaic(cards(['a', 1], ['wide', 2], ['tall', 1]), 2, id => (id === 'tall' ? 21 : h[id]), null);
    expect(mosaicRows(no, id => h[id]).get('tall')!.row).toBe(28);
  });

  it('keeps every card in its column when one above it changes height', () => {
    const list = cards(['a', 1], ['b', 1], ['c', 1], ['d', 1], ['e', 1], ['f', 1]);
    const before = placeMosaic(list, 2, () => 10, null);
    const after = placeMosaic(list, 2, id => (id === 'a' ? 2 : 10), before);
    expect(after.places).toEqual(before.places);
    const was = mosaicRows(before, () => 10);
    const now = mosaicRows(after, id => (id === 'a' ? 2 : 10));
    // Only the column that changed, and only by the change.
    expect(list.map(c => now.get(c.id)!.row - was.get(c.id)!.row)).toEqual([0, 0, -8, 0, -8, 0]);
  });

  it('adds the next page below, never into a gap already scrolled past', () => {
    const page1 = placeMosaic(cards(['a', 1], ['wide', 2]), 2, () => 20, null);
    const page2 = placeMosaic(cards(['a', 1], ['wide', 2], ['late', 1]), 2, () => 20, page1);
    expect(page2.places.slice(0, 2)).toEqual(page1.places);
    expect(mosaicRows(page2, () => 20).get('late')!.row).toBe(40);
  });

  it('starts again for a different list or a different width', () => {
    const one = placeMosaic(cards(['a', 1], ['b', 1]), 2, () => 10, null);
    expect(placeMosaic(cards(['b', 1]), 2, () => 10, one).places).toEqual([{ id: 'b', col: 0, span: 1 }]);
    expect(colsOf(placeMosaic(cards(['a', 1], ['b', 2]), 1, () => 10, one))).toEqual({ a: 0, b: 0 });
  });
});
