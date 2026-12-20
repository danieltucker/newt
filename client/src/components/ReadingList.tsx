import { useState, useEffect, useRef, useMemo, useCallback, memo } from 'react';
import styles from './ReadingList.module.css';
import { ReadingListItem, ReadingFolder, CommentPrefs } from '../types';
import { parseDomain } from '../utils/color';
import { sitePathFor, siteDomainOf } from '../utils/siteUrl';
import { apiFetch } from '../services/api';
import { useCommentCounts } from '../hooks/useCommentCounts';
import { useSaveCounts } from '../hooks/useSaveCounts';
import { articleEmbed } from '../utils/noteEmbed';
import { startRepost } from '../utils/composerSeed';
import { CommentBar } from './CommentsPanel';
import ArticleDetailModal from './ArticleDetailModal';
import TagChipInput from './TagChipInput';
import { StarIcon } from './TagChip';
import FavoritesControl from './FavoritesControl';
import {
  prepareFavorites, favoritesFor, isFavoriteTag, coveringFavorites, PreparedFavorite,
} from '../utils/favoriteTags';
import LayoutSwitch, { ListIcon, CardsIcon, MagazineIcon } from './LayoutSwitch';
import FeedFilterBar, { FilterOption } from './FeedFilterBar';
import SaveButton, { SaveDestination } from './SaveButton';
import CloseButton from './CloseButton';
import { totalMinutes, formatDuration } from '../utils/readingTime';
import { loadVisited, markVisited } from '../utils/visitedArticles';
import { hideWithoutMovingThePage } from '../utils/scrollAnchor';
import { saveCountLabel } from '../utils/saveCount';
import { buildQueue, staleCandidates, QUEUE_CAPACITIES } from '../utils/readingQueue';
import { TriageChips, QueueLine, UpNextCard, CleanupCard, type CleanupRunResult } from './ReadingTriage';
import { apiPost } from '../services/api';

export type ReadingListLayout = 'list' | 'cards' | 'magazine';

// Past this many options a filter list grows a search box.
const SEARCHABLE_AT = 8;

const LAYOUT_OPTIONS = [
  { value: 'list' as const,     title: 'List',     icon: <ListIcon /> },
  { value: 'cards' as const,    title: 'Cards',    icon: <CardsIcon /> },
  { value: 'magazine' as const, title: 'Magazine', icon: <MagazineIcon /> },
];

// Deletes and Library moves no longer reflow the grid at all - the card holds
// its place as a greyed-out placeholder until the next load - so there is no
// longer anything for a view transition to animate here.

// ── Magazine layout variants ──
// The feed's rules, over the saved row's own fields. The snippet is the
// article's lead, captured at save time, so the same mix falls out of the
// same shape of data: wide features for the long reads and the favorites,
// full-text briefs for the short complete ones, text cards for what has no
// artwork. Notes used to drive the brief rule; they are the reader's own
// words now (the reader modal still shows a legacy note), and a card's body
// is the article's, not the reader's.
type MagVariant = 'feature' | 'brief' | 'standard' | 'text';

// Cheap stable hash so a card keeps its look across refreshes
function hashId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function magazineVariants(
  items: ReadingListItem[],
  isFavorite?: (item: ReadingListItem) => boolean,
): MagVariant[] {
  let sinceFeature = 4; // lets the first feature lead the page
  return items.map(item => {
    const readTime = parseInt(item.readTime, 10) || 0;
    const snippet = item.snippet ?? '';
    const snippetLen = snippet.length;
    // The snippet is essentially the whole piece - run it in full. The save
    // captures it truncated with a trailing ellipsis when there was more, so
    // an ellipsis means there is more to read and it is NOT a brief. (Same
    // rule as the feed's; see magazineVariants in FeedPanel.)
    const complete = snippetLen > 0 && !/(…|\.\.\.)\s*$/.test(snippet);
    if (complete && snippetLen <= 220 && readTime <= 2) {
      sinceFeature++;
      return 'brief';
    }
    const favorite = isFavorite?.(item) === true;
    // Long reads and meaty summaries always qualify; the hash fallback keeps
    // features appearing on shelves of uniformly short items. A favorite
    // site's article always qualifies, and needs only half the spacing:
    // favorites get more of the page, the same rule the feed gives them.
    const featureWorthy = !!item.imageUrl &&
      (favorite || readTime >= 4 || snippetLen >= 240 || hashId(item.id) % 3 === 0);
    if (featureWorthy && sinceFeature >= (favorite ? 2 : 4)) {
      sinceFeature = 0;
      return 'feature';
    }
    sinceFeature++;
    // Anything with a cover shows it; art-less items become text cards
    if (!item.imageUrl) return 'text';
    return hashId(item.id) % 4 === 0 ? 'text' : 'standard';
  });
}

// ── Shelves ──
// What the list is showing. The pile is the reading list proper - saved and not
// yet dealt with, and the only thing the launcher outside counts. Everything
// else is a Library shelf: `lib:` on its own is Unsorted, `lib:<id>` a folder.
//
// Encoded as one string so it can be a single piece of state and compared with
// `===`; a tagged object would have needed an equality helper everywhere the
// rail draws a selected chip.
type ShelfKey = string;

const PILE: ShelfKey = 'pile';

function libKey(folderId: string | null): ShelfKey {
  return `lib:${folderId ?? ''}`;
}

function itemsOn(items: ReadingListItem[], key: ShelfKey): ReadingListItem[] {
  if (key === PILE) return items.filter(i => !i.inLibrary);
  const folderId = key.slice(4) || null;
  return items.filter(i => i.inLibrary && (i.folderId ?? null) === folderId);
}

// ── "You have N minutes saved" nudge ──

// Same nudge all day, a different one tomorrow - so it doesn't read like a
// static label but also doesn't reshuffle under you mid-session.
//
// Every one of these names the count as well as the time. Half of them used to
// quote minutes alone, which is the harder of the two numbers to act on: "about
// 40 minutes" doesn't tell you whether that's one long read or eight short ones,
// and the pile is what you're deciding about.
const NUDGES: ((d: React.ReactNode, n: number) => React.ReactNode)[] = [
  (d, n) => <>Your reading list has {n} article{n === 1 ? '' : 's'} in it, which should be about {d}. Good time to start one.</>,
  (d, n) => <>{n} article{n === 1 ? '' : 's'} saved, roughly {d} of reading. Pick one off the pile?</>,
  (d, n) => <>That's {n} article{n === 1 ? '' : 's'} waiting on you - somewhere around {d}.</>,
  (d, n) => <>{n} article{n === 1 ? '' : 's'} on the list, near enough {d}. Now's as good a time as any.</>,
  (d, n) => <>{n} article{n === 1 ? '' : 's'} queued up, about {d} all told. Fancy a read?</>,
  (d, n) => <>Your reading list is holding {n} article{n === 1 ? '' : 's'}, near enough {d}. Maybe clear one out.</>,
];

function nudgeForToday(duration: React.ReactNode, count: number): React.ReactNode {
  const day = Math.floor(Date.now() / 86_400_000);
  return NUDGES[day % NUDGES.length](duration, count);
}

// Sits in the meta line of a card you've opened. A tick rather than an eye or a
// dot: the question a reading list answers is "have I got to this one", and a
// tick is the one glyph that says yes without also implying it's finished with.
function VisitedIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2.5 7.4l3 3 6-6.8" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M6 1.5v9M1.5 6h9" />
    </svg>
  );
}

// The corner ×. The same glyph the Unsave row in the Save menu carries - the
// two are the same action - drawn as lines rather than the character so it
// renders the same everywhere.
function DismissIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
      <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg className={styles.timeIcon} width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="7" cy="7" r="5.5"/>
      <path d="M7 4v3.2l2 1.3"/>
    </svg>
  );
}

// A card that has left the list - archived, un-saved, or filed into the Library
// - but is still drawn in its old spot, greyed out, until the page is reloaded.
// All three commit straight away; this is only a placeholder, so that removing
// one article doesn't shuffle every card below it under a cursor that's already
// moving toward the next one. See the ghost handling in ReadingList below.
//
// 'archived' and 'deleted' look alike and are not: archiving files the article
// onto the Archived shelf and the row survives, which is what keeps its save
// count up, while un-saving really does delete it. The card's pill does the
// first; the second is the corner × and the last row of that pill's menu.
//
// 'unarchived' is the same move backwards, from the Archived shelf onto the
// pile. It leaves a placeholder for the same reason the others do - the card is
// on a shelf it no longer belongs to, and closing its row up would shuffle
// everything under a cursor that is already moving.
type GhostKind = 'deleted' | 'shelved' | 'archived' | 'unarchived';

