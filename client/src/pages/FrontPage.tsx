import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiGet } from '../services/api';
import { CommentPrefs, FeedArticle, SuggestedFeed } from '../types';
import { ArticleCard, LAYOUT_OPTIONS, magazineVariants, RssLayout } from '../components/FeedPanel';
import ArticleDetailModal from '../components/ArticleDetailModal';
import LayoutSwitch from '../components/LayoutSwitch';
import AccountPrompt, { AccountAction } from '../components/AccountPrompt';
import AboutModal from '../components/AboutModal';
import NewtMark from '../components/NewtMark';
import { useCommentCounts } from '../hooks/useCommentCounts';
import { profilePathFor } from '../utils/profileUrl';
import { faviconUrl } from '../utils/color';
import { hasSeenAbout, markAboutSeen, rememberFollowIntent } from '../utils/welcome';
import { track, hostOf } from '../utils/analytics';
import feedStyles from '../components/FeedPanel.module.css';
import styles from './FrontPage.module.css';

// `/` for a visitor who isn't signed in: a public feed.
//
// Until v2.0 this address was the landing page, which described a reader with
// screenshots of one. This shows the reader instead. The cards are the river's
// own (ArticleCard, exported from FeedPanel), in the river's own layouts, filled
// from GET /api/v1/public/feed, which reads only the suggested directory, so
// every card is from a site the visitor could follow in one click after
// signing up. The argument the landing page made is one button away in the
// header ("What is Newt?"), opens by itself on a first visit, and the whole
// page is still at /about.
//
// Every control on a card is live. The ones that need an account (Save, Repost,
// Follow) answer with AccountPrompt rather than being hidden: hiding them would
// show a reader that is missing half of what it does. Discuss needs no account
// to read, so it opens the article reader read-only, the same one a shared
// article link opens.

interface Props {
  navigate: (to: string) => void;
}

interface PublicFeedResponse {
  articles: Omit<FeedArticle, 'subscriptionId' | 'favorite' | 'read'>[];
  sites: SuggestedFeed[];
  hasMore: boolean;
}

const PAGE = 12;
const LAYOUT_KEY = 'newt:frontLayout';

// A visitor has no stored comment preferences; these are PublicArticlePage's.
const ANON_PREFS: CommentPrefs = {
  showPublic: true,
  defaultVisibility: 'public',
  sort: 'newest',
  autoExpand: true,
};

function storedLayout(): RssLayout {
  try {
    const v = localStorage.getItem(LAYOUT_KEY);
    if (v === 'list' || v === 'cards' || v === 'magazine') return v;
  } catch { /* private mode: the default is fine */ }
  return 'magazine';
}

