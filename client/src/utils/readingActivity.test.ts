import { describe, it, expect } from 'vitest';
import { buildActivityWeeks, activitySummaryText, type ActivityDay } from './readingActivity';

// A fixed "now": Wednesday 23 December 2026. Week math is anchored to this so
// the tests assert calendar facts, not run-day accidents.
const NOW = new Date(2026, 11, 23, 14, 0);

describe('buildActivityWeeks', () => {
  it('ends with the week holding today, Sundays first, square cells', () => {
    const grid = buildActivityWeeks([], NOW, 4);
    expect(grid.weeks).toHaveLength(4);
    for (const week of grid.weeks) expect(week).toHaveLength(7);
    // Today is Wednesday: row 3 sits in the final column.
    const lastCol = grid.weeks[grid.weeks.length - 1];
    const todayCell = lastCol.find(c => c.date === '2026-12-23');
    expect(todayCell?.row).toBe(3);
    expect(todayCell?.count).toBe(0);
  });

  it('pads the current week with null future cells and counts nothing on them', () => {
    const grid = buildActivityWeeks([{ date: '2026-12-23', count: 2 }], NOW, 3);
    const lastCol = grid.weeks[grid.weeks.length - 1];
    const afterToday = lastCol.filter(c => c.row > 3);
    expect(afterToday.every(c => c.date === null && c.count === 0 && c.level === 0)).toBe(true);
    expect(grid.total).toBe(2);
    expect(grid.activeDays).toBe(1);
    expect(grid.peak).toBe(2);
  });

  it('maps day keys onto their weekday rows across a month boundary', () => {
    // 2026-11-29 was a Sunday; 2026-12-01 a Tuesday.
    const grid = buildActivityWeeks([
      { date: '2026-11-29', count: 1 },
      { date: '2026-12-01', count: 3 },
    ], NOW, 6);
    const all = grid.weeks.flat();
    expect(all.find(c => c.date === '2026-11-29')?.row).toBe(0);
    expect(all.find(c => c.date === '2026-12-01')?.row).toBe(2);
  });

  it('ignores malformed and non-positive rows without throwing', () => {
    const grid = buildActivityWeeks([
      { date: 'not-a-date', count: 5 },
      { date: '2026-12-20', count: 0 },
      { date: '2026-12-20', count: -3 },
      { date: '2026-12-21', count: 2 },
    ], NOW, 3);
    expect(grid.total).toBe(2);
    expect(grid.activeDays).toBe(1);
  });

  it('ramps relative to the reader peak, keeping tiny maxima distinguishable', () => {
    const days: ActivityDay[] = [
      { date: '2026-12-20', count: 1 },   // one read that whole window
      { date: '2026-12-21', count: 1 },
      { date: '2026-12-22', count: 8 },   // the peak day
    ];
    const levels = (d: string) =>
      buildActivityWeeks(days, NOW, 3).weeks.flat().find(c => c.date === d)?.level;
    // peak 8 -> cuts at 2/4/6: a lone read is step 1, half-peak step 3, peak step 4.
    expect(levels('2026-12-20')).toBe(1);
    expect(levels('2026-12-21')).toBe(1);
    expect(levels('2026-12-22')).toBe(4);
  });

  it('never lets two steps collide when the peak is small', () => {
    // Peak 2 -> naive quarters would be 1/1/2; the enforced minimum keeps
    // 1 < 2 < ... distinct instead of painting the same shade twice.
    const grid = buildActivityWeeks([
      { date: '2026-12-20', count: 1 },
      { date: '2026-12-21', count: 2 },
    ], NOW, 3);
    const byDate = Object.fromEntries(grid.weeks.flat().map(c => [c.date, c.level]));
    expect(byDate['2026-12-20']).toBeLessThan(byDate['2026-12-21'] as number);
  });
});

describe('activitySummaryText', () => {
  it('counts an empty history in its own words', () => {
    const empty = buildActivityWeeks([], NOW, 22);
    expect(activitySummaryText(empty, '22 weeks')).toMatch(/No articles opened/);
  });

  it('names totals, days and the busiest day - the honest range (§4.7)', () => {
    const grid = buildActivityWeeks([
      { date: '2026-12-20', count: 4 },
      { date: '2026-12-21', count: 2 },
      { date: '2026-12-22', count: 1 },
    ], NOW, 22);
    const text = activitySummaryText(grid, '22 weeks');
    expect(text).toContain('7 articles');
    expect(text).toContain('across 3 days');
    expect(text).toContain('Busiest day: 4');
  });
});