interface Ghost {
  /** The item as it was when it left the list, for the placeholder and Undo. */
  item: ReadingListItem;
  kind: GhostKind;
  /** Which shelf it was filed onto, for 'shelved'. Null is Unsorted. */
  folderId?: string | null;
}

// Picking a shelf, before anything has been committed. Mounted only while the
// picker is open, so its draft resets every time rather than remembering a
// choice you backed out of.
function ShelfPicker({ folders, initial, onCancel, onSave }: {
  folders: ReadingFolder[];
  initial: string | null;
  onCancel: () => void;
  onSave: (folderId: string | null) => void;
}) {
  const [shelf, setShelf] = useState(initial ?? '');
  return (
    <div className={`${styles.ghostOverlay} ${styles.filingOverlay}`}>
      <div className={styles.ghostPill}>
        <span className={styles.ghostFolderIcon} aria-hidden><FolderIcon size={13} /></span>
        <select
          className={styles.ghostSelect}
          aria-label="Folder to save into"
          value={shelf}
          autoFocus
          onChange={e => setShelf(e.target.value)}
          onKeyDown={e => { if (e.key === 'Escape') onCancel(); }}
        >
          <option value="">Unsorted</option>
          {folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <button className={styles.undoBtn} onClick={onCancel}>Cancel</button>
        <button className={styles.confirmBtn} onClick={() => onSave(shelf || null)}>Save</button>
      </div>
    </div>
  );
}

interface Props {
  items: ReadingListItem[];
  /** Resolves to the saved row - which may be a copy that was already there,
   *  flagged `duplicate`, since an article is only saved to a place once. */
  onSave: (item: Omit<ReadingListItem, 'id' | 'savedAt' | 'inLibrary' | 'folderId' | 'notes' | 'duplicate'>) => Promise<ReadingListItem>;
  onUpdate: (id: string, patch: Partial<Pick<ReadingListItem, 'title' | 'tag' | 'notes'>>) => Promise<void>;
  /**
   * Un-save: deletes the row, and takes the article's save count down with it.
   * Reached from the card's corner × and from the last row of the Save menu -
   * the two are the same action. The card's Archive pill is not: it files,
   * it does not delete.
   */
  onDelete: (id: string) => void;
  /** Undo of onDelete. The row is already gone, so this re-creates it. */
  onRestore?: (item: ReadingListItem) => Promise<unknown>;
  /**
   * Clear an article off the list without un-saving it: the row moves onto the
   * Archived shelf. This is what the card's remove control does.
   *
   * Resolves with the shelf, which may have just been created - the Archived
   * shelf is made on first use - so the Library sidebar can learn about it.
   */
  onArchive?: (id: string) => Promise<ReadingFolder | void> | void;
  onAddToLibrary: (id: string, inLibrary: boolean) => Promise<void>;
  /** Library shelves, for filing a just-shelved article without leaving here. */
  readingFolders?: ReadingFolder[];
  onMoveToFolder?: (id: string, folderId: string | null) => void;
  /** Open the Library page, where folders are made, renamed and coloured. The
   *  shelves themselves are browsable in here; managing them is not. */
  onOpenLibrary?: () => void;
  articleOpenMode?: 'new-tab' | 'same-tab' | 'iframe';
  onOpenArticle?: (url: string) => void;
  layout?: ReadingListLayout;
  onLayoutChange?: (layout: ReadingListLayout) => void;
  commentPrefs: CommentPrefs;
  onViewProfile?: (username: string) => void;
  /** Start an Explore thread about an article. Absent when no model is connected. */
  onAsk?: (url: string, title: string) => void;
  /** Tags worth flagging, as the user typed them. See utils/favoriteTags. */
  favoriteTags?: string[];
  /** Star/unstar one tag, from a tag chip. */
  onToggleFavoriteTag?: (tag: string) => void;
  /** Replace the whole list, from the manager behind the Favorites chip. */
  onSetFavoriteTags?: (tags: string[]) => void;
  /** Make a new Library shelf and resolve to its id, from the Save menu. */
  onCreateFolder?: (name: string) => Promise<string>;
  /** Open a publisher's page (/s/<domain>) from a card's source line. Absent
   *  leaves the source as plain text, which is what it was. */
  onOpenSite?: (domain: string) => void;
  /**
   * The favorite sites' domains, so the magazine view can give a favorite's
   * saved article the same feature spacing the feed gives it. The saved row
   * carries the article's URL, not the subscription it arrived through, so
   * this is matched on the host - the parent derives it from the site list
   * (see favoriteDomains in NewTabPage).
   */
  favoriteDomains?: Set<string>;
  /**
   * Bumped by the phone dock's reading-list button - the launcher's second
   * home - to open the room from there. The count starts at zero and never
   * opens on zero, so a mount with a stale value from elsewhere is a no-op.
   */
  openRequest?: number;
  /**
   * Bumped to close the room from outside - the phone dock's Feed
   * destination, which lives under the room's sheet and offers the way out
   * of it. The mirror of openRequest.
   */
  closeRequest?: number;
  /**
   * Tells the page when the room opens and closes, so the dock can change
   * what it carries while the room is up (its doors become the room's).
   */
  onOpenChange?: (open: boolean) => void;
  /**
   * Re-read the list and its shelves from the server. Called as the room opens.
   *
   * The new tab is a page you leave sitting there for hours, and the list moves
   * on without it: a phone, another window, the Library tab on your profile.
   * Mount was the only time this was ever fetched, so opening the room showed
   * whatever was true when the tab was opened - articles already read, shelves
   * already tidied, gone from everywhere but here. Opening is the one moment we
   * know the list is about to be looked at, which makes it the one moment worth
   * spending a request on.
   */
  onRefresh?: () => void;
}

function parseTags(tag: string): string[] {
  return tag.split(',').map(t => t.trim()).filter(Boolean);
}

// A folder, because that is what the Library is made of - shelves you file into.
// It was a books-on-a-shelf glyph, which said "library" but not "and then you
// choose where it goes", which is the part of the action people missed.
function FolderIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1.25 3.1c0-.47.38-.85.85-.85h2.06c.28 0 .54.13.7.36l.53.73h4.56c.47 0 .85.38.85.85v4.7c0 .47-.38.85-.85.85H2.1a.85.85 0 0 1-.85-.85V3.1z"/>
    </svg>
  );
}

// The shelved counterpart: filled, so a card already in the Library reads as
// done at a glance rather than as another button to press.
function FolderFilledIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="currentColor" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round">
      <path d="M1.25 3.1c0-.47.38-.85.85-.85h2.06c.28 0 .54.13.7.36l.53.73h4.56c.47 0 .85.38.85.85v4.7c0 .47-.38.85-.85.85H2.1a.85.85 0 0 1-.85-.85V3.1z"/>
    </svg>
  );
}

// A box with the lid on: done with, and kept. Deliberately not a bin - the one
// thing this control must never be mistaken for is the one that deletes, and an
// archived article is still saved, still counted, and still somewhere you can
// go and get it.
function ArchiveIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="1.3" y="1.9" width="9.4" height="2.4" rx="0.7"/>
      <path d="M2.3 4.3v4.9c0 .47.38.85.85.85h5.7c.47 0 .85-.38.85-.85V4.3"/>
      <path d="M4.9 6.5h2.2"/>
    </svg>
  );
}

// The filled counterpart, for a card already on the shelf - it reads as done at
// a glance rather than as another button to press. The same pairing the folder
// icons above make.
function ArchiveFilledIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="currentColor" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round">
      <rect x="1.3" y="1.9" width="9.4" height="2.4" rx="0.7"/>
      <path d="M2.3 4.3h7.4v4.9c0 .47-.38.85-.85.85h-5.7a.85.85 0 0 1-.85-.85V4.3z"/>
    </svg>
  );
}

// Not folder ids, so neither can collide with one. Archiving needs a name in the
// menu before there is an id to name it with: the Archived shelf is made on
// first use, so a list nobody has archived from yet has no such folder at all.
const ARCHIVE_DEST = 'archive';
const UNARCHIVE_DEST = 'unarchive';

/** The Archived shelf, once anything has been archived onto it. */
function archivedShelfOf(folders: ReadingFolder[]): ReadingFolder | undefined {
  return folders.find(f => f.system === 'archived');
}

