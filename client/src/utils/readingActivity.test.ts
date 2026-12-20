import { describe, it, expect } from 'vitest';
import {
  buildMonthGrid, monthRange, monthKeyOf, monthLabel, shiftMonth,
  activitySummaryText, type ActivityDay,
} from './readingActivity';

// A fixed "today": 15 December 2026. Month math is anchored to this so the
// tests assert calendar facts, not run-day accidents.
const TODAY = '2026-12-15';

describe('monthRange / monthKeyOf / shiftMonth', () => {
  it('bounds a month inclusively, leap February included', () => {
    expect(monthRange(2026, 11)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthRange(2024, 1).to).toBe('2024-02-29'); // 2024 is a leap year
    expect(monthRange(2026, 1).to).toBe('2026-02-28');
  });

  it('steps months across year boundaries in both directions', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(monthKeyOf(2026, 11)).toBe('2026-12');
    expect(monthLabel(2026, 11)).toBe('December 2026');
  });
});

describe('buildMonthGrid', () => {
  it('lays December 2026 out Tuesday-first with blanks, 31 days', () => {
    // 1 Dec 2026 was a Tuesday: two leading blanks, then the month. The tail
    // days are past the fixed "today", so they arrive as future blanks.
    const grid = buildMonthGrid([], '2026-12', TODAY);
    expect(grid.leadBlanks).toBe(2);
    expect(grid.cells).toHaveLength(2 + 31);
    expect(grid.cells[2]).toMatchObject({ date: '2026-12-01', day: 1, level: 0 });
    expect(grid.cells[grid.cells.length - 1]).toMatchObject({ day: 31, date: null, future: true });
  });

  it('marks days after today as future blanks, never data', () => {
    const grid = buildMonthGrid([{ date: '2026-12-20', count: 5 }], '2026-12', TODAY);
    const twentieth = grid.cells.find(c => c.day === 20);
    expect(twentieth).toMatchObject({ date: null, count: 0, level: 0, future: true });
    expect(grid.total).toBe(0);
    expect(grid.activeDays).toBe(0);
  });

  it('counts only days inside the viewed month', () => {
    const grid = buildMonthGrid([
      { date: '2026-11-30', count: 9 }, // last month: not this grid's business
      { date: '2026-12-10', count: 3 },
    ], '2026-12', TODAY);
    expect(grid.total).toBe(3);
    expect(grid.activeDays).toBe(1);
    expect(grid.peak).toBe(3);
  });

  it('ramps relative to the month peak, keeping tiny maxima distinguishable', () => {
    const days: ActivityDay[] = [
      { date: '2026-12-05', count: 1 },
      { date: '2026-12-06', count: 8 },
    ];
    const grid = buildMonthGrid(days, '2026-12', TODAY);
    const levelOf = (day: number) => grid.cells.find(c => c.day === day)?.level;
    // peak 8 -> cuts at 2/4/6: the lone read is step 1, the peak step 4.
    expect(levelOf(5)).toBe(1);
    expect(levelOf(6)).toBe(4);
  });

  it('never lets two steps collide when the peak is small', () => {
    const grid = buildMonthGrid([
      { date: '2026-12-05', count: 1 },
      { date: '2026-12-06', count: 2 },
    ], '2026-12', TODAY);
    const levelOf = (day: number) => grid.cells.find(c => c.day === day)?.level as number;
    expect(levelOf(5)).toBeLessThan(levelOf(6));
  });

  it('ignores malformed rows without throwing', () => {
    const grid = buildMonthGrid([
      { date: 'not-a-date', count: 5 },
      { date: '2026-12-10', count: 0 },
      { date: '2026-12-10', count: -3 },
      { date: '2026-12-11', count: 2 },
    ], '2026-12', TODAY);
    expect(grid.total).toBe(2);
    expect(grid.activeDays).toBe(1);
  });
});

describe('activitySummaryText', () => {
  it('counts an empty month in its own words', () => {
    const empty = buildMonthGrid([], '2026-12', TODAY);
    expect(activitySummaryText(empty, 'December 2026')).toMatch(/Nothing read in December 2026/);
  });

  it('names totals, days and the busiest day - the honest range', () => {
    const grid = buildMonthGrid([
      { date: '2026-12-10', count: 4 },
      { date: '2026-12-11', count: 2 },
      { date: '2026-12-12', count: 1 },
    ], '2026-12', TODAY);
    const text = activitySummaryText(grid, 'December 2026');
    expect(text).toContain('7 articles');
    expect(text).toContain('across 3 days');
    expect(text).toContain('Busiest day: 4');
  });
});