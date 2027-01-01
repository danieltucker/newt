import { describe, it, expect } from 'vitest';
import { buildEdition, isComic } from './edition';

interface Story { id: string; imageUrl?: string | null; readTime?: number | null; categories?: string[] }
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
    expect(buildEdition(stories, NOW).lead?.id).toBe('pic-second');
    expect(buildEdition<Story>([{ id: 'a' }, { id: 'b' }], NOW).lead?.id).toBe('a');
  });

  it('puts the next two under the lead and the next five in Latest', () => {
    const stories: Story[] = Array.from({ length: 10 }, (_, i) => ({ id: `s${i}` }));
    const ed = buildEdition(stories, NOW);
    expect(ed.lead?.id).toBe('s0');
    expect(ids(ed.seconds)).toEqual(['s1', 's2']);
    expect(ids(ed.latest)).toEqual(['s3', 's4', 's5', 's6', 's7']);
    expect(ids(ed.rest)).toEqual(['s8', 's9']);
  });

  it('fills Quick reads with the shortest stories first, up to four', () => {
    const stories: Story[] = [
      { id: 'l1', readTime: 8 }, { id: 's1', readTime: 2 }, { id: 's2', readTime: 1 },
      { id: 's3', readTime: 5 }, { id: 's4', readTime: 3 }, { id: 's5', readTime: 4 },
      { id: 'unknown' },
    ];
    const ed = buildEdition(stories, NOW);
    // The lead is l1 (the newest, no pictures here); the unknown-length story
    // is never a quick read because its length is not knowable.
    expect(ed.lead?.id).toBe('l1');
    expect(ids(ed.quick)).toEqual(['s2', 's1', 's4', 's5']);
    expect(ids(ed.quick)).not.toContain('unknown');
  });

  it('boxes the newest comic, and leaves the box out when there is none', () => {
    const stories: Story[] = [
      { id: 'a', imageUrl: 'x' }, { id: 'strip', categories: ['Comics'] }, { id: 'b' },
      { id: 'older-strip', categories: ['xkcd'] },
    ];
    const ed = buildEdition(stories, NOW);
    expect(ed.comic?.id).toBe('strip');
    expect(buildEdition<Story>([{ id: 'a' }], NOW).comic).toBeNull();
  });

  it('lets a lone comic lead rather than leaving the page empty', () => {
    const ed = buildEdition<Story>([{ id: 'strip', categories: ['Comic'] }], NOW);
    expect(ed.lead?.id).toBe('strip');
    expect(ed.comic).toBeNull();
  });

  it('never repeats a story anywhere on the page', () => {
    const stories: Story[] = [
      { id: 'a', imageUrl: 'x' }, { id: 'b', readTime: 2 }, { id: 'c', readTime: 9 },
      { id: 'd', readTime: 1, categories: ['Comics'] }, { id: 'e' }, { id: 'f' },
      ...Array.from({ length: 12 }, (_, i) => ({ id: `m${i}` })),
    ];
    const ed = buildEdition(stories, NOW);
    const all = [ed.lead, ed.comic, ...ed.seconds, ...ed.quick, ...ed.latest, ...ed.rest].filter(Boolean) as Story[];
    expect(new Set(all.map(s => s.id)).size).toBe(all.length);
    expect(all.length).toBe(stories.length);
  });

  it('handles an empty river and a one-story river', () => {
    const empty = buildEdition<Story>([], NOW);
    expect(empty.lead).toBeNull();
    expect(empty.quick).toEqual([]);
    expect(empty.latest).toEqual([]);
    const solo = buildEdition<Story>([{ id: 'only' }], NOW);
    expect(solo.lead?.id).toBe('only');
    expect(solo.latest).toEqual([]);
  });
});

describe('isComic', () => {
  it('recognises the usual ways feeds tag a comic', () => {
    expect(isComic({ categories: ['Comics'] })).toBe(true);
    expect(isComic({ categories: ['xkcd'] })).toBe(true);
    expect(isComic({ categories: ['Comic strip'] })).toBe(true);
    expect(isComic({ categories: ['Economics'] })).toBe(false);
    expect(isComic({})).toBe(false);
  });

  it('leaves the front page alone when more stories load', () => {
    const first: Story[] = Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, readTime: 5 }));
    const more: Story[] = [{ id: 'strip', categories: ['Comics'] }, { id: 'quick', readTime: 1 }];
    const before = buildEdition(first, NOW);
    const after = buildEdition([...first, ...more], NOW, first.length);
    expect({ ...after, rest: null }).toEqual({ ...before, rest: null });
    expect(ids(after.rest)).toEqual([...ids(before.rest), 'strip', 'quick']);
  });
});