/** Is this row sitting on the Archived shelf right now? */
function isArchived(item: ReadingListItem, folders: ReadingFolder[]): boolean {
  const shelf = archivedShelfOf(folders);
  return !!shelf && item.inLibrary && item.folderId === shelf.id;
}

// Where the reading list's pill can put an article, and what pressing its label
// alone commits to.
//
// Archiving leads. Everything on this screen is already saved, so "Save" was
// answering a question the card had stopped asking; the one left is whether you
// are done with the thing, and the pill should be the answer to that. Filing
// onto a shelf is still here, one row down, for the pieces you are keeping
// rather than finishing.
//
// A card already on the Archived shelf gets the opposite default, because there
// the archive has happened and the only useful thing the label can do is undo
// it. The Archived shelf itself never appears among the shelf rows: it is the
// top row, and offering it twice under two names would be two answers to one
// question.
//
// Shared by the card and the reader, which offer the same choice and must not
// drift apart about what the label does.
function destinationsFor(item: ReadingListItem, folders: ReadingFolder[]): SaveDestination[] {
  return [
    isArchived(item, folders)
      ? { id: UNARCHIVE_DEST, label: 'Back to the list', hint: 'Default' }
      : { id: ARCHIVE_DEST, label: 'Archive', hint: 'Default' },
    { id: '', label: 'Unsorted', group: 'Move to' },
    ...folders
      .filter(f => f.system !== 'archived')
      .map(f => ({ id: f.id, label: f.name, group: 'Move to' })),
  ];
}

/**
 * Which row the menu ticks as where the article is now. Nothing on the pile - it
 * is not on a shelf at all - and nothing while archived, because the shelf it is
 * on has no row of its own to tick.
 */
function currentShelfOf(item: ReadingListItem, folders: ReadingFolder[]): string | undefined {
  if (!item.inLibrary || isArchived(item, folders)) return undefined;
  return item.folderId ?? '';
}

interface CardProps {
  item: ReadingListItem;
  variant?: MagVariant;
  /** Set when this card is a placeholder for something already gone. */
  ghost?: Ghost;
  /** True while this card's shelf picker is open. Nothing is committed yet. */
  filing?: boolean;
  onCancelFiling: () => void;
  onConfirmFiling: (id: string, folderId: string | null) => void;
  /** You've opened this one. Dims the card and prints a tick in its meta line. */
  visited?: boolean;
  onOpened?: (id: string) => void;
  /** Clear this off the list - files it onto Archived, does not delete it. */
  onArchive: (id: string) => void;
  /** Take it back off Archived and onto the pile. The pill's label does this
   *  while the card is on the Archived shelf, where archiving is a no-op. */
  onUnarchive: (id: string) => void;
  /** Take the save back for real - what the corner × does, and the last row
      of the Save menu. The same action from either. */
  onUnsave?: () => void;
  onUndo: (id: string) => void;
  articleOpenMode?: 'new-tab' | 'same-tab' | 'iframe';
  onOpenArticle?: (url: string) => void;
  commentCount: number;
  /** How many people have saved this article. */
  saveCount: number;
  onOpenReader: () => void;
  /** Favorites this item matched - the list did the matching. */
  favHits?: string[];
  favorites?: PreparedFavorite[];
  readingFolders?: ReadingFolder[];
  onCreateFolder?: (name: string) => Promise<string>;
  onOpenSite?: (domain: string) => void;
  /** Opens an Explore thread. Undefined when the account has no model. */
  onAsk?: (url: string, title: string) => void;
}

