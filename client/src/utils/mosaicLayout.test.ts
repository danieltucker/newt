import { describe, it, expect } from 'vitest';
import { mosaicColumns, mosaicCells, type MosaicInput } from './mosaicLayout';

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
