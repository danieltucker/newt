import { describe, it, expect } from 'vitest';
import {
  buildContribGrid, monthRange, activitySummaryText, dayLabel, MONTHS_SHORT,
  type ActivityDay,
} from './readingActivity';

// A fixed "today": 19 December 2026. Calendar math is anchored to this so the
// tests assert calendar facts, not run-day accidents.
const TODAY = '2026-12-19';

describe('monthRange', () => {
  it('bounds a month inclusively, leap February included', () => {
    expect(monthRange(2026, 11)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthRange(2024, 1).to).toBe('2024-02-29');
    expect(monthRange(2026, 1).to).toBe('2026-02-28');
  });
});

describe('buildContribGrid', () => {
  const strip = { from: '2026-06-01', to: TODAY };

  it('lays six months out in whole week columns, Sunday-first', () => {
    // 1 Jun 2026 was a Monday, so the grid starts on the Sunday before it and
    // ends on 19 Dec - a Saturday - giving clean week edges both ends.
    const grid = buildContribGrid([], strip.from, strip.to, TODAY);
    expect(grid.columns).toHaveLength(29);
    for (const col of grid.columns) expect(col.cells).toHaveLength(7);
    // The first column's first cell is 31 May: outside the range, a blank.
    expect(grid.columns[0].cells[0]).toMatchObject({ date: null, day: 31, outside: true });
    // 1 Jun is the second cell of that first column (Monday).
    expect(grid.columns[0].cells[1]).toMatchObject({ date: '2026-06-01', day: 1, outside: false });
  });

  it('labels each month once, on the column where it begins, in order', () => {
    const grid = buildContribGrid([], strip.from, strip.to, TODAY);
    const labels = grid.columns.map(c => c.monthLabel).filter(Boolean);
    expect(labels).toEqual(['Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
  });

  it('paints days after today as blanks and never counts them', () => {
    const grid = buildContribGrid(
      [{ date: '2026-12-25', count: 7 }],
      '2026-12-01', '2026-12-31', TODAY,
    );
    const twentyFifth = grid.columns
      .flatMap(c => c.cells)
      .find(cell => cell.day === 25 && cell.date === null);
    expect(twentyFifth).toMatchObject({ outside: true, count: 0, level: 0 });
    expect(grid.total).toBe(0);
    expect(grid.activeDays).toBe(0);
  });

  it('ignores days outside the requested range entirely', () => {
    const grid = buildContribGrid(
      [{ date: '2026-05-30', count: 9 }, { date: '2026-12-10', count: 3 }],
      strip.from, strip.to, TODAY,
    );
    expect(grid.total).toBe(3);
    expect(grid.activeDays).toBe(1);
    expect(grid.peak).toBe(3);
  });

  it('ramps relative to the range peak, keeping tiny maxima distinguishable', () => {
    const days: ActivityDay[] = [
      { date: '2026-12-05', count: 1 },
      { date: '2026-12-06', count: 8 },
    ];
    const grid = buildContribGrid(days, strip.from, strip.to, TODAY);
    const levelOf = (date: string) => grid.columns.flatMap(c => c.cells).find(c => c.date === date)?.level;
    expect(levelOf('2026-12-05')).toBe(1);
    expect(levelOf('2026-12-06')).toBe(4);
  });

  it('never lets two steps collide when the peak is small', () => {
    const grid = buildContribGrid([
      { date: '2026-12-05', count: 1 },
      { date: '2026-12-06', count: 2 },
    ], strip.from, strip.to, TODAY);
    const levelOf = (date: string) =>
      grid.columns.flatMap(c => c.cells).find(c => c.date === date)?.level as number;
    expect(levelOf('2026-12-05')).toBeLessThan(levelOf('2026-12-06'));
  });

  it('lays a whole year out in about fifty-three week columns', () => {
    const grid = buildContribGrid([], '2026-01-01', '2026-12-31', TODAY);
    expect(grid.columns.length).toBeGreaterThanOrEqual(52);
    expect(grid.columns.length).toBeLessThanOrEqual(54);
    const labels = grid.columns.map(c => c.monthLabel).filter(Boolean);
    expect(labels).toHaveLength(12);
    expect(labels[0]).toBe('Jan');
    expect(labels[11]).toBe('Dec');
  });

  it('ignores malformed rows without throwing', () => {
    const grid = buildContribGrid([
      { date: 'not-a-date', count: 5 },
      { date: '2026-12-10', count: 0 },
      { date: '2026-12-11', count: 2 },
    ], '2026-12-01', '2026-12-31', TODAY);
    expect(grid.total).toBe(2);
    expect(grid.activeDays).toBe(1);
  });
});

describe('activitySummaryText', () => {
  it('counts an empty range in its own words', () => {
    const empty = buildContribGrid([], '2026-12-01', '2026-12-31', TODAY);
    expect(activitySummaryText(empty, 'December 2026')).toMatch(/Nothing read in December 2026/);
  });

  it('names totals, days and the busiest day - the honest range', () => {
    const grid = buildContribGrid([
      { date: '2026-12-10', count: 4 },
      { date: '2026-12-11', count: 2 },
      { date: '2026-12-12', count: 1 },
    ], '2026-12-01', '2026-12-31', TODAY);
    const text = activitySummaryText(grid, 'December 2026');
    expect(text).toContain('7 articles');
    expect(text).toContain('across 3 days');
    expect(text).toContain('Busiest day: 4');
  });
});

describe('dayLabel', () => {
  const grid = buildContribGrid([
    { date: '2026-12-10', count: 12, minutes: 85 },
    { date: '2026-12-11', count: 1 },
  ], '2026-12-01', '2026-12-31', TODAY);
  const on = (date: string) => dayLabel(grid.columns.flatMap(c => c.cells).find(c => c.date === date)!);

  it('says how many and how long', () => {
    expect(on('2026-12-10')).toEqual({ day: 'Thu, Dec 10, 2026', read: '12 articles · about 1 hour 25 min' });
  });

  it('leaves the time off when nothing that day had an estimate', () => {
    expect(on('2026-12-11').read).toBe('1 article');
  });

  it('says so when nothing was read', () => {
    expect(on('2026-12-12').read).toBe('Nothing read');
  });
});

describe('MONTHS_SHORT', () => {
  it('is twelve short names in order', () => {
    expect(MONTHS_SHORT).toHaveLength(12);
    expect(MONTHS_SHORT[0]).toBe('Jan');
  });
});