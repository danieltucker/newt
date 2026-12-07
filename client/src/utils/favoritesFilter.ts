// The feed's Favorites group: favorite sites and favorite tags in one menu
// (decision log, docs/v2-plan.md, 2026-12-04). It owns no filter state. Each
// choice is a way of setting a filter that already exists, so the Site and
// Topic groups always agree with it. This file is the translation both ways.

export type FavoritesPick =
  | { kind: 'sites' }               // every favorite site (server scope)
  | { kind: 'site'; id: string }    // one site, via the Site filter
  | { kind: 'tags' }                // anything matching a favorite tag
  | { kind: 'tag'; tag: string };   // one tag, via the Topic filter

export function encodeFavorites(pick: FavoritesPick | null): string | null {
  if (!pick) return null;
  switch (pick.kind) {
    case 'sites': return 'sites';
    case 'tags': return 'tags';
    case 'site': return `site:${pick.id}`;
    case 'tag': return `tag:${pick.tag}`;
  }
}

export function decodeFavorites(value: string | null): FavoritesPick | null {
  if (value === 'sites') return { kind: 'sites' };
  if (value === 'tags') return { kind: 'tags' };
  if (value?.startsWith('site:') && value.length > 5) return { kind: 'site', id: value.slice(5) };
  if (value?.startsWith('tag:') && value.length > 4) return { kind: 'tag', tag: value.slice(4) };
  return null;
}

/**
 * What the group shows as selected, read off the filters it drives. The order
 * matters only when several are set at once; the broadest wins, since that's
 * the one the list is actually narrowed by.
 */
export function currentFavorites(f: {
  favoritesScope: boolean;
  siteId: string | null;
  favoriteSiteIds: Set<string>;
  favoriteTagsOnly: boolean;
  topic: string | null;
  topicIsFavorite: boolean;
}): FavoritesPick | null {
  if (f.favoritesScope) return { kind: 'sites' };
  if (f.siteId && f.favoriteSiteIds.has(f.siteId)) return { kind: 'site', id: f.siteId };
  if (f.favoriteTagsOnly) return { kind: 'tags' };
  if (f.topic && f.topicIsFavorite) return { kind: 'tag', tag: f.topic };
  return null;
}

export interface FavoritesOption { value: string; label: string; hint?: string; section: string }

/** The menu: sites first, then tags, each led by its "all" row. Empty sections are left out. */
export function favoritesOptions(
  sites: { id: string; name: string }[],
  tags: string[],
  tagMatches: number,
): FavoritesOption[] {
  return [
    ...(sites.length > 0 ? [
      { value: 'sites', label: 'All favorite sites', section: 'Sites' },
      ...sites.map(s => ({ value: encodeFavorites({ kind: 'site', id: s.id })!, label: s.name, section: 'Sites' })),
    ] : []),
    ...(tags.length > 0 ? [
      { value: 'tags', label: 'All favorite tags', hint: String(tagMatches), section: 'Tags' },
      ...tags.map(t => ({ value: encodeFavorites({ kind: 'tag', tag: t })!, label: t, section: 'Tags' })),
    ] : []),
  ];
}
