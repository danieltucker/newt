import { describe, it, expect } from 'vitest';
import {
  tierSections, followedFeedKeys, isFollowedFeed, authorName,
  DiscoverArticle, DiscoverPost,
} from './discover';

const art = (id: string): DiscoverArticle => ({
  kind: 'article', tier: 'sites', id, title: id, url: `https://x.test/${id}`, source: 'X',
  feedUrl: 'https://x.test/feed', following: false, categories: [], pubDate: null,
  snippet: null, imageUrl: null,
});
const post = (id: string, tier: 'following' | 'everyone'): DiscoverPost => ({
  kind: 'post', tier, id, title: id, href: `/u/a/${id}`, snippet: '', tags: [],
  visibility: 'public', author: null, at: null, imageUrl: '',
});

describe('tierSections', () => {
  it('puts a heading where each tier starts, keeping the server’s order', () => {
    const sections = tierSections([art('a1'), art('a2'), post('p1', 'following'), post('p2', 'everyone')]);
    expect(sections.map(s => [s.heading, s.hits.map(h => h.id)])).toEqual([
      ['From sites', ['a1', 'a2']],
      ['From people you follow', ['p1']],
      ['From everyone else', ['p2']],
    ]);
  });

  it('leaves out a tier with nothing in it', () => {
    expect(tierSections([art('a1'), post('p2', 'everyone')]).map(s => s.tier))
      .toEqual(['sites', 'everyone']);
  });

  it('draws what arrived rather than regrouping it', () => {
    // A tier that came back after another had started gets its own heading,
    // not a quiet move up the page.
    const sections = tierSections([post('p1', 'everyone'), art('a1')]);
    expect(sections.map(s => s.tier)).toEqual(['everyone', 'sites']);
  });

  it('is empty for no results', () => {
    expect(tierSections([])).toEqual([]);
  });
});

describe('isFollowedFeed', () => {
  const followed = followedFeedKeys([{ url: 'https://www.x.test/feed/' }]);

  it('matches however the address is spelled', () => {
    expect(isFollowedFeed('http://x.test/feed', followed)).toBe(true);
  });

  it('is false for a feed not followed, and for no feed at all', () => {
    expect(isFollowedFeed('https://y.test/feed', followed)).toBe(false);
    expect(isFollowedFeed('', followed)).toBe(false);
  });

  it('trusts the server when it said so', () => {
    expect(isFollowedFeed('https://y.test/feed', followed, true)).toBe(true);
  });
});

describe('authorName', () => {
  it('prefers the name, and falls back to the handle', () => {
    const base = { id: '1', username: 'ada', avatar: '' };
    expect(authorName({ ...base, firstName: 'Ada', lastName: 'Lovelace' })).toBe('Ada Lovelace');
    expect(authorName({ ...base, firstName: '', lastName: '' })).toBe('@ada');
  });
});
