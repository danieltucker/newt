import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { pickEdition, shortTitle, storedTopics, storeTopics, toggleTopic, topicPhrase } from './frontEdition';

const s = (id: string, source: string, imageUrl: string | null = null) => ({ id, source, imageUrl });
const ids = (list: { id: string }[]) => list.map(i => i.id);

describe('topics', () => {
  beforeEach(() => {
    const map = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('starts on Tech and AI, and remembers what was chosen, nothing included', () => {
    expect(storedTopics()).toEqual(['Tech', 'AI']);
    storeTopics(['Gaming']);
    expect(storedTopics()).toEqual(['Gaming']);
    storeTopics([]);
    expect(storedTopics()).toEqual([]);
  });

  it('reads garbage as the default and drops names the page does not offer', () => {
    localStorage.setItem('newt:frontTopics', '{nope');
    expect(storedTopics()).toEqual(['Tech', 'AI']);
    localStorage.setItem('newt:frontTopics', '["Bookmarks","News"]');
    expect(storedTopics()).toEqual(['News']);
  });

  it('toggles in the page’s order', () => {
    expect(toggleTopic(['AI'], 'Tech')).toEqual(['Tech', 'AI']);
    expect(toggleTopic(['Tech', 'AI'], 'Tech')).toEqual(['AI']);
  });

  it('names what is on', () => {
    expect(topicPhrase([])).toBe('');
    expect(topicPhrase(['Tech'])).toBe('Tech');
    expect(topicPhrase(['AI', 'Tech'])).toBe('Tech and AI');
    expect(topicPhrase(['Tech', 'AI', 'Design'])).toBe('Tech, AI and Design');
    expect(topicPhrase(['Tech', 'AI', 'Design', 'News', 'Culture'])).toBe('Tech, AI and 3 more');
  });
});

describe('pickEdition', () => {
  it('leads with the newest story that has a picture', () => {
    expect(pickEdition([s('1', 'a'), s('2', 'b', 'x'), s('3', 'c', 'x')]).lead?.id).toBe('2');
    expect(pickEdition([s('1', 'a'), s('2', 'b')]).lead?.id).toBe('1');
    expect(pickEdition([])).toEqual({ lead: null, rows: [] });
  });

  it('gives each site one row while there are sites to go round, newest first', () => {
    const { rows } = pickEdition([
      s('1', 'a', 'x'), s('2', 'a'), s('3', 'b'), s('4', 'b'), s('5', 'c'), s('6', 'd'), s('7', 'e'),
    ]);
    expect(ids(rows)).toEqual(['3', '5', '6', '7']);
  });

  it('fills up from the same sites when there are few', () => {
    expect(ids(pickEdition([s('1', 'a', 'x'), s('2', 'a'), s('3', 'b'), s('4', 'b'), s('5', 'a')]).rows))
      .toEqual(['2', '3', '4', '5']);
  });
});

describe('shortTitle', () => {
  it('leaves a short one alone and cuts a long one at a word', () => {
    expect(shortTitle('Short')).toBe('Short');
    expect(shortTitle('A headline, that keeps going', 14)).toBe('A headline…');
  });
});
