// The small amount of state the signed-out welcome keeps, and none of it is a
// cookie.
//
// Three things:
//
//   - whether this browser has seen "What is Newt?", so it opens on its own
//     once and never again (localStorage, because "once" should survive a
//     closed tab);
//   - the sites a visitor tried to follow on the front page before they had an
//     account, so the feed picker after signup can have them already ticked
//     (sessionStorage: it is a hand-off within one visit, not a preference);
//   - that the account was created a moment ago in this tab, so the feed picker
//     can present itself as step two of signing up rather than as a pop-up
//     nobody asked for (sessionStorage, for the same reason).
//
// Every access is wrapped. Private browsing and full storage throw on write,
// and none of this is worth breaking the page over: the worst case is the
// about box opening a second time, or a picker with nothing pre-ticked.

import { canonicalFeedUrl } from './feedKey';

const ABOUT_SEEN = 'newt:aboutSeen';
const FOLLOW_INTENTS = 'newt:followIntents';
const JUST_SIGNED_UP = 'newt:justSignedUp';
/** Enough for anyone working down a page; a bound on what a tab can store. */
const MAX_INTENTS = 20;

function read(store: () => Storage, key: string): string | null {
  try { return store().getItem(key); } catch { return null; }
}
function write(store: () => Storage, key: string, value: string | null): void {
  try {
    if (value === null) store().removeItem(key);
    else store().setItem(key, value);
  } catch { /* see the note at the top */ }
}
const local = () => localStorage;
const session = () => sessionStorage;

export function hasSeenAbout(): boolean {
  return read(local, ABOUT_SEEN) === '1';
}

export function markAboutSeen(): void {
  write(local, ABOUT_SEEN, '1');
}

/** Remember a feed the visitor tried to follow. Newest last, no repeats. */
export function rememberFollowIntent(feedUrl: string): void {
  const list = followIntents().filter(u => u !== feedUrl);
  list.push(feedUrl);
  write(session, FOLLOW_INTENTS, JSON.stringify(list.slice(-MAX_INTENTS)));
}

/** The feeds the visitor tried to follow while signed out, oldest first. */
export function followIntents(): string[] {
  const raw = read(session, FOLLOW_INTENTS);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === 'string') : [];
  } catch {
    return [];
  }
}

export function clearFollowIntents(): void {
  write(session, FOLLOW_INTENTS, null);
}

export function markJustSignedUp(): void {
  write(session, JUST_SIGNED_UP, '1');
}

export function isJustSignedUp(): boolean {
  return read(session, JUST_SIGNED_UP) === '1';
}

export function clearJustSignedUp(): void {
  write(session, JUST_SIGNED_UP, null);
}

/**
 * Which of the directory's feeds to tick in advance: the ones the visitor
 * tried to follow on the front page. Matched on the canonical form, so a
 * respelled address (a trailing slash, a www.) still finds its entry. Returns
 * the directory's own spellings, since those are what the picker keys on.
 */
export function preselectedFeeds(directoryUrls: string[], intents: string[]): string[] {
  if (intents.length === 0) return [];
  const wanted = new Set(intents.map(canonicalFeedUrl));
  return directoryUrls.filter(u => wanted.has(canonicalFeedUrl(u)));
}
