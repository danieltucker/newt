import { useState, useEffect, useCallback, useMemo, useRef, memo, Fragment, type ReactNode, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { apiFetch, apiGet } from '../services/api';
import { canonicalArticleKey } from '../utils/articleKey';
import { FeedArticle, CommentPrefs, ReadingFolder, FeedFolder, FeedSubscription } from '../types';
import { faviconUrl } from '../utils/color';
import { blogAuthorOfUrl } from '../utils/blogUrl';
import { profilePathFor } from '../utils/profileUrl';
import { sitePathFor } from '../utils/siteUrl';
import { useCommentCounts } from '../hooks/useCommentCounts';
import { useSaveCounts } from '../hooks/useSaveCounts';

import { articleEmbed } from '../utils/noteEmbed';
import { startRepost } from '../utils/composerSeed';
import { CommentBar } from './CommentsPanel';
import ArticleDetailModal from './ArticleDetailModal';
import LayoutSwitch, { type LayoutOption, ListIcon, CardsIcon, MagazineIcon, MosaicIcon, TimelineIcon, ReaderIcon, PaperIcon } from './LayoutSwitch';
import FeedFilterBar, { FilterGroup } from './FeedFilterBar';
import TagChip from './TagChip';
import SaveButton from './SaveButton';
// The Save menu's destinations, out in utils since the search results offer the
// same button - see the note there.
import { destinationsFor, READING_LIST_DEST } from '../utils/saveDestinations';
import { prepareFavorites, favoritesFor, coveringFavorites } from '../utils/favoriteTags';
import { favoriteSites, siteName } from '../utils/site';
import { encodeFavorites, decodeFavorites, currentFavorites, favoritesOptions } from '../utils/favoritesFilter';
import { hideWithoutMovingThePage } from '../utils/scrollAnchor';
import { saveCountLabel } from '../utils/saveCount';
import { track, hostOf } from '../utils/analytics';
import { groupByDay, timeBandOf, TIME_BAND_LABEL, type TimeBand } from '../utils/feedDay';
import { clusterAdjacentRuns, type ClusterRun } from '../utils/feedCluster';
import { sortEntries, nextSort, type HeadlineSortKey, type SortDir } from '../utils/feedSort';
import { buildEdition } from '../utils/edition';
import { isTypingTarget } from '../utils/isTypingTarget';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { FEED_STYLES, FEED_STYLE_META, type FeedStyle } from '../utils/feedStyle';
import NewtMark from './NewtMark';
import FeedStyleSheet from './FeedStyleSheet';
import styles from './FeedPanel.module.css';

export type RssLayout = 'list' | 'cards' | 'magazine';

/** The settings a patch to the feed's appearance can carry. Mirrors the keys
    in utils/feedStyle plus the picker's three switches - kept here rather than
    imported from the hook so this component stays free of settings plumbing
    and the shell decides what a write means. */
export interface FeedAppearancePatch {
  feedStyle?: FeedStyle;
  feedDensity?: 'comfortable' | 'compact';
  feedShowImages?: boolean;
  feedDimRead?: boolean;
  feedGroupSource?: boolean;
}

export interface FeedAppearance {
  style: FeedStyle;
  density: 'comfortable' | 'compact';
  showImages: boolean;
  dimRead: boolean;
  groupSource: boolean;
  onChange: (patch: FeedAppearancePatch) => void;
}

export const LAYOUT_OPTIONS = [
  { value: 'list' as const,     title: 'List',     icon: <ListIcon /> },
  { value: 'cards' as const,    title: 'Cards',    icon: <CardsIcon /> },
  { value: 'magazine' as const, title: 'Magazine', icon: <MagazineIcon /> },
];

// The Pond switcher's options: the board's four styles, in the board's order,
// wearing the board's icons. Names come from FEED_STYLE_META so the switcher,
// the picker sheet and any tooltip all say the same word for the same shape.
const STYLE_ICON: Record<FeedStyle, () => ReturnType<typeof ListIcon>> = {
  cards: CardsIcon,
  headlines: ListIcon,
  mosaic: MosaicIcon,
  timeline: TimelineIcon,
  reader: ReaderIcon,
  paper: PaperIcon,
};
export const STYLE_OPTIONS: LayoutOption<FeedStyle>[] = FEED_STYLES.map(s => {
  const Icon = STYLE_ICON[s];
  return { value: s, title: FEED_STYLE_META[s].name, icon: <Icon /> };
});

// Past this many options a filter list grows a search box.
const SEARCHABLE_AT = 8;

// How long to sit on newly-read ids before sending them up, so a fast scroll
// through a screenful costs one request instead of a dozen
const READ_FLUSH_MS = 600;

// How often an open feed asks whether anything has arrived. This only counts —
// it never inserts — so it can afford to be quiet. Paused while the tab is
// hidden, and run once immediately on coming back, which is the case that
// actually matters: the feed you left open yesterday.
const NEW_CHECK_MS = 3 * 60 * 1000;

// How long a page has to have been sitting there before it offers to go and
// refetch the feeds. A refresh control on a page drawn thirty seconds ago is
// answering a question nobody has; on one left open over lunch it is the only
// question there is. So it isn't in the toolbar at all - it arrives when it
// starts being the thing you want.
const PAGE_STALE_MS = 15 * 60 * 1000;

// ── The phone magazine pager is gone (v2.2.0) ──
// Magazine on a phone used to be a pager: one card to a screen, one swipe per
// card, a fixed snap unit each. The fixed unit was the whole problem. A card
// whose words needed more room than the unit gave was clipped by whatever the
// flex arithmetic left - a headline cut through the middle of a letter,
// reported from a phone twice, and every patch moved the clipping somewhere
// else (a scrollable words region, a yielding hero) rather than removing it.
// A container with a height it must not exceed and content it must fit has no
// honest answer; the honest answer is a container with no height of its own.
// Magazine on a phone is one column of natural-height cards now - the same
// magazine grid as every other screen, collapsed to one track - and nothing
// on a card is ever cut. Do not reintroduce a snap unit without solving
// that, not for anyone.

interface Props {
  /** The reader's own categories, offered as one of the filters. */
  feedFolders: FeedFolder[];
  /** Every feed followed, in the reader's own order.
   *
   *  The list, not a count, because the Site filter is built from it: the sites
   *  worth offering are the ones subscribed to, not the ones that happen to have
   *  dealt a card into the page on screen. Its length still decides the empty
   *  state - zero gets "add some feeds" rather than "nothing published yet",
   *  which are different problems and only one of them has a button that helps.
   */
  subscriptions: FeedSubscription[];
  /** Opens the feed manager. The feed is the only place that knows you're
      looking at feeds, so it's where managing them belongs. */
  onManageFeeds: () => void;
  /** `dest` is set only when the reader picked a Library shelf over the
      reading list; a null folderId inside it means Unsorted.
      `card` is how the save reports back to the tile it came from. Call
      `markSaved` as soon as the save is committed to - not when it lands - and
      `restore` if it turns out not to have. See handleSave. */
  onSaveArticle: (
    a: { id: string; url: string; title: string; source: string; categories: string[]; readTime: number | null; imageUrl: string | null; snippet: string | null },
    card: { markSaved: () => void; restore: () => void },
    dest?: { folderId: string | null },
  ) => void;
  /** Canonical keys (see utils/articleKey) of everything already in the reading
      list or the Library, so a card can show its Save button already filled in.
      Comes from the parent's copy of the list, which is what makes the state
      survive a reload - the feed itself has no idea what you have saved. */
  savedKeys?: Set<string>;
  /** Take an article back out of the reading list / Library - what pressing a
      filled Save button does. Absent leaves Save as a one-way action. */
  onUnsaveArticle?: (url: string) => void;
  /** Library shelves, offered behind the Save button's caret. */
  readingFolders?: ReadingFolder[];
  /** Make a new shelf and resolve to its id, from that same menu. */
  onCreateFolder?: (name: string) => Promise<string>;
  refreshKey?: number;
  pageSize?: number;
  /** The subscription fetch itself failed. Different from following nothing
      yet - only one of those has an answer the reader can act on here. */
  feedsFailed?: boolean;
  /** Refetches the subscription list; rides with feedsFailed as its way out. */
  onRetryFeeds?: () => void;
  /** Everything about how the river draws itself that the reader chose -
      style, density and the three switches of the picker sheet (see the
      FeedStyleSheet component). One bundle because one surface edits all of
      it together, and no caller outside the shell ever sets these. */
  appearance: FeedAppearance;
  markReadOnScroll?: boolean;
  onUnreadCountsChange?: (updates: { id: string; unreadCount: number }[]) => void;
  commentPrefs: CommentPrefs;
  /** Marking everything read clears the rail's site badges too. */
  onAllMarkedRead?: () => void;
  onViewProfile?: (username: string) => void;
  /** Start an Explore thread about an article. Absent when no model is connected. */
  onAsk?: (url: string, title: string) => void;
  /** Open a publisher's page (/s/<domain>) from a card's byline. Absent means
   *  the byline stays a plain link out to the site, which is what it was. */
  onOpenSite?: (domain: string) => void;
  /** Tags worth flagging, as the user typed them. See utils/favoriteTags. */
  favoriteTags?: string[];
  /** Favorite or unfavorite the site an article came from (the byline's star). */
  onToggleFavoriteSite?: (subscriptionId: string, favorite: boolean) => Promise<void>;
  /** Star/unstar one tag - from a tag chip on a card, or from the star beside
      a topic in the filter bar. The feed has no whole-list editor of its own
      any more; the Topic list is where you curate favourites now. */
  onToggleFavoriteTag?: (tag: string) => void;
  /** Opens the Notes console. The phone tab bar has no Notes door of its own
      (the board gives it five slots and none is notes), so the filter strip's
      tail carries one - see .notesTrigger in the stylesheet. */
  onOpenNotes?: () => void;
  /** Opens the reading-list room from the end-of-feed card. Absent off the
      signed-in shell (the public front page has no pile to open). */
  onOpenReadingList?: () => void;
  /** The pile's size, printed on that card's button when there is one. */
  readingCount?: number;
}

function relativeDate(s: string | null): string {
  if (!s) return '';
  const d = new Date(s);
  if (isNaN(d.getTime())) return '';
  const diff = Date.now() - d.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString('en', { month: 'short', day: 'numeric' });
}

/** What the "Saved to …" placeholder calls a shelf. '' is Unsorted, a real shelf. */
function shelfLabel(id: string, folders: ReadingFolder[]): string {
  return folders.find(f => f.id === id)?.name ?? 'Unsorted';
}

const BookmarkIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
  </svg>
);

// The same bookmark, filled. A save is a state you should be able to read off
// the card at a glance, without stopping to compare label text.
const BookmarkFilledIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor"
    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
  </svg>
);

const CheckIcon = () => (
  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <polyline points="3 13 9 19 21 5" />
  </svg>
);

const CheckAllIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <polyline points="1 13 5 17 13 6" />
    <polyline points="10 15 12 17 22 6" />
  </svg>
);

const RefreshIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M21 12a9 9 0 1 1-2.64-6.36" />
    <polyline points="21 3 21 9 15 9" />
  </svg>
);

const ArrowUpIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M12 19V5" />
    <polyline points="5 12 12 5 19 12" />
  </svg>
);

const SlidersIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3" />
    <path d="M1 14h6M9 8h6M17 16h6" />
  </svg>
);

// The picker's own glyph: a serif A, because what it opens is the question of
// how the words read - distinct from Manage feeds' sliders right beside it.
const TypeIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 20L11 4l6 16M7.4 14.5h7.2" />
  </svg>
);

/**
 * ── A headline row you can flick sideways to save ──
 *
 * The board's Headlines style keeps the river to rows and gives the row one
 * hidden gesture: swipe right and an ember Save comes out from under it. The
 * mechanics follow the sheet's own warning - the row shifts with a transform
 * (an offset), never by re-laying-out or clipping, so no word in the row ever
 * loses a pixel to the motion.
 *
 * The axis lock is the part that had to be right: vertical movement belongs
 * to the page (the stylesheet says pan-y and the browser scrolls natively),
 * so once a drag proves itself horizontal the row takes it, and once it
 * proves itself vertical the row lets go entirely. A release past the
 * threshold saves; anything shorter springs back. The click that would
 * otherwise land when a drag ends on top of a link is swallowed - a gesture
 * is not a press.
 */
const SWIPE_COMMIT = 72;   // how far right a flick must travel to mean "save"
const SWIPE_MAX = 96;      // and how far it travels at most, however hard

