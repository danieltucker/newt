import { describe, it, expect } from 'vitest';
import { buildEdition } from './edition';

interface Story { id: string; imageUrl?: string | null; readTime?: number | null }
const ids = (list: Story[]) => list.map(s => s.id);

const NOW = new Date(2026, 11, 18, 15, 0); // mid-afternoon

describe('buildEdition', () => {
  it('names the edition for the hour', () => {
    const word = (h: number) => buildEdition<Story>([], new Date(2026, 11, 18, h, 0)).word;
    expect(word(7)).toBe('morning');
    expect(word(11)).toBe('morning');
    expect(word(12)).toBe('afternoon');
    expect(word(17)).toBe('afternoon');
    expect(word(18)).toBe('evening');
    expect(word(23)).toBe('evening');
  });

  it('leads with the newest story that brought a picture, else the newest', () => {
    const stories: Story[] = [
      { id: 'text-first' },
      { id: 'pic-second', imageUrl: 'https://x/img.jpg' },
      { id: 'pic-third', imageUrl: 'https://x/y.jpg' },
    ];
    const ed = buildEdition(stories, NOW);
    expect(ed.lead?.id).toBe('pic-second');
    expect(ids(ed.latest)).toEqual(['text-first', 'pic-third']);
  });

  it('never repeats a story across columns', () => {
    const stories: Story[] = [
      { id: 'a', imageUrl: 'x' }, { id: 'b', readTime: 2 }, { id: 'c', readTime: 9 },
      { id: 'd', readTime: 1 }, { id: 'e' },
    ];
    const ed = buildEdition(stories, NOW);
    const all = [ed.lead, ...ed.quick, ...ed.latest].filter(Boolean) as Story[];
    expect(new Set(all.map(s => s.id)).size).toBe(all.length);
    expect([...ids(ed.quick), ...ids(ed.latest), ed.lead!.id].sort()).toEqual(['a', 'b', 'c', 'd', 'e'].sort());
  });

  it('fills Quick reads with the shortest stories first, up to four', () => {
    const stories: Story[] = [
      { id: 'l1', readTime: 8 }, { id: 's1', readTime: 2 }, { id: 's2', readTime: 1 },
      { id: 's3', readTime: 5 }, { id: 's4', readTime: 3 }, { id: 's5', readTime: 4 },
      { id: 'unknown' },
    ];
    const ed = buildEdition(stories, NOW);
    // Four shortest of the five known-length ones; the unknown-time story is
    // not a quick read because its length is not knowable.
    expect(ids(ed.quick)).toEqual(['s2', 's1', 's4', 's5']);
    expect(ids(ed.latest)).toContain('unknown');
  });

  it('caps Latest so the column stays a column', () => {
    const many: Story[] = Array.from({ length: 20 }, (_, i) => ({ id: `m${i}` }));
    const ed = buildEdition(many, NOW);
    expect(ed.latest.length).toBeLessThanOrEqual(10);
  });

  it('handles an empty river and a one-story river', () => {
    const empty = buildEdition<Story>([], NOW);
    expect(empty.lead).toBeNull();
    expect(empty.quick).toEqual([]);
    expect(empty.latest).toEqual([]);
    const soloStories: Story[] = [{ id: 'only' }];
    const solo = buildEdition(soloStories, NOW);
    expect(solo.lead?.id).toBe('only');
    expect(solo.latest).toEqual([]);
  });
});