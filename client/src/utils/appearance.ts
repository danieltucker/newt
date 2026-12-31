/**
 * The appearance settings that act on the whole document rather than on one
 * component: the accent, Today's text size and the app's own reduce-motion
 * switch. Each becomes an attribute on <html> that tokens.css reads.
 *
 * They are cached in localStorage as well as stored with the account, for the
 * same reason the theme is: the account's settings arrive a round trip after
 * the first paint, and a page that drew itself in one colour and then turned ember a
 * moment later would make the setting look like a glitch. main.tsx applies the
 * cached copy before React renders; the shell applies the account's copy when
 * it lands and refreshes the cache.
 */

export type Accent = 'fern' | 'ember' | 'mono';
export type TextSize = 's' | 'm' | 'l';

export const ACCENTS: readonly { id: Accent; label: string }[] = [
  // The theme's own: fern by day, starlight by night - see accentLabel. The id
  // predates Night and stays, because it is what accounts have stored.
  { id: 'fern', label: 'Fern' },
  { id: 'ember', label: 'Ember' },
  { id: 'mono', label: 'Mono' },
];

/** What an accent is called in the theme on screen: only the default changes. */
export function accentLabel(accent: Accent, theme: string): string {
  if (accent === 'fern' && theme === 'dark') return 'Starlight';
  return ACCENTS.find(a => a.id === accent)?.label ?? 'Fern';
}

export const TEXT_SIZES: readonly { id: TextSize; label: string; name: string }[] = [
  { id: 's', label: 'S', name: 'Small' },
  { id: 'm', label: 'M', name: 'Medium' },
  { id: 'l', label: 'L', name: 'Large' },
];

export interface Appearance {
  accent: Accent;
  textSize: TextSize;
  reduceMotion: boolean;
}

export const DEFAULT_APPEARANCE: Appearance = { accent: 'fern', textSize: 'm', reduceMotion: false };

const CACHE_KEY = 'appearance';

/** Whatever was stored, held to the three sets. Anything unknown is the default. */
export function resolveAppearance(raw: { accent?: unknown; textSize?: unknown; reduceMotion?: unknown } | null | undefined): Appearance {
  const accent = ACCENTS.some(a => a.id === raw?.accent) ? raw!.accent as Accent : DEFAULT_APPEARANCE.accent;
  const textSize = TEXT_SIZES.some(t => t.id === raw?.textSize) ? raw!.textSize as TextSize : DEFAULT_APPEARANCE.textSize;
  return { accent, textSize, reduceMotion: raw?.reduceMotion === true };
}

/**
 * Writes the attributes. The defaults remove theirs rather than writing
 * "fern" or "m": no attribute is the stylesheet's baseline, so a default
 * account's document is exactly the one every page was built and tested on.
 */
export function applyAppearance(root: HTMLElement, a: Appearance): void {
  setOrClear(root, 'accent', a.accent === 'fern' ? null : a.accent);
  setOrClear(root, 'textSize', a.textSize === 'm' ? null : a.textSize);
  setOrClear(root, 'motion', a.reduceMotion ? 'reduce' : null);
}

function setOrClear(root: HTMLElement, key: string, value: string | null) {
  if (value === null) delete root.dataset[key];
  else root.dataset[key] = value;
}

export function cacheAppearance(storage: Pick<Storage, 'setItem'>, a: Appearance): void {
  try { storage.setItem(CACHE_KEY, JSON.stringify(a)); } catch { /* private mode: the account copy still applies */ }
}

export function readCachedAppearance(storage: Pick<Storage, 'getItem'>): Appearance {
  try { return resolveAppearance(JSON.parse(storage.getItem(CACHE_KEY) ?? 'null')); } catch { return DEFAULT_APPEARANCE; }
}

/**
 * Whether to skip a scripted animation (a smooth scroll, a swipe). The
 * system's preference or Newt's own switch - either is a request for stillness,
 * and neither overrides the other.
 */
export function prefersReducedMotion(): boolean {
  if (typeof document !== 'undefined' && document.documentElement.dataset.motion === 'reduce') return true;
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** The line under Settings' preview: "Light, Fern, Mosaic, Comfortable." */
export function appearanceCaption(parts: { theme: string; accent: Accent; view: string; density: string }): string {
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  return `${cap(parts.theme)}, ${accentLabel(parts.accent, parts.theme)}, ${cap(parts.view)}, ${cap(parts.density)}.`;
}