function SwipeSaveRow({ onSave, children }: { onSave: () => void; children: ReactNode }) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; axis: 'none' | 'x' | 'y' } | null>(null);
  const moved = useRef(false);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try { (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId); } catch { /* older engines */ }
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: 'none' };
    moved.current = false;
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const mx = e.clientX - d.x;
    const my = e.clientY - d.y;
    if (d.axis === 'none') {
      if (Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my)) { d.axis = 'x'; setDragging(true); }
      else if (Math.abs(my) > 10) { drag.current = null; return; }  // the page keeps the scroll
    }
    if (d.axis === 'x') {
      moved.current = true;
      setDx(Math.min(SWIPE_MAX, Math.max(0, mx)));
    }
  };
  const finish = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (!d || d.id !== e.pointerId || d.axis !== 'x') { setDx(0); return; }
    if (dx >= SWIPE_COMMIT) onSave();
    setDx(0);
  };
  const onClickCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (moved.current) {
      e.preventDefault();
      e.stopPropagation();
      moved.current = false;
    }
  };

  return (
    <div
      className={styles.swipeWrap}
      style={{ touchAction: 'pan-y' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onClickCapture={onClickCapture}
    >
      {/* Under the row: what the flick uncovers. Decorative - the press that
          matters happened on the row, and keyboard readers get saving from the
          card's own controls exactly as before. */}
      <div className={styles.swipeUnder} aria-hidden>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 4h12v17l-6-4-6 4z" />
        </svg>
        Save
      </div>
      <div
        className={styles.swipeBody}
        style={{
          transform: dx ? `translateX(${dx}px)` : undefined,
          transition: dragging ? 'none' : undefined,
        }}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * ── One picture tile of the Mosaic ──
 *
 * Image first, words second: the tile is a thumbnail of the story wearing its
 * headline underneath. No image (or images switched off in the picker) falls
 * back to the source's initial on the dotted-ground tint the board uses for
 * empty art slots, which keeps the grid even when half the river is text.
 * Tapping anywhere on it does what tapping the headline did: open, marked
 * read on the way out.
 */
function MosaicTile({ article, showImages, isNew, dimmed, onOpen }: {
  article: FeedArticle;
  showImages: boolean;
  isNew?: boolean;
  dimmed?: boolean;
  onOpen: () => void;
}) {
  const initial = (article.source ?? '').trim().charAt(0).toUpperCase() || '?';
  // The same bargain every card's links make: the href navigates natively
  // (middle-click included), and the click's only job is to say so - marking
  // read and reporting. Never prevented: a tile whose picture refuses to open
  // is a poster, not a door.
  const open = () => onOpen();
  return (
    <figure className={`${styles.tile} ${dimmed ? styles.tileDim : ''}`}>
      {showImages && article.imageUrl ? (
        <a className={styles.tileFig} href={article.link} target="_blank" rel="noopener noreferrer" onClick={open} tabIndex={-1} aria-hidden>
          <img
            className={styles.tileImg}
            src={article.imageUrl}
            alt=""
            loading="lazy"
            // A broken image hides its frame, not just the <img>: the figure
            // keeps its proportions and the fallback shows through instead.
            onError={e => { e.currentTarget.parentElement!.style.display = 'none'; }}
          />
          {isNew && <span className={styles.tileDot} role="img" aria-label="Unread" />}
        </a>
      ) : (
        <div className={styles.tileFigFallback} aria-hidden>
          <span>{initial}</span>
          {isNew && <span className={styles.tileDot} role="img" aria-label="Unread" />}
        </div>
      )}
      <figcaption>
        <a className={styles.tileTitle} href={article.link} target="_blank" rel="noopener noreferrer" onClick={open}>
          {article.title}
        </a>
        <div className={styles.tileMeta}>
          {[article.source, article.pubDate ? relativeDate(article.pubDate) : null].filter(Boolean).join(' · ')}
        </div>
      </figcaption>
    </figure>
  );
}

function domainOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

// The site's front page, for the byline link on an external article: the story
// itself is one click away on the title, so the source name should go where its
// name points - the publication, not the article again.
function siteHomeOf(url: string): string {
  try { return new URL(url).origin; } catch { return ''; }
}

// ── Magazine layout variants ──────────────────────────────────────────
export type MagVariant = 'feature' | 'standard' | 'text' | 'brief';

// Cheap stable hash so a card keeps its look across refreshes
function hashId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h);
}

// Editorial mix: long reads with artwork become wide features (spaced out so
// they don't stack), short pieces run as full-text briefs, and the rest
// alternate between image and text-only cards on a stable per-article hash.
export function magazineVariants(articles: FeedArticle[]): MagVariant[] {
  let sinceFeature = 4; // lets the first feature lead the page
  return articles.map(a => {
    const readTime = a.readTime ?? 0;
    const snippetLen = a.snippet?.length ?? 0;
    // The snippet is essentially the whole piece - run it in full. The server
    // truncates long content to ~200 chars ending in "…", so a trailing
    // ellipsis means there's more to read and it is NOT a brief.
    const complete = snippetLen > 0 && !/(…|\.\.\.)\s*$/.test(a.snippet!);
    if (complete && snippetLen <= 220 && readTime <= 2) {
      sinceFeature++;
      return 'brief';
    }
    // Long reads and meaty summaries always qualify; the hash fallback keeps
    // features appearing (~every screenful) on feeds of uniformly short items
    // A favorite site's article with artwork always qualifies, and needs only
    // half the spacing: favorites get more of the page (v2), without every
    // card in a favorites-only view turning into a feature.
    //
    // A favorite's article with more of itself to show (longSnippet - the
    // server only sends it when the site is a favorite and the snippet was
    // cut) qualifies without artwork too: the extra words are the feature,
    // and requiring a picture would hide the very content the rule exists to
    // give room to.
    const featureWorthy = (!!a.longSnippet || !!a.imageUrl) &&
      (a.favorite === true || readTime >= 4 || snippetLen >= 240 || hashId(a.id) % 3 === 0);
    if (featureWorthy && sinceFeature >= (a.favorite ? 2 : 4)) {
      sinceFeature = 0;
      return 'feature';
    }
    sinceFeature++;
    if (!a.imageUrl) return 'text';
    return hashId(a.id) % 4 === 0 ? 'text' : 'standard';
  });
}

// A default that keeps its identity between renders - the effect below is keyed
// on this set, and a fresh empty one every render would re-run it every render.
const NO_SAVED_KEYS: Set<string> = new Set();

/**
 * ── Headlines as a real table ──
 *
 * The board drew the desktop Headlines view as a table and §6 of the handoff
 * holds the line: tabular data gets <table>, <thead> and scoped heads - not a
 * grid of divs wearing table clothes. One table per day section (see the
 * render branch), columns the board named - Source, Headline, Topic, Length,
 * Age - plus a quiet save at the row's end.
 *
 * The heads are honestly steerable: clicking cycles a column through
 * ascending, descending and back to the river's own order (nextSort in
 * utils/feedSort), within this day only. aria-sort tells assistive tech which
 * way the room is facing; the sort never crosses days or pages, because the
 * river's order belongs to the server's ranking and to nobody else.
 */
function HeadlineTable({ items, isNew, isRead, dimRead, isSaved, onSave, onUnsave, onOpen }: {
  items: FeedArticle[];
  isNew: (a: FeedArticle) => boolean;
  isRead: (a: FeedArticle) => boolean;
  dimRead: boolean;
  isSaved: (link: string) => boolean;
  onSave: (a: FeedArticle) => void;
  onUnsave?: (a: FeedArticle) => void;
  /** Mark-and-report on follow-through; the anchor navigates natively. */
  onOpen: (a: FeedArticle) => void;
}) {
  const [sort, setSort] = useState<{ key: HeadlineSortKey | null; dir: SortDir }>({ key: null, dir: 'asc' });
  const rows = sortEntries(items, sort.key, sort.dir);

  const head = (label: string, key: HeadlineSortKey | null, className?: string) => (
    <th scope="col" className={className} aria-sort={sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : (key ? 'none' : undefined)}>
      {key ? (
        <button type="button" className={styles.thBtn} onClick={() => setSort(s => nextSort(key, s.key, s.dir))}>
          {label}
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ opacity: sort.key === key ? 1 : 0.35 }}>
            <path d="m6 9 6-6 6 6" />
          </svg>
        </button>
      ) : label}
    </th>
  );

  return (
    <div className={styles.hTableScroll}>
      <table className={styles.hTable}>
        <thead>
          <tr>
            {head('Source', 'source')}
            {head('Headline', null)}
            {head('Topic', null, styles.colTopic)}
            {head('Length', 'length', styles.colLength)}
            {head('Age', 'age')}
            <th scope="col"><span className={styles.srOnly}>Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map(a => {
            const read = isRead(a);
            const saved = isSaved(a.link);
            return (
              <tr key={a.id} className={dimRead && read ? styles.hRowDim : ''}>
                <td>
                  <span className={styles.hSource}>
                    {isNew(a) ? <span className={styles.hDot} aria-label="Unread" role="img" /> : null}
                    <img className={styles.hFav} src={faviconUrl(a.link)} alt="" loading="lazy"
                      onError={e => { e.currentTarget.style.visibility = 'hidden'; }} />
                    {a.source}
                  </span>
                </td>
                <td className={styles.hHeadline}>
                  <a href={a.link} target="_blank" rel="noopener noreferrer"
                    onClick={() => onOpen(a)}>{a.title}</a>
                </td>
                <td className={styles.colTopic}>{(a.categories ?? [])[0] ?? <span aria-hidden>—</span>}</td>
                <td className={styles.colLength}>{a.readTime != null ? `${a.readTime} min` : '—'}</td>
                <td>{a.pubDate ? relativeDate(a.pubDate) : '—'}</td>
                <td className={styles.hAct}>
                  <button
                    type="button"
                    className={styles.hSave}
                    aria-label={saved ? `Remove ${a.title} from your list` : `Save ${a.title} for later`}
                    title={saved ? 'Saved' : 'Save'}
                    onClick={() => { if (saved && onUnsave) onUnsave(a); else onSave(a); }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill={saved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M6 4h12v17l-6-4-6 4z" />
                    </svg>
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * ── The reading pane ──
 *
 * Half of the Reader style: the story beside the list. It fetches what the
 * modal fetches - /api/v1/articles by canonical URL, content sanitized
 * server-side under the same rules everywhere user HTML enters this app - and
 * shows the full text when there is one. When there isn't (paywalled hosts,
 * feeds that ship only leads), the pane says so plainly and offers the
 * original rather than pretending emptiness is an error.
 *
 * Results are cached per link for the life of the mount: j/k through a page
 * of stories must not fire a page of refetches.
 */
function ReaderPane({ article, saved, onToggleSave, onOpenOriginal, onDiscuss }: {
  article: FeedArticle | null;
  saved: boolean;
  onToggleSave: () => void;
  onOpenOriginal: () => void;
  onDiscuss: () => void;
}) {
  const cache = useRef(new Map<string, { content: string | null; snippet: string | null; categories: string[] }>());
  const [detail, setDetail] = useState<{ content: string | null; snippet: string | null; categories: string[] } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!article) { setDetail(null); return; }
    const hit = cache.current.get(article.link);
    if (hit) { setDetail(hit); return; }
    let live = true;
    setLoading(true);
    apiGet<{ article: { content: string | null; snippet: string | null; categories: string[] } | null }>(
      `/api/v1/articles?url=${encodeURIComponent(article.link)}`,
    ).then(res => {
      const got = res.article
        ? { content: res.article.content, snippet: res.article.snippet, categories: res.article.categories ?? [] }
        : { content: null, snippet: article.snippet, categories: article.categories ?? [] };
      cache.current.set(article.link, got);
      if (live) setDetail(got);
    }).catch(() => {
      if (live) setDetail({ content: null, snippet: article.snippet, categories: article.categories ?? [] });
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [article]);

  if (!article) {
    return (
      <div className={styles.rdPaneEmpty}>
        Pick a story and it opens here.
      </div>
    );
  }

  return (
    <div className={styles.rdPane}>
      {(detail?.categories ?? []).slice(0, 3).map(c => (
        <span key={c} className={styles.paneChip}>{c}</span>
      ))}
      <h1 className={styles.paneTitle}>{article.title}</h1>
      <div className={styles.paneMeta}>
        <img className={styles.hFav} src={faviconUrl(article.link)} alt=""
          onError={e => { e.currentTarget.style.visibility = 'hidden'; }} />
        {[article.source, article.pubDate ? relativeDate(article.pubDate) : null,
          article.readTime != null ? `${article.readTime === 1 ? '1 min' : `${article.readTime} min`} read` : null]
          .filter(Boolean).join(' · ')}
      </div>
      <div className={styles.paneActions}>
        <button type="button" className={styles.panePrimary} onClick={onOpenOriginal}>Open original</button>
        <button type="button" className={styles.paneGhost} onClick={onToggleSave}>
          {saved ? 'Saved' : 'Save'}
        </button>
        <button type="button" className={styles.paneGhost} onClick={onDiscuss}>Discuss</button>
      </div>
      <div className={styles.paneBody}>
        {loading && <div className={styles.paneLoading}>Fetching the full text…</div>}
        {!loading && detail?.content ? (
          // Sanitized server-side (sanitize-html, see the security model) - the
          // same trust the article reader places in this markup.
          <div className={styles.readerProse} dangerouslySetInnerHTML={{ __html: detail.content }} />
        ) : !loading && (
          <p className={styles.paneSnippet}>
            {detail?.snippet || 'No full text stored for this one - the original is one press away above.'}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * ── The front page ──
 *
 * "The newt evening edition" - one paper cut out of the loaded river: a lead
 * with art when the river brought any, a Latest column, and numbered Quick
 * reads for the shortest things on the page (all three decisions live in
 * utils/edition, tested). The board's comic box is absent on purpose: no
 * comic source exists in this app, and the handoff's rule for unsourced
 * sample content is removal, not a placeholder.
 *
 * Below ~1000px the FeedPanel does not draw this at all - Paper falls back to
 * Cards there, because a front page needs the width its columns assume.
 */
function PaperEdition({ articles, onOpen, isRead, dimRead }: {
  articles: FeedArticle[];
  onOpen: (a: FeedArticle) => void;
  isRead: (a: FeedArticle) => boolean;
  dimRead: boolean;
}) {
  // One clock per mount: the edition is named when the page was drawn.
  const [now] = useState(() => new Date());
  const ed = buildEdition(articles, now);
  if (!ed.lead) return null;

  const eyebrow = (() => {
    const wd = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][now.getDay()];
    const mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][now.getMonth()];
    return `${wd}, ${now.getDate()} ${mo.toUpperCase()}`;
  })();

  const meta = (a: FeedArticle) =>
    [a.source, a.pubDate ? relativeDate(a.pubDate) : null].filter(Boolean).join(' · ');

  return (
    <div className={styles.paper}>
      <header className={styles.paperMasthead}>
        <div className={styles.paperEyebrow}>{eyebrow.toUpperCase()}</div>
        <h2 className={styles.paperName}>The newt {ed.word} edition</h2>
      </header>
      <div className={styles.paperGrid}>
        <article className={`${styles.paperLead} ${dimRead && isRead(ed.lead) ? styles.hRowDim : ''}`}>
          {ed.lead.imageUrl && (
            <a href={ed.lead.link} target="_blank" rel="noopener noreferrer" onClick={() => onOpen(ed.lead!)} tabIndex={-1} aria-hidden className={styles.paperLeadFig}>
              <img src={ed.lead.imageUrl} alt="" loading="lazy"
                onError={e => { e.currentTarget.parentElement!.style.display = 'none'; }} />
            </a>
          )}
          <a className={styles.paperLeadTitle} href={ed.lead.link} target="_blank" rel="noopener noreferrer" onClick={() => onOpen(ed.lead!)}>
            {ed.lead.title}
          </a>
          <div className={styles.paperLeadMeta}>{meta(ed.lead)}</div>
        </article>
        <section className={styles.paperCol}>
          <div className={styles.tlBandLabel}>Latest</div>
          <ul className={styles.paperList}>
            {ed.latest.map(a => (
              <li key={a.id} className={dimRead && isRead(a) ? styles.hRowDim : ''}>
                <a href={a.link} target="_blank" rel="noopener noreferrer" onClick={() => onOpen(a)} className={styles.paperItem}>
                  {a.title}
                </a>
                <div className={styles.tileMeta}>{meta(a)}</div>
              </li>
            ))}
          </ul>
        </section>
        {ed.quick.length > 0 && (
          <section className={styles.paperColNarrow}>
            <div className={styles.tlBandLabel}>Quick reads</div>
            <ol className={styles.paperQuick}>
              {ed.quick.map(a => (
                <li key={a.id}>
                  <a href={a.link} target="_blank" rel="noopener noreferrer" onClick={() => onOpen(a)} className={styles.paperQuickItem}>
                    {a.title}
                  </a>
                  <span className={styles.paperQuickMeta}>{a.readTime} min</span>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </div>
  );
}

function FeedPanel({ feedFolders, subscriptions, onManageFeeds, onSaveArticle, savedKeys = NO_SAVED_KEYS, onUnsaveArticle, readingFolders = [], onCreateFolder, refreshKey, pageSize = 10, feedsFailed = false, onRetryFeeds, appearance, markReadOnScroll = true, onUnreadCountsChange, commentPrefs, onAllMarkedRead, onViewProfile, onAsk, onOpenSite, favoriteTags = [], onToggleFavoriteTag, onToggleFavoriteSite, onOpenNotes, onOpenReadingList, readingCount }: Props) {
  const [readIds, setReadIds]           = useState<Set<string>>(new Set());
  const [articles, setArticles]         = useState<FeedArticle[]>([]);
  const [total, setTotal]               = useState(0);
  const [loading, setLoading]           = useState(true);
  const [loadingMore, setLoadingMore]   = useState(false);
  const [error, setError]               = useState('');
  // A failed "load more" is not a failed feed. The full-screen branch below is
  // for page one - there is nothing to keep - but tearing down thirty loaded
  // cards because page four hit a blip costs the reader their whole position.
  // Deeper failures surface beside the button instead, with the list intact.
  const [moreError, setMoreError]       = useState('');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  // A subscription id, not a source name. Site joined Category on the server
  // in v1.25.0; see the scope note on `load` below for why it had to.
  const [activeFeedId, setActiveFeedId] = useState<string | null>(null);
  // Category and site are the two filters that go to the server; topic still
  // sifts what has already been fetched. The difference is that the first two
  // narrow the query itself, because `total` and `unread` are counted against
  // that query and paging measures against `total`. A topic is a property of an
  // article rather than of a subscription, so there is no subscription set that
  // expresses it and nothing for the scope to be narrowed to.
  const [activeFeedFolder, setActiveFeedFolder] = useState<string | null>(null);
  // The picker sheet ("How should it read?") and the runs the reader has
  // unfolded under "group by source". Both are session state on purpose: the
  // sheet's answers live in settings (see appearance.onChange), and which
  // piles are open is a this-scroll decision, not a preference.
  const [showStylePicker, setShowStylePicker] = useState(false);
  const [expandedClusters, setExpandedClusters] = useState<ReadonlySet<string>>(new Set());
  // Reader mode's chosen story and the width it needs its pane at. The
  // keyboard listener lives up here - before every early return below, where a
  // hook may not go - and reaches the renders' current state through the refs
  // assigned mid-body; see the note on it further down.
  const wideLayout = useMediaQuery('(min-width: 1000px)');
  const [readerSelId, setReaderSelId] = useState<string | null>(null);
  const readerEntriesRef = useRef<FeedArticle[]>([]);
  const selIdRef = useRef<string | null>(null);
  const savedKeysRef = useRef(savedKeys);
  const readerActionsRef = useRef<{ toggleSave: (a: FeedArticle) => void; openOriginal: (a: FeedArticle) => void }>({
    toggleSave: () => undefined,
    openOriginal: () => undefined,
  });

  // Reader mode's keys, per the board's own hint line ("J and K move through
  // the list, S saves, O opens"): j/k walks the loaded river, s toggles the
  // selected story's save, o or Enter takes it to the original. Everything
  // mutable rides the refs above - assigned during every render - so this one
  // listener, registered per style-and-width pair, can never act on a stale
  // page. Plain letters only, modifiers pass through, and nowhere near a text
  // field (isTypingTarget). Deliberately not exhaustive-deps clean: the refs
  // ARE the dependency channel.
  useEffect(() => {
    if (appearance.style !== 'reader' || !wideLayout) return;
    const pick = (id: string) => {
      setReaderSelId(id);
      markRead([id]);   // reading the pane is reading the story
    };
    const move = (delta: number) => {
      const list = readerEntriesRef.current;
      if (list.length === 0) return;
      const cur = list.findIndex(a => a.id === selIdRef.current);
      const next = cur === -1
        ? (delta > 0 ? 0 : list.length - 1)
        : Math.min(list.length - 1, Math.max(0, cur + delta));
      pick(list[next].id);
    };
    const current = () => readerEntriesRef.current.find(a => a.id === selIdRef.current) ?? null;
    function onKey(e: KeyboardEvent) {
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      switch (e.key.toLowerCase()) {
        case 'j': move(1); break;
        case 'k': move(-1); break;
        case 's': { const a = current(); if (a) readerActionsRef.current.toggleSave(a); break; }
        case 'o': { const a = current(); if (a) readerActionsRef.current.openOriginal(a); break; }
        case 'enter': { const a = current(); if (a) readerActionsRef.current.openOriginal(a); break; }
        default: return;
      }
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appearance.style, wideLayout]);

  // Keep the selected row in sight when the keys walk it off-screen. DOM-queried
  // rather than ref-threaded: the rows live hundreds of lines below this hook.
  useEffect(() => {
    if (!readerSelId) return;
    const el = document.querySelector(`[data-rd="${CSS.escape(readerSelId)}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [readerSelId]);
  const toggleCluster = useCallback((key: string) => {
    setExpandedClusters(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }, []);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  // Favorite sites only. Goes to the server with folder and site, for the same
  // reason they do: counts and paging have to be measured against it.
  const [favoritesScope, setFavoritesScope] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  /**
   * What a card should show while the reading list catches up with it.
   *
   * Saved state is really the parent's `savedKeys`, which is the reading list
   * itself and therefore the only copy that survives a reload. But that list
   * only changes once the write lands, and a Save button that waits a round trip
   * before filling in reads as a press that missed - so a press records what it
   * committed to here, keyed on the canonical URL, and this wins until the list
   * agrees (or the write fails and puts it back).
   */
  const [savedOverride, setSavedOverride] = useState<Map<string, boolean>>(new Map());
  // Folder-wide, straight from the server, so the chip agrees with the site
  // tiles in the rail rather than counting only what happens to be loaded.
  const [unreadTotal, setUnreadTotal] = useState(0);

  // No pager on a phone any more - see the note at the top of this file.
  // Everything that used to have to reach the pager's scrollport (the read
  // sweep, the infinite-scroll observer, "back to the top") reaches the
  // window again, which is the only scrollport there is.

  // ── Arrivals ──
  // The feed does not restock itself while you're reading it. Anything that
  // lands after the page was drawn would push whatever you were looking at down
  // the screen and change where your next click goes, so new articles are
  // counted and announced, and only inserted when you say so.
  //
  // `loadedAt` is the server's own clock, taken before it read the page, and is
  // what the count is measured against - the client's clock is not the same
  // clock and may be minutes out.
  const [loadedAt, setLoadedAt] = useState<string | null>(null);
  const [newCount, setNewCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  // Whether this page has been up long enough to be worth refetching. Measured
  // from the last load rather than from mount, so refreshing genuinely resets
  // it instead of leaving the button hanging around after it has been used.
  const [stale, setStale] = useState(false);

  // ── What the unread filter shows ──
  // Not "everything currently unread": read-on-scroll would then delete each
  // card as you passed it and you'd never reach the bottom. Instead an article
  // is judged once, when it first comes under the filter, and keeps its place
  // for as long as the filter stays on.
  //
  // The first cut of this snapshotted the read set instead, and tested new
  // arrivals against that snapshot - so every already-read article on every page
  // fetched afterwards passed the filter, which is why the list filled up with
  // cards carrying no unread outline.
  const [unreadPinned, setUnreadPinned] = useState<Set<string>>(new Set());
  // Ids the filter has already ruled on, so each is judged exactly once.
  const unreadJudged = useRef<Set<string>>(new Set());

  // Tokenize the favorites once per change, not once per card.
  const favorites = useMemo(() => prepareFavorites(favoriteTags), [favoriteTags]);

  // Which favorites each article hits, keyed by id. Runs over the loaded page
  // only - this decorates what's on screen and is not a way to rank the feed;
  // articles on later pages haven't been fetched. See utils/favoriteTags.
  const favHits = useMemo(() => {
    const m = new Map<string, string[]>();
    if (favorites.length === 0) return m;
    for (const a of articles) {
      const hits = favoritesFor(a.categories, favorites);
      if (hits.length > 0) m.set(a.id, hits);
    }
    return m;
  }, [articles, favorites]);

  const allCategories = useMemo(
    () => Array.from(new Set(articles.flatMap(a => a.categories))).sort(),
    [articles]
  );

  /**
   * The sites offered by the Site filter: every feed followed, in the scope the
   * category filter has set — not the sites the loaded page happens to contain.
   *
   * This is the whole of the fix. The list used to be `articles.map(a => a.source)`,
   * which meant a publisher only appeared in the filter once it had already put
   * an article in front of you: to narrow down to one that had been quiet for a
   * few pages you had to page the river until it turned up, at which point you
   * no longer needed the filter. Reading it off the subscriptions instead means
   * a site is filterable because you follow it, which is the only thing that
   * should ever have decided it.
   *
   * Narrowed by the active category, because that is the scope the request is
   * already made in: offering a site from Local while Tech is selected would be
   * offering a filter that resolves to nothing.
   *
   * The label matches what the cards say, and has to be derived the same way the
   * server derives it (see the `source` field in routes/feeds.ts): the
   * subscription's own name wins, then the publisher's title, then the host.
   */
  const siteOptions = useMemo(() => {
    const inScope = activeFeedFolder
      ? subscriptions.filter(sb => sb.feedFolderId === activeFeedFolder)
      : subscriptions;
    return inScope
      .map(sb => ({
        value: sb.id,
        label: sb.name || sb.title || domainOf(sb.url) || sb.url,
        hint: domainOf(sb.url),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [subscriptions, activeFeedFolder]);

  // Favourites that nothing on screen is tagged with any more.
  //
  // The Topic list is the only place the feed lets you curate favourites now,
  // and it can only offer a star against a topic it is showing - so a favourite
  // that has stopped matching would have no star to switch off, on the very
  // page it is affecting. These get listed at the foot of that list instead.
  // `coveringFavorites([f], c)` asks the question the star asks: does this one
  // favourite cover this one topic, broad matches included.
  const orphanFavorites = useMemo(
    () => favoriteTags.filter(f => !allCategories.some(c => coveringFavorites([f], c).length > 0)),
    [favoriteTags, allCategories]
  );

  // No site test here any more: when one is picked the request was scoped to it,
  // so every article loaded is already from it. Testing `a.source` on top of that
  // would also be wrong rather than merely redundant — two subscriptions are
  // allowed to share a name, and the string cannot tell them apart.
  const displayed = articles.filter(a =>
    (!activeCategory || a.categories.includes(activeCategory)) &&
    (!favoritesOnly || favHits.has(a.id)) &&
    (!unreadOnly || unreadPinned.has(a.id))
  );

  // The filter has to go when its last match does, or you're left staring at an
  // empty feed with no obvious way out.
  useEffect(() => {
    if (favoritesOnly && favorites.length === 0) setFavoritesOnly(false);
  }, [favoritesOnly, favorites.length]);

  /**
   * The category and site the river is being asked for, as query params.
   *
   * Both narrow the query rather than the response. A client-side site filter
   * could only ever hide cards that had already been fetched, which is why the
   * old one could not offer a site until the river had dealt one of its
   * articles — and why filtering to a quiet publisher used to mean paging down
   * until you found the thing you were trying to filter for.
   *
   * It also puts the counts right. `total` and `unread` come back measured
   * against this scope, so the Unread chip counts that site's unread rather than
   * the whole river's, and "Load more · N remaining" counts what is actually
   * left to load rather than what is left before filtering.
   */
  const scope =
    (activeFeedFolder ? `&folder=${encodeURIComponent(activeFeedFolder)}` : '') +
    (activeFeedId ? `&feed=${encodeURIComponent(activeFeedId)}` : '') +
    (favoritesScope ? '&favorites=1' : '');

  /**
   * How many articles to ask for per page.
   *
   * `pageSize` is the reader's own setting (Settings - 5, 10, 20 or 50), and
   * they picked it looking at cards. A list row is less than half the height of
   * a card, so from v1.27.0 the same number covers about a third of the screen
   * it used to: ten articles is 310px of a 900px column, a page that ends well
   * before the fold and leaves the reader looking at empty space until the
   * infinite scroll has fired three times.
   *
   * Scaled rather than overridden, so the setting still means what it says
   * relative to itself - 5 is still the smallest bite and 50 still the largest,
   * and someone who set it low to keep requests small still gets a small page.
   * Only the list is dense enough to need it; cards and magazine are unchanged.
   */
  const effectivePageSize = appearance.style === 'headlines' ? pageSize * 3 : pageSize;
  // For the analytics in `load`, without making the style one of its deps:
  // a new `load` reloads the river, and switching cards to mosaic shouldn't.
  // (The event field keeps its historical name - dashboards read `layout`.)
  const styleRef = useRef(appearance.style);
  styleRef.current = appearance.style;

  // Request sequencing, in refs because state flips a render late and the race
  // is decided inside one frame. `reqSeqRef` makes last-request-wins: filter
  // switches fire overlapping loads, and whichever response resolves last must
  // not be whichever left the wire first. The busy flag is the same guard for
  // the duplicate-page problem from the other side: the manual button and the
  // IntersectionObserver can both fire within one render, both seeing an
  // unchanged `loadingMore` of false, and fetch the same offset twice. A ref
  // answers at the moment of the call, which is when the decision happens.
  const reqSeqRef = useRef(0);
  const busyRef = useRef(false);

  const load = useCallback(async (offset = 0, existing: FeedArticle[] = []) => {
    // One page fetch at a time; a fresh first page always goes through - it
    // bumps the sequence and orphans whatever was in flight.
    if (busyRef.current && offset > 0) return;
    busyRef.current = true;
    const seq = ++reqSeqRef.current;
    offset === 0 ? setLoading(true) : setLoadingMore(true);
    setError('');
    setMoreError('');
    try {
      const r = await apiFetch(`/api/v1/feeds/articles?offset=${offset}&limit=${effectivePageSize}${scope}`);
      // A superseded request says nothing about its own outcome to anyone. Its
      // flags belong to whoever took the sequence number after it.
      if (seq !== reqSeqRef.current) return;
      if (!r.ok) {
        offset === 0 ? setError('Could not load feed') : setMoreError('Could not load more');
        return;
      }
      const data: { articles: FeedArticle[]; total?: number; unread?: number; loadedAt?: string } = await r.json();
      // Dedupe by id. Paging is offset-based, so articles landing between page
      // fetches shift the river down and the next page re-deals rows this list
      // already holds; appending those raw deals the same card twice under one
      // React key. Only genuinely new arrivals are appended.
      let added: FeedArticle[] = data.articles ?? [];
      if (offset > 0) {
        const have = new Set(existing.map(a => a.id));
        added = added.filter(a => !have.has(a.id));
      }
      const merged = offset === 0 ? added : [...existing, ...added];
      setArticles(merged);
      // The click-through denominator, one event per page of cards actually
      // shown - deduped, so a re-dealt row does not inflate it.
      if (added.length > 0) {
        track('cards_shown', { surface: 'feed', layout: styleRef.current, count: added.length });
      }
      // Totals arrive with the first page only - see the server's counting
      // note. Deeper pages keep what page one measured.
      if (typeof data.total === 'number') setTotal(data.total);
      if (typeof data.unread === 'number') setUnreadTotal(data.unread);
      // Only a fresh first page is a new watermark. A "load more" is this same
      // view reaching further down it, and taking its timestamp would forgive
      // everything that had arrived in the meantime - the count would go back to
      // zero for no reason the reader could see.
      if (offset === 0 && data.loadedAt) {
        setLoadedAt(data.loadedAt);
        setNewCount(0);
      }
      // Union rather than replace - ids marked read locally this session may not
      // have reached the server yet
      const serverRead = added.filter(a => a.read).map(a => a.id);
      if (serverRead.length > 0) setReadIds(prev => new Set([...prev, ...serverRead]));
    } catch {
      if (seq === reqSeqRef.current) {
        offset === 0 ? setError('Could not load feed') : setMoreError('Could not load more');
      }
    } finally {
      // Same ownership rule as above: only the request holding the latest
      // sequence number clears the flags it raised.
      if (reqSeqRef.current === seq) {
        busyRef.current = false;
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [scope, effectivePageSize]);

  /**
   * Switching category. Clears the narrower filters, because they were chosen
   * against a list that no longer exists: a site in Tech usually isn't in Local
   * at all, and a topic that was all over one category can be absent from the
   * next.
   *
   * Done here rather than in the reload effect below, which is where it used to
   * live. That effect now also fires when the *site* changes, and clearing the
   * site from inside an effect the site triggers would either undo the pick or
   * cost a second round trip to settle.
   */
  function changeCategory(v: string | null) {
    setActiveFeedFolder(v);
    setActiveFeedId(null);
    setActiveCategory(null);
  }

  // Switching site. The topic goes for the same reason - it was picked off the
  // topics the whole river was showing, and one publisher rarely carries them
  // all. The category stays: a site is inside a category, not beside it.
  function changeSite(v: string | null) {
    setActiveFeedId(v);
    setActiveCategory(null);
  }

  // A new scope is a different list, so nothing measured against the old one
  // survives it: not the articles, not the read set the sweep compares against,
  // not the unread snapshot, not the arrivals count.
  useEffect(() => {
    setArticles([]);
    setTotal(0);
    setReadIds(new Set());
    setUnreadOnly(false);
    setUnreadPinned(new Set());
    unreadJudged.current = new Set();
    // Cleared here rather than in its own effect so it happens before the read
    // sweep seeds it - the other order wiped the seeding on every reload.
    seenRef.current = new Set();
    setNewCount(0);
    // Queued reads belonged to the old scope's river. They are dropped, not
    // flushed: a flush would POST them and then decrement THIS scope's
    // unreadTotal by a batch measured against the one being left. The articles
    // re-earn their place in the queue naturally if they turn out unread here.
    pendingRef.current.clear();
    if (flushTimer.current) { clearTimeout(flushTimer.current); flushTimer.current = null; }
    setMoreError('');
    load(0, []);
    // Every server-side filter is listed here. favoritesScope was missing when it
    // arrived in v2, so picking "All favorite sites" changed the chip and left
    // the list as it was.
  }, [activeFeedFolder, activeFeedId, favoritesScope, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Arrivals: counted here, inserted only when asked for ────────────────

  /**
   * Redraws the feed from the top, keeping the filters you set.
   *
   * Deliberately not the reset effect above: that one also clears the site and
   * topic filters, which is right when you switch category (a site in Tech
   * usually isn't in Local) and wrong here. Asking for new articles is not
   * asking to be put back at the start of your own view.
   *
   * The scroll goes to the top, because the whole point of the press was to see
   * what has arrived above what you were reading.
   */
  const reloadFromTop = useCallback(() => {
    seenRef.current = new Set();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    load(0, []);
  }, [load]);

  // Counts what has landed since `loadedAt`. Never touches the list.
  const checkForNew = useCallback(async () => {
    if (!loadedAt) return;
    try {
      const r = await apiFetch(`/api/v1/feeds/articles/new-count?since=${encodeURIComponent(loadedAt)}${scope}`);
      if (!r.ok) return;
      const data: { count: number } = await r.json();
      setNewCount(data.count);
    } catch {
      // A count that failed to arrive is not worth telling anyone about; the
      // next tick will have another go.
    }
  }, [loadedAt, scope]);

  // ── The age of what's on screen ──
  //
  // Read off a timestamp, not counted down by a timer. A phone that goes to
  // sleep suspends the page: timers stop, and depending on how long it was out
  // and how much memory the browser wanted back, a pending setTimeout may fire
  // late, fire immediately on resume, or never fire at all because the page was
  // discarded and restored from the back/forward cache with its JS heap intact
  // and its timers gone. That was the report - picking the phone up after a
  // couple of hours and finding a feed with no refresh button on it, which is
  // exactly the page that most needs one.
  //
  // A stored millisecond survives all of that: whatever happened while nobody
  // was looking, the answer to "how old is this page" is the same subtraction.
  // The timer is kept for the ordinary case - a page someone is looking at,
  // which goes stale on the stroke of fifteen minutes rather than at the next
  // three-minute tick. It is no longer the only thing that can raise the flag.
  const drawnAtRef = useRef(0);
  useEffect(() => {
    if (!loadedAt) return;
    // The client's own clock. `loadedAt` is the server's and is not comparable
    // to Date.now(); this only ever measures an elapsed time against itself.
    drawnAtRef.current = Date.now();
    setStale(false);
    const timer = setTimeout(() => setStale(true), PAGE_STALE_MS);
    return () => clearTimeout(timer);
  }, [loadedAt]);

  // Kept off the effect's dependencies so a changing callback identity can't
  // restart the interval on every render.
  const checkRef = useRef(checkForNew);
  useEffect(() => { checkRef.current = checkForNew; }, [checkForNew]);

  useEffect(() => {
    if (!loadedAt) return;
    const poll = () => {
      if (document.visibilityState !== 'visible') return;
      // Only ever raised here, never lowered: a fresh load is what clears it,
      // and that goes through the effect above.
      if (Date.now() - drawnAtRef.current >= PAGE_STALE_MS) setStale(true);
      checkRef.current();
    };
    const timer = setInterval(poll, NEW_CHECK_MS);
    // Every way a page can come back after being away. Coming back to a tab
    // that has been sitting open is the case this whole mechanism exists for -
    // "I have to refresh to get updates when I've been gone for a bit" - so it
    // asks straight away rather than waiting out the rest of an interval that
    // was running while nobody was looking, or never ran at all.
    //
    // All three are needed and none of them is redundant: switching tabs fires
    // only `visibilitychange`, a bfcache restore fires only `pageshow`, and
    // returning to a phone that merely locked the screen can fire only `focus`.
    // They also overlap - one return can fire two of them - so a wake is only
    // acted on once. Coming back is one event however many the browser sends.
    let lastWake = 0;
    const wake = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastWake < 2000) return;
      lastWake = Date.now();
      poll();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('pageshow', wake);
    window.addEventListener('focus', wake);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('pageshow', wake);
      window.removeEventListener('focus', wake);
    };
  }, [loadedAt]);

  /**
   * Go and look now, then show what came back.
   *
   * The count above only reports what the background refresher has already
   * collected, so on its own it can't answer "is there anything new right now" -
   * it would report zero for a feed nobody had polled in twenty-nine minutes.
   * This is the button that goes and asks the publishers, then redraws.
   */
  async function handleRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await apiFetch('/api/v1/feeds/refresh', {
        method: 'POST',
        body: JSON.stringify({ folder: activeFeedFolder ?? 'all', feed: activeFeedId ?? 'all', favorites: favoritesScope }),
      });
    } catch {
      // Even a failed fetch is worth reloading after: the background refresher
      // may well have collected something since this page was drawn.
    } finally {
      setRefreshing(false);
      reloadFromTop();
    }
  }

  // ── Read-on-scroll ────────────────────────────────────────────────────
  // A card flips to read once it has been on screen and then leaves past the
  // top of the viewport. Requiring it to have been seen first means "load more"
  // and folder switches can't retroactively mark a backlog you never looked at.
  const seenRef    = useRef<Set<string>>(new Set());
  const pendingRef = useRef<Set<string>>(new Set());
  const cardEls    = useRef<Map<string, HTMLElement>>(new Map());
  // Mirrors readIds - the observer callback can't see fresh state through its closure
  const readIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => { readIdsRef.current = new Set(readIds); }, [readIds]);

  // Pages fetched while the unread filter is on get judged as they land, on the
  // read state they arrive with. Declared after the mirror above so readIdsRef
  // is already up to date for the same commit that added the articles.
  useEffect(() => {
    if (!unreadOnly) return;
    let added = false;
    const next = new Set(unreadPinned);
    for (const a of articles) {
      if (unreadJudged.current.has(a.id)) continue;
      unreadJudged.current.add(a.id);
      if (!readIdsRef.current.has(a.id)) { next.add(a.id); added = true; }
    }
    if (added) setUnreadPinned(next);
  }, [articles, unreadOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushRead = useCallback(async () => {
    if (flushTimer.current) { clearTimeout(flushTimer.current); flushTimer.current = null; }
    const itemIds = Array.from(pendingRef.current);
    if (itemIds.length === 0) return;
    pendingRef.current.clear();
    try {
      const r = await apiFetch(`/api/v1/feeds/articles/read`, {
        method: 'POST',
        body: JSON.stringify({ itemIds }),
      });
      if (!r.ok) return;
      // Every id in this batch was unread when it went into the queue (see the
      // observer below), so each is one genuine transition - drawing the chip
      // down by the batch size keeps it in step with the rail's badges, which
      // the same response updates.
      setUnreadTotal(n => Math.max(0, n - itemIds.length));
      const data: { sites?: { id: string; unreadCount: number }[] } = await r.json();
      if (data.sites?.length) onUnreadCountsChange?.(data.sites);
    } catch {
      // Read state is disposable - a failed flush just means it re-marks later
    }
  }, [onUnreadCountsChange]);

  // Keeps unmount/visibility handlers off the flushRead identity
  const flushRef = useRef(flushRead);
  useEffect(() => { flushRef.current = flushRead; }, [flushRead]);

  /**
   * The one place an article becomes read, whatever decided it: scrolled past,
   * opened in the reader, or clicked through to the site.
   *
   * Scrolling used to be the only route, which is why articles you had plainly
   * looked at stayed unread - open the last card on screen, read the whole
   * thing, come back, and nothing had scrolled past the top so nothing counted.
   * Viewing is the stronger signal of the two; it just wasn't wired up.
   *
   * The outline clears immediately and the server hears about it on the next
   * flush.
   */
  const markRead = useCallback((ids: string[]) => {
    const fresh = ids.filter(id => !readIdsRef.current.has(id));
    if (fresh.length === 0) return;
    for (const id of fresh) {
      readIdsRef.current.add(id);
      pendingRef.current.add(id);
    }
    setReadIds(new Set(readIdsRef.current));
    if (flushTimer.current) clearTimeout(flushTimer.current);
    flushTimer.current = setTimeout(() => { flushRef.current(); }, READ_FLUSH_MS);
  }, []);

  // One pass over where the cards actually are. A card counts as read once it
  // sits entirely above the top of the viewport, having previously been at or
  // below it - the "previously" is what stops a folder switch or a Load more
  // from retroactively marking a backlog nobody looked at.
  //
  // This was an IntersectionObserver watching for exit events, which is why
  // articles were being skipped: the observer coalesces, and a card that goes
  // from below the fold to above it between two callbacks reports neither edge,
  // so it was never marked. Geometry can't miss - the sweep sees where every
  // mounted card is, not just the ones that happened to fire.
  //
  // Focus mode moves the goalposts. There the cards scroll inside the grid's
  // own scrollport, so a card that has been swiped past is clipped by the
  // container's top edge and never leaves the window - "above the viewport"
  // would never fire and nothing would ever be marked read. The container's
  // midpoint is the line that matters instead: it is where the snapping card
  // sits, so anything whose bottom is above it has been passed.
  const sweepRead = useCallback(() => {
    const justRead: string[] = [];
    for (const [id, el] of cardEls.current) {
      const rect = el.getBoundingClientRect();
      // A detached or display:none card measures 0x0 at the origin; treat it as
      // nothing rather than as "scrolled past".
      if (rect.height === 0 && rect.width === 0) continue;
      if (rect.bottom > 0) { seenRef.current.add(id); continue; }
      if (seenRef.current.has(id) && !readIdsRef.current.has(id)) justRead.push(id);
    }
    markRead(justRead);
  }, [markRead]);

  useEffect(() => {
    if (!markReadOnScroll) return;
    let queued = false;
    function onScroll() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; sweepRead(); });
    }
    // Seeds seenRef for everything already on screen, so the first scroll has
    // something to compare against.
    sweepRead();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    // `articles` is in the deps so newly appended pages get seeded too, or
    // the first card of a page fetched while you were already scrolled down
    // would be above the fold on its very first sweep and get skipped for
    // never having been "seen".
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [markReadOnScroll, sweepRead, articles]);

  // How far the reader has moved from the top of the page used to be watched
  // here, for the dock's fold-on-scroll. The tab bar replaced the dock and does
  // not fold - see PondTabBar - so the watcher went with it. Phase 3 of the
  // redesign brings a scroll signal back for the collapsing header; when it
  // does, this is where it belongs.

  // Don't lose queued ids to a tab close or a panel going away. Deliberately
  // NOT keyed on the category/site filters any more: a scope switch discards
  // the queue in the reset effect above instead, and flushing here would POST
  // the old scope's ids moments into the new one's life - decrementing its
  // unreadTotal by a batch counted against the scope being left. What survives
  // a scope switch is re-earned; what leaves with the panel is not lost.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flushRef.current(); };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      flushRef.current();
    };
  }, []);


  const observeCard = useCallback((el: HTMLDivElement | null, id: string) => {
    if (el) cardEls.current.set(id, el);
    else cardEls.current.delete(id);
  }, []);

  // Infinite scroll - when the sentinel below the list enters the viewport,
  // fetch the next page (the button remains as a manual fallback)
  const hasMore = articles.length < total;
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    // ...and quiet while its last attempt failed. Recreating the observer is
    // how it survives dep changes, but a fresh observation re-fires on the
    // sentinel's CURRENT position - and after a failure the sentinel is still
    // right there. Without the moreError gate, a persistently failing page
    // becomes a retry storm: fail -> flags flip -> effect re-runs -> observe
    // -> fire -> fail. The way back out is a hand ('Try again', the button),
    // which calls load directly and needs no permission from this effect.
    if (!el || !hasMore || loading || moreError) return;
    const obs = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting && !loadingMore) load(articles.length, articles);
    }, { rootMargin: '300px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, loading, loadingMore, moreError, articles, load]);

  // One list of links, counted two ways: both hooks batch a screenful into a
  // single request, so they take the same memo rather than each rebuilding it.
  const links = useMemo(() => articles.map(a => a.link), [articles]);

  const { counts: commentCounts, setCount: setCommentCount } = useCommentCounts(links);

  // How many people have saved each article. An aggregate - never who.
  const { counts: saveCounts, adjust: adjustSaveCount } = useSaveCounts(links);

  // The article open in the reader modal
  const [reading, setReading] = useState<FeedArticle | null>(null);

  // ── Mark everything read ──────────────────────────────────────────────
  // Covers the pages that haven't been scrolled to yet, which is the whole
  // point - the server walks the subscriptions rather than the loaded list.
  // Scoped to the active category, so clearing Tech doesn't quietly wipe the
  // news you hadn't got to.
  const [markingAll, setMarkingAll] = useState(false);
  const unreadShowing = markReadOnScroll && displayed.some(a => !readIds.has(a.id));

  async function handleMarkAllRead() {
    if (markingAll) return;
    setMarkingAll(true);
    // Anything already queued would otherwise land after the bulk write
    pendingRef.current.clear();
    if (flushTimer.current) { clearTimeout(flushTimer.current); flushTimer.current = null; }
    try {
      const r = await apiFetch('/api/v1/feeds/articles/read-all', {
        method: 'POST',
        body: JSON.stringify({ folder: activeFeedFolder ?? 'all', feed: activeFeedId ?? 'all' }),
      });
      if (r.ok) {
        const data: { itemIds: string[]; sites?: { id: string; unreadCount: number }[] } = await r.json();
        for (const id of data.itemIds ?? []) readIdsRef.current.add(id);
        // Whatever is on screen is read now, even if the feed shifted mid-call
        for (const a of articles) readIdsRef.current.add(a.id);
        setReadIds(new Set(readIdsRef.current));
        setUnreadTotal(0);
        if (data.sites?.length) onUnreadCountsChange?.(data.sites);
        onAllMarkedRead?.();
      }
    } catch {
      // Read state is disposable - scrolling will re-mark on the next pass
    } finally {
      setMarkingAll(false);
    }
  }

  // An override has done its job the moment the reading list says the same
  // thing, and holding it past that point would freeze the card against a list
  // that has since changed elsewhere - unsaved from the reading list panel, say.
  useEffect(() => {
    setSavedOverride(prev => {
      if (prev.size === 0) return prev;
      const next = new Map(prev);
      for (const [key, want] of prev) if (savedKeys.has(key) === want) next.delete(key);
      return next.size === prev.size ? prev : next;
    });
  }, [savedKeys]);

  const isSaved = useCallback((url: string) => {
    const key = canonicalArticleKey(url);
    return savedOverride.get(key) ?? savedKeys.has(key);
  }, [savedOverride, savedKeys]);

  const setSavedFlag = useCallback((url: string, value: boolean) => {
    setSavedOverride(prev => new Map(prev).set(canonicalArticleKey(url), value));
  }, []);

  // `dest` is what the Save button's caret picked: absent means the reading
  // list, which is what pressing the label alone does. A Library shelf skips
  // the reading list entirely - the article is one you're filing, not one
  // you're queueing to read.
  //
  // The article stays on the feed either way. Saving used to dismiss it - the
  // card greyed out and the next refresh took it away - which made a save an
  // exit as much as a save, and there was nothing to press if you had filed the
  // wrong thing. It is a toggle now, and the card is just a card that is saved.
  //
  // These handlers take the article as their argument and hold a stable
  // identity, so memo(ArticleCard) can shallow-compare its props: the per-card
  // closures they replaced were rebuilt every render and defeated the compare,
  // re-drawing the whole river whenever anything inside this panel moved.
  const handleSave = useCallback((a: FeedArticle, dest?: { folderId: string | null; label: string }) => {
    // What the button was showing before this press: a failed save puts that
    // back rather than assuming "not saved", since a copy may already be filed
    // somewhere else and this press only added a second one.
    const was = isSaved(a.link);
    onSaveArticle(
      // The snippet rides along: the saved row's magazine view shows article
      // text like the feed's, and the card is where the text first exists.
      // The longest form the card had - a favorite's longer excerpt included.
      { id: a.id, url: a.link, title: a.title, source: a.source, categories: a.categories, readTime: a.readTime, imageUrl: a.imageUrl, snippet: a.longSnippet ?? a.snippet },
      {
        // The save count moves with the button, and only when this press
        // actually adds the viewer to it: filing an article they had already
        // saved onto a second shelf is a second row but the same person, which
        // is what the server counts.
        markSaved: () => { setSavedFlag(a.link, true); if (!was) adjustSaveCount(a.link, 1); },
        restore: () => { setSavedFlag(a.link, was); if (!was) adjustSaveCount(a.link, -1); },
      },
      dest ? { folderId: dest.folderId } : undefined
    );
  }, [isSaved, onSaveArticle, adjustSaveCount, setSavedFlag]);

  // Pressing a filled Save button. The card fills out again on its own if the
  // parent's delete fails, because the override is dropped the moment the
  // reading list disagrees with it.
  const handleUnsave = useCallback((a: FeedArticle) => {
    if (!onUnsaveArticle) return;
    setSavedFlag(a.link, false);
    // Follows the button for the same reason the button doesn't wait: a number
    // that only moves after a round-trip reads as one that ignored you. There
    // is no failure callback on this path, so a delete that fails leaves the
    // count one low until the next load refetches it.
    adjustSaveCount(a.link, -1);
    onUnsaveArticle(a.link);
  }, [onUnsaveArticle, adjustSaveCount, setSavedFlag]);

  // Opening the reader and clicking through both mark the article read - one
  // stable handler each, taking the article, for the same memo reason.
  const openReader = useCallback((a: FeedArticle) => {
    markRead([a.id]);
    setReading(a);
  }, [markRead]);

  const openLinkMarkRead = useCallback((a: FeedArticle) => {
    markRead([a.id]);
    track('article_click', { surface: 'feed', layout: styleRef.current, domain: hostOf(a.link), feedItemId: a.id });
  }, [markRead]);

  // The Reader keyboard's two presses, refreshed every render so the once-
  // registered listener always acts through this page's handlers.
  readerActionsRef.current = {
    toggleSave: a => {
      if (isSaved(a.link)) { if (onUnsaveArticle) handleUnsave(a); }
      else handleSave(a);
    },
    openOriginal: a => {
      openLinkMarkRead(a);
      window.open(a.link, '_blank', 'noopener');
    },
  };

  function toggleUnreadOnly() {
    if (unreadOnly) { setUnreadOnly(false); return; }
    const pinned = new Set<string>();
    unreadJudged.current = new Set();
    for (const a of articles) {
      unreadJudged.current.add(a.id);
      if (!readIdsRef.current.has(a.id)) pinned.add(a.id);
    }
    setUnreadPinned(pinned);
    setUnreadOnly(true);
  }

  // Category, site and topic are one control. They used to be two chips sitting
  // beside a row of every topic in the feed, which made the tags the loudest
  // thing on the page and left the controls scattered across it.
  //
  // Favourites folded into Topic in v1.25.0 and stopped being a chip of its own.
  // It was never a fourth axis - it selects topics, by star instead of by name -
  // and it is the same list you star from, so the filter and the thing it
  // filters on now live in one panel: Favorites at the head, then every topic
  // with its star beside it, then the favourites this feed has stopped
  // publishing. The two compose, so Favorites *and* one topic is still sayable.
  //
  // Built here, above the early returns, because the control bar below is drawn
  // in every state - including the ones with no articles, where these groups
  // come out empty and FeedFilterBar folds them away on its own.
  // The byline star. The parent's site list is the one record of what's a
  // favorite (it updates at once and puts itself back on failure), and every
  // card reads from it, so favoriting here, in the sidebar or on a site page
  // all show up on every card from that site straight away. Stable identity
  // for the memoized card - a fresh wrapper per render defeated its compare.
  const toggleFavoriteSite = useMemo(() => onToggleFavoriteSite
    ? (subscriptionId: string, favorite: boolean) => {
        onToggleFavoriteSite(subscriptionId, favorite).catch(() => { /* rolled back by the parent */ });
      }
    : undefined, [onToggleFavoriteSite]);

  // ── Favorites, sites and tags in one place (v2) ──
  // Everything starred, in one group at the head of the bar: favorite sites,
  // then favorite tags (decision log, 2026-12-04). It owns no state of its own.
  // Each choice drives a filter that already exists, so the Site and Topic
  // groups show the same selection and clearing either clears it here too:
  //   sites      favorite sites only, scoped on the server (favoritesScope)
  //   site:<id>  that one site, via the Site filter
  //   tags       articles matching any favorite tag, via favoritesOnly
  //   tag:<t>    that one tag, via the Topic filter
  const favSites = favoriteSites(subscriptions);
  const favSiteIds = new Set(favSites.map(s => s.id));
  const topicIsFavorite = !!activeCategory && coveringFavorites(favoriteTags, activeCategory).length > 0;
  const favoritesValue = encodeFavorites(currentFavorites({
    favoritesScope, siteId: activeFeedId, favoriteSiteIds: favSiteIds,
    favoriteTagsOnly: favoritesOnly, topic: activeCategory, topicIsFavorite,
  }));
  function changeFavorites(v: string | null) {
    // Clear whatever the group currently has selected, then apply the pick.
    if (favoritesScope) setFavoritesScope(false);
    if (activeFeedId && favSiteIds.has(activeFeedId)) changeSite(null);
    if (favoritesOnly) setFavoritesOnly(false);
    if (topicIsFavorite) setActiveCategory(null);
    const pick = decodeFavorites(v);
    if (pick?.kind === 'sites') { setActiveFeedId(null); setFavoritesScope(true); }
    else if (pick?.kind === 'site') changeSite(pick.id);
    else if (pick?.kind === 'tags') setFavoritesOnly(true);
    else if (pick?.kind === 'tag') setActiveCategory(pick.tag);
  }
  const favoritesGroup: FilterGroup | null = favSites.length === 0 && favoriteTags.length === 0 ? null : {
    id: 'favorites',
    label: '★ Favorites',
    allLabel: 'Everything',
    value: favoritesValue,
    onChange: changeFavorites,
    options: favoritesOptions(favSites.map(s => ({ id: s.id, name: siteName(s) })), favoriteTags, favHits.size),
  };

  const filterGroups: FilterGroup[] = [
    ...(favoritesGroup ? [favoritesGroup] : []),
    {
      id: 'category',
      label: 'Folder',
      allLabel: 'All feeds',
      value: activeFeedFolder,
      onChange: changeCategory,
      searchable: feedFolders.length > SEARCHABLE_AT,
      options: feedFolders.map(f => ({ value: f.id, label: f.name, color: f.color })),
    },
    {
      id: 'site',
      label: 'Site',
      allLabel: 'All sites',
      value: activeFeedId,
      onChange: changeSite,
      searchable: siteOptions.length > SEARCHABLE_AT,
      options: siteOptions,
    },
    {
      id: 'topic',
      label: 'Topic',
      allLabel: 'All topics',
      value: activeCategory,
      onChange: setActiveCategory,
      // Searchable at any length once it's starrable: the box is also how you
      // favourite a tag this feed hasn't published yet, which is what the
      // Favorites chip's own text field used to be for.
      searchable: allCategories.length > SEARCHABLE_AT || !!onToggleFavoriteTag,
      onToggleStar: onToggleFavoriteTag,
      orphanStars: onToggleFavoriteTag ? orphanFavorites : undefined,
      // The "all favorite tags" toggle that used to head this list moved to the
      // Favorites group in v2. Starring stays here, beside the tags themselves.
      options: allCategories.map(c => {
        const covering = onToggleFavoriteTag ? coveringFavorites(favoriteTags, c) : [];
        const starred = covering.length > 0;
        return {
          value: c,
          label: c,
          starred,
          starTitle: starred
            ? (covering[0].toLowerCase() !== c.toLowerCase()
                ? `Matched by your favorite “${covering[0]}” - click to remove it`
                : `Remove “${c}” from favorites`)
            : `Favorite “${c}” - articles tagged this way get flagged`,
        };
      }),
    },
  ];

  // ── One bar, and it comes with you ──
  // Everything that operates on the feed, in a single strip that sticks under
  // the shell bar for as long as the feed is on screen.
  //
  // It was two bands before - actions above, filters in a box below - and both
  // of them scrolled away the moment you started reading. Which is the moment
  // they start being wanted: you notice a category is flooding the list, or that
  // you've read everything worth reading, some way down the page, and the only
  // route back to any of it was scrolling to the top.
  //
  // "Mark all read" is not one of the actions at the far end. It writes to every
  // article you have, and it was sitting between "Manage feeds" and the layout
  // switch - two controls that set the feed up and change how it is drawn, and
  // neither of which touches a single article. It belongs to the Unread chip
  // instead, on the same axis: one shows you what is unread, the other makes
  // none of it unread. So it hangs off that chip's caret, the way the shell's
  // avatar menu hangs off the avatar.
  //
  // That also took the widest control out of the row, which is most of what the
  // row was short of - see the overlap note in FeedFilterBar's stylesheet.
  //
  // `menu` is undefined rather than an empty fragment when there is nothing to
  // offer: FeedFilterBar draws no caret at all then, instead of one that opens
  // on nothing.
  const markAllRead = markReadOnScroll && articles.length > 0 ? (
    <button
      className={styles.actionBtnMain}
      onClick={handleMarkAllRead}
      disabled={markingAll || !unreadShowing}
      title={activeFeedId
        ? 'Mark every article from this site as read'
        : activeFeedFolder
          ? 'Mark every article in this folder as read'
          : 'Mark every article in your feed as read'}
    >
      <CheckAllIcon />
      {markingAll ? 'Marking…' : 'Mark all read'}
    </button>
  ) : undefined;

  // ── One bar, and it comes with you ──
  // Everything that operates on the feed, in a single strip that sticks under
  // the shell bar for as long as the feed is on screen.
  //
  // It was two bands before - actions above, filters in a box below - and both
  // of them scrolled away the moment you started reading. Which is the moment
  // they start being wanted: you notice a category is flooding the list, or that
  // you've read everything worth reading, some way down the page, and the only
  // route back to any of it was scrolling to the top.
  //
  // Drawn in every state, including the ones that render nothing else: "Manage
  // feeds" has to be reachable precisely when the feed is empty, which is when
  // it is hardest to find. FeedFilterBar returns null on an empty bar unless it
  // has actions, which is what keeps that true.
  // Manage feeds and the layout switch, built once: the bar puts them at the
  // far end of its row and the phone sheet puts them in its foot, so the two
  // surfaces cannot drift apart about what they do. Icon and a tooltip at
  // every width in the bar - this is the rarest control there, you set your
  // feeds up once - with the words back in the accessibility tree.
  const manageBtnNode = (
    <button
      className={styles.manageBtn}
      onClick={onManageFeeds}
      title="Manage feeds"
      aria-label="Manage feeds"
    >
      <SlidersIcon />
      <span className={styles.actionLabel}>Manage feeds</span>
    </button>
  );
  const styleNode = articles.length > 0 ? (
    <LayoutSwitch value={appearance.style} options={STYLE_OPTIONS} onChange={s => appearance.onChange({ feedStyle: s })} label="Feed style" />
  ) : undefined;
  // The picker sits beside the switcher, not behind it: the four icons change
  // one thing at a time, the sheet changes how the whole river reads - density
  // and the three switches included. Same rule as Manage feeds: reachable even
  // with an empty feed, where choosing a shape is exactly what helps.
  const pickerBtn = (
    <button
      className={styles.manageBtn}
      onClick={() => setShowStylePicker(true)}
      title="How should it read?"
      aria-label="How should it read?"
    >
      <TypeIcon />
      <span className={styles.actionLabel}>Reading style</span>
    </button>
  );

  const filterBar = (
    <FeedFilterBar
      sticky
      groups={filterGroups}
      // Read state is only tracked when read-on-scroll is on, so without it
      // there is no such thing as unread here to filter to - and nothing to
      // mark as read either, which is why both halves of the chip are gated
      // on the same setting.
      unread={markReadOnScroll
        ? { count: unreadTotal, active: unreadOnly, onToggle: toggleUnreadOnly, menu: markAllRead }
        : undefined}
      actions={
        <>
          {manageBtnNode}
          {pickerBtn}
          {styleNode}
          {/* Phone-only by stylesheet: on wide screens the corner newt button
              owns this door, and a second one would be two controls for one
              place. See the prop's note. */}
          {onOpenNotes && (
            <button type="button" className={styles.notesTrigger} onClick={onOpenNotes} aria-label="Notes">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <path d="M14 2v6h6M9 13h6M9 17h4" />
              </svg>
            </button>
          )}
        </>
      }
    />
  );

  // The bar at the top of the feed, at every width. It hid on phones for a
  // while and handed its contents to the dock's sheet; the Pond tab bar has no
  // sheet, so the strip - built to fold and glyph down to narrow widths - is
  // the phone's filter surface again until phase 3's source-chip row replaces
  // it outright.
  const controlBar = (
    <div className={styles.topFilters}>{filterBar}</div>
  );

  // What has landed since this page was drawn, and the only thing that puts it
  // on screen. Nothing arrives unasked - see the arrivals block above.
  const newBanner = newCount > 0 ? (
    <button className={styles.newBanner} onClick={reloadFromTop}>
      <ArrowUpIcon />
      {newCount === 1 ? '1 new article' : `${newCount} new articles`}
    </button>
  ) : null;

  // ── The refresh that turns up when it's wanted ──
  // Not a toolbar button. A page drawn a minute ago has nothing to refresh, and
  // a permanent control implies otherwise - it invites pressing, and every press
  // is a fan-out of outbound requests to answer a question with no answer in it.
  // After a quarter of an hour the question is real, so the button appears.
  //
  // Held back while the pill is up, because at that point they are two buttons
  // competing to be pressed and the pill is the better one: it already knows
  // there is something to show, whereas this would go and look again first. The
  // two are complementary rather than alternatives - the pill can only report
  // what the background refresher has already collected, and this is what goes
  // and asks the publishers when it has collected nothing.
  const floatingRefresh = stale && newCount === 0 ? (
    <button
      className={styles.floatingRefresh}
      onClick={handleRefresh}
      disabled={refreshing}
      title="Check your feeds for new articles now"
    >
      <span className={refreshing ? styles.spinning : undefined}><RefreshIcon /></span>
      {refreshing ? 'Refreshing…' : 'Refresh feed'}
    </button>
  ) : null;

  if (loading) return (
    <div className={styles.wrap}>
      {controlBar}
      <div className={styles.status}><span className={styles.spinner} /> Fetching feeds…</div>
    </div>
  );

  if (error) return (
    <div className={styles.wrap}>
      {controlBar}
      <div className={styles.statusError}>{error}</div>
    </div>
  );

  // Following nothing and following feeds that haven't published are different
  // problems: only the first one has an answer the user can act on. A fetch
  // that failed is a third problem again - the pitch below would be telling
  // someone with thirty sites that they follow none, and "Add feeds" is not
  // the way out of it; trying again is.
  if (subscriptions.length === 0) return (
    <div className={styles.wrap}>
      {controlBar}
      <div className={styles.emptyPitch}>
        {feedsFailed ? (
          <>
            <div className={styles.emptyTitle}>Your feeds didn't load</div>
            <div className={styles.emptyText}>
              The list of sites you follow couldn't be fetched. That's this
              connection or this server — not your feeds going missing.
            </div>
            <button className={styles.emptyBtn} onClick={onRetryFeeds}>Try again</button>
          </>
        ) : (
          <>
            <div className={styles.emptyTitle}>Your feed is empty</div>
            <div className={styles.emptyText}>
              Follow a few sites and their new articles land here — no need to go
              looking for them.
            </div>
            <button className={styles.emptyBtn} onClick={onManageFeeds}>Add feeds</button>
          </>
        )}
      </div>
    </div>
  );

  if (articles.length === 0) return (
    <div className={styles.wrap}>
      {controlBar}
      {/* Worth showing here above all: "nothing yet" plus a count of what has
          since arrived is the one empty state with an answer in it. */}
      {newBanner}
      {floatingRefresh}
      {activeFeedId ? (
        <div className={styles.status} style={{ opacity: 0.45 }}>
          Nothing from {siteOptions.find(o => o.value === activeFeedId)?.label ?? 'this site'} yet.{' '}
          <button className={styles.inlineBtn} onClick={() => changeSite(null)}>Show all sites</button>
        </div>
      ) : activeFeedFolder ? (
        <div className={styles.status} style={{ opacity: 0.45 }}>
          Nothing in this category yet.{' '}
          <button className={styles.inlineBtn} onClick={() => changeCategory(null)}>Show all feeds</button>
        </div>
      ) : (
        <div className={styles.status} style={{ opacity: 0.45 }}>No articles yet - feeds refresh every 30 minutes.</div>
      )}
    </div>
  );

  const gridClass = appearance.style === 'headlines' ? styles.gridList
    : appearance.style === 'mosaic' ? styles.gridMosaic
    : styles.grid;

  // In the page's flow, below the grid, exactly where it has always been:
  // the sentinel and the manual button sit under the last card and the
  // observer watches them against the window.
  const loadMoreBlock = hasMore ? (
    <>
      <div ref={sentinelRef} aria-hidden />
      {moreError && (
        // Beside the button, not instead of the feed: the cards above are
        // still here, and the retry is the same press that just failed.
        <div className={styles.status}>
          {moreError}.{' '}
          <button className={styles.inlineBtn} onClick={() => load(articles.length, articles)}>Try again</button>
        </div>
      )}
      <button
        className={styles.moreBtn}
        onClick={() => load(articles.length, articles)}
        disabled={loadingMore}
      >
        {loadingMore ? 'Loading…' : `Load more  ·  ${total - articles.length} remaining`}
      </button>
    </>
  ) : null;

  // Favorite-ness from the site list, not the flag the article arrived with,
  // which goes stale the moment a site is favorited after the page loaded.
  const withFavorites = displayed.map(a =>
    a.subscriptionId && favSiteIds.has(a.subscriptionId) !== (a.favorite === true)
      ? { ...a, favorite: favSiteIds.has(a.subscriptionId) }
      : a);

  // The edition's lead: one favorite's piece, given the full width at the head
  // of the river the way the board's home leads with a single favorite rather
  // than a band of them. The river below skips it, so it leads rather than
  // repeats. Plain computation, not a memo: this sits below an early return, so
  // a hook here would change the hook count between renders.
  const heroArticle = withFavorites.find(a => a.favorite === true && !!a.imageUrl)
    ?? withFavorites.find(a => !!a.imageUrl)
    ?? withFavorites[0]
    ?? null;
  const riverFavorites = heroArticle ? withFavorites.filter(a => a.id !== heroArticle.id) : withFavorites;
  // A couple of other pieces given the same full width further down the river,
  // so the edition has more than one wide moment instead of a single hero and
  // then rows. Plain computation, below the early return, for the same reason
  // the hero is.
  const featureIds = new Set(
    riverFavorites
      .filter(a => a.id !== heroArticle?.id && !!a.imageUrl)
      .slice(0, 2)
      .map(a => a.id),
  );

  // Reader mode reads the river flat - the pane wants one list beside it, not
  // a day-divided grid - so the same entries feed both worlds and the refs
  // above see this render's truth.
  savedKeysRef.current = savedKeys;
  selIdRef.current = readerSelId;
  const readerFlat = appearance.style === 'reader' ? withFavorites : [];
  readerEntriesRef.current = readerFlat;
  // The selection lands on the first unread when nothing was chosen - which
  // is every arrival - and stays where the reader put it after that.
  const effReaderSelId = readerFlat.some(a => a.id === readerSelId)
    ? readerSelId
    : (readerFlat.find(a => markReadOnScroll && !readIds.has(a.id))?.id ?? readerFlat[0]?.id ?? null);
  const selArticle = readerFlat.find(a => a.id === effReaderSelId) ?? null;

  // The river cut into days. Each day is its own section with its own divider
  // and its own grid, because dividers cannot live inside the grids: the cards
  // layout flows through CSS columns, where an interleaved element would join
  // whichever column happened to be shortest mid-list. Section-per-day keeps
  // every layout intact - and reads better than it costs, because a day is a
  // coherent block of the river anyway. The index rides along so the magazine
  // variants keep their global rhythm rather than restarting per day.
  const dayGroups = groupByDay(
    riverFavorites.map((article, index) => ({ article, index })),
    entry => entry.article.pubDate,
  );

  // ── Drawing the river in the chosen shape ──
  // One factory for a full card wherever a full card belongs, one mapper that
  // turns an entry into whatever this style puts in its place, and - under
  // "group by source" - the runs of same-source stories that fold behind
  // "N more from …". The Timeline style ignores all three: it draws bare rows
  // on a rail, which is what makes it the calmest way through the day.
  interface Entry { article: FeedArticle; index: number }

  const cardNode = (a: FeedArticle, variant?: MagVariant) => (
    <ArticleCard
      article={a}
      variant={variant}
      isNew={markReadOnScroll && !readIds.has(a.id)}
      read={readIds.has(a.id)}
      images={appearance.showImages}
      dimRead={appearance.dimRead}
      saved={isSaved(a.link)}
      cardRef={markReadOnScroll ? observeCard : undefined}
      onSave={handleSave}
      onUnsave={onUnsaveArticle ? handleUnsave : undefined}
      readingFolders={readingFolders}
      onCreateFolder={onCreateFolder}
      commentCount={commentCounts[a.link] ?? 0}
      saveCount={saveCounts[a.link] ?? 0}
      onOpenReader={openReader}
      onOpenLink={openLinkMarkRead}
      onViewProfile={onViewProfile}
      onOpenSite={onOpenSite}
      onAsk={onAsk}
      favHits={favHits.get(a.id)}
      favoriteTags={favoriteTags}
      onToggleFavoriteTag={onToggleFavoriteTag}
      onToggleFavoriteSite={toggleFavoriteSite}
    />
  );

  const entryNode = (e: Entry) => {
    if (appearance.style === 'mosaic') {
      return (
        <MosaicTile
          key={e.article.id}
          article={e.article}
          showImages={appearance.showImages}
          isNew={markReadOnScroll && !readIds.has(e.article.id)}
          dimmed={appearance.dimRead && readIds.has(e.article.id)}
          onOpen={() => openLinkMarkRead(e.article)}
        />
      );
    }
    if (appearance.style === 'headlines') {
      return (
        <SwipeSaveRow key={e.article.id} onSave={() => handleSave(e.article)}>
          {cardNode(e.article)}
        </SwipeSaveRow>
      );
    }
    return <Fragment key={e.article.id}>{cardNode(e.article, featureIds.has(e.article.id) ? 'feature' : undefined)}</Fragment>;
  };

  // A day's entries as nodes, folding same-source runs when asked to.
  const runNodes = (entries: Entry[]) => {
    if (!appearance.groupSource) return entries.map(entryNode);
    return clusterAdjacentRuns(entries, e => e.article.subscriptionId ?? null, e => e.article.id)
      .flatMap(run => {
        const [head, ...rest] = run.items;
        if (!run.foldable) return run.items.map(entryNode);
        const expanded = expandedClusters.has(run.key);
        const name = head.article.source || 'this source';
        return [
          entryNode(head),
          <button
            key={`cluster-${run.key}`}
            type="button"
            className={`${styles.clusterBar} ${expanded ? styles.clusterOpen : ''}`}
            aria-expanded={expanded}
            onClick={() => toggleCluster(run.key)}
          >
            <span>{rest.length} more from {name}</span>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>,
          ...(expanded ? rest.map(entryNode) : []),
        ];
      });
  };

  // The Timeline's inside of a day: bands in the order the river first meets
  // them (newest-first means evening surfaces before morning within any day),
  // each band a quiet label over its rows on the rail.
  const timelineBands = (entries: Entry[]) => {
    const order: TimeBand[] = [];
    const buckets = new Map<TimeBand, Entry[]>();
    const later: Entry[] = [];
    for (const e of entries) {
      const band = timeBandOf(e.article.pubDate);
      if (!band) { later.push(e); continue; }
      let bucket = buckets.get(band);
      if (!bucket) { bucket = []; buckets.set(band, bucket); order.push(band); }
      bucket.push(e);
    }
    const bands = order.map(band => (
      <div key={band} className={styles.tlBand}>
        <div className={styles.tlBandLabel}>{TIME_BAND_LABEL[band]}</div>
        <ul className={styles.tlList}>
          {buckets.get(band)!.map(e => {
            const a = e.article;
            const read = readIds.has(a.id);
            return (
              <li key={a.id} className={`${styles.tlItem} ${appearance.dimRead && read ? styles.tlDim : ''}`}>
                <span className={styles.tlDot} aria-hidden />
                <div className={styles.tlBody}>
                  <a
                    className={styles.tlTitle}
                    href={a.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => openLinkMarkRead(a)}
                  >
                    {a.title}
                  </a>
                  <div className={styles.tlMeta}>
                    {[
                      a.source,
                      a.pubDate ? relativeDate(a.pubDate) : null,
                      a.readTime != null ? `${a.readTime === 1 ? '1 min' : `${a.readTime} min`} read` : null,
                    ].filter(Boolean).join(' · ')}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    ));
    if (later.length > 0) {
      bands.push(
        <div key="undated" className={styles.tlBand}>
          <div className={styles.tlBandLabel}>Earlier</div>
          <ul className={styles.tlList}>
            {later.map(e => (
              <li key={e.article.id} className={styles.tlItem}>
                <span className={styles.tlDot} aria-hidden />
                <div className={styles.tlBody}>
                  <a
                    className={styles.tlTitle}
                    href={e.article.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => openLinkMarkRead(e.article)}
                  >
                    {e.article.title}
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </div>,
      );
    }
    return bands;
  };

  return (
    <div className={`${styles.wrap} ${appearance.density === 'compact' ? styles.dense : ''}`}>
      {controlBar}
      {newBanner}
      {floatingRefresh}

      {/* The edition's lead: one favorite's piece at full width above the
          river. Mosaic and reader have their own shapes for the top of a page,
          so the lead stands down there. */}
      {heroArticle && appearance.style !== 'reader' && appearance.style !== 'mosaic' && (
        <div className={styles.heroLead}>
          {cardNode(heroArticle, 'feature')}
        </div>
      )}

      {displayed.length === 0 && (
        <div className={styles.status} style={{ opacity: 0.45 }}>
          {unreadOnly ? 'Nothing unread here - everything on this page has been read.'
            : 'No articles match these filters.'}
        </div>
      )}
      {appearance.style === 'reader' ? (
        wideLayout ? (
          <div className={styles.rdGrid}>
            <div className={styles.rdList}>
              {readerFlat.map(a => {
                const read = readIds.has(a.id);
                const on = a.id === effReaderSelId;
                return (
                  <button
                    key={a.id}
                    type="button"
                    data-rd={a.id}
                    aria-current={on ? 'true' : undefined}
                    className={`${styles.rdRow} ${on ? styles.rdRowOn : ''} ${appearance.dimRead && read ? styles.tlDim : ''}`}
                    onClick={() => { setReaderSelId(a.id); markRead([a.id]); }}
                  >
                    <span className={styles.rdMetaLine}>
                      <span className={styles.hSource}>
                        <img className={styles.hFav} src={faviconUrl(a.link)} alt="" loading="lazy"
                          onError={e => { e.currentTarget.style.visibility = 'hidden'; }} />
                        {a.source}
                      </span>
                      <span>{a.pubDate ? relativeDate(a.pubDate) : ''}</span>
                    </span>
                    <span className={styles.rdTitle}>{a.title}</span>
                  </button>
                );
              })}
            </div>
            <ReaderPane
              article={selArticle}
              saved={selArticle ? isSaved(selArticle.link) : false}
              onToggleSave={() => { if (selArticle) readerActionsRef.current.toggleSave(selArticle); }}
              onOpenOriginal={() => { if (selArticle) readerActionsRef.current.openOriginal(selArticle); }}
              onDiscuss={() => { if (selArticle) openReader(selArticle); }}
            />
          </div>
        ) : (
          // No pane to deserve: the same river as bare rows on the rail, which
          // is what Reader degrades to on a narrow screen.
          <div className={styles.timeline}>
            {timelineBands(withFavorites.map((article, index) => ({ article, index })))}
          </div>
        )
      ) : appearance.style === 'paper' && wideLayout ? (
        <PaperEdition
          articles={withFavorites}
          onOpen={openLinkMarkRead}
          isRead={a => readIds.has(a.id)}
          dimRead={appearance.dimRead}
        />
      ) : (
        dayGroups.map(group => (
          <section key={group.key} className={styles.daySection}>
            <h2 className={styles.dayLabel}>{group.label}</h2>
            {appearance.style === 'timeline' ? (
              <div className={styles.timeline}>{timelineBands(group.items)}</div>
            ) : appearance.style === 'headlines' && wideLayout ? (
              <HeadlineTable
                items={group.items.map(e => e.article)}
                isNew={a => markReadOnScroll && !readIds.has(a.id)}
                isRead={a => readIds.has(a.id)}
                dimRead={appearance.dimRead}
                isSaved={isSaved}
                onSave={handleSave}
                onUnsave={onUnsaveArticle ? handleUnsave : undefined}
                onOpen={openLinkMarkRead}
              />
            ) : (
              <div className={gridClass}>{runNodes(group.items)}</div>
            )}
          </section>
        ))
      )}
      {loadMoreBlock}

      {/* The end of the river, said plainly. Only over a river with cards in
          it: an empty or filtered-to-nothing page keeps its own words above
          and says nothing twice. */}
      {!hasMore && displayed.length > 0 && (
        <div className={styles.feedEnd}>
          <NewtMark variant="full" className={styles.endMark} />
          <div className={styles.endTitle}>That&rsquo;s everything.</div>
          <div className={styles.endText}>The pond is still. Go outside, or work on that reading list.</div>
          {onOpenReadingList && (
            <button type="button" className={styles.endBtn} onClick={onOpenReadingList}>
              Open reading list{readingCount ? ` · ${readingCount}` : ''}
            </button>
          )}
        </div>
      )}

      <FeedStyleSheet
        open={showStylePicker}
        onClose={() => setShowStylePicker(false)}
        style={appearance.style}
        density={appearance.density}
        showImages={appearance.showImages}
        dimRead={appearance.dimRead}
        groupSource={appearance.groupSource}
        onChange={appearance.onChange}
      />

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
          actions={
            // The card's own control, unchanged: the reading list on the label,
            // a shelf behind the caret. Deciding after reading is the common
            // case, so it should not be a different button. It stays put once
            // pressed - the reader no longer closes on a save, because saving
            // something is not the same as being finished with it.
            <SaveButton
              label="Save"
              icon={<BookmarkIcon />}
              savedIcon={<BookmarkFilledIcon />}
              saved={isSaved(reading.link)}
              onUnsave={onUnsaveArticle && (() => handleUnsave(reading))}
              menuLabel="Save to…"
              defaultId={READING_LIST_DEST}
              destinations={destinationsFor(readingFolders)}
              onSelect={id => handleSave(reading, id === READING_LIST_DEST
                ? undefined
                : { folderId: id || null, label: shelfLabel(id, readingFolders) })}
              onCreateDestination={onCreateFolder && (async name => {
                const folderId = await onCreateFolder(name);
                handleSave(reading, { folderId, label: name });
              })}
            />
          }
        />
      )}
    </div>
  );
}

/**
 * One card of the river. Exported for the signed-out front page (pages/FrontPage),
 * which shows the same cards in the same layouts so a visitor sees the reader
 * they would be signing up for, not a mock-up of it. Everything that needs an
 * account is a callback, so that page can answer each with a prompt to create
 * one instead of a request that would fail.
 *
 * Memoized, and the callbacks below take the article as their argument rather
 * than closing over it - two halves of one rule. The shell re-renders this
 * panel for reasons that change nothing in a given card (a notes autosave, an
 * arrivals poll), and the river is the biggest tree in the app; inline
 * per-card closures defeated the shallow compare and made every such render
 * reconcile thousands of nodes. Handlers that are stable and data that changes
 * are what the compare actually works with. Callers: keep them stable.
 */
export const ArticleCard = memo(function ArticleCard({ article, variant, isNew, read, images = true, dimRead = true, saved, cardRef, onSave, onUnsave, readingFolders = [], onCreateFolder, commentCount, saveCount, onOpenReader, onOpenLink, onViewProfile, onOpenSite, onAsk, onRepost, favHits, favoriteTags = [], onToggleFavoriteTag, onToggleFavoriteSite }: {
  article: FeedArticle; variant?: MagVariant; isNew?: boolean;
  /**
   * Replaces the repost the card otherwise starts itself, which opens the
   * composer. The front page passes one, because a visitor has no composer.
   */
  onRepost?: () => void;
  onToggleFavoriteSite?: (subscriptionId: string, favorite: boolean) => void;
  /**
   * You have read this one - scrolled past it, opened the reader on it, or
   * followed it out to the site. Independent of `isNew`, which is only ever set
   * when the mark-on-scroll setting is on: with that setting off nothing is
   * drawn as unread, but an article you actually opened is still read and still
   * says so.
   */
  read?: boolean;
  /** Whether pictures are on at all - the picker's Show images switch. Off
      draws every card text-only, whatever the story brought. */
  images?: boolean;
  /** Whether read cards fade - the picker's Dim read articles switch. The
      receipt (the Read chip) stays either way; only the fading is optional. */
  dimRead?: boolean;
  /** This article is in the reading list or the Library already. */
  saved?: boolean;
  cardRef?: (el: HTMLDivElement | null, id: string) => void;
  /** Takes the article first, so one stable handler serves every card. */
  onSave: (article: FeedArticle, dest?: { folderId: string | null; label: string }) => void;
  /** Takes it back out. Absent leaves Save one-way. */
  onUnsave?: (article: FeedArticle) => void;
  readingFolders?: ReadingFolder[];
  onCreateFolder?: (name: string) => Promise<string>;
  commentCount: number;
  /** How many people have saved this article. 0 draws no badge. */
  saveCount: number;
  onOpenReader: (article: FeedArticle) => void;
  /** Followed the article out to its own site - counts as having viewed it. */
  onOpenLink?: (article: FeedArticle) => void;
  onViewProfile?: (username: string) => void;
  onOpenSite?: (domain: string) => void;
  /** Opens an Explore thread. Undefined when the account has no model. */
  onAsk?: (url: string, title: string) => void;
  /** Favorites this article matched, if any - the parent did the matching. */
  favHits?: string[];
  favoriteTags?: string[];
  onToggleFavoriteTag?: (tag: string) => void;
}) {
  // A post written on this instance is credited to its author, not to the host
  // every author here shares - and it needs no favicon, since that would be this
  // site's own icon on every such card.
  const blogAuthor = blogAuthorOfUrl(article.link);
  const domain = domainOf(article.link);
  const feedDomain = domainOf(article.feedUrl);
  // Always derive from the domain (same as SiteTile) - stored bookmark favicon
  // URLs can go stale when the API path changes.
  const favicon = blogAuthor ? '' : domain ? faviconUrl(domain) : feedDomain ? faviconUrl(feedDomain) : '';

  const destinations = destinationsFor(readingFolders);

  // One line for both, dot-joined only where there are two things to join.
  const readLine = [
    article.readTime != null
      ? (article.readTime === 1 ? '1 minute read' : `${article.readTime} minute read`)
      : null,
    saveCountLabel(saveCount),
  ].filter(Boolean).join(' · ');

  // Following the article out is a view, so the card reports it. Middle click
  // opens a background tab without firing onClick, which is exactly the habit a
  // feed encourages - onAuxClick catches that half.
  const openLink = onOpenLink
    ? {
      onClick: () => onOpenLink(article),
      onAuxClick: (e: React.MouseEvent) => { if (e.button === 1) onOpenLink(article); },
    }
    : {};

  // Artwork wherever there is artwork, in every layout that draws a card.
  //
  // Cards used to be the text view - `variant` is only set in magazine, so an
  // undefined one meant no picture and Cards showed none. That was a rule about
  // which layout you were in rather than about the article, and it left the
  // densest card view throwing away the one thing that tells two headlines
  // apart at a glance.
  //
  // The two magazine variants that opt out still opt out, and for reasons of
  // their own: a text card is the variant *for* the articles with no art, and a
  // brief runs its whole snippet under an accent rule where a banner would push
  // the piece itself below the fold.
  const showImage = images && !!article.imageUrl && variant !== 'text' && variant !== 'brief';
  // Magazine only. The cards view used to pad short titles out with the
  // snippet, which left it and the magazine view near-identical - the one
  // difference was how much room the headline got. Cards are for scanning
  // headlines and the controls under them; the words belong to the magazine,
  // whose layout has the room for them. The list never showed them at all -
  // its stylesheet has always hidden the paragraph.
  const showSnippet = !!article.snippet &&
    (variant === 'feature' || variant === 'brief' || variant === 'text');
  // The favorite-site rule: more of the piece, when the server sent one. It
  // only arrives alongside a truncated snippet, so a complete one is never
  // replaced, and every other card falls through to `snippet`.
  const bodySnippet = article.longSnippet ?? article.snippet;
  const wrapClass = [
    styles.cardWrap,
    isNew ? styles.unread : '',
    // Read cards dim and stay put - the receipt is the fading, not a move.
    // The picker can turn the fading off; the Read chip below stays either way.
    read && dimRead ? styles.readCard : '',
    variant === 'feature' ? styles.featureWrap : '',
    variant === 'brief' ? styles.briefWrap : '',
    variant === 'text' ? styles.textWrap : '',
    favHits && favHits.length > 0 ? styles.favCard : '',
  ].filter(Boolean).join(' ');

  return (
    <div className={wrapClass} ref={cardRef ? el => cardRef(el, article.id) : undefined}>
      <div className={styles.card}>
        {/* The art is the biggest target on a magazine card and it is the thing
            people aim at, so it goes where the headline goes. Out of the tab
            order and hidden from assistive tech on purpose: it leads to exactly
            the same place as the title two lines below, and a second link with
            no text of its own is noise to anyone not using a mouse.
            A broken image hides the link, not just the <img> - hiding only the
            picture would leave the link's negative margins pulling the card's
            text up into its own padding.

            It hides it without moving the page, which is a different job: the
            art is lazy, so it can fail seconds after its card was laid out and
            long after the reader has scrolled past. Taking 170px out of a card
            above the viewport slides the article being read up by 170px, and
            Safari - alone among the engines - will not correct for it. That is
            the feed "skipping content" on a phone. See utils/scrollAnchor. */}
        {showImage && article.imageUrl && (
          <a
            href={article.link}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.heroLink}
            tabIndex={-1}
            aria-hidden="true"
            {...openLink}
          >
            <img
              src={article.imageUrl}
              alt=""
              className={styles.hero}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={e => { const img = e.currentTarget; hideWithoutMovingThePage(img.parentElement ?? img); }}
            />
          </a>
        )}
        {article.categories.length > 0 && (
          <div className={styles.cats}>
            {article.categories.slice(0, 3).map(c => {
              const covering = onToggleFavoriteTag ? coveringFavorites(favoriteTags, c) : [];
              return onToggleFavoriteTag ? (
                <TagChip
                  key={c}
                  tag={c}
                  starred={covering.length > 0}
                  coveredBy={covering[0]}
                  onToggle={onToggleFavoriteTag}
                  className={styles.cat}
                />
              ) : (
                <span key={c} className={styles.cat}>{c}</span>
              );
            })}
          </div>
        )}
        <a href={article.link} target="_blank" rel="noopener noreferrer" className={styles.title} {...openLink}>
          {article.title}
        </a>
        {showSnippet && (
          <p className={`${styles.snippet} ${article.longSnippet ? styles.snippetLong : ''}`}>
            {bodySnippet}
          </p>
        )}
        {/* How long it takes, and what everyone else did with it. Both are
            facts about the article rather than things the card can do, which is
            why the save count reads here and not as a badge on the Save pill -
            see saveCountLabel for why the small numbers stay unprinted. */}
        {readLine && <span className={styles.readTime}>{readLine}</span>}
        <div className={styles.cardBottom}>
          <div className={`${styles.meta} ${article.favorite ? styles.metaFavorite : ''}`}>
            {onToggleFavoriteSite && article.subscriptionId ? (
              <button
                type="button"
                className={`${styles.favSite} ${styles.favSiteBtn} ${article.favorite ? styles.favSiteOn : ''}`}
                aria-pressed={article.favorite === true}
                title={article.favorite ? 'Remove this site from favorites' : 'Add this site to favorites'}
                onClick={() => onToggleFavoriteSite(article.subscriptionId!, !article.favorite)}
              >
                {article.favorite ? '★' : '☆'}
              </button>
            ) : article.favorite && (
              <span className={styles.favSite} title="From one of your favorite sites" aria-label="Favorite site">★</span>
            )}
            {favicon && <img src={favicon} alt="" className={styles.favicon} onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} />}
            {/* The byline is a link either way, and both now lead *into* the
                app: an @handle opens that person's profile, a hostname opens
                that publisher's page. It used to send you straight out to the
                site's front page, which was the one destination the card
                already offered - the title is the article, and the article is
                on the site. What the byline can answer instead is "what else
                has this lot published, and what have I kept from them". The
                site's own home is one button away there. */}
            {blogAuthor ? (
              <a
                className={styles.handle}
                href={profilePathFor(blogAuthor)}
                title={`View @${blogAuthor}’s profile`}
                onClick={onViewProfile
                  ? e => { e.preventDefault(); onViewProfile(blogAuthor); }
                  : undefined}
              >
                @{blogAuthor}
              </a>
            ) : domain ? (
              onOpenSite ? (
                <a
                  className={styles.domain}
                  href={sitePathFor(domain)}
                  title={`Everything from ${domain}`}
                  onClick={e => { e.preventDefault(); onOpenSite(domain); }}
                >
                  {domain}
                </a>
              ) : (
                <a
                  className={styles.domain}
                  href={siteHomeOf(article.link) || `https://${domain}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`Visit ${domain}`}
                >
                  {domain}
                </a>
              )
            ) : null}
          </div>
          <div className={styles.cardRight}>
            {/* The two are exclusive by definition, and the dot is the louder of
                them on purpose: unread is a call to look, read is a receipt. */}
            {isNew ? (
              <span className={styles.newDot} role="img" aria-label="Unread" title="Unread" />
            ) : read ? (
              <span className={styles.readChip} title="You've read this">
                <CheckIcon />
                Read
              </span>
            ) : null}
            <span className={styles.date}>{relativeDate(article.pubDate)}</span>
          </div>
        </div>

        {/* The card's action strip. Saving used to be an 11px bookmark icon in
            the corner cluster, which was both hard to explain and hard to hit;
            it is a labelled pill down here now, matched to the comment bar
            beside it and to the identical control on a reading list card. */}
        <div className={styles.commentRow}>
          {/* Explore and Repost hang off the comment pill's caret. Neither
              needs the article open - you can tell from the card whether it is
              one to quote or one to dig into - and the reader still carries
              both at the foot of the text for the times you decide after
              reading. Repost quotes what the card is showing, which is the same
              metadata the reader would embed. */}
          <CommentBar
            count={commentCount}
            onClick={() => onOpenReader(article)}
            onAsk={onAsk && (() => onAsk(article.link, article.title))}
            onRepost={onRepost ?? (() => startRepost({
              title: article.title,
              embed: articleEmbed({
                url: article.link,
                title: article.title,
                source: article.source || domain,
                imageUrl: article.imageUrl,
                readTime: article.readTime != null ? `${article.readTime} min read` : null,
              }),
            }))}
            shareUrl={article.link}
          />
          {/* The one thing on the card that reports a state rather than doing
              something new: once the article is saved the pill says so and
              pressing it takes the save back. The caret keeps its whole menu
              either way, so a saved article can still be filed onto a shelf. */}
          <SaveButton
            className={styles.rowSave}
            label="Save"
            icon={<BookmarkIcon />}
            savedIcon={<BookmarkFilledIcon />}
            saved={saved}
            onUnsave={onUnsave && (() => onUnsave(article))}
            menuLabel="Save to…"
            defaultId={READING_LIST_DEST}
            destinations={destinations}
            onSelect={id => onSave(
              article,
              id === READING_LIST_DEST
                ? undefined
                : { folderId: id || null, label: destinations.find(d => d.id === id)?.label ?? 'Unsorted' }
            )}
            onCreateDestination={onCreateFolder && (async name => {
              const folderId = await onCreateFolder(name);
              onSave(article, { folderId, label: name });
            })}
          />
        </div>
      </div>
    </div>
  );
});

// Memoized: the shell above re-renders whenever any of its state moves - and a
// notes autosave landing does exactly that, repeatedly while someone writes.
// The river is the biggest tree in the app (a screenful of cards is thousands
// of nodes), and reconciling all of it for a settings write that changed
// nothing in the feed was a main-thread stall measured in hundreds of
// milliseconds on a phone - right in the middle of whatever the person was
// typing. Every prop its host passes is now referentially stable across those
// re-renders (see the notes in NewTabPage), so the shallow compare skips the
// whole panel until the feed itself actually changes.
export default memo(FeedPanel);
