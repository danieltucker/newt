import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiGet } from '../services/api';
import { CommentPrefs, FeedArticle } from '../types';
import { STYLE_OPTIONS } from '../components/FeedPanel';
import {
  Art, BookmarkIcon, byline, CommentIcon, dateEyebrow, Favicon, HeadlinesView, MosaicView, Out,
  PaperView, ReaderView, RowActions, type TodayKit,
} from '../components/TodayViews';
import ArticleDetailModal from '../components/ArticleDetailModal';
import AccountPrompt, { AccountAction } from '../components/AccountPrompt';
import FrontWidgets from '../components/FrontWidgets';
import LayoutSwitch from '../components/LayoutSwitch';
import NewtMark from '../components/NewtMark';
import SiteFooter from '../components/SiteFooter';
import { useCommentCounts } from '../hooks/useCommentCounts';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { FEED_STYLES, type FeedStyle } from '../utils/feedStyle';
import { FRONT_TOPICS, pickEdition, storedTopics, storeTopics, toggleTopic, topicPhrase } from '../utils/frontEdition';
import { profilePathFor } from '../utils/profileUrl';
import { rememberFollowIntents, rememberSaveIntent } from '../utils/welcome';
import { track, hostOf } from '../utils/analytics';
import feedStyles from '../components/FeedPanel.module.css';
import styles from './FrontPage.module.css';

// `/` for a visitor who isn't signed in: today's edition, on topics they can
// change, and then the feed for as long as they care to scroll.
//
// It is Today's own page as nearly as a stranger can have it - the same rows,
// the same four views, the same endless river - filled from GET
// /api/v1/public/feed, which reads only the suggested directory. So every story
// is from a site they could follow, and the topics that are on become the sites
// already ticked when they sign up. That is the page's whole argument: it isn't
// a description of Newt, it is a Newt that doesn't know your name yet.
//
// ── What signs people up, and what doesn't ──
// Above the feed, ember is for the way in, which is why Read article is a quiet
// button here and an ember one on Today. Saving a story or the feed answers
// with AccountPrompt, over the page. Reading never does: headlines open the
// publisher, Discuss opens the conversation read-only, topics and views just
// change. Nothing opens by itself.
//
// ── The document behind it ──
// GET / is rendered by the server (routes/html.ts), which gives a crawler the
// title, the description and today's headlines. Keep the title below the same
// as FRONT_TITLE there.

interface Props {
  navigate: (to: string) => void;
  onRegister: (username: string, password: string) => Promise<void>;
}

interface Edition {
  available: string[];
  topics: string[];
  today: number;
  todaySites: number;
  feeds: string[];
}

interface PublicFeedResponse {
  edition: Edition | null;
  articles: Omit<FeedArticle, 'subscriptionId' | 'favorite' | 'read'>[];
  hasMore: boolean;
}

const TITLE = 'A visual RSS reader for the sites you choose · Newt';
const PAGE = 24;
const STYLE_KEY = 'newt:frontStyle';
// The two views that are a different page on a phone. Reader is a list there
// and Paper a single column, so the board's phone offers these.
const PHONE_STYLES: FeedStyle[] = ['mosaic', 'headlines'];

// A visitor has no stored comment preferences; these are PublicArticlePage's.
const ANON_PREFS: CommentPrefs = {
  showPublic: true,
  defaultVisibility: 'public',
  sort: 'newest',
  autoExpand: true,
};

function storedStyle(): FeedStyle {
  try {
    const v = localStorage.getItem(STYLE_KEY) as FeedStyle;
    if (FEED_STYLES.includes(v)) return v;
  } catch { /* private mode: the default is fine */ }
  return 'mosaic';
}

