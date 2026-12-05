import { describe, it, expect } from 'vitest';
import { encodeFavorites, decodeFavorites, currentFavorites, favoritesOptions, FavoritesPick } from './favoritesFilter';

describe('encode / decode', () => {
  it.each<FavoritesPick>([
    { kind: 'sites' }, { kind: 'tags' }, { kind: 'site', id: 'abc' }, { kind: 'tag', tag: 'Apple TV' },
  ])('round-trips %o', pick => {
    expect(decodeFavorites(encodeFavorites(pick))).toEqual(pick);
  });

  it('reads nothing as nothing', () => {
    expect(decodeFavorites(null)).toBeNull();
    expect(decodeFavorites('site:')).toBeNull();
    expect(decodeFavorites('nonsense')).toBeNull();
  });
});

describe('currentFavorites', () => {
  const base = {
    favoritesScope: false, siteId: null, favoriteSiteIds: new Set(['fav1']),
    favoriteTagsOnly: false, topic: null, topicIsFavorite: false,
  };

  it('is nothing when no favorite filter is set', () => {
    expect(currentFavorites(base)).toBeNull();
  });

  it("doesn't claim a Site filter set to a site that isn't a favorite", () => {
    expect(currentFavorites({ ...base, siteId: 'other' })).toBeNull();
    expect(currentFavorites({ ...base, siteId: 'fav1' })).toEqual({ kind: 'site', id: 'fav1' });
  });

  it("doesn't claim a Topic filter on a tag that isn't a favorite", () => {
    expect(currentFavorites({ ...base, topic: 'rust' })).toBeNull();
    expect(currentFavorites({ ...base, topic: 'rust', topicIsFavorite: true })).toEqual({ kind: 'tag', tag: 'rust' });
  });

  it('reports the broadest when several are on', () => {
    expect(currentFavorites({ ...base, favoritesScope: true, favoriteTagsOnly: true })).toEqual({ kind: 'sites' });
  });
});

describe('favoritesOptions', () => {
  it('lists sites then tags, each led by its all row', () => {
    expect(favoritesOptions([{ id: 'a', name: 'The Verge' }], ['Rust'], 3)).toEqual([
      { value: 'sites', label: 'All favorite sites', section: 'Sites' },
      { value: 'site:a', label: 'The Verge', section: 'Sites' },
      { value: 'tags', label: 'All favorite tags', hint: '3', section: 'Tags' },
      { value: 'tag:Rust', label: 'Rust', section: 'Tags' },
    ]);
  });

  it('leaves out a section with nothing in it', () => {
    expect(favoritesOptions([], ['Rust'], 0).map(o => o.section)).toEqual(['Tags', 'Tags']);
    expect(favoritesOptions([], [], 0)).toEqual([]);
  });
});
