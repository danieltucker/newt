import { describe, it, expect } from 'vitest';
import { groupByDay } from './feedDay';

// A fixed "now" so Today and Yesterday are facts, not accidents of the run
// clock: Friday 18 December 2026, mid-morning local.
const NOW = new Date(2026, 11, 18, 10, 30);

// Instants built from LOCAL parts, so every assertion below holds on any
// machine timezone - a literal "...Z" timestamp would land on a different
// local day depending on where the suite runs.
const at = (daysAgo: number, hour = 9) =>
  new Date(2026, 11, 18 - daysAgo, hour, 30).toISOString();

interface Story { title: string; pubDate?: string | null }
const dates = (s: Story) => s.pubDate;
const titles = (g: { items: Story[] }) => g.items.map(i => i.title);

describe('groupByDay', () => {
  it('names today and yesterday the way people say them, and dates the rest', () => {
    const groups = groupByDay<Story>([
      { title: 'a', pubDate: at(0) },
      { title: 'b', pubDate: at(1) },
      { title: 'c', pubDate: at(3) },
    ], dates, NOW);
    // Three days back from a Friday is a Tuesday.
    expect(groups.map(g => g.label)).toEqual(['Today', 'Yesterday', 'Tuesday, 15 Dec']);
  });

  it('judges days on the reader\'s local calendar, not UTC', () => {
    // 23:30 last night vs half past midnight: one day apart however the UTC
    // clock reads at either moment.
    const lateTonight = new Date(2026, 11, 17, 23, 30).toISOString();
    const justNow = new Date(2026, 11, 18, 0, 30).toISOString();
    const groups = groupByDay<Story>([
      { title: 'late', pubDate: lateTonight },
      { title: 'now', pubDate: justNow },
    ], dates, NOW);
    expect(groups.map(g => g.label)).toEqual(['Yesterday', 'Today']);
  });

  it('keeps the server\'s order and never opens a second group for a day', () => {
    const groups = groupByDay<Story>([
      { title: 'newest', pubDate: at(0, 9) },
      { title: 'older-yesterday', pubDate: at(1, 9) },
      // Same day again further down: favorites weighting can interleave like
      // this. It joins its first group instead of splitting the day in two.
      { title: 'today-again', pubDate: at(0, 2) },
    ], dates, NOW);
    expect(groups).toHaveLength(2);
    expect(titles(groups[0])).toEqual(['newest', 'today-again']);
    expect(titles(groups[1])).toEqual(['older-yesterday']);
  });

  it('puts undated articles in one trailing Earlier group, order intact', () => {
    const groups = groupByDay<Story>([
      { title: 'dated', pubDate: at(0) },
      { title: 'no-date' },
      { title: 'garbage', pubDate: 'not-a-date' },
      { title: 'nullish', pubDate: null },
    ], dates, NOW);
    expect(groups).toHaveLength(2);
    expect(groups[1].key).toBe('undated');
    expect(groups[1].label).toBe('Earlier');
    expect(titles(groups[1])).toEqual(['no-date', 'garbage', 'nullish']);
  });

  it('carries the year when the day is not in this one', () => {
    const lastYear = new Date(2025, 11, 18, 9, 0).toISOString();
    const groups = groupByDay<Story>([
      { title: 'last-year', pubDate: lastYear },
    ], dates, NOW);
    expect(groups[0].label).toMatch(/2025$/);
  });

  it('handles an empty river without complaint', () => {
    expect(groupByDay<Story>([], dates, NOW)).toEqual([]);
  });

  it('gives every group a key that survives React list keys', () => {
    const groups = groupByDay<Story>([
      { title: 'a', pubDate: at(0) },
      { title: 'b', pubDate: at(1) },
      { title: 'c' },
    ], dates, NOW);
    const keys = groups.map(g => g.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
import { timeBandOf, TIME_BAND_LABEL } from './feedDay';

describe('timeBandOf', () => {
  const atHour = (h: number) => new Date(2026, 11, 18, h, 30).toISOString();

  it('cuts the bands where the day changes, not where the clock ticks', () => {
    expect(timeBandOf(atHour(4))).toBe('night');   // small hours
    expect(timeBandOf(atHour(5))).toBe('morning');
    expect(timeBandOf(atHour(11))).toBe('morning');
    expect(timeBandOf(atHour(12))).toBe('afternoon');
    expect(timeBandOf(atHour(16))).toBe('afternoon');
    expect(timeBandOf(atHour(17))).toBe('evening');
    expect(timeBandOf(atHour(21))).toBe('evening');
    expect(timeBandOf(atHour(22))).toBe('night');  // late ones join the quiet
    expect(timeBandOf(atHour(23))).toBe('night');
  });

  it('returns null for anything unparseable, and names every band', () => {
    expect(timeBandOf(null)).toBeNull();
    expect(timeBandOf('nonsense')).toBeNull();
    for (const band of ['night', 'morning', 'afternoon', 'evening'] as const) {
      expect(TIME_BAND_LABEL[band]).toBeTruthy();
    }
  });
});