export default function FrontPage({ navigate, onRegister }: Props) {
  const isPhone = useMediaQuery('(max-width: 620px)');
  const wide = useMediaQuery('(min-width: 1000px)');
  const [now] = useState(() => new Date());

  const [topics, setTopics] = useState<string[]>(storedTopics);
  const [edition, setEdition] = useState<Edition | null>(null);
  const [articles, setArticles] = useState<FeedArticle[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadingMore, setLoadingMore] = useState(false);
  // Why the last automatic load-more failed, empty when it did not. The
  // observer stands down while it is set; the button does not.
  const [moreError, setMoreError] = useState('');
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const [style, setStyle] = useState<FeedStyle>(storedStyle);
  const shownStyle = isPhone && !PHONE_STYLES.includes(style) ? 'mosaic' : style;
  // Read by `load`, which would otherwise see only the view it was made with.
  const styleRef = useRef(shownStyle);
  styleRef.current = shownStyle;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reading, setReading] = useState<FeedArticle | null>(null);
  const [prompt, setPrompt] = useState<AccountAction | null>(null);

  useEffect(() => {
    document.title = TITLE;
    return () => { document.title = 'Newt'; };
  }, []);

  // Every address a visitor can't have (/settings, /ask, /search?q=) draws this
  // page too, and a crawler would take each for a page of its own. The document
  // served at / already names itself; anywhere else it is said here.
  useEffect(() => {
    if (document.querySelector('link[rel="canonical"]')) return;
    const link = document.createElement('link');
    link.rel = 'canonical';
    link.href = `${window.location.origin}/`;
    document.head.appendChild(link);
    return () => link.remove();
  }, []);

  // The server-side cursor: how far into the feed this page has fetched. The
  // article count is not it — a page that dedupes away entirely (the feed moved
  // by a screenful between two loads) leaves the count where it was, and asking
  // for the same offset again fetches the same page again, in a loop, until the
  // rate limiter stops it. The cursor advances by what the server sent, however
  // much of it survived the dedupe.
  const cursorRef = useRef(0);
  // Which topics the page is on. A reply for any others is an answer to a
  // question nobody is asking any more, and is dropped.
  const topicKey = topics.join(',');
  const topicRef = useRef(topicKey);
  topicRef.current = topicKey;

  const load = useCallback(async (offset: number, key: string) => {
    const data = await apiGet<PublicFeedResponse>(
      `/api/v1/public/feed?offset=${offset}&limit=${PAGE}&topics=${encodeURIComponent(key)}`);
    if (topicRef.current !== key) return;
    cursorRef.current = offset + data.articles.length;
    const page: FeedArticle[] = data.articles.map(a => ({ ...a, subscriptionId: null, favorite: false }));
    if (offset === 0) {
      setEdition(data.edition);
      setArticles(page);
    } else {
      // Pages can overlap when the feed moved between two loads; the first copy wins.
      setArticles(prev => {
        const seen = new Set(prev.map(a => a.id));
        return [...prev, ...page.filter(a => !seen.has(a.id))];
      });
    }
    setHasMore(data.hasMore);
    // The click-through denominator: how many cards were put in front of the
    // visitor, one event per page loaded rather than one per card.
    if (page.length > 0) track('cards_shown', { surface: 'front', layout: styleRef.current, count: page.length });
  }, []);

  const start = useCallback((key: string) => {
    setState('loading');
    setMoreError('');
    load(0, key)
      .then(() => { if (topicRef.current === key) setState('ready'); })
      .catch(() => { if (topicRef.current === key) setState('error'); });
  }, [load]);

  useEffect(() => { start(topicKey); }, [start, topicKey]);

  // A ref, not just the state: the observer and a hand press can land in the
  // same tick, and two fetches at the same offset are two fetches for nothing.
  const loadingMoreRef = useRef(false);
  const loadMore = useCallback(() => {
    if (loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setMoreError('');
    const key = topicRef.current;
    load(cursorRef.current, key)
      .catch(() => { if (topicRef.current === key) setMoreError('The next page didn’t load.'); })
      .finally(() => {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      });
  }, [load]);

  // Infinite scroll, the way the signed-in river does it: a sentinel below
  // the last card, watched against the window with a 300px runway, and the
  // button kept underneath as the manual fallback. A failed attempt stops the
  // observer — a persistently failing page must not become a retry storm —
  // and the hand (the button, or Try again) is the way back out. See the same
  // arrangement in FeedPanel.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || state !== 'ready' || !hasMore || loadingMore || moreError) return;
    const obs = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting) loadMore();
    }, { rootMargin: '300px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [state, hasMore, loadingMore, moreError, loadMore]);

  const changeTopic = (topic: string) => {
    const next = toggleTopic(topics, topic);
    setTopics(next);
    storeTopics(next);
  };

  const changeStyle = (next: FeedStyle) => {
    setStyle(next);
    try { localStorage.setItem(STYLE_KEY, next); } catch { /* see storedStyle */ }
  };

  // What was applied, not what was asked for: an instance whose admin picked
  // no Tech sites shows everything, and must not call that Tech.
  const applied = edition?.topics ?? [];
  const phrase = topicPhrase(edition ? applied : topics);
  const chips = FRONT_TOPICS.filter(t => !edition || edition.available.includes(t));

  // Leaving for an account: the sites behind this edition go to the picker, and
  // the story that was pressed goes to the reading list. With no topic on, the
  // edition is the whole directory, and ticking all of it for somebody would
  // not be keeping their picks.
  const carry = useCallback((article?: FeedArticle) => {
    rememberFollowIntents(edition && edition.topics.length > 0 ? edition.feeds : []);
    if (article) {
      rememberSaveIntent({
        url: article.link,
        title: article.title,
        source: article.source,
        readTime: article.readTime != null ? `${article.readTime} min` : '',
        tag: article.categories.join(','),
        imageUrl: article.imageUrl ?? '',
        snippet: article.snippet ?? '',
      });
    }
  }, [edition]);

  const go = (to: string) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    if (to === '/signup' || to === '/signin') carry();
    navigate(to);
    window.scrollTo({ top: 0 });
  };
  const closePrompt = useCallback(() => setPrompt(null), []);
  const saveFeed = () => setPrompt({ kind: 'feed', siteCount: edition?.feeds.length ?? 0 });

  const urls = useMemo(() => articles.map(a => a.link), [articles]);
  const { counts: commentCounts, setCount } = useCommentCounts(urls);

  const kit: TodayKit = {
    isNew: () => false,
    isRead: () => false,
    dimRead: false,
    showImages: true,
    isSaved: () => false,
    toggleSave: article => setPrompt({ kind: 'save', article }),
    onFollow: a => track('article_click', {
      surface: 'front', layout: shownStyle, domain: hostOf(a.link), feedItemId: a.id,
    }),
    openReader: setReading,
    markRead: () => {},
    commentCount: link => commentCounts[link] ?? 0,
    interest: () => 0,
  };

  // Chosen from the first page alone, so later pages can't move them.
  const { lead, rows } = useMemo(() => pickEdition(articles.slice(0, PAGE)), [articles]);
  const river = useMemo(() => {
    const picked = new Set([lead?.id, ...rows.map(a => a.id)]);
    return articles.filter(a => !picked.has(a.id));
  }, [articles, lead, rows]);
  const stories = useMemo(() => (lead ? [lead, ...rows] : rows), [lead, rows]);

  // On a phone the offer waits until the reader has seen some of the page; on a
  // wide screen it has the room to be there from the start.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 420);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const barUp = (wide || scrolled) && articles.length > 0;

  const refreshing = state === 'loading' && articles.length > 0;
  const styleOptions = isPhone ? STYLE_OPTIONS.filter(o => PHONE_STYLES.includes(o.value)) : STYLE_OPTIONS;

  return (
    <div className={styles.page}>
      <a className={styles.skip} href="#stories">Skip to the stories</a>
      <header className={styles.bar}>
        <div className={styles.barInner}>
          <a className={styles.brand} href="/" onClick={go('/')} aria-label="Newt home">
            <NewtMark className={styles.brandMark} />
            <span className={styles.brandName}>newt</span>
          </a>
          <nav className={styles.nav} aria-label="Newt">
            <a className={`${styles.navLink} ${styles.navWide}`} href="/features/explore" onClick={go('/features/explore')}>Explore</a>
            <a className={`${styles.navLink} ${styles.navWide}`} href="/about" onClick={go('/about')}>Features</a>
            <a className={`${styles.navLink} ${styles.navStrong}`} href="/signin" onClick={go('/signin')}>Sign in</a>
            <a className={styles.cta} href="/signup" onClick={go('/signup')}>{isPhone ? 'Join' : 'Create your Newt'}</a>
          </nav>
        </div>
      </header>

      <main className={styles.main}>
        <div className={styles.head}>
          <div className={styles.eyebrow}>{dateEyebrow(now)}</div>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>The Newt Edition</h1>
            <p className={styles.lede}>
              Today’s highlights from across the web, in one calm place. Pick what
              you are into and it becomes yours.
            </p>
          </div>
          <div className={styles.topics}>
            <span className={styles.tryIt} id="front-topics">Try it</span>
            <div className={styles.chips} role="group" aria-labelledby="front-topics">
              {chips.map(t => {
                const on = topics.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    className={`${styles.chip} ${on ? styles.chipOn : ''}`}
                    aria-pressed={on}
                    onClick={() => changeTopic(t)}
                  >
                    {on && (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                    {t}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className={styles.edition}>
          <section
            id="stories"
            tabIndex={-1}
            className={`${styles.stories} ${refreshing ? styles.refreshing : ''}`}
            aria-label="Top stories"
            aria-busy={state === 'loading'}
          >
            {state === 'loading' && articles.length === 0 && <Skeleton />}
            {state === 'error' && (
              <div className={feedStyles.status}>
                The feed didn’t load.{' '}
                <button type="button" className={feedStyles.inlineBtn} onClick={() => start(topicKey)}>Try again</button>
              </div>
            )}
            {state === 'ready' && articles.length === 0 && (
              // A brand-new instance whose feeds haven't been fetched yet. The
              // server waited a few seconds for them; this is what's left over.
              <div className={feedStyles.status}>
                Nothing here yet. The feeds are being fetched, so check back in a minute.
              </div>
            )}
            {state !== 'error' && lead && (
              <>
                <Lead a={lead} kit={kit} />
                <ul className={styles.rows}>
                  {rows.map(a => (
                    <li key={a.id} className={styles.row}>
                      <div className={styles.rowText}>
                        <h3 className={styles.rowHead}><Out a={a} kit={kit} className={styles.rowTitle}>{a.title}</Out></h3>
                        <div className={styles.meta}>{byline(a, { length: false })}</div>
                      </div>
                      <span className={styles.rowActs}><RowActions a={a} kit={kit} /></span>
                      {a.imageUrl && <Art a={a} kit={kit} className={styles.rowThumb} />}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <aside className={styles.aside} aria-label="About Newt">
            <div className={styles.offer}>
              <h2 className={styles.offerTitle}>Make this edition yours.</h2>
              <p className={styles.offerText}>
                Follow the sites you care about and Newt builds this page for you every day.
              </p>
              <a className={styles.offerBtn} href="/signup" onClick={go('/signup')}>Create your Newt</a>
              <p className={styles.offerFoot}>
                Have an account? <a href="/signin" onClick={go('/signin')}>Sign in</a>
              </p>
            </div>
            <div className={styles.toolsHead}>
              <h2 className={styles.sectionTitle}>What Newt does with it</h2>
              <a className={styles.more} href="/about" onClick={go('/about')}>See it all</a>
            </div>
            <div className={styles.tools}>
              <FrontWidgets articles={articles} stories={stories} topics={phrase} kit={kit} />
            </div>
          </aside>
        </div>

        {river.length > 0 && state !== 'error' && (
          <section className={refreshing ? styles.refreshing : ''} aria-labelledby="front-feed">
            <div className={styles.feedHead}>
              <h2 className={styles.sectionTitle} id="front-feed">The full feed</h2>
              <p className={styles.feedSub} role="status">
                {[
                  phrase || 'Everything',
                  edition && edition.today > 0
                    ? `${edition.today.toLocaleString('en')} new today from ${edition.todaySites} ${edition.todaySites === 1 ? 'site' : 'sites'}`
                    : null,
                ].filter(Boolean).join(' · ')}
              </p>
              <div className={styles.feedSwitch}>
                <LayoutSwitch value={shownStyle} options={styleOptions} onChange={changeStyle} label="View" labeled={!isPhone} />
              </div>
            </div>

            {shownStyle === 'reader' ? (
              <ReaderView
                items={river}
                kit={kit}
                wide={wide}
                selectedId={river.some(a => a.id === selectedId) ? selectedId : river[0].id}
                onSelect={a => setSelectedId(a.id)}
                keys={false}
              />
            ) : shownStyle === 'headlines' ? (
              <HeadlinesView items={river} kit={kit} wide={wide} compact={false} />
            ) : shownStyle === 'paper' ? (
              <PaperView items={river} kit={kit} />
            ) : (
              <MosaicView items={river} kit={kit} plain />
            )}

            {hasMore ? (
              <>
                <div ref={sentinelRef} aria-hidden />
                {moreError && (
                  // Beside the button, not instead of the feed: the cards above
                  // are still here, and the retry is the same press that just
                  // failed. Same arrangement as the river's.
                  <div className={feedStyles.status}>
                    {moreError}{' '}
                    <button type="button" className={feedStyles.inlineBtn} onClick={loadMore}>Try again</button>
                  </div>
                )}
                <button type="button" className={feedStyles.moreBtn} onClick={loadMore} disabled={loadingMore}>
                  {loadingMore ? 'Loading…' : 'Load more'}
                </button>
              </>
            ) : (
              <div className={styles.end}>
                <NewtMark variant="full" className={styles.endMark} />
                <h2 className={styles.sectionTitle}>That’s everything.</h2>
                <p>This was the sample. Yours is any site with a feed, in folders, newest first.</p>
                <a className={styles.cta} href="/signup" onClick={go('/signup')}>Create your Newt</a>
              </div>
            )}
          </section>
        )}
      </main>

      <SiteFooter />

      {barUp && (
        <aside className={styles.sample} aria-label="Save this feed">
          <div className={styles.sampleText}>
            <strong>
              {isPhone
                ? `Sample edition${phrase ? `: ${phrase}` : ''}`
                : `This is a sample edition${phrase ? ` for ${phrase}` : ''}.`}
            </strong>
            <span>{phrase ? 'Keep these picks and make it yours.' : 'Pick your sites and make it yours.'}</span>
          </div>
          <a className={`${styles.navLink} ${styles.navStrong} ${styles.sampleSignIn}`} href="/signin" onClick={go('/signin')}>Sign in</a>
          <button type="button" className={styles.cta} onClick={saveFeed}>Save this feed</button>
        </aside>
      )}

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
            <a className={styles.cta} href="/signup" onClick={go('/signup')}>Create your Newt to join in</a>
          }
        />
      )}
      {prompt && (
        <AccountPrompt
          action={prompt}
          topics={topicPhrase(applied)}
          onRegister={onRegister}
          onCarry={() => carry(prompt.kind === 'save' ? prompt.article : undefined)}
          navigate={navigate}
          onClose={closePrompt}
        />
      )}
    </div>
  );
}

function Lead({ a, kit }: { a: FeedArticle; kit: TodayKit }) {
  return (
    <article className={styles.lead}>
      {a.imageUrl && (
        <div className={styles.leadArtWrap}>
          <Art a={a} kit={kit} className={styles.leadArt} />
          <span className={styles.badge}>Top story</span>
        </div>
      )}
      <div className={styles.leadBody}>
        <h2 className={styles.leadHead}><Out a={a} kit={kit} className={styles.leadTitle}>{a.title}</Out></h2>
        <div className={styles.leadMeta}>
          <Favicon link={a.link} />
          <span>{byline(a)}{a.readTime ? ' read' : ''}</span>
        </div>
        <div className={styles.leadBtns}>
          <Out a={a} kit={kit} className={`${styles.btn} ${styles.btnRead}`}>Read article</Out>
          <button type="button" className={styles.btn} onClick={() => kit.toggleSave(a)}><BookmarkIcon /> Save</button>
          <button type="button" className={styles.btn} onClick={() => kit.openReader(a)}><CommentIcon /> Discuss</button>
        </div>
      </div>
    </article>
  );
}

/** The edition's own shape while it loads, so nothing moves when it arrives. */
function Skeleton() {
  return (
    <div aria-hidden>
      <div className={styles.lead}>
        <div className={`${styles.leadArt} ${styles.blankArt}`} />
        <div className={styles.leadBody}>
          <div className={styles.blank} style={{ width: '78%', height: 30 }} />
          <div className={styles.blank} style={{ width: '32%', height: 13, margin: '14px 0 18px' }} />
          <div className={styles.blank} style={{ width: 250, maxWidth: '100%', height: 40 }} />
        </div>
      </div>
      <div className={styles.rows}>
        {[62, 48, 56, 44].map(w => (
          <div key={w} className={styles.row}>
            <div className={styles.rowText}>
              <div className={styles.blank} style={{ width: `${w}%`, height: 18 }} />
              <div className={styles.blank} style={{ width: '22%', height: 11, marginTop: 9 }} />
            </div>
            <div className={`${styles.rowThumb} ${styles.blankArt}`} />
          </div>
        ))}
      </div>
    </div>
  );
}
