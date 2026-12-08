import { useEffect, useMemo, useState } from 'react';
import styles from './FavoritesBand.module.css';
import { CommentPrefs, FeedArticle, FeedSubscription, ReadingFolder } from '../types';
import { apiGet, apiPost } from '../services/api';
import { favoriteSites, siteColor, siteFavicon, siteName } from '../utils/site';
import { relTime } from '../utils/notifications';
import { track, hostOf } from '../utils/analytics';
import { canonicalArticleKey } from '../utils/articleKey';
import { destinationsFor, READING_LIST_DEST } from '../utils/saveDestinations';
import { useCommentCounts } from '../hooks/useCommentCounts';
import { useSaveCounts } from '../hooks/useSaveCounts';
import { articleEmbed } from '../utils/noteEmbed';
import { startRepost } from '../utils/composerSeed';
import { CommentBar } from './CommentsPanel';
import ArticleDetailModal from './ArticleDetailModal';
import SaveButton from './SaveButton';

// The top of Today: what's new from the sites you favorited, as big cover
// cards, above the river. Favorites get more of the page (v2 plan, Phase 2);
// this is the most direct way of giving it to them.
//
// Unread only, and it shrinks as you read: opening a card marks it read and
// takes it out, so the band is "what you haven't seen from the sites you care
// most about" and empties itself rather than going stale. With no favorites,
// or nothing unread from them, it renders nothing at all. The sidebar is
// where favoriting is explained, and an empty band would just push the river
// down.
//
// It reads the same endpoint as the river, scoped with favorites=1, so the
// two can't disagree about what counts as a favorite's article.
//
// Each card carries the same action strip a feed card does - Discuss and Save -
// because the band is where a favorite's article is first met, and the two
// things worth doing to one you haven't read yet are reading it with the
// discussion around it, or keeping it. The buttons sit beside the card's link
// rather than inside it: the card is one <a>, and a button nested in a link is
// not interactive content at all (see the identical split in FeedPanel).

const SHOWN = 6;
// Asked for generously, since read articles come back too and are dropped here.
const FETCHED = 24;

// Hoisted so the reconciliation effect below sees a stable empty set rather
// than a new one every render - the same reason FeedPanel's NO_SAVED_KEYS.
const NO_SAVED_KEYS: Set<string> = new Set();

const BookmarkIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
  </svg>
);

// The same bookmark, filled - a save is a state to read off the card at a
// glance. The same glyph the feed and reading list use.
const BookmarkFilledIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor"
    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
  </svg>
);

interface Props {
  sites: FeedSubscription[];
  /** Bumped when the river reloads, so the band follows it. */
  refreshKey: number;
  /** New sidebar badge counts after a card is opened. */
  onUnreadCountsChange: (updates: { id: string; unreadCount: number }[]) => void;
  /** Canonical keys (see utils/articleKey) of everything already saved, so a
      card's Save button can show its state. Same set the feed reads. */
  savedKeys?: Set<string>;
  /** The page's save handler, the same one the feed's cards call. */
  onSaveArticle: (
    a: { id: string; url: string; title: string; source: string; categories: string[]; readTime: number | null; imageUrl: string | null },
    card: { markSaved: () => void; restore: () => void },
    dest?: { folderId: string | null },
  ) => void;
  /** Take an article back out of the reading list / Library. Absent leaves
      Save as a one-way action, exactly as on the feed. */
  onUnsaveArticle?: (url: string) => void;
  /** Library shelves, offered behind the Save button's caret. */
  readingFolders?: ReadingFolder[];
  /** Make a new shelf and resolve to its id, from that same menu. */
  onCreateFolder?: (name: string) => Promise<string>;
  commentPrefs: CommentPrefs;
  /** Start an Explore thread about an article. Absent when no model is connected. */
  onAsk?: (url: string, title: string) => void;
  onViewProfile?: (username: string) => void;
}

