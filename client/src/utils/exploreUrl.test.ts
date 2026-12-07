import { describe, it, expect } from 'vitest';
import { isExplorePath, explorePathFor, parseExploreQuery, parseExploreCategory } from './exploreUrl';

describe('isExplorePath', () => {
  it('matches the page, with or without its slash', () => {
    expect(isExplorePath('/explore')).toBe(true);
    expect(isExplorePath('/explore/')).toBe(true);
  });

  it('does not match a thread under the old name, or a neighbour', () => {
    // /explore/<id> was an AI thread and redirects to /ask/<id> - see askUrl.
    expect(isExplorePath('/explore/abc123')).toBe(false);
    expect(isExplorePath('/explorers')).toBe(false);
    expect(isExplorePath('/ask')).toBe(false);
  });
});

describe('explorePathFor', () => {
  it('is the bare page with nothing chosen', () => {
    expect(explorePathFor()).toBe('/explore');
    expect(explorePathFor({ query: '   ' })).toBe('/explore');
  });

  it('round-trips a query, separators and all', () => {
    const path = explorePathFor({ query: 'a=b & c?' });
    expect(parseExploreQuery(path.slice(path.indexOf('?')))).toBe('a=b & c?');
  });

  it('round-trips a category', () => {
    const path = explorePathFor({ category: 'Science & Nature' });
    expect(parseExploreCategory(path.slice(path.indexOf('?')))).toBe('Science & Nature');
  });

  it('lets a search win over a category, so a URL cannot say both', () => {
    const path = explorePathFor({ query: 'looms', category: 'Design' });
    expect(path).toBe('/explore?q=looms');
  });
});

describe('parse', () => {
  it('reads nothing from a bare page', () => {
    expect(parseExploreQuery('')).toBe('');
    expect(parseExploreCategory('')).toBeNull();
    expect(parseExploreCategory('?category=')).toBeNull();
  });
});
