import { describe, it, expect } from 'vitest';
import {
  siteAddress, siteHost, siteHref, siteColor, siteName, siteFavicon,
  favoriteSites, sitesByFolder, reorderedPositions,
} from './site';
import { deriveColor } from './color';

const site = (over: Record<string, unknown> = {}) => ({
  id: 's', url: 'https://feeds.feedburner.com/TheAtlantic', name: '', title: '', color: null,
  siteDomain: null as string | null, position: 0, feedFolderId: null as string | null,
  favorite: false, favoritedAt: null as string | null, ...over,
});

describe('how a site looks', () => {
  it('falls back to the feed host when there is no site address', () => {
    expect(siteAddress(site())).toBe('feeds.feedburner.com');
    expect(siteHref(site())).toBe('https://feeds.feedburner.com');
  });

  it('opens the site address, path included, not the feed', () => {
    const s = site({ siteDomain: 'github.com/someone', url: 'https://github.com/someone.atom' });
    expect(siteHref(s)).toBe('https://github.com/someone');
    expect(siteHost(s)).toBe('github.com');
    expect(siteFavicon(s)).toBe('/api/v1/util/favicon?domain=github.com');
  });

  it("uses a followed person's avatar instead of the instance favicon", () => {
    expect(siteFavicon({ ...site({ siteDomain: 'newt.page/u/ann' }), iconUrl: '/api/v1/images/abc' })).toBe('/api/v1/images/abc');
  });

  it('keeps plain http for a site that only speaks it', () => {
    const s = site({ siteDomain: 'http://old.example.org/blog' });
    expect(siteHref(s)).toBe('http://old.example.org/blog');
    expect(siteHost(s)).toBe('old.example.org');
  });

  it('derives the tint from the host unless one was chosen', () => {
    expect(siteColor(site({ siteDomain: 'theatlantic.com/ideas' }))).toBe(deriveColor('theatlantic.com'));
    expect(siteColor(site({ color: '#123456' }))).toBe('#123456');
  });

  it('names a site by your name, then its title, then its host', () => {
    expect(siteName(site({ name: 'Mine', title: 'Theirs' }))).toBe('Mine');
    expect(siteName(site({ title: 'The Atlantic' }))).toBe('The Atlantic');
    expect(siteName(site({ siteDomain: 'theatlantic.com' }))).toBe('Theatlantic');
  });
});

describe('favoriteSites', () => {
  it('lists favorites in the order they were favorited', () => {
    const list = [
      site({ id: 'b', favorite: true, favoritedAt: '2026-12-02T00:00:00Z', position: 0 }),
      site({ id: 'x', favorite: false }),
      site({ id: 'a', favorite: true, favoritedAt: '2026-12-01T00:00:00Z', position: 5 }),
    ];
    expect(favoriteSites(list).map(s => s.id)).toEqual(['a', 'b']);
  });
});

describe('sitesByFolder', () => {
  it('groups by folder, unfiled under null, each in position order', () => {
    const groups = sitesByFolder([
      site({ id: '2', feedFolderId: 'f', position: 2 }),
      site({ id: 'u', feedFolderId: null, position: 0 }),
      site({ id: '1', feedFolderId: 'f', position: 1 }),
    ]);
    expect(groups.get('f')!.map(s => s.id)).toEqual(['1', '2']);
    expect(groups.get(null)!.map(s => s.id)).toEqual(['u']);
  });
});

describe('reorderedPositions', () => {
  it("re-deals the folder's own positions rather than numbering from 0", () => {
    const before = [{ id: 'a', position: 4 }, { id: 'b', position: 9 }, { id: 'c', position: 12 }];
    expect(reorderedPositions(before, [{ id: 'c' }, { id: 'a' }, { id: 'b' }])).toEqual([
      { id: 'c', position: 4 }, { id: 'a', position: 9 }, { id: 'b', position: 12 },
    ]);
  });

  it('spreads out duplicate positions so the new order holds', () => {
    const before = [{ id: 'a', position: 0 }, { id: 'b', position: 0 }];
    expect(reorderedPositions(before, [{ id: 'b' }, { id: 'a' }])).toEqual([
      { id: 'b', position: 0 }, { id: 'a', position: 1 },
    ]);
  });
});