function ReadingCard({ item, variant, ghost, filing, onCancelFiling, onConfirmFiling, visited, onOpened, onArchive, onUnarchive, onUnsave, onUndo, articleOpenMode = 'new-tab', onOpenArticle, commentCount, saveCount, onOpenReader, favHits, favorites = [], readingFolders = [], onCreateFolder, onOpenSite, onAsk }: CardProps) {
  const tags = parseTags(item.tag);
  const isGhost = !!ghost;
  const savesText = saveCountLabel(saveCount);

  const destinations = destinationsFor(item, readingFolders);
  const currentShelf = currentShelfOf(item, readingFolders);
  // On the Archived shelf, the pill turns around: there is nothing left to
  // archive, and putting it back is the one thing the label can usefully do.
  const archived = isArchived(item, readingFolders);
  // Where a shelved placeholder says it went. Null (and an id whose folder has
  // since been deleted) is Unsorted, which is a real shelf, not a failure.
  const shelfName = ghost?.folderId
    ? readingFolders.find(f => f.id === ghost.folderId)?.name ?? 'Unsorted'
    : 'Unsorted';

  // Magazine text/brief variants stay type-only; everything else shows art when it exists
  const showImage = !!item.imageUrl &&
    (variant === undefined || variant === 'feature' || variant === 'standard');

  // The article's lead, magazine only - the same rule as the feed's card:
  // feature, text and brief run the snippet, and the dense layouts show the
  // headline and nothing else. (The feed's cards view used to pad short
  // titles out with it, which left the two views near-identical; this list
  // never had the padding, and now neither does the feed.)
  const showSnippet = !!item.snippet &&
    (variant === 'feature' || variant === 'brief' || variant === 'text');

  const wrapClass = [
    styles.cardWrap,
    variant === 'feature' ? styles.featureWrap : '',
    variant === 'brief' ? styles.briefWrap : '',
    variant === 'text' ? styles.textWrap : '',
    item.inLibrary ? styles.libraryCard : '',
    isGhost ? styles.ghost : '',
    visited && !isGhost ? styles.visitedCard : '',
    // No cover art → reserve top space so the floating controls push text down
    // instead of overlapping it
    !showImage ? styles.noHero : '',
    favHits && favHits.length > 0 ? styles.favCard : '',
  ].filter(Boolean).join(' ');

  // Unique name lets view transitions track this card across reflows
  const vtStyle = { viewTransitionName: `rl-${item.id.replace(/[^a-zA-Z0-9_-]/g, '')}` } as React.CSSProperties;

  function handleCardClick(e: React.MouseEvent) {
    if (isGhost) { e.preventDefault(); return; }
    onOpened?.(item.id);
    if (articleOpenMode === 'iframe') {
      e.preventDefault();
      onOpenArticle?.(item.url);
    }
  }

  const linkProps = articleOpenMode === 'new-tab'
    ? { target: '_blank', rel: 'noopener noreferrer' }
    : articleOpenMode === 'iframe'
      ? {}
      : {};

  return (
    <div className={wrapClass} style={vtStyle}>
      {/* Sits over the whole card but lets clicks through except on its own
          controls, so the card underneath stays legible - you can still see
          which article you just got rid of. */}
      {ghost && (
        <div className={styles.ghostOverlay}>
          <div className={styles.ghostPill}>
            {ghost.kind === 'deleted' ? (
              <span className={styles.ghostLabel}>Unsaved</span>
            ) : ghost.kind === 'archived' ? (
              <>
                <span className={styles.ghostFolderIcon} aria-hidden><ArchiveFilledIcon size={13} /></span>
                {/* Says where it went, like the shelved placeholder does, because
                    that is the whole difference from the old Deleted: the article
                    is still saved and still somewhere you can go and get it. */}
                <span className={styles.ghostLabel}>Archived</span>
              </>
            ) : ghost.kind === 'unarchived' ? (
              <>
                <span className={styles.ghostFolderIcon} aria-hidden><FolderIcon size={13} /></span>
                <span className={styles.ghostLabel}>Back on the list</span>
              </>
            ) : (
              <>
                <span className={styles.ghostFolderIcon} aria-hidden><FolderFilledIcon size={13} /></span>
                {/* Naming the shelf is the confirmation - "Saved" alone leaves
                    you wondering where it went. */}
                <span className={styles.ghostLabel}>Saved to {shelfName}</span>
              </>
            )}
            <button className={styles.undoBtn} onClick={() => onUndo(item.id)}>Undo</button>
          </div>
        </div>
      )}

      {/* Nothing has been committed at this point - the card is still in the
          reading list until Save is pressed. */}
      {filing && !isGhost && (
        <ShelfPicker
          folders={readingFolders}
          initial={item.folderId}
          onCancel={onCancelFiling}
          onSave={folderId => onConfirmFiling(item.id, folderId)}
        />
      )}
      <a href={item.url} className={styles.card} onClick={handleCardClick} {...linkProps}>
        {showImage && (
          <img
            src={item.imageUrl}
            alt=""
            className={styles.hero}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={e => hideWithoutMovingThePage(e.currentTarget)}
          />
        )}
        {tags.length > 0 && (
          <div className={styles.tagRow}>
            {/* Display only. The whole card is one <a>, so a button in here
                would be interactive content nested in a link - favoriting from
                the reading list lives on the filter chips above instead. */}
            {tags.map(t => {
              const starred = isFavoriteTag(t, favorites);
              return (
                <span key={t} className={`${styles.tag} ${starred ? styles.tagFav : ''}`}>
                  {starred && <StarIcon filled className={styles.tagStar} />}
                  {t}
                </span>
              );
            })}
          </div>
        )}
        <div className={styles.title}>{item.title}</div>
        {showSnippet && (
          <p className={styles.snippet}>{item.snippet}</p>
        )}
      </a>

      {/* The corner × is back, and it is not the one v1.28.0 removed. That one
          archived - the same outcome as the pill at the foot of the card, one
          card offering it twice - which is why it went. This one dismisses for
          real: the row is deleted and the save count comes down with it, the
          article leaving the list without being filed anywhere. The Unsave row
          in the Save menu does the same thing; this is that action given the
          corner it always lived in, with the reason for it now different from
          the pill's rather than identical.

          It commits on one press like every other departure here, because it
          leaves the same placeholder-and-Undo behind. Outside the card's <a> -
          a button must not nest inside a link - and hidden on a ghost: the
          placeholder already says where the article went. */}
      {onUnsave && !isGhost && (
        <button
          type="button"
          className={styles.dismissBtn}
          title="Dismiss from the reading list"
          aria-label={`Dismiss “${item.title}” from the reading list`}
          onClick={e => { e.preventDefault(); e.stopPropagation(); onUnsave(); }}
        >
          <DismissIcon />
        </button>
      )}

      <div className={styles.cardFooter}>
        <div className={styles.meta}>
          <img
            className={styles.sourceFavicon}
            src={`https://www.google.com/s2/favicons?domain=${item.source}&sz=32`}
            alt=""
            onError={e => hideWithoutMovingThePage(e.currentTarget)}
          />
          {/* The domain comes from the URL, not from `source`: an article saved
              off a feed card carries that feed's display name ("Ars Technica")
              rather than a hostname, and the site page is keyed on the host.
              The label stays whatever the item says - the name is the useful
              part to read, the host is only how the link is built.
              Sits outside the card's <a> (see .cardFooter), so this is a link
              beside a link rather than one nested in another. */}
          {onOpenSite && siteDomainOf(item.url) ? (
            <a
              className={styles.sourceLink}
              href={sitePathFor(item.url)}
              title={`Everything from ${siteDomainOf(item.url)}`}
              onClick={e => { e.preventDefault(); onOpenSite(siteDomainOf(item.url)); }}
            >
              {item.source}
            </a>
          ) : <span>{item.source}</span>}
          {item.readTime ? <span className={styles.readTime}>· {item.readTime}</span> : null}
          {/* What everyone else did with the article, next to how long it takes
              to read - both are facts about the piece rather than things this
              card can do, which is why neither belongs on the Save pill. */}
          {savesText ? <span className={styles.saves}>· {savesText}</span> : null}
          {/* Last in the line, so it reads as a note about the article rather
              than part of its byline. The card is dimmed too (see .visitedCard);
              this is the part that survives being colour-blind or looking at one
              card on its own with nothing to compare it against. */}
          {visited && !isGhost && (
            <span className={styles.visitedTag} title="You've opened this one">
              <VisitedIcon />
              Visited
            </span>
          )}
        </div>
      </div>

      {/* Outside the card's <a> - a button must not nest inside a link.
          Saving lives here rather than in the corner cluster: this row is where
          the hand already is once you've read the thing, and a labelled pill is
          both easier to understand and easier to hit than a 26px icon.
          Kept mounted on a ghost, greyed and inert via CSS: dropping it would
          shorten the card, and a placeholder that changes height defeats the
          point of leaving one behind. */}
      <div className={styles.commentRow}>
        {/* Explore and Repost hang off the comment pill's caret - the same two
            things the reader offers at the foot of the article, reachable from
            the card for the times you already know which one you want. The
            embed is built from the saved row, which is exactly the shape
            articleEmbed asks for. */}
        <CommentBar
          count={commentCount}
          onClick={onOpenReader}
          onAsk={onAsk && (() => onAsk(item.url, item.title))}
          onRepost={() => startRepost({ title: item.title, embed: articleEmbed(item) })}
          shareUrl={item.url}
        />
        {/* Pressing the label archives straight away: the article leaves the
            list, keeps its row, and lands on the Archived shelf - so the count
            of how many people saved it does not drop because one of them
            finished reading it. The caret is there for the times the answer is
            "keep this" rather than "done with this". Either way the card leaves
            a placeholder with an Undo, which is what makes committing on one
            press safe.

            This pill used to read "Save", which was the feed's question asked on
            the one screen where it has already been answered - every card here
            is a saved article. Un-saving is still in the menu, and it still
            deletes; archiving does not.

            The × in the card's top corner used to live beside this pill and
            archived too - one card, two controls, one outcome, a coin toss over
            which one you were meant to press, which is why v1.28.0 removed it.
            It is back, above, with an outcome of its own: dismiss deletes, this
            pill files. Two controls again, but no longer the same press. */}
        {/* `canUnsave` rather than `saved`: every card in this list is a saved
            article, but the pill is not a save button, so its own state says
            nothing about whether there is a save to take back. */}
        <SaveButton
          className={styles.rowSave}
          label={archived ? 'Unarchive' : 'Archive'}
          icon={archived ? <ArchiveFilledIcon size={13} /> : <ArchiveIcon size={13} />}
          canUnsave={!!onUnsave}
          onUnsave={onUnsave}
          menuLabel="Move to…"
          defaultId={archived ? UNARCHIVE_DEST : ARCHIVE_DEST}
          currentId={currentShelf}
          destinations={destinations}
          onSelect={id => {
            if (id === ARCHIVE_DEST) onArchive(item.id);
            else if (id === UNARCHIVE_DEST) onUnarchive(item.id);
            else onConfirmFiling(item.id, id || null);
          }}
          onCreateDestination={onCreateFolder && (async name => {
            onConfirmFiling(item.id, await onCreateFolder(name));
          })}
        />
      </div>

    </div>
  );
}

