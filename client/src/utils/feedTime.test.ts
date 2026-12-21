import { describe, it, expect } from 'vitest';
import { shortAge, agoLabel, minutesLabel } from './feedTime';

const NOW = Date.parse('2026-12-20T12:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const MIN = 60_000;

describe('shortAge / agoLabel', () => {
  it('counts minutes, hours and days, then gives a date', () => {
    expect(shortAge(ago(30_000), NOW)).toBe('now');
    expect(shortAge(ago(5 * MIN), NOW)).toBe('5m');
    expect(shortAge(ago(3 * 60 * MIN), NOW)).toBe('3h');
    expect(shortAge(ago(2 * 24 * 60 * MIN), NOW)).toBe('2d');
    expect(shortAge(ago(10 * 24 * 60 * MIN), NOW)).toMatch(/^Dec \d+$/);
  });

  it('adds "ago" only to an age, never to a date', () => {
    expect(agoLabel(ago(30_000), NOW)).toBe('just now');
    expect(agoLabel(ago(3 * 60 * MIN), NOW)).toBe('3h ago');
    expect(agoLabel(ago(10 * 24 * 60 * MIN), NOW)).toMatch(/^Dec \d+$/);
  });

  it('says nothing for a missing or broken date', () => {
    expect(shortAge(null, NOW)).toBe('');
    expect(agoLabel('not a date', NOW)).toBe('');
  });
});

describe('minutesLabel', () => {
  it('prints known lengths only', () => {
    expect(minutesLabel(1)).toBe('1 min');
    expect(minutesLabel(6)).toBe('6 min');
    expect(minutesLabel(null)).toBe('');
    expect(minutesLabel(0)).toBe('');
  });
});
