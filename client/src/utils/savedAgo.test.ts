import { describe, it, expect } from 'vitest';
import { savedAgo } from './savedAgo';

const NOW = Date.parse('2026-12-20T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

describe('savedAgo', () => {
  it('speaks in days, then weeks, then months, then years', () => {
    expect(savedAgo(daysAgo(0), NOW)).toBe('saved today');
    expect(savedAgo(daysAgo(1), NOW)).toBe('saved yesterday');
    expect(savedAgo(daysAgo(3), NOW)).toBe('saved 3 days ago');
    expect(savedAgo(daysAgo(13), NOW)).toBe('saved 13 days ago');
    expect(savedAgo(daysAgo(14), NOW)).toBe('saved 2 weeks ago');
    expect(savedAgo(daysAgo(45), NOW)).toBe('saved 6 weeks ago');
    expect(savedAgo(daysAgo(90), NOW)).toBe('saved 3 months ago');
    expect(savedAgo(daysAgo(400), NOW)).toBe('saved 1 year ago');
    expect(savedAgo(daysAgo(800), NOW)).toBe('saved 2 years ago');
  });

  it('says nothing about a date it cannot read', () => {
    expect(savedAgo('not a date', NOW)).toBe('');
  });
});
