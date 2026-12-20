/**
 * What the navigation rail offers, and which row is the one you're looking at.
 *
 * The rail is your content's doors. Settings and sign-out stay in the avatar
 * menu - see shellNav for that side of it. The Pond brand review added one
 * amendment to that split: the rail grows an identity footer (your avatar,
 * your name, the admin shield) - see ShellRail - because a sidebar with the
 * app's whole face missing at the bottom reads as unfinished. Destinations
 * still live in exactly one of the two places; the footer is an entry point,
 * not a second menu.
 *
 * Separate from the rail component for the same reason shellNav is separate
 * from ShellBar: what appears is conditional (Ask needs a model, Reading needs
 * somewhere to open) and which row highlights is a matching problem, and both
 * are worth testing without mounting a rail.
 *
 * Icons are not here. They are JSX and this is a .ts file, but that split is
 * also the right one: which places exist is a rule, what they look like is the
 * rail's business — the same division shellNav already draws.
 */

import { ASK_PATH, isAskPath } from './askUrl';
import { EXPLORE_PATH, isExplorePath } from './exploreUrl';

export interface RailPlace {
  /** Stable key; also what the rail keys its icon off. */
  id: string;
  label: string;
  /** Where the row navigates. Present when the row goes somewhere... */
  href?: string;
  /** ...or this, when the row opens a surface in place instead: Reading opens
   *  the list room over whatever is under it, which has no address. Exactly
   *  one of the two performs; the rail checks run first. */
  run?: () => void;
}

/**
 * The destinations, in rail order: the design board's order - Today, Reading,
 * Posts, Ask - with Explore kept after them. It was second once, as the other
 * half of reading; the board made Reading that half, so Explore moved to the
 * foot as the discovery door it now is.
 *
 * A row that navigates nowhere is worse than a row that isn't there: Reading
 * appears only when the caller hands it somewhere to open.
 */
export function railPlaces(opts: {
  hasModel?: boolean;
  /** Opens the reading-list room. Its presence is what puts the row there. */
  onOpenReading?: () => void;
} = {}): RailPlace[] {
  const places: RailPlace[] = [
    { id: 'today', label: 'Today', href: '/' },
  ];
  if (opts.onOpenReading) {
    places.push({ id: 'reading', label: 'Reading', run: opts.onOpenReading });
  }
  // The blog manager, drafts included - not the profile's public Posts tab.
  // Same distinction the avatar menu already draws.
  places.push({ id: 'posts', label: 'Posts', href: '/blog' });
  // Gated exactly as the avatar menu gates it: a row leading to "you need to
  // set this up first" is an advert, and the rail is for where you can go.
  if (opts.hasModel) places.push({ id: 'ask', label: 'Ask', href: ASK_PATH });
  // Discovery, for everyone, at the foot: coming back with something is the
  // main road; going out to look is the side road.
  places.push({ id: 'explore', label: 'Explore', href: EXPLORE_PATH });
  return places;
}

/**
 * Which row to light up for a pathname, or null for somewhere the rail doesn't
 * name.
 *
 * Null is a real answer and the common one: a profile, a post, a site page or a
 * tag hub is somewhere you arrived from a link, and lighting up Today because
 * nothing else matched would tell the reader they are somewhere they are not.
 *
 * Settings and the admin console return null too, and that is the point rather
 * than an omission. They are not in the rail - they belong to the avatar menu,
 * on the other side of the line between your content and your account - so
 * there is no row for them to light.
 *
 * Reading never lights: it is a room opened over wherever you were, not a
 * place the path names.
 *
 * Matching is by prefix where the place owns a subtree - /blog/new and
 * /blog/<id> are both Posts - and exact where it does not. Today is the only
 * exact match, because '/' is a prefix of everything.
 */
export function activeRailPlace(path: string): string | null {
  if (path === '/' || path === '') return 'today';
  if (path === '/blog' || path.startsWith('/blog/')) return 'posts';
  if (isExplorePath(path)) return 'explore';
  if (isAskPath(path)) return 'ask';
  if (path === '/reading' || path === '/reading/') return 'reading';
  return null;
}