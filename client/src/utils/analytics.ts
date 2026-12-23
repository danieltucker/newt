import { apiFetch, beforeIdentityChange } from '../services/api';

// First-party analytics, the client half. server/src/lib/analytics.ts has the
// rules; this file's job is to never send anything those rules would refuse.
//
//   - A page is sent as a route template ("/u/:user"), never the real address,
//     so a name, an id or a domain in the URL never leaves the browser.
//   - Do Not Track and Global Privacy Control stop everything here, before a
//     request is made. The server checks the headers again.
//   - No cookie and no storage. Nothing about a visitor is kept on their device.
//   - Events wait about a second and go together, in one request, with
//     `keepalive` so the last of them survive the page being closed. Not
//     sendBeacon: a beacon can't carry the Authorization header, and then a
//     signed-in reader's events would arrive as a stranger's.

// Mirrors PATH_TEMPLATES in server/src/lib/analytics.ts. The server test
// reads this list out of this file and fails if the two differ.
export const PATH_TEMPLATES = [
  '/', '/about', '/self-hosting', '/signin', '/signup',
  '/features/sites', '/features/feeds', '/features/explore', '/features/reading',
  '/features/notes', '/features/blog', '/features/together', '/features/ask',
  '/explore', '/ask', '/ask/:id', '/search', '/settings', '/admin',
  '/blog', '/blog/new', '/blog/:id',
  '/u/:user', '/u/:user/:post', '/s/:domain', '/s/:domain/:article', '/a/:article',
  '/e/:id', '/t/:tag', '/recent', '/other',
] as const;
export type PathTemplate = (typeof PATH_TEMPLATES)[number];

const LITERAL = new Set<string>(PATH_TEMPLATES.filter(t => !t.includes(':')));

/** The template a real path is counted under. Unknown paths are '/other'. */
export function pathTemplate(pathname: string): PathTemplate {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname || '/';
  if (LITERAL.has(path) && path !== '/other') return path as PathTemplate;
  const seg = path.split('/').filter(Boolean);
  const [head] = seg;
  // Every settings section and admin tab is one page here: which section was
  // open is not a question anybody asked, and the section list changes.
  if (head === 'settings') return '/settings';
  if (head === 'admin') return '/admin';
  if (seg.length === 2) {
    if (head === 'ask') return '/ask/:id';
    if (head === 'blog') return '/blog/:id';
    if (head === 'u') return '/u/:user';
    if (head === 's') return '/s/:domain';
    if (head === 'a') return '/a/:article';
    if (head === 'e') return '/e/:id';
    if (head === 't') return '/t/:tag';
  }
  if (seg.length === 3 && head === 'u') return '/u/:user/:post';
  if (seg.length >= 3 && head === 's') return '/s/:domain/:article';
  return '/other';
}

export type EventType =
  | 'page_view' | 'article_click' | 'cards_shown' | 'site_follow' | 'site_unfollow'
  | 'site_favorite' | 'search' | 'signup_prompt' | 'signup_start' | 'signup_complete'
  | 'onboarding_complete';

export type Surface =
  | 'feed' | 'front' | 'explore' | 'favorites' | 'search' | 'site' | 'sidebar'
  | 'onboarding' | 'manager' | 'opml' | 'auto' | 'header';

export interface EventFields {
  surface?: Surface;
  /**
   * How the thing was drawn when the event fired. The legacy trio stays for
   * the surfaces that still offer it (site, search); the feed's Pond styles
   * report themselves alongside - dashboards read this field, so both
   * vocabularies are legitimate values and neither gets renamed under them.
   */
  layout?: 'list' | 'cards' | 'magazine' | 'headlines' | 'mosaic' | 'timeline' | 'reader' | 'paper';
  /** A site's host. Pass a URL through hostOf first. */
  domain?: string | null;
  feedItemId?: string;
  tab?: string;
  count?: number;
  /** Page views only: document.referrer. The server keeps the host and nothing else. */
  referrer?: string;
}

/** Lowercased host without www., or null. */
export function hostOf(url: string): string | null {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, '') || null; } catch { return null; }
}

function optedOut(): boolean {
  if (typeof navigator === 'undefined') return true;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.doNotTrack === '1' || nav.globalPrivacyControl === true;
}

const BATCH = 20;
const WAIT_MS = 1000;
const queue: Record<string, unknown>[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

export function track(type: EventType, fields: EventFields = {}): void {
  if (optedOut() || typeof location === 'undefined') return;
  const event: Record<string, unknown> = { type, path: pathTemplate(location.pathname) };
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null && v !== '') event[k] = v;
  queue.push(event);
  if (queue.length >= BATCH) flush();
  else if (!timer) timer = setTimeout(flush, WAIT_MS);
}

export function flush(): void {
  if (timer) { clearTimeout(timer); timer = null; }
  while (queue.length > 0) {
    const events = queue.splice(0, BATCH);
    apiFetch('/api/v1/events', {
      method: 'POST',
      body: JSON.stringify({ events }),
      keepalive: true,
    }).catch(() => { /* an analytics event is never worth an error */ });
  }
}

// Events belong to whoever was signed in when they happened. apiFetch reads the
// token when it is called, so flushing here sends them under the old one.
beforeIdentityChange(flush);

if (typeof window !== 'undefined') {
  // The tab going away is the last chance to send what is queued.
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}