export default function FavoritesBand({
  sites, refreshKey, onUnreadCountsChange,
  savedKeys = NO_SAVED_KEYS, onSaveArticle, onUnsaveArticle,
  readingFolders = [], onCreateFolder, commentPrefs, onAsk, onViewProfile,
}: Props) {
  const favorites = favoriteSites(sites);
  const favoriteKey = favorites.map(s => s.id).join(',');
  const [articles, setArticles] = useState<FeedArticle[]>([]);
  // The article open in the reader - what the Discuss pill opens, the same
  // reader the feed and the reading list carry of their own.
  const [reading, setReading] = useState<FeedArticle | null>(null);

  useEffect(() => {
    if (!favoriteKey) { setArticles([]); return; }
    let cancelled = false;
    apiGet<{ articles: FeedArticle[] }>(`/api/v1/feeds/articles?favorites=1&limit=${FETCHED}`)
      .then(d => {
        if (cancelled) return;
        const shown = d.articles.filter(a => !a.read).slice(0, SHOWN);
        setArticles(shown);
        // The band's click-through denominator. It has one layout of its own,
        // so none is named.
        if (shown.length > 0) track('cards_shown', { surface: 'favorites', count: shown.length });
      })
      .catch(() => { if (!cancelled) setArticles([]); });
    return () => { cancelled = true; };
  }, [favoriteKey, refreshKey]);

  // The same two counts the feed's cards carry, for the same pills. One
  // request for the whole visible strip, and a band that shrinks as cards are
  // opened never re-asks for the ones that left.
  const links = useMemo(() => articles.map(a => a.link), [articles]);
  const { counts: commentCounts, setCount: setCommentCount } = useCommentCounts(links);
  const { counts: saveCounts, adjust: adjustSaveCount } = useSaveCounts(links);

  // Saved state is really the parent's `savedKeys`, with a local override for
  // the beat between a press committing and the list behind it catching up -
  // the same reconciliation the feed's cards do, so a save pressed here shows
  // up filled in here the moment it is pressed.
  const [savedOverride, setSavedOverride] = useState<Map<string, boolean>>(new Map());
  useEffect(() => {
    setSavedOverride(prev => {
      if (prev.size === 0) return prev;
      const next = new Map(prev);
      for (const [key, want] of prev) if (savedKeys.has(key) === want) next.delete(key);
      return next.size === prev.size ? prev : next;
    });
  }, [savedKeys]);

  const isSaved = (url: string) => {
    const key = canonicalArticleKey(url);
    return savedOverride.get(key) ?? savedKeys.has(key);
  };

  function setSavedFlag(url: string, value: boolean) {
    setSavedOverride(prev => new Map(prev).set(canonicalArticleKey(url), value));
  }

  // `dest` is what the Save button's caret picked: absent means the reading
  // list. The article stays in the band either way - the band's own contract
  // is that opening a card is what takes it out, and saving is not opening.
  function saveArticle(a: FeedArticle, dest?: { folderId: string | null }) {
    const was = isSaved(a.link);
    onSaveArticle(
      { id: a.id, url: a.link, title: a.title, source: a.source, categories: a.categories, readTime: a.readTime, imageUrl: a.imageUrl },
      {
        // The save count moves with the button, and only when this press
        // actually adds the viewer to it - the same arithmetic the feed does.
        markSaved: () => { setSavedFlag(a.link, true); if (!was) adjustSaveCount(a.link, 1); },
        restore: () => { setSavedFlag(a.link, was); if (!was) adjustSaveCount(a.link, -1); },
      },
      dest ? { folderId: dest.folderId } : undefined,
    );
  }

  function unsaveArticle(a: FeedArticle) {
    if (!onUnsaveArticle) return;
    setSavedFlag(a.link, false);
    adjustSaveCount(a.link, -1);
    onUnsaveArticle(a.link);
  }

  // The band renders nothing at all when there is nothing unread from
  // favorites - but the reader is mounted outside that check: opening the
  // last card empties the band, and unmounting the modal along with it would
  // take the article away mid-read.
  if (articles.length === 0 && !reading) return null;

  const siteFor = (a: FeedArticle) => favorites.find(s => s.id === a.subscriptionId);

  function opened(a: FeedArticle) {
    track('article_click', { surface: 'favorites', domain: hostOf(a.link), feedItemId: a.id });
    setArticles(prev => prev.filter(x => x.id !== a.id));
    apiPost<{ sites?: { id: string; unreadCount: number }[] }>('/api/v1/feeds/articles/read', { itemIds: [a.id] })
      .then(r => onUnreadCountsChange(r.sites ?? []))
      .catch(() => { /* the river's own read sweep will catch it */ });
  }

  // The action strip's two pills, built once per article and shared by the
  // card and its reader so the two can't drift about what they do.
  function discuss(a: FeedArticle) {
    // Reading it with the discussion around it is opening it, by the band's
    // own contract - the card leaves the strip the same way a click does.
    opened(a);
    setReading(a);
  }

  function savePill(a: FeedArticle) {
    return (
      <SaveButton
        className={styles.rowSave}
        label="Save"
        icon={<BookmarkIcon />}
        savedIcon={<BookmarkFilledIcon />}
        saved={isSaved(a.link)}
        onUnsave={onUnsaveArticle && (() => unsaveArticle(a))}
        menuLabel="Save to…"
        defaultId={READING_LIST_DEST}
        destinations={destinationsFor(readingFolders)}
        onSelect={id => saveArticle(a, id === READING_LIST_DEST
          ? undefined
          : { folderId: id || null })}
        onCreateDestination={onCreateFolder && (async name => {
          const folderId = await onCreateFolder(name);
          saveArticle(a, { folderId });
        })}
      />
    );
  }

  return (
    <>
      {articles.length > 0 && (
      <section className={styles.band} aria-label="New from your favorites">
        <h2 className={styles.heading}>
          <span className={styles.star} aria-hidden>★</span>
          New from your favorites
        </h2>
        <div className={styles.grid}>
          {articles.map(a => {
            const site = siteFor(a);
            const tint = site ? siteColor(site) : 'var(--fav)';
            return (
              <div
                key={a.id}
                className={styles.card}
                style={{ '--tile-tint': tint } as React.CSSProperties}
              >
                <a
                  className={styles.cardLink}
                  href={a.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => opened(a)}
                  onAuxClick={e => { if (e.button === 1) opened(a); }}
                >
                  {a.imageUrl
                    ? <img className={styles.cover} src={a.imageUrl} alt="" loading="lazy" />
                    : (
                      // No artwork: the site's own colour and icon, so the card is
                      // still recognisably that site rather than a grey box.
                      <span className={styles.coverBlank} aria-hidden>
                        {site && <img className={styles.coverIcon} src={siteFavicon(site)} alt="" />}
                      </span>
                    )}
                  <span className={styles.body}>
                    <span className={styles.title}>{a.title}</span>
                    <span className={styles.meta}>
                      {site ? siteName(site) : a.source}
                      {a.pubDate && <> · {relTime(a.pubDate)}</>}
                    </span>
                  </span>
                </a>
                {/* Outside the card's <a> - a button must not nest inside a link.
                    The same pair, in the same order, as a feed card's strip. */}
                <div className={styles.commentRow}>
                  <CommentBar
                    count={commentCounts[a.link] ?? 0}
                    onClick={() => discuss(a)}
                    onAsk={onAsk && (() => onAsk(a.link, a.title))}
                    onRepost={() => startRepost({
                      title: a.title,
                      embed: articleEmbed({
                        url: a.link,
                        title: a.title,
                        source: a.source,
                        imageUrl: a.imageUrl,
                        readTime: a.readTime != null ? `${a.readTime} min read` : null,
                      }),
                    })}
                    shareUrl={a.link}
                  />
                  {savePill(a)}
                </div>
              </div>
            );
          })}
        </div>
      </section>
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
          saveCount={saveCounts[reading.link] ?? 0}
          prefs={commentPrefs}
          onCountChange={setCommentCount}
          onClose={() => setReading(null)}
          onViewProfile={onViewProfile}
          onAsk={onAsk}
          actions={savePill(reading)}
        />
      )}
    </>
  );
}