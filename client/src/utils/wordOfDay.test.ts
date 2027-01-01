import { describe, it, expect } from 'vitest';
import { WORDS, pastWords, wordOfDay } from './wordOfDay';

describe('wordOfDay', () => {
  it('holds for the whole of a local day and changes at midnight', () => {
    const morning = wordOfDay(new Date(2026, 11, 31, 0, 0, 1));
    expect(wordOfDay(new Date(2026, 11, 31, 23, 59, 59))).toBe(morning);
    expect(wordOfDay(new Date(2027, 0, 1, 0, 0, 1))).not.toBe(morning);
  });

  it('goes through the whole list before repeating', () => {
    const seen = new Set(WORDS.map((_, i) => wordOfDay(new Date(2026, 0, 1 + i)).word));
    expect(seen.size).toBe(WORDS.length);
    expect(wordOfDay(new Date(2026, 0, 1 + WORDS.length))).toBe(wordOfDay(new Date(2026, 0, 1)));
  });

  it('has no word twice, and something to say about each', () => {
    expect(new Set(WORDS.map(w => w.word)).size).toBe(WORDS.length);
    for (const w of WORDS) {
      expect(w.say, w.word).toMatch(/[A-Z]/);
      expect(w.meaning, w.word).toMatch(/\.$/);
      expect(w.origin, w.word).toMatch(/\.$/);
    }
  });

  it('lists the days behind today, newest first, across a month', () => {
    const past = pastWords(new Date(2027, 0, 2, 9), 3);
    expect(past.map(p => p.date.getDate())).toEqual([1, 31, 30]);
    expect(past[1].word).toBe(wordOfDay(new Date(2026, 11, 31)));
    expect(past.map(p => p.word)).not.toContain(wordOfDay(new Date(2027, 0, 2)));
  });
});