function ReadingList({ items, onSave, onUpdate, onDelete, onRestore, onArchive, onAddToLibrary, readingFolders = [], onMoveToFolder, onOpenLibrary, articleOpenMode, onOpenArticle, layout = 'magazine', onLayoutChange, commentPrefs, onViewProfile, onAsk, favoriteTags = [], onToggleFavoriteTag, onSetFavoriteTags, onCreateFolder, onOpenSite, favoriteDomains, openRequest, closeRequest, onOpenChange, onRefresh }: Props) {
  // The list is a room you go into now, not a drawer under the feed. See
  // ReadingListLauncher for why.
  const [open, setOpen] = useState(false);

  // The dock's button opens the room from anywhere the launcher is not.
  useEffect(() => {
    if (openRequest) setOpen(true);
  }, [openRequest]);

  // And the dock's Feed destination - which lives under the room's sheet -
  // closes it from outside, the same shape in the other direction.
  useEffect(() => {
    if (closeRequest) setOpen(false);
  }, [closeRequest]);

  // And the page hears about it either way, so the dock can change what it
  // carries while the room is up. The unmount half matters as much as the
  // open half: navigating away takes the room with it, and if the page
  // never hears that, its state keeps believing in a room that is gone.
  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);
  useEffect(() => () => onOpenChange?.(false), [onOpenChange]);
  const [shelfKey, setShelfKey] = useState<ShelfKey>(PILE);
  // How far through the room's list the reader is, 0..1, for the pinned rule.
  // The rule belongs to a bounded list like this one, not to the continuous
  // feed, where a fraction of an unbounded river means nothing.
  const [scrollPct, setScrollPct] = useState(0);
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollBodyRef.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const max = el.scrollHeight - el.clientHeight;
      setScrollPct(max > 24 ? Math.min(1, Math.max(0, el.scrollTop / max)) : 0);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      el.removeEventListener('scroll', onScroll);
    };
  }, [open]);
  // Cards that have left the list but are still drawn where they were. Local
  // and deliberately not persisted: a reload is what clears them, which is also
  // the moment the list re-lays out. Keyed by the id the item had at the time.
  const [ghosts, setGhosts] = useState<Map<string, Ghost>>(new Map());

  // One list of URLs, counted two ways - see the note on the same pair in
  // FeedPanel.
  const urls = useMemo(() => items.map(i => i.url), [items]);

  const { counts: commentCounts, setCount: setCommentCount } = useCommentCounts(urls);

  // How many people have saved each article. Every card here is one the viewer
  // saved, so the number is never 0 and the badge always draws - which is the
  // point: a shelf shows which of the things you kept other people kept too.
  const { counts: saveCounts } = useSaveCounts(urls);

  // A pre-comments note has been folded into the thread - drop it from the item
  // so it can't be migrated twice
  const handleNoteMigrated = useCallback((id: string) => {
    onUpdate(id, { notes: '' }).catch(() => {});
  }, [onUpdate]);

  // The item open in the reader modal
  const [reading, setReading] = useState<ReadingListItem | null>(null);

  // Both of these commit immediately and leave a placeholder behind. Nothing
  // below the card moves, so the next click lands on what it was aimed at -
  // which is the whole reason the row is held open rather than closed up.
  function addGhost(id: string, kind: GhostKind, folderId?: string | null) {
    const item = items.find(i => i.id === id);
    if (!item) return;
    setGhosts(prev => new Map(prev).set(id, { item, kind, folderId }));
  }

  function dropGhost(id: string) {
    setGhosts(prev => { const m = new Map(prev); m.delete(id); return m; });
  }

  // What the card's pill does. Files the article onto Archived rather than
  // deleting it: the row is what holds the article's save count up, and having
  // finished with something is not the same as never having saved it.
  //
  // Falls back to un-saving when no archive handler was given, so a caller that
  // has not been wired up for it still gets a working control rather than a
  // dead one.
  function requestArchive(id: string) {
    if (!onArchive) { requestUnsave(id); return; }
    addGhost(id, 'archived');
    void onArchive(id);
  }

  // The reverse, offered by the pill on a card that is already archived.
  // Leaving the Library is enough: the server clears folderId alongside it, so
  // one call takes the article off the Archived shelf and back onto the pile.
  // That update is optimistic, which is what makes the placeholder honest.
  function requestUnarchive(id: string) {
    addGhost(id, 'unarchived');
    onAddToLibrary(id, false);
  }

  // Un-saving, from the Save menu. Deletes for real - see the ghost note above.
  function requestUnsave(id: string) {
    addGhost(id, 'deleted');
    onDelete(id);
  }

  // Which card has its shelf picker open. Nothing about it is committed - the
  // article is still in the reading list until Save is pressed, which is the
  // point: filing used to happen the instant the folder icon was clicked, so
  // there was no moment that read as "saved".
  const [filingId, setFilingId] = useState<string | null>(null);

  function confirmFiling(id: string, folderId: string | null) {
    setFilingId(null);
    addGhost(id, 'shelved', folderId);
    // A folderId implies inLibrary server-side, so one call does both; without
    // one there's no shelf to move to and it just goes to the Library.
    if (folderId && onMoveToFolder) onMoveToFolder(id, folderId);
    else onAddToLibrary(id, true);
  }

  function undoGhost(id: string) {
    const ghost = ghosts.get(id);
    if (!ghost) return;
    // Undoing an unarchive is re-archiving it: the article went one way, so it
    // goes back the other, rather than through the Library-exit route below.
    if (ghost.kind === 'unarchived') {
      dropGhost(id);
      if (onArchive) void onArchive(id);
      return;
    }
    if (ghost.kind === 'shelved' || ghost.kind === 'archived') {
      // Still the same row - pulling it back out of the Library is enough, and
      // that update is optimistic, so the real card is there in the same commit.
      // The server clears folderId alongside inLibrary, so this also takes it
      // back off the shelf it was just filed onto, Archived included: an
      // archive is a move, so undoing one is a move back.
      dropGhost(id);
      onAddToLibrary(id, false);
      return;
    }
    // Deleted for real, so Undo has to re-create it. The placeholder stays up
    // until that lands - dropping it first would collapse the row and then
    // reopen it, which is the shuffling this whole thing exists to avoid - and
    // stays up if it fails, so a failed Undo can be tried again rather than
    // silently losing the article.
    if (!onRestore) { dropGhost(id); return; }
    onRestore(ghost.item).then(() => dropGhost(id), () => {});
  }

  // ── Visited ──
  // Which of these you've actually opened. This replaced a prompt that appeared
  // over the card when you came back from an article, asking whether you were
  // done with it: it arrived at the worst moment, covered the head of the card
  // with two buttons and a countdown, and to deliver it the list had to force
  // itself open on your return. What it was reaching for - "you've been to this
  // one" - is better said quietly and permanently, which is what a browser has
  // always done with a followed link.
  //
  // Read once on mount rather than on every render: the store is synchronous
  // localStorage, and the set only changes when this component is the thing
  // that changed it. See utils/visitedArticles.
  const [visited, setVisited] = useState<Set<string>>(loadVisited);

  function markOpened(id: string) {
    const next = markVisited(id);
    // Null means it was already in the set, so there is nothing to redraw.
    if (next) setVisited(next);
    // The server-side half of "opened": the stamp Pond cleanup weighs against
    // a month-old story. Fire-and-forget and idempotent on the row; once per
    // id per session from here, so a list clicked around doesn't ping every
    // open. A failure changes nothing visible - the suggestion simply keeps
    // its current opinion until the next open gets through.
    if (!openedPinged.current.has(id)) {
      openedPinged.current.add(id);
      void apiPost(`/api/v1/reading-list/${id}/opened`, {}).catch(() => {});
    }
  }

  const [expanded, setExpanded] = useState(false);
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [titleEdited, setTitleEdited] = useState(false);
  const [fetchedImage, setFetchedImage] = useState('');
  const [fetching, setFetching] = useState(false);
  const [saving, setSaving] = useState(false);
  // Said when a save turned out to be one you had already made. Not an error -
  // the article is saved - so it reports where it is rather than refusing.
  const [notice, setNotice] = useState('');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [activeSource, setActiveSource] = useState<string | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  // The pile: what the launcher counts, and what the list opens onto. Kept
  // separate from `shelfItems` below because the launcher's numbers must not
  // move when you wander off into a folder.
  const pile = useMemo(() => items.filter(i => !i.inLibrary), [items]);
  const filedCount = items.length - pile.length;

  // Which opened-ids this session has already told the server about - see the
  // stamp inside markOpened. Session-scoped on purpose: a reload re-asks, and
  // the row's own idempotence is what keeps that honest rather than this set.
  const openedPinged = useRef(new Set<string>());

  // ── The triage window (pile only) ──
  // "How long have you got?" packs the pile into the chosen window (see
  // utils/readingQueue); the room draws that window's head as the up-next card
  // and its rest below, everything else unchanged underneath. 'all' is no
  // window at all - the plain list, exactly as it was before the board.
  const [capacity, setCapacity] = useState('all');
  const isPile = shelfKey === PILE;

  // How many articles sit on each shelf, for the rail. Derived from the loaded
  // items rather than a server count, so an optimistic move retunes the rail in
  // the same commit that moves the card.
  const shelfCounts = useMemo(() => {
    const m = new Map<ShelfKey, number>();
    for (const i of items) {
      const key = i.inLibrary ? libKey(i.folderId ?? null) : PILE;
      m.set(key, (m.get(key) ?? 0) + 1);
    }
    return m;
  }, [items]);

  // Everywhere you can be *other* than the pile, as rows for the shelf group.
  // The pile itself is the group's "all" row rather than an option, because
  // that is the row the bar already draws first and already treats as the one
  // you fall back to - see allColor/allHint in FeedFilterBar.
  //
  // Empty until there is somewhere to go: with nothing filed and no folders
  // made, the only shelf is the pile, and the bar drops a group whose choices
  // amount to where you already are.
  const shelfOptions = useMemo<FilterOption[]>(() => {
    if (filedCount === 0 && readingFolders.length === 0) return [];
    return [
      // Unsorted's dot is --muted rather than a colour of its own: it is the
      // Library shelf for things you filed without saying where.
      {
        value: libKey(null),
        label: 'Unsorted',
        hint: String(shelfCounts.get(libKey(null)) ?? 0),
        color: 'var(--muted)',
      },
      ...readingFolders.map(f => ({
        value: libKey(f.id),
        label: f.name,
        hint: String(shelfCounts.get(libKey(f.id)) ?? 0),
        color: f.color,
      })),
    ];
  }, [shelfCounts, filedCount, readingFolders]);

  // A folder can be deleted from the Library page while its shelf is the one on
  // screen, which would leave the rail with nothing selected and the grid empty
  // for no stated reason. Fall back to the pile.
  useEffect(() => {
    if (shelfKey === PILE || shelfKey === libKey(null)) return;
    const id = shelfKey.slice(4);
    if (!readingFolders.some(f => f.id === id)) setShelfKey(PILE);
  }, [shelfKey, readingFolders]);

  const shelfItems = useMemo(() => itemsOn(items, shelfKey), [items, shelfKey]);

  // All unique tags on the shelf being shown
  const allTags = useMemo(
    () => Array.from(new Set(shelfItems.flatMap(i => parseTags(i.tag)))).sort(),
    [shelfItems],
  );

  // Where the saved articles came from. Same filter the feed offers, over the
  // same kind of value - a reading list of forty things is as worth narrowing
  // by publication as the feed is.
  const allSources = useMemo(
    () => Array.from(new Set(shelfItems.map(i => i.source.trim()).filter(Boolean))).sort(),
    [shelfItems],
  );

  // Tokenize the favorites once per change, not once per card.
  const favorites = useMemo(() => prepareFavorites(favoriteTags), [favoriteTags]);

  // Which favorites each item hits, keyed by id. Unlike the feed, the whole
  // reading list is in memory, so this covers everything - but it is still only
  // used to decorate and filter, never to reorder.
  const favHits = useMemo(() => {
    const m = new Map<string, string[]>();
    if (favorites.length === 0) return m;
    for (const i of items) {
      const hits = favoritesFor(parseTags(i.tag), favorites);
      if (hits.length > 0) m.set(i.id, hits);
    }
    return m;
  }, [items, favorites]);

  const activeFavCount = shelfItems.filter(i => favHits.has(i.id)).length;

  const matchesFilters = useCallback((i: ReadingListItem) =>
    (!activeTag || parseTags(i.tag).includes(activeTag)) &&
    (!activeSource || i.source.trim() === activeSource) &&
    (!favoritesOnly || favHits.has(i.id)),
  [activeTag, activeSource, favoritesOnly, favHits]);

  const filtered = shelfItems.filter(matchesFilters);

  // What actually gets drawn: the live list with the placeholders slotted back
  // into the spots they held. Both lists are savedAt-descending already (the
  // server orders that way and a restored item keeps its original savedAt), so
  // one merge sort puts every ghost back exactly where its card used to be.
  // Ghosts are deliberately kept out of `filtered` above - a deleted article
  // shouldn't still be counted in the tag chips or the minutes-saved nudge.
  const rows = useMemo(() => {
    const live = filtered.map(item => ({ item, ghost: undefined as Ghost | undefined }));
    if (ghosts.size === 0) return live;
    // A restore re-creates the row under a new id, so a placeholder is retired
    // by its article turning up again rather than by the id coming back. Doing
    // it here rather than in the Undo handler makes the swap one render: the
    // placeholder is never on screen alongside the card that replaced it.
    const liveUrls = new Set(filtered.map(i => i.url));
    const placeheld = [...ghosts.values()]
      // The snapshot is the item as it was when it left, so it holds a slot on
      // the shelf it left from - not on the one it was filed onto, where it is
      // about to turn up as a real card.
      .filter(g => itemsOn([g.item], shelfKey).length > 0
        && matchesFilters(g.item) && !liveUrls.has(g.item.url))
      .map(g => ({ item: g.item, ghost: g as Ghost | undefined }));
    return [...live, ...placeheld].sort(
      (a, b) => new Date(b.item.savedAt).getTime() - new Date(a.item.savedAt).getTime()
    );
  }, [filtered, ghosts, matchesFilters, shelfKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── The window's contents ── derived below the list they narrow, because
  // they are cut FROM it. In a timed window: its members minus the head the
  // up-next card already shows. Ghosts fall out of timed windows with everyone
  // else - a placeholder for a story that didn't fit the afternoon you asked
  // for would be noise wearing an undo.
  const queue = useMemo(
    () => isPile && capacity !== 'all' ? buildQueue(pile, capacity) : null,
    [isPile, capacity, pile],
  );
  const queueIds = queue ? new Set(queue.items.map(i => i.id)) : null;
  const upNextItem = queue?.items[0] ?? null;
  const drawRows = useMemo(() => {
    if (!queue || !queueIds) return rows;
    return rows.filter(r => r.item.id !== upNextItem?.id && queueIds.has(r.item.id));
  }, [rows, queue, queueIds, upNextItem]);

  // Who cleanup would name: over a month old and never opened, weighed across
  // the whole pile - the suggestion answers to the pile, not to whatever topic
  // filter happens to be lit.
  const stale = useMemo(() => (isPile ? staleCandidates(pile) : []), [isPile, pile]);

  // The bulk run behind the cleanup card: the same per-article archive the
  // card's own pill commits to, in small waves so a failing middle doesn't
  // take the run with it, reporting progress as each wave lands. Deliberately
  // without the ghost-and-undo choreography sixty stories deep - each article
  // leaves the pile the moment its row updates, and every one stays recoverable
  // on the Library's Archived shelf.
  const bulkArchive = useCallback(async (onProgress: (done: number, total: number) => void): Promise<CleanupRunResult> => {
    let ok = 0;
    let fail = 0;
    const CHUNK = 5;
    for (let i = 0; i < stale.length; i += CHUNK) {
      const batch = stale.slice(i, i + CHUNK);
      const settled = await Promise.allSettled(batch.map(it => Promise.resolve(onArchive?.(it.id))));
      for (const s of settled) { if (s.status === 'fulfilled') ok++; else fail++; }
      onProgress(Math.min(i + CHUNK, stale.length), stale.length);
    }
    return { archived: ok, failed: fail };
  }, [stale, onArchive]);

  // The up-next card's press: open the way the room opens things (the reader
  // in-room when that is the setting, a new tab otherwise) and stamp it.
  function openTriageItem(item: ReadingListItem) {
    markOpened(item.id);
    if (articleOpenMode === 'iframe') { setReading(item); return; }
    window.open(item.url, '_blank', 'noopener');
  }

  // A filter has to go when its last match does, or you're left staring at an
  // empty list with no obvious way out.
  useEffect(() => {
    if (activeTag && !allTags.includes(activeTag)) setActiveTag(null);
  }, [allTags, activeTag]);

  useEffect(() => {
    if (activeSource && !allSources.includes(activeSource)) setActiveSource(null);
  }, [allSources, activeSource]);

  // The filter has to go when its last match does, or you're left staring at an
  // empty list with no obvious way out.
  useEffect(() => {
    if (favoritesOnly && activeFavCount === 0) setFavoritesOnly(false);
  }, [favoritesOnly, activeFavCount]);

  const savedMinutes = totalMinutes(filtered);
  const nudge = useMemo(
    () => nudgeForToday(<span className={styles.timeAmount}>{formatDuration(savedMinutes)}</span>, filtered.length),
    [savedMinutes, filtered.length]
  );

  // The launcher's numbers. Unfiltered and pile-only on purpose: it stands
  // outside the list and has to say the same thing whatever you last narrowed
  // the view to, or the count on the door disagrees with the room.
  // The newest few, for the launcher's cover stack. `pile` is already
  // savedAt-descending (the server orders that way), so the top of it is the
  // top of the stack.
  const gridClass = layout === 'list' ? styles.gridList
    : layout === 'magazine' ? styles.gridMagazine
    : styles.grid;

  // Is this saved article from a favorite site? The row knows the article's
  // host; the parent knows which hosts are favorites (see favoriteDomains).
  const isFavoriteItem = useCallback((item: ReadingListItem) => {
    if (!favoriteDomains || favoriteDomains.size === 0) return false;
    return favoriteDomains.has(siteDomainOf(item.url));
  }, [favoriteDomains]);

  // Over `drawRows`, not `filtered` - a ghost still occupies its slot, so leaving it
  // out here would shift every variant below it and reshuffle the page layout,
  // which is exactly what holding the slot is meant to prevent. (And under a
  // triage window the rows are the window's, so the variants follow them.)
  const variants = layout === 'magazine'
    ? magazineVariants(drawRows.map(r => r.item), isFavoriteItem)
    : null;

  // Auto-fetch page title when URL settles
  useEffect(() => {
    const trimmed = url.trim();
    if (!trimmed || titleEdited) return;
    const timer = setTimeout(async () => {
      setFetching(true);
      try {
        const res = await apiFetch(`/api/v1/util/page-meta?url=${encodeURIComponent(trimmed)}`);
        const data = await res.json();
        if (data.title && !titleEdited) setTitle(data.title);
        setFetchedImage(data.image || '');
      } catch {}
      finally { setFetching(false); }
    }, 800);
    return () => clearTimeout(timer);
  }, [url, titleEdited]);

  // Where a copy that was already saved is sitting, in words - so "you have
  // this already" can also say where to find it.
  function placeOf(item: ReadingListItem): string {
    if (!item.inLibrary) return 'in your reading list';
    const shelf = item.folderId ? readingFolders.find(f => f.id === item.folderId) : null;
    return shelf ? `on the “${shelf.name}” shelf` : 'in your Library';
  }

  async function handleSave() {
    const trimUrl = url.trim();
    if (!trimUrl) return;
    const domain = parseDomain(trimUrl) || trimUrl;
    // Commit any pending tag input
    const finalTags = tagInput.trim()
      ? [...tags, tagInput.trim().toLowerCase()]
      : tags;
    setSaving(true);
    setNotice('');
    try {
      const saved = await onSave({
        url: trimUrl.startsWith('http') ? trimUrl : `https://${trimUrl}`,
        title: title.trim() || domain,
        source: domain,
        readTime: '',
        tag: finalTags.join(','),
        imageUrl: fetchedImage,
        // Nothing to capture: the page-metadata fetch returns a title and an
        // image, not the article's text. Empty is the column's default, and
        // the archive backfill is what fills rows like this one later.
        snippet: '',
      });
      // An article is only saved to a place once, so this may have found the
      // copy already there. Say so and stay open: clearing the form and closing
      // would look exactly like a save that worked, and the list would not have
      // grown to say otherwise.
      if (saved.duplicate) {
        setNotice(`You already have this one — it's ${placeOf(saved)}.`);
        return;
      }
      setUrl(''); setTitle(''); setTags([]); setTagInput('');
      setTitleEdited(false);
      setFetchedImage('');
      setExpanded(false);
    } finally {
      setSaving(false);
    }
  }

  // Closing takes the add form down with it - a half-typed article hidden
  // behind a shut modal would come back as a surprise on the next open.
  const close = useCallback(() => {
    setOpen(false);
    setExpanded(false);
    setUrl(''); setTitle(''); setTags([]); setTagInput('');
    setTitleEdited(false);
    setFetchedImage('');
    setNotice('');
  }, []);

  // Escape closes, and the page behind must not scroll while the list is up -
  // the same bargain every other full overlay in the app makes.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, close]);

  function handleCancel() {
    setExpanded(false);
    setUrl(''); setTitle(''); setTags([]); setTagInput('');
    setTitleEdited(false);
    setFetchedImage('');
    setNotice('');
  }

  const shelfLabel = shelfKey === PILE
    ? 'Reading list'
    : shelfKey === libKey(null)
      ? 'Unsorted'
      : readingFolders.find(f => f.id === shelfKey.slice(4))?.name ?? 'Unsorted';

  return (
    <>
      {!open ? null : (
      /* mousedown, not click: a drag that starts on a card and ends on the
         backdrop is not a request to close. */
      <div
        className={styles.backdrop}
        onMouseDown={e => { if (e.target === e.currentTarget) close(); }}
      >
      <div className={styles.modal} role="dialog" aria-modal="true" aria-label="Reading list">
      <div className={styles.modalHead}>
        <div className={styles.modalHeadText}>
          <h2 className={styles.modalTitle}>{shelfLabel}</h2>
          {/* The nudge belongs to the pile. A folder is a place you put things
              on purpose, and counting it back at you as unfinished business
              would punish the tidying. */}
          {/* The nudge is wrapped rather than dropped straight in: this row is a
              flex container with a gap, and a bare fragment would make every
              text run and every <span> in it a flex item with 8px between them,
              which spaces the sentence out mid-word. */}
          {shelfKey === PILE && filtered.length > 0 && (
            <p className={styles.modalNudge}><ClockIcon /><span>{nudge}</span></p>
          )}
        </div>
        <CloseButton onClick={close} label="Close reading list" />
      </div>

      {/* ── One bar: where you are, what you're narrowing to, what you can do ──
          The shelves used to be a rail of their own above this row, which made
          three bands of chrome between the title and the first card - and on a
          phone that is most of the screen before an article appears. They are a
          group in the filter bar now, the same one the feed uses, so the whole
          surface is controlled from a single line that folds down to one chip
          and a ⋯ rather than stacking.

          Folding the rail in also deleted its whole measuring apparatus: it
          used to lay out a hidden copy of every chip to work out how many fit.
          FeedFilterBar already answers that question once, for everything in
          the row, and answers it off the bar's own width. See useElementWidth.

          A shelf is not a filter, and the bar knows it: `scope: true` keeps it
          out of the filter count and out of "Clear all filters", which must
          show you everything on this shelf rather than walking you off it. */}
      <div className={styles.modalToolbar}>
        <FeedFilterBar
          groups={[
            /* Where you are. First in the row because the two filters after it
               are built out of whatever it lands on - the topics and sites
               offered are the ones on this shelf, not in the whole list. */
            {
              id: 'shelf',
              label: 'Shelf',
              scope: true,
              allLabel: 'Reading list',
              // The pile is a shelf like the others and carries its own colour
              // and count, so its row lines up with the folders below it rather
              // than reading as "no folder".
              allColor: 'var(--accent)',
              allHint: String(shelfCounts.get(PILE) ?? 0),
              value: shelfKey === PILE ? null : shelfKey,
              onChange: v => setShelfKey(v ?? PILE),
              searchable: shelfOptions.length > SEARCHABLE_AT,
              options: shelfOptions,
            },
            /* Same control the feed uses, for the same reason: a row of every
               tag in the list was the loudest thing on screen and put the
               filters in a different shape on each surface. Topics keep their
               stars here - the tags printed on a card aren't buttons (see
               ReadingCard), so this is still the reading list's favoriting
               surface. */
            {
              id: 'topic',
              label: 'Topic',
              allLabel: 'All topics',
              value: activeTag,
              onChange: setActiveTag,
              searchable: allTags.length > SEARCHABLE_AT,
              onToggleStar: onToggleFavoriteTag,
              options: allTags.map(t => {
                const covering = onToggleFavoriteTag ? coveringFavorites(favoriteTags, t) : [];
                const starred = covering.length > 0;
                return {
                  value: t,
                  label: t,
                  starred,
                  starTitle: starred
                    ? (covering[0].toLowerCase() !== t.toLowerCase()
                        ? `Matched by your favorite “${covering[0]}” - click to remove it`
                        : `Remove “${t}” from favorites`)
                    : `Favorite “${t}” - articles tagged this way get flagged`,
                };
              }),
            },
            {
              id: 'site',
              label: 'Site',
              allLabel: 'All sites',
              value: activeSource,
              onChange: setActiveSource,
              searchable: allSources.length > SEARCHABLE_AT,
              options: allSources.map(s => ({ value: s, label: s })),
            },
          ]}
          favorites={onToggleFavoriteTag && (favoriteTags.length > 0 || activeFavCount > 0) ? (
            <FavoritesControl
              favorites={favoriteTags}
              onChange={onSetFavoriteTags ?? (() => {})}
              count={activeFavCount}
              filterOn={favoritesOnly}
              onToggleFilter={() => setFavoritesOnly(v => !v)}
              chipClassName={`${styles.chip} ${styles.favChip}`}
              chipActiveClassName={styles.favChipActive}
            />
          ) : undefined}
          /* The far end of the same bar: the things that act on the list rather
             than narrow it. Fenced off by a rule and wearing a solid fill, and
             below FOLD_ACTIONS_AT they go behind one ⋯ with their words intact
             - see the `actions` note in FeedFilterBar for why the two halves
             share a row but must not be mistakable for each other. */
          actions={
            <>
              {/* "Add", not "+ Save article": every other Save in here files an
                  article you already have onto a shelf, and this one is the only
                  control on the surface that brings a new article in. Shaped
                  like the controls it shares the row with, because it is another
                  control in that row and was reading as a stray link. */}
              {!expanded ? (
                <button className={styles.addBtn} onClick={() => setExpanded(true)} title="Add an article by URL">
                  <PlusIcon />
                  Add
                </button>
              ) : (
                <button className={styles.cancelBtn} onClick={handleCancel}>Cancel</button>
              )}

              {/* Where the shelves come from, next to the things that act
                  rather than inside the shelf list - it leaves the reading list
                  for another page, which is not something a row in a dropdown
                  should do. Icon and a tooltip in the bar, its words back in
                  the ⋯ menu, exactly as the feed's "Manage feeds" behaves. */}
              {onOpenLibrary && (
                <button
                  className={styles.manageBtn}
                  onClick={() => { close(); onOpenLibrary(); }}
                  title="Manage folders"
                  aria-label="Manage folders"
                >
                  <FolderIcon size={13} />
                  <span className={styles.actionLabel}>Manage folders</span>
                </button>
              )}

              {onLayoutChange && (
                <LayoutSwitch value={layout} options={LAYOUT_OPTIONS} onChange={onLayoutChange} label="Reading list layout" />
              )}
            </>
          }
        />
      </div>

      <div className={styles.roomProgress} aria-hidden="true">
        <span className={styles.roomProgressFill} style={{ width: `${(scrollPct * 100).toFixed(2)}%` }} />
      </div>
      <div className={styles.modalBody} ref={scrollBodyRef}>

      {expanded && (
        <div className={styles.addForm}>
          {/* A URL field, and it has to say so. As `type="text"` a phone
              treated an address like prose: it capitalised the first letter,
              autocorrected the host to the nearest English word, and offered a
              space bar instead of a slash - so what arrived was rarely what was
              pasted or typed. `type="url"` gets the URL keyboard; the three
              attributes after it turn off the corrections, which iOS applies to
              any field it is allowed to. There is no form around this, so the
              type brings no validation with it - "verge.com/article" without a
              scheme still submits (handleSave prefixes https://). */}
          <input
            className={styles.formInput}
            type="url"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="URL (e.g. verge.com/article)"
            value={url}
            onChange={e => { setUrl(e.target.value); setNotice(''); }}
            autoFocus
            onKeyDown={e => { if (e.key === 'Enter') handleSave(); if (e.key === 'Escape') handleCancel(); }}
          />
          <div className={styles.titleRow}>
            <input
              className={styles.formInput}
              type="text"
              placeholder={fetching ? 'Fetching title…' : 'Title (auto-fetched or enter manually)'}
              value={title}
              onChange={e => { setTitle(e.target.value); setTitleEdited(true); }}
              onKeyDown={e => { if (e.key === 'Enter') handleSave(); if (e.key === 'Escape') handleCancel(); }}
            />
            {fetching && <span className={styles.fetchingDot} />}
          </div>
          <TagChipInput
            tags={tags}
            onChange={setTags}
            inputValue={tagInput}
            onInputChange={setTagInput}
          />
          {/* The button that opens this form says Add, so the one that commits
              it does too - and a Save down here would be the third meaning the
              word carries on this screen. */}
          {notice && <div className={styles.formNotice} role="status">{notice}</div>}
          <button className={styles.saveBtn} onClick={handleSave} disabled={!url.trim() || saving}>
            {saving ? 'Adding…' : 'Add'}
          </button>
        </div>
      )}

      {/* ── The pile's triage chrome ── how long you have, what fits in it,
          and the one story at its head. Pile only: a Library shelf is a place
          things were put on purpose, and asking a filing cabinet how much
          time you've got would be a different kind of rude. */}
      {isPile && (
        <>
          <TriageChips value={capacity} onChange={setCapacity} />
          {queue && upNextItem && (
            <>
              <QueueLine
                capacityLabel={QUEUE_CAPACITIES.find(c => c.key === capacity)?.label ?? capacity}
                count={queue.items.length}
                minutes={queue.totalMinutes}
              />
              <UpNextCard
                item={upNextItem}
                onArchive={() => requestArchive(upNextItem.id)}
                onOpen={() => openTriageItem(upNextItem)}
                onDone={() => onAddToLibrary(upNextItem.id, true)}
              />
            </>
          )}
        </>
      )}

      <div className={gridClass}>
        {drawRows.length === 0 && !expanded ? (
          <div className={styles.empty}>
            {queue && queue.items.length === 0
              ? `Nothing fits in ${QUEUE_CAPACITIES.find(c => c.key === capacity)?.label ?? 'that window'}. Try a wider one.`
              : favoritesOnly ? 'No saved articles match your favorite tags.'
              : activeTag ? `No articles tagged "${activeTag}".`
              : shelfKey === PILE ? 'Nothing on the pile. Save an article from your feed and it lands here.'
              : shelfKey === libKey(null) ? 'Nothing unsorted. Articles you keep land here until you file them.'
              : `Nothing in ${shelfLabel} yet. File an article here from any Save button.`}
          </div>
        ) : drawRows.map(({ item, ghost }, i) => (
          <ReadingCard
            key={item.id}
            item={item}
            variant={variants?.[i]}
            ghost={ghost}
            filing={filingId === item.id}
            onCancelFiling={() => setFilingId(null)}
            onConfirmFiling={confirmFiling}
            visited={visited.has(item.id)}
            onOpened={markOpened}
            onArchive={requestArchive}
            onUnarchive={requestUnarchive}
            onUnsave={() => requestUnsave(item.id)}
            onUndo={undoGhost}
            articleOpenMode={articleOpenMode}
            onOpenArticle={onOpenArticle}
            commentCount={commentCounts[item.url] ?? 0}
            saveCount={saveCounts[item.url] ?? 0}
            onOpenReader={() => setReading(item)}
            favHits={favHits.get(item.id)}
            favorites={favorites}
            readingFolders={readingFolders}
            onCreateFolder={onCreateFolder}
            onOpenSite={onOpenSite}
            onAsk={onAsk}
          />
        ))}
      </div>

      {/* ── Pond cleanup, at the foot of the pile ── the month-old and the
          never-opened, named by a tested rule and moved only by two presses. */}
      {isPile && stale.length > 0 && (
        <CleanupCard count={stale.length} run={bulkArchive} />
      )}

      {/* closes .modalBody, .modal, .backdrop */}
      </div>
      </div>
      </div>
      )}

      {/* Outside the modal, and last in the tree so it paints over it: the
          reader is opened from a card in there and has to sit on top of the
          thing that raised it. */}
      {reading && (
        <ArticleDetailModal
          url={reading.url}
          title={reading.title}
          source={reading.source}
          imageUrl={reading.imageUrl}
          categories={parseTags(reading.tag)}
          readTime={reading.readTime || null}
          pubDate={reading.savedAt}
          saveCount={saveCounts[reading.url] ?? 0}
          prefs={commentPrefs}
          onCountChange={setCommentCount}
          legacyNote={reading.notes}
          onLegacyNoteMigrated={() => handleNoteMigrated(reading.id)}
          onClose={() => setReading(null)}
          onViewProfile={onViewProfile}
          onAsk={onAsk}
          actions={
            /* The same control the card carries, so filing works identically
               whether you decided before opening the article or after reading
               it. Closing the reader is the point: the list behind it is where
               the "Saved to <shelf>" placeholder and its Undo appear. */
            <SaveButton
              label={isArchived(reading, readingFolders) ? 'Unarchive' : 'Archive'}
              icon={isArchived(reading, readingFolders)
                ? <ArchiveFilledIcon size={13} />
                : <ArchiveIcon size={13} />}
              canUnsave
              onUnsave={() => { setReading(null); requestUnsave(reading.id); }}
              menuLabel="Move to…"
              defaultId={isArchived(reading, readingFolders) ? UNARCHIVE_DEST : ARCHIVE_DEST}
              currentId={currentShelfOf(reading, readingFolders)}
              destinations={destinationsFor(reading, readingFolders)}
              onSelect={id => {
                setReading(null);
                if (id === ARCHIVE_DEST) requestArchive(reading.id);
                else if (id === UNARCHIVE_DEST) requestUnarchive(reading.id);
                else confirmFiling(reading.id, id || null);
              }}
              onCreateDestination={onCreateFolder && (async name => {
                const folderId = await onCreateFolder(name);
                setReading(null);
                confirmFiling(reading.id, folderId);
              })}
            />
          }
        />
      )}
    </>
  );
}

// Memoized for the same reason as FeedPanel: the shell re-renders on every
// settings write - including every notes autosave landing while someone types -
// and reconciling the whole reading list for a write that changed nothing in it
// is main-thread time the person typing is paying for. Its host now passes
// referentially stable props across those re-renders.
export default memo(ReadingList);
