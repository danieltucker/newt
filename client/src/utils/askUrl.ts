/**
 * /ask and /ask/<id> - the AI research threads.
 *
 * The same shape as the other parse*Path helpers: pathname only, no query
 * string, so App can match on it whole.
 *
 * The feature has had three names. It was Research until v1.17.0, Explore
 * until v2.0, and is Ask now, because v2 gave "Explore" to discovery search,
 * which every account gets whether or not it has a model connected. The
 * internals still say research and explore (the API routes, the tables, the
 * components). Only what a reader sees changed, and renaming a table to match
 * a label is a migration with nothing in it for anyone.
 *
 * The old names survive in exactly one place, `legacyAskPath`, because thread
 * links get pasted into notes and messages and a rename is not a reason to
 * break one.
 */

export const ASK_PATH = '/ask';

export function isAskPath(path: string): boolean {
  return path === ASK_PATH || path.startsWith(`${ASK_PATH}/`);
}

/** The thread id in /ask/<id>, or null for the bare /ask index. */
export function parseAskPath(path: string): string | null {
  const match = path.match(/^\/ask\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

export function askPathFor(threadId?: string): string {
  return threadId ? `${ASK_PATH}/${encodeURIComponent(threadId)}` : ASK_PATH;
}

/**
 * Where an address under one of the feature's old names should go now, or
 * null if it isn't one.
 *
 * - `/research…` was the first name, and all of it moves.
 * - `/explore/<id>` was a thread, and moves.
 * - Bare `/explore` is the tricky one, because it is still a page: discovery
 *   search lives there now. A link that seeded a thread (`?url=` for an
 *   article's button, `?ref=` for attached articles) can only have meant Ask,
 *   so it moves. `?q=` on its own stays, since a question with nothing
 *   attached is exactly what a search box receives, and those links were never
 *   kept anyway: the page swapped them for the thread's own address the moment
 *   it started one.
 *
 * The query string travels with it, so a seeded link still seeds.
 */
export function legacyAskPath(path: string, search = ''): string | null {
  if (path === '/research' || path.startsWith('/research/')) {
    return `${path.replace(/^\/research/, ASK_PATH).replace(/\/$/, '') || ASK_PATH}${search}`;
  }
  const thread = path.match(/^\/explore\/([^/]+)\/?$/);
  if (thread) return `${ASK_PATH}/${thread[1]}${search}`;
  if (path === '/explore' || path === '/explore/') {
    const params = new URLSearchParams(search);
    if (params.has('url') || params.has('ref')) return `${ASK_PATH}${search}`;
  }
  return null;
}

/**
 * The link an article's Ask button points at.
 *
 * The article travels in the query string rather than in a POST, so the button
 * is an ordinary link: it can be opened in a new tab, copied, and comes back to
 * the same place on reload. The Ask page consumes it once on mount.
 */
export function askArticlePath(url: string, title?: string): string {
  const params = new URLSearchParams({ url });
  if (title) params.set('title', title);
  return `${ASK_PATH}?${params.toString()}`;
}

/**
 * Carrying a question the reader has already typed into a new thread - what
 * the search bar's /ask does.
 *
 * The question rides in the URL for the same reason the article does: it makes
 * the destination a real page rather than a state handoff that a reload would
 * lose. `url` is optional, since a question asked away from an article is still
 * a question worth keeping.
 *
 * `refs` are the articles a /reference attached to the question before it was
 * sent - what the newt button's Ask field collects. They ride on the same `ref=`
 * as askReferencePath below, and mean the same thing; the difference is only
 * that here there is already a question to hang them on, so Ask sends rather
 * than waits.
 */
export function askQuestionPath(question: string, url?: string, refs: string[] = []): string {
  const params = new URLSearchParams({ q: question });
  if (url) params.set('url', url);
  for (const ref of refs) params.append('ref', ref);
  return `${ASK_PATH}?${params.toString()}`;
}

/**
 * Arriving at Ask with an article already attached and nothing asked yet -
 * what the search bar's /reference does.
 *
 * Deliberately not `?url=`, which is the *thread's* source and starts a
 * conversation about that one article on its own. A reference is material for a
 * question the reader has not typed yet, and several of them can ride together:
 * "/reference" three times over is a way of saying "compare these", which is
 * exactly the question `?url=` cannot express.
 */
export function askReferencePath(urls: string | string[]): string {
  const params = new URLSearchParams();
  for (const url of Array.isArray(urls) ? urls : [urls]) params.append('ref', url);
  return `${ASK_PATH}?${params.toString()}`;
}

/** The attached articles in an Ask link, in the order they were added. */
export function parseAskRefs(search: string): string[] {
  return new URLSearchParams(search).getAll('ref').filter(Boolean);
}
