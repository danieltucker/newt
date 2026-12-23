// The small amount of state the signed-out welcome keeps, and none of it is a
// cookie.
//
// Three things, all in sessionStorage because each is a hand-off within one
// visit rather than a preference:
//
//   - the sites behind the edition a visitor was reading when they went to sign
//     up, so the site picker afterwards can have them already ticked;
//   - the articles they pressed Save on, so those are on the reading list when
//     they arrive, whether they made an account or signed in to one;
//   - that the account was created a moment ago in this tab, so the picker can
//     present itself as step two of signing up rather than as a pop-up nobody
//     asked for.
//
// Every access is wrapped. Private browsing and full storage throw on write,
// and none of this is worth breaking the page over: the worst case is
// a picker with nothing pre-ticked.

import { canonicalFeedUrl } from './feedKey';

const SAVE_INTENTS = 'newt:saveIntents';
const FOLLOW_INTENTS = 'newt:followIntents';
const JUST_SIGNED_UP = 'newt:justSignedUp';
/** Enough for anyone working down a page; a bound on what a tab can store. */
const MAX_SAVES = 20;

function read(store: () => Storage, key: string): string | null {
  try { return store().getItem(key); } catch { return null; }
}
function write(store: () => Storage, key: string, value: string | null): void {
  try {
    if (value === null) store().removeItem(key);
    else store().setItem(key, value);
  } catch { /* see the note at the top */ }
}
const session = () => sessionStorage;

/**
 * Remember the feeds behind the visitor's edition. Replaces what was there: the
 * edition they left from is the one they want, not every one they tried on.
 */
export function rememberFollowIntents(feedUrls: string[]): void {
  write(session, FOLLOW_INTENTS, feedUrls.length > 0 ? JSON.stringify(feedUrls) : null);
}

/** The feeds behind the edition the visitor signed up from. */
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

/** What the reading list needs to know about an article saved before there was one. */
export interface SaveIntent {
  url: string;
  title: string;
  source: string;
  readTime: string;
  tag: string;
  imageUrl: string;
  snippet: string;
}

/** Remember an article to save once there is an account. Newest last, no repeats. */
export function rememberSaveIntent(article: SaveIntent): void {
  const list = saveIntents().filter(a => a.url !== article.url);
  list.push(article);
  write(session, SAVE_INTENTS, JSON.stringify(list.slice(-MAX_SAVES)));
}

function saveIntents(): SaveIntent[] {
  try {
    const parsed: unknown = JSON.parse(read(session, SAVE_INTENTS) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((a): a is SaveIntent => typeof a?.url === 'string' && typeof a?.title === 'string')
      : [];
  } catch {
    return [];
  }
}

/**
 * The articles waiting to be saved, taken: reading them clears them, so a
 * second mount (StrictMode, or a quick reload) can't save them twice. A save
 * that fails is the caller's to remember again.
 */
export function takeSaveIntents(): SaveIntent[] {
  const list = saveIntents();
  if (list.length > 0) write(session, SAVE_INTENTS, null);
  return list;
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
 * Which of the directory's feeds to tick in advance: the ones behind the
 * edition the visitor signed up from. Matched on the canonical form, so a
 * respelled address (a trailing slash, a www.) still finds its entry. Returns
 * the directory's own spellings, since those are what the picker keys on.
 */
export function preselectedFeeds(directoryUrls: string[], intents: string[]): string[] {
  if (intents.length === 0) return [];
  const wanted = new Set(intents.map(canonicalFeedUrl));
  return directoryUrls.filter(u => wanted.has(canonicalFeedUrl(u)));
}
