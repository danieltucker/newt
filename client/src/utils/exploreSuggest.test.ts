import { describe, it, expect } from 'vitest';
import type { SuggestedFeed } from '../types';
import { suggestFor, becauseLine, rateLabel, packRate, searchDirectory } from './exploreSuggest';
import { canonicalFeedUrl } from './feedKey';

const byUrls = (urls: Set<string>) => (f: SuggestedFeed) => urls.has(canonicalFeedUrl(f.url));

const feed = (name: string, category: string, extra: Partial<SuggestedFeed> = {}): SuggestedFeed => ({
  name, category, url: `https://${name.toLowerCase().replace(/\W/g, '')}.test/feed`,
  site: `${name.toLowerCase().replace(/\W/g, '')}.test`, blurb: '', ...extra,
});

const dir = [
  feed('The Verge', 'Tech'), feed('TechCrunch', 'Tech'), feed('Wired', 'Tech'),
  feed('Lobsters', 'Programming'), feed('Julia Evans', 'Programming'),
  feed('BBC News', 'News'), feed('NPR', 'News'),
  feed('Daring Fireball', 'Tech'),
];

describe('suggestFor', () => {
  it('draws from the shelves you follow most, and names what you follow there', () => {
    const followed = new Set([dir[0], dir[7], dir[3]].map(f => canonicalFeedUrl(f.url)));
    const s = suggestFor(dir, byUrls(followed));
    expect(s.feeds.map(f => f.name)).toEqual(['TechCrunch', 'Wired', 'Julia Evans']);
    expect(s.because).toEqual(['The Verge', 'Daring Fireball']);
  });

  it('asks the predicate, so a site followed through another feed counts', () => {
    const s = suggestFor(dir, f => f.name === 'BBC News');
    expect(s.feeds.map(f => f.name)).toEqual(['NPR']);
    expect(s.because).toEqual(['BBC News']);
  });

  it('falls back to the head of each shelf, with no reason, for a new reader', () => {
    const s = suggestFor(dir, () => false);
    expect(s.feeds.map(f => f.name)).toEqual(['The Verge', 'Lobsters', 'BBC News']);
    expect(becauseLine(s.because)).toBe('A few good places to start');
  });
});

describe('rates', () => {
  it('reads the way the board writes them', () => {
    expect(rateLabel(undefined)).toBeUndefined();
    expect(rateLabel(25.4)).toBe('about 25 a day');
    expect(rateLabel(1)).toBe('about 1 a day');
    expect(rateLabel(0.43)).toBe('3 a week');
    expect(rateLabel(0.14)).toBe('weekly');
    expect(rateLabel(0)).toBe('rarely');
  });

  it('totals a pack over the sites that have a count', () => {
    const [a, b] = dir;
    expect(packRate([a, b], { [a.url]: 5.2, [b.url]: 3 })).toBe('about 8 posts a day');
    expect(packRate([a, b], {})).toBeUndefined();
    expect(packRate([a], { [a.url]: 0.1 })).toBe('about 1 post a week');
  });
});

describe('searchDirectory', () => {
  it('needs every word, and puts name matches first', () => {
    const d = [
      feed('Polygon', 'Gaming', { blurb: 'Games and the verge of culture' }),
      feed('The Verge', 'Tech', { blurb: 'Gadgets' }),
    ];
    expect(searchDirectory(d, 'verge').map(f => f.name)).toEqual(['The Verge', 'Polygon']);
    expect(searchDirectory(d, 'verge gadgets').map(f => f.name)).toEqual(['The Verge']);
    expect(searchDirectory(d, '  ')).toEqual([]);
  });
});
