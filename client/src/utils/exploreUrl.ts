/**
 * /explore - discovery. `?q=` is a search, `?category=` a directory shelf.
 *
 * Until v2.0 this address belonged to the AI threads, which are /ask now (see
 * askUrl.ts and its `legacyAskPath`, which App runs before this is consulted,
 * so an old thread link never lands here).
 *
 * Both parameters ride in the query string rather than the path, for the
 * reason searchUrl gives: a query is a sentence of someone's punctuation, and a
 * path buys it nothing but escaping. The category goes there too so that the
 * two can't contradict each other in a URL. A search wins when both are set.
 */

export const EXPLORE_PATH = '/explore';

export function isExplorePath(path: string): boolean {
  return path === EXPLORE_PATH || path === `${EXPLORE_PATH}/`;
}

/**
 * What a search looks through: the directory's sites, the people writing
 * here, or the articles and posts. Explore opens on Sites. A search names its
 * tab in ?in= except for Articles, so every /explore?q= link made before the
 * tabs existed still means what it said - "search articles and posts" (see
 * parseExploreTab).
 */
export type ExploreTab = 'sites' | 'writers' | 'articles';
export const EXPLORE_TABS: readonly ExploreTab[] = ['sites', 'writers', 'articles'];

export function explorePathFor(opts: { query?: string; category?: string; tab?: ExploreTab } = {}): string {
  const query = opts.query?.trim();
  if (query) {
    const params = new URLSearchParams({ q: query });
    if (opts.tab && opts.tab !== 'articles') params.set('in', opts.tab);
    return `${EXPLORE_PATH}?${params}`;
  }
  if (opts.tab && opts.tab !== 'sites' && !opts.category) return `${EXPLORE_PATH}?${new URLSearchParams({ in: opts.tab })}`;
  if (opts.category) return `${EXPLORE_PATH}?${new URLSearchParams({ category: opts.category })}`;
  return EXPLORE_PATH;
}

/** The search in ?q=, trimmed. Empty means "browse", which is a real state. */
export function parseExploreQuery(search: string): string {
  return (new URLSearchParams(search).get('q') ?? '').trim();
}

/**
 * The directory category in ?category=, or null for all of them.
 *
 * Not validated against the list here: which categories exist is the server's
 * answer, and an unknown name should show the whole directory (the page's job)
 * rather than be guessed at by a URL parser.
 */
export function parseExploreCategory(search: string): string | null {
  const raw = new URLSearchParams(search).get('category')?.trim();
  return raw ? raw : null;
}

/**
 * The tab in ?in=. A search with none is an articles search, because that is
 * the only kind an /explore?q= address could mean before v2.7.0; with no
 * search it is Sites, which is what Explore opens on.
 */
export function parseExploreTab(search: string): ExploreTab {
  const params = new URLSearchParams(search);
  const raw = params.get('in');
  if (raw && (EXPLORE_TABS as readonly string[]).includes(raw)) return raw as ExploreTab;
  return params.get('q')?.trim() ? 'articles' : 'sites';
}
