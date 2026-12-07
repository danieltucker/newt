// Routing helpers for the public marketing pages: the section pages at
// /features/<slug>, the full tour at /about, and the self-hosting page at
// /self-hosting.
//
// These are the routes that render the same for a signed-out visitor and a
// signed-in one, so App.tsx matches them ahead of the auth split.

import { SECTION_BY_SLUG, type Section } from '../marketing/sections';

const SELF_HOST_PATH = '/self-hosting';
const ABOUT_PATH = '/about';
const FEATURES_PREFIX = '/features/';

// Section pages that were renamed, and what they are called now. These are
// public URLs that have been linked to and indexed, so an old slug keeps
// opening the page that replaced it rather than falling through to the front
// page. Bookmarks became sites in v2.0.
const SLUG_ALIASES: Record<string, string> = {
  bookmarks: 'sites',
};

// The section a /features/<slug> path names, or null - both for a path that
// isn't a feature page at all and for a slug that names no section, so an old or
// mistyped link falls through to whatever the router would otherwise have shown.
export function parseFeaturePath(pathname: string): Section | null {
  if (!pathname.startsWith(FEATURES_PREFIX)) return null;
  const slug = pathname.slice(FEATURES_PREFIX.length).replace(/\/+$/, '');
  if (!slug || slug.includes('/')) return null;
  return SECTION_BY_SLUG[SLUG_ALIASES[slug] ?? slug] ?? null;
}

export function isSelfHostPath(pathname: string): boolean {
  return pathname.replace(/\/+$/, '') === SELF_HOST_PATH;
}

/**
 * The full landing page. It was the whole of `/` for a signed-out visitor until
 * v2.0, when `/` became the public feed and this content moved behind the
 * "What is Newt?" button. It keeps an address of its own so the links and the
 * search results that pointed at the tour still have somewhere to land.
 */
export function isAboutPath(pathname: string): boolean {
  return pathname.replace(/\/+$/, '') === ABOUT_PATH;
}