export default function FrontPage({ navigate }: Props) {
  const [articles, setArticles] = useState<FeedArticle[]>([]);
  const [sites, setSites] = useState<SuggestedFeed[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadingMore, setLoadingMore] = useState(false);
  // Why the last automatic load-more failed, empty when it did not. The
  // observer stands down while it is set; the button does not.
  const [moreError, setMoreError] = useState('');
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const [layout, setLayout] = useState<RssLayout>(storedLayout);
  // Read by `load`, which is created once and would otherwise see only the
  // layout the page opened with.
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const [reading, setReading] = useState<FeedArticle | null>(null);
  const [prompt, setPrompt] = useState<AccountAction | null>(null);
  // Opens by itself once per browser. Marked seen as soon as it is shown rather
  // than when it is closed, so a visitor who navigates away from it with the
  // box still open isn't shown it a second time.
  // Which way it opened, too, for the funnel: by itself or from the header.
  const [about, setAbout] = useState<'auto' | 'header' | null>(() => (hasSeenAbout() ? null : 'auto'));
  useEffect(() => { if (about) markAboutSeen(); }, [about]);

  useEffect(() => {
    document.title = 'Newt - a visual RSS reader';
    return () => { document.title = 'Newt'; };
  }, []);

  // The server-side cursor: how far into the feed this page has fetched. The
  // article count is not it — a page that dedupes away entirely (the feed moved
  // by a screenful between two loads) leaves the count where it was, and asking
  // for the same offset again fetches the same page again, in a loop, until the
  // rate limiter stops it. The cursor advances by what the server sent, however
  // much of it survived the dedupe.
  const cursorRef = useRef(0);

  const load = useCallback(async (offset: number) => {
    const data = await apiGet<PublicFeedResponse>(`/api/v1/public/feed?offset=${offset}&limit=${PAGE}`);
    cursorRef.current = offset + data.articles.length;
    const page: FeedArticle[] = data.articles.map(a => ({ ...a, subscriptionId: null, favorite: false }));
    // Pages can overlap when the feed moved between two loads; the first copy wins.
    setArticles(prev => {
      const base = offset === 0 ? [] : prev;
      const seen = new Set(base.map(a => a.id));
      return [...base, ...page.filter(a => !seen.has(a.id))];
    });
    setSites(prev => {
      const base = offset === 0 ? [] : prev;
      const seen = new Set(base.map(s => s.url));
      return [...base, ...data.sites.filter(s => !seen.has(s.url))];
    });
    setHasMore(data.hasMore);
    // The click-through denominator: how many cards were put in front of the
    // visitor, one event per page loaded rather than one per card.
    if (page.length > 0) track('cards_shown', { surface: 'front', layout: layoutRef.current, count: page.length });
  }, []);

  useEffect(() => {
    load(0).then(() => setState('ready')).catch(() => setState('error'));
  }, [load]);

  const loadMore = useCallback(() => {
    // A ref, not just the state: the observer and a hand press can land in
    // the same tick, and two fetches at the same offset are two fetches for
    // nothing.
    if (loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setMoreError('');
    load(cursorRef.current)
      .catch(() => setMoreError('The next page didn’t load.'))
      .finally(() => {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      });
  }, [load]);
  const loadingMoreRef = useRef(false);

  // Infinite scroll, the way the signed-in river does it: a sentinel below
  // the last card, watched against the window with a 300px runway, and the
  // button kept underneath as the manual fallback. A failed attempt stops the
  // observer — a persistently failing page must not become a retry storm —
  // and the hand (the button, or Try again) is the way back out. See the same
  // arrangement in FeedPanel.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || loadingMore || moreError) return;
    const obs = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting) loadMore();
    }, { rootMargin: '300px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, loadingMore, moreError, loadMore]);

  const changeLayout = (next: RssLayout) => {
    setLayout(next);
    try { localStorage.setItem(LAYOUT_KEY, next); } catch { /* see storedLayout */ }
  };

  const follow = (site: SuggestedFeed) => {
    rememberFollowIntent(site.url);
    setPrompt({ kind: 'follow', siteName: site.name });
  };

  const urls = useMemo(() => articles.map(a => a.link), [articles]);
  const { counts: commentCounts, setCount } = useCommentCounts(urls);
  const variants = layout === 'magazine' ? magazineVariants(articles) : null;
  const gridClass = layout === 'list' ? feedStyles.gridList
    : layout === 'magazine' ? feedStyles.gridMagazine
    : feedStyles.grid;
  const closePrompt = useCallback(() => setPrompt(null), []);
  const closeAbout = useCallback(() => setAbout(null), []);

  const go = (to: string) => (e: React.MouseEvent) => { e.preventDefault(); navigate(to); };

  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <a className={styles.brand} href="/" onClick={e => e.preventDefault()} aria-label="Newt">
          <NewtMark className={styles.brandMark} />
          <span className={styles.brandName}>newt</span>
        </a>
        <button type="button" className={styles.about} onClick={() => setAbout('header')}>
          What is Newt?
        </button>
        <span className={styles.spacer} />
        <a className={styles.signIn} href="/signin" onClick={go('/signin')}>Sign in</a>
        <a className={styles.signUp} href="/signup" onClick={go('/signup')}>Create account</a>
      </header>

      <main className={styles.main}>
        <div className={styles.intro}>
          <div>
            <h1 className={styles.title}>Today on Newt</h1>
            <p className={styles.lede}>
              The newest from a few of the sites anyone here can follow. With an account,
              this is your feed, from the sites you choose.
            </p>
          </div>
          <LayoutSwitch value={layout} options={LAYOUT_OPTIONS} onChange={changeLayout} label="Feed layout" />
        </div>

        {sites.length > 0 && (
          <section className={styles.sites} aria-label="Sites on this page">
            {sites.map(s => (
              <span className={styles.site} key={s.url}>
                <img className={styles.siteIcon} src={faviconUrl(s.site)} alt=""
                  onError={e => { e.currentTarget.style.display = 'none'; }} />
                <span className={styles.siteName}>{s.name}</span>
                <button type="button" className={styles.siteFollow} onClick={() => follow(s)}
                  aria-label={`Follow ${s.name}`}>
                  Follow
                </button>
              </span>
            ))}
          </section>
        )}

        {state === 'loading' && <div className={feedStyles.status}>Loading…</div>}
        {state === 'error' && (
          <div className={feedStyles.status}>
            The feed didn’t load. <button className={styles.retry} onClick={() => {
              setState('loading');
              load(0).then(() => setState('ready')).catch(() => setState('error'));
            }}>Try again</button>
          </div>
        )}
        {state === 'ready' && articles.length === 0 && (
          // A brand-new instance whose feeds haven't been fetched yet. The
          // server waited a few seconds for them; this is what's left over.
          <div className={feedStyles.status}>
            Nothing here yet. The feeds are being fetched, so check back in a minute.
          </div>
        )}

        {articles.length > 0 && (
          <div className={feedStyles.wrap}>
            <div className={gridClass}>
              {articles.map((a, i) => (
                <ArticleCard
                  key={a.id}
                  article={a}
                  variant={variants?.[i]}
                  commentCount={commentCounts[a.link] ?? 0}
                  saveCount={0}
                  onSave={() => setPrompt({ kind: 'save' })}
                  onRepost={() => setPrompt({ kind: 'repost' })}
                  onOpenReader={() => setReading(a)}
                  onOpenLink={() => track('article_click', {
                    surface: 'front', layout, domain: hostOf(a.link), feedItemId: a.id,
                  })}
                  onViewProfile={name => navigate(profilePathFor(name))}
                />
              ))}
            </div>
            {hasMore && (
              <>
                <div ref={sentinelRef} aria-hidden />
                {moreError && (
                  // Beside the button, not instead of the feed: the cards above
                  // are still here, and the retry is the same press that just
                  // failed. Same arrangement as the river's.
                  <div className={feedStyles.status}>
                    {moreError}{' '}
                    <button className={feedStyles.inlineBtn} onClick={loadMore}>Try again</button>
                  </div>
                )}
                <button className={feedStyles.moreBtn} onClick={loadMore} disabled={loadingMore}>
                  {loadingMore ? 'Loading…' : 'Load more'}
                </button>
              </>
            )}
            {!hasMore && (
              <div className={styles.end}>
                <p>That’s the sample. With an account, the feed is yours: any site with RSS, in folders, newest first.</p>
                <a className={styles.signUp} href="/signup" onClick={go('/signup')}>Create account</a>
              </div>
            )}
          </div>
        )}
      </main>

      {reading && (
        <ArticleDetailModal
          url={reading.link}
          title={reading.title}
          source={reading.source}
          imageUrl={reading.imageUrl}
          categories={reading.categories}
          readTime={reading.readTime != null ? `${reading.readTime} min read` : null}
          pubDate={reading.pubDate}
          prefs={ANON_PREFS}
          readOnly
          onCountChange={setCount}
          onClose={() => setReading(null)}
          onViewProfile={name => navigate(profilePathFor(name))}
          actions={
            <a className={styles.signUp} href="/signup" onClick={go('/signup')}>
              Create account to join in
            </a>
          }
        />
      )}
      {prompt && <AccountPrompt action={prompt} navigate={navigate} onClose={closePrompt} />}
      {about && !prompt && <AboutModal navigate={navigate} onClose={closeAbout} how={about} />}
    </div>
  );
}
