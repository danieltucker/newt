import { useState, useEffect, useMemo, useCallback, useRef, Fragment, ReactNode } from 'react';
import { apiGet, apiPost, apiPatch, apiDelete } from '../services/api';
import { formatBytes } from '../utils/formatBytes';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useLiveRefresh } from '../hooks/useLiveRefresh';
import AiTasksPanel from '../components/AiTasksPanel';
import DateRangeSwitch, { rangeFromUrl, rangeToUrl, shortRange, rangePhrase } from '../components/DateRangeSwitch';
import styles from './AdminPage.module.css';
import {
  ADMIN_TABS, ADMIN_SECTIONS, adminPathFor, sectionForTab, tabsInSection,
  type AdminTab, type AdminSection,
} from '../utils/adminUrl';
import { useRailMarker, useKeepActiveVisible } from '../hooks/useRailMarker';
import {
  matchesUserFilter, userSortValue,
  matchesCommentFilter, commentSortValue,
  matchesPostFilter, postSortValue,
  matchesAuditFilter, sortedBy, countBy,
  type AdminUser, type AdminComment, type AdminBlogPost, type AuditEntry,
  type UserSort, type UserFilter, type CommentSort, type CommentFilter,
  type PostSort, type PostFilter, type AuditFilter,
} from '../utils/adminLists';

interface HistoryPoint { date: string; total: number }

interface VisibilityCounts { public: number; friends: number; private: number }

interface AdminStats {
  // The window the time-shaped parts of this payload cover, echoed by the
  // server: the totals are all-time, but signups, history and the active count
  // follow the range picker, and the cards need to say which.
  days: number;
  totals: {
    users: number;
    admins: number;
    totpUsers: number;
    sites: number;
    siteFolders: number;
    readingItems: number;
    feedArticles: number;
    comments: number;
    deletedComments: number;
    commentReplies: number;
    commentEdits: number;
    blogPosts: number;
    publishedPosts: number;
    images: number;
    imageBytes: number;
    friendships: number;
    blocks: number;
    openReports: number;
    // Last 24 hours, not all time: the attention strip asks what needs someone
    // now, and an error from three weeks ago is history rather than work.
    errors24h: number;
    // Failed model calls in the same window. A queue that is failing is work
    // waiting like an open report, and the AI tab is one click from here.
    aiFailures24h: number;
  };
  /** Distinct accounts with a session inside `days` days. */
  activeUsers: number;
  signups: { date: string; count: number }[];
  history: {
    users: HistoryPoint[];
    sites: HistoryPoint[];
    comments: HistoryPoint[];
    blogPosts: HistoryPoint[];
  };
  visibility: {
    comments: VisibilityCounts;
    blogPosts: VisibilityCounts;
  };
}

import { summarizeMetadata } from '../utils/auditMetadata';
import AdminFrontPagePanel from '../components/AdminFrontPagePanel';
import AdminAnalyticsPanel from '../components/AdminAnalyticsPanel';
import { ModerationReport, ReportStatus, AdminThread, AdminThreadComment } from '../types';

// Re-exported shape only: which tabs exist is the URL helper's business, since
// App has to match a path against the list before this page is loaded at all.
type Tab = AdminTab;

// Sits beside the audit log in the nav but is its opposite: the audit trail is
// what admins did and is kept forever, this is what broke and ages out.
interface ErrorEntry {
  id: string;
  source: 'server' | 'feed';
  message: string;
  detail: string | null;
  method: string | null;
  path: string | null;
  status: number | null;
  // Who hit it. Null for a feed error, and for anything an anonymous request
  // triggered - which is itself worth seeing, so it renders as "anonymous"
  // rather than being hidden.
  username: string | null;
  feedUrl: string | null;
  createdAt: string;
}

// The standing health of one feed, as opposed to the individual failures
// ErrorEntry records. A feed appears here only while it is currently failing.
interface FeedHealth {
  id: string;
  url: string;
  title: string;
  consecutiveFailures: number;
  lastError: string | null;
  lastErrorAt: string | null;
  lastSuccessAt: string | null;
  /** Has crossed the threshold at which admins are alerted. */
  alerting: boolean;
}

// A feed as the Feeds tab lists it - every feed the instance polls, not only the
// broken ones. `subscribers` counts people, not subscription rows: two spellings
// of one URL are one feed here, the same way the refresher treats them.
interface AdminFeed {
  id: string;
  url: string;
  title: string;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  lastRequestedAt: string | null;
  consecutiveFailures: number;
  lastError: string | null;
  lastErrorAt: string | null;
  subscribers: number;
  items: number;
  /** Nobody has opened it inside the demand window, so the scheduler skips it. */
  dormant: boolean;
  /** Set means nothing polls it. Never automatic-and-destructive: see below. */
  disabledAt: string | null;
  /**
   * 'failing' - switched itself off after too many consecutive failures.
   * 'blocked' - its host matches a block rule.
   * 'manual'  - an admin pressed the button.
   */
  disabledReason: 'failing' | 'blocked' | 'manual' | null;
}

// A host this instance refuses to poll. 'domain' covers the host and its
// subdomains; 'suffix' covers a whole extension (.xyz). `feeds` is how many
// stored feeds the rule currently matches - the only way to tell a rule that
// did what was intended from one whose pattern was subtly wrong.
interface BlockedDomain {
  id: string;
  pattern: string;
  kind: 'domain' | 'suffix';
  note: string;
  createdByUsername: string;
  createdAt: string;
  feeds: number;
}

// Which column the feed list is ordered by. Server-side, since the list pages -
// sorting only what has been loaded would order a page, not the list.
type FeedSort = 'checked' | 'success' | 'requested' | 'failures' | 'title' | 'url' | 'subscribers' | 'articles';
type FeedStatus = 'all' | 'healthy' | 'failing' | 'disabled' | 'blocked' | 'dormant';

const FEED_STATUS_LABELS: Record<FeedStatus, string> = {
  all: 'All',
  healthy: 'Healthy',
  failing: 'Failing',
  disabled: 'Switched off',
  blocked: 'Blocked',
  dormant: 'Dormant',
};

// ── The lists' shapes and logic ───────────────────────────────────────────
// Row types, filter predicates, sort-key readers, sortedBy and countBy live in
// utils/adminLists.ts, where they are tested: the console's behaviour is the
// part of it worth pinning down, and a DOM-free module is where that happens.
// What stays here is the presentation — the labels each list's chips wear.

const USER_FILTER_LABELS: Record<UserFilter, string> = {
  all: 'All',
  admins: 'Admins',
  banned: 'Banned',
  totp: '2FA on',
  noTotp: '2FA off',
  idle: 'Never active',
};

const AUDIT_FILTER_LABELS: Record<AuditFilter, string> = {
  all: 'All',
  destructive: 'Destructive',
  routine: 'Everything else',
};

// ── The comment and post lists ────────────────────────────────────────────
// Both are moderation queues, so both filter on the two things a moderator
// actually narrows by - who can see it, and whether it is still there.

const COMMENT_FILTER_LABELS: Record<CommentFilter, string> = {
  all: 'All',
  public: 'Public',
  friends: 'Friends',
  private: 'Private',
  replies: 'Replies',
  edited: 'Edited',
  aiFlagged: 'AI-flagged',
  hidden: 'Hidden',
  deleted: 'Deleted',
};

const POST_FILTER_LABELS: Record<PostFilter, string> = {
  all: 'All',
  public: 'Public',
  friends: 'Friends',
  drafts: 'Drafts',
  commentsOff: 'Comments off',
};

// One refresh attempt. 'unchanged' is a 304 - the origin was reached and had
// nothing new, which is most of what a healthy instance does and is why the log
// is worth having: a feed with no entries at all is not being polled.
interface FeedLogEntry {
  id: string;
  feedId: string;
  feedUrl: string;
  feedTitle: string;
  outcome: 'success' | 'unchanged' | 'failed';
  status: number | null;
  durationMs: number;
  items: number | null;
  newItems: number | null;
  error: string | null;
  createdAt: string;
}

// A column header that sorts the table under it. The arrow marks the active
// column and its direction; inactive headers stay unmarked rather than showing a
// neutral glyph, so which column is in force is readable at a glance.
//
// Generic in the key so the feed list and the user list share it while each
// keeps its own closed set of sortable columns - a header that can be handed
// 'failures' on the users table is a header that type-checks nothing.
function SortableTh<K extends string>({ label, sortKey, active, dir, onSort, className }: {
  label: string;
  sortKey: K;
  active: K;
  dir: 'asc' | 'desc';
  onSort: (key: K) => void;
  /** Column modifier - .num, to right-align a count and its header together. */
  className?: string;
}) {
  const isActive = active === sortKey;
  return (
    <th className={className}>
      <button
        type="button"
        className={`${styles.sortHeader} ${isActive ? styles.sortHeaderActive : ''}`}
        onClick={() => onSort(sortKey)}
        // Announced rather than left to the arrow, which is decorative to a
        // screen reader and says nothing about what pressing this would do.
        aria-sort={isActive ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      >
        {label}
        {isActive && <span className={styles.sortArrow} aria-hidden="true">{dir === 'asc' ? '▲' : '▼'}</span>}
      </button>
    </th>
  );
}

/* ── Rows that open ───────────────────────────────────────────────────────
   Every list in this panel had the same shape and the same problem: ten or
   eight or seven columns, a table wider than any window, and an Actions column
   that fell off the right-hand end - so the buttons you opened the tab to press
   were the ones you could not reach.

   They all answer it the same way now. What stays in the row is what you scan
   or sort by; everything else - the long text, the counts nobody scans, the
   verbs - is in a panel one press away. The three pieces below are that answer
   written once, so the tabs agree with each other and a change lands in all of
   them at the same time. */

/** The caret at the head of a row that opens. */
function ExpandCell({ open, label }: { open: boolean; label: string }) {
  return (
    <td className={styles.expandCell}>
      {/* The row itself is the hit target - a 13px caret is not one. This is
          what says the row opens, and the way to open it from a keyboard. */}
      <button
        className={`${styles.expandBtn} ${open ? styles.expandBtnOpen : ''}`}
        aria-expanded={open}
        aria-label={`${open ? 'Hide' : 'Show'} details for ${label}`}
        // The click still reaches the row, which is what does the toggling -
        // stopping it here would mean handling it here as well.
      >
        <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4.5 2.5L8 6l-3.5 3.5" />
        </svg>
      </button>
    </td>
  );
}

interface Fact {
  label: string;
  value: ReactNode;
  /** Reads in the warning colour - a ban date, a failure count. */
  danger?: boolean;
}

/**
 * The panel under an opened row: the facts that were columns, then the verbs.
 *
 * `children` is for the one thing a fact list can't hold - a stack trace, a
 * comment thread - which goes underneath both.
 */
function DetailPanel({ facts, actions, children }: {
  facts: Fact[];
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className={styles.detailPanel}>
      <div className={styles.detailTop}>
        <dl className={styles.detailFacts}>
          {facts.map(f => (
            <div className={styles.fact} key={f.label}>
              <dt>{f.label}</dt>
              <dd className={f.danger ? styles.factDanger : undefined}>{f.value}</dd>
            </div>
          ))}
        </dl>
        {actions && <div className={styles.detailActions}>{actions}</div>}
      </div>
      {children}
    </div>
  );
}

/** The <tr> a DetailPanel sits in. colSpan is deliberately generous - a column
 *  hidden by a narrow-screen rule must not leave the panel short of the edge. */
function DetailRow({ children }: { children: ReactNode }) {
  return (
    <tr className={styles.detailRow}>
      <td colSpan={12}>{children}</td>
    </tr>
  );
}

/* ── Narrowing a list ─────────────────────────────────────────────────────
   Chips over a table, and a header row that orders it. Both are shared for the
   same reason the rows are: four tabs ask the same two questions of their list,
   and answering them four different ways is how a panel stops feeling like one
   thing. Everything here works on a loaded array - only the feed list pages, and
   that one is narrowed on the server. */

/** A row of filter chips, one per key of `labels`, with optional counts. */
function FilterChips<F extends string>({ labels, active, counts, onPick }: {
  labels: Record<F, string>;
  active: F;
  /** Shown on each chip. Omitted where a count would be a lie - a paged list. */
  counts?: Record<F, number>;
  onPick: (f: F) => void;
}) {
  return (
    <div className={styles.filterRow}>
      {(Object.keys(labels) as F[]).map(f => (
        <button
          key={f}
          className={`${styles.filterChip} ${active === f ? styles.filterChipActive : ''}`}
          onClick={() => onPick(f)}
          aria-pressed={active === f}
        >
          {labels[f]}
          {counts && <span className={styles.errorCount}>{counts[f]}</span>}
        </button>
      ))}
    </div>
  );
}

// sortedBy and countBy — the two combinators every list tab shares — live in
// utils/adminLists.ts with their tests; FilterChips and SortableTh below are
// their rendering half, and stay here because they are.

// The console's mark. A shield because the word beside it is doing the naming
// and the glyph only has to do the recognising - which is what gets noticed in
// peripheral vision, and noticing is the point: this is the tab you should not
// leave open on a shared screen.
const ShieldIcon = () => (
  <svg
    className={styles.wordmarkIcon}
    width="15" height="15" viewBox="0 0 16 16"
    fill="none" stroke="currentColor" strokeWidth="1.5"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden
  >
    <path d="M8 1.75 13.25 3.5v4.25c0 3-2.2 5.4-5.25 6.5-3.05-1.1-5.25-3.5-5.25-6.5V3.5L8 1.75Z" />
  </svg>
);

// The glyph on each section pill. Chosen here rather than in adminUrl because
// it is presentation and that file has no business knowing about it - the same
// split SettingsPage makes with GROUP_ICONS.
//
// AI carries Settings' star and System carries its cog on purpose: the same
// idea in two consoles should not be two different marks, and the two are never
// on screen together for the repeat to read as a collision.
const SECTION_ICONS: Record<AdminSection, string> = {
  overview:   '▦',  // the stat grid
  moderation: '⚑',  // the report queue
  system:     '⚙',  // the machinery
  ai:         '✦',
};

// What each view is called in the sub-nav. There is no longer a heading above
// the content repeating it - the lit pill is what says where you are, and a
// title that restated it was a label for a label.
const TAB_LABELS: Record<Tab, string> = {
  overview: 'Overview',
  analytics: 'Analytics',
  users: 'Users',
  reports: 'Reports',
  comments: 'Comments',
  blog: 'Posts',
  ai: 'AI',
  feeds: 'Feeds',
  frontpage: 'Front page',
  errors: 'Errors',
  audit: 'Audit log',
};

interface Props {
  currentUsername: string;
  /**
   * The tab the address names, or null for the bare /admin index.
   *
   * The URL is the only copy of this - there is no local "which tab" state to
   * disagree with it - so Back walks the tabs, and every tab is a link somebody
   * can send. See utils/adminUrl.
   */
  tab: AdminTab | null;
  /**
   * One report, from /admin/reports/<id>: show that report instead of the
   * queue. Fetched by id rather than looked for in the queue, because by now it
   * may be handled (so filtered out) or several pages down.
   */
  reportId?: string | null;
  navigate: (to: string, replace?: boolean) => void;
  /** Open a person's public profile. */
  onViewProfile?: (username: string) => void;
}

function formatDate(s: string | null): string {
  if (!s) return '-';
  return new Date(s).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' });
}

// The api helpers throw with the raw response body as the message, which for
// this server is a JSON envelope. Several feed actions fail for reasons only the
// server knows ("still covered by a block rule"), and showing the reader
// `{"error":"..."}` would waste the one sentence that explains what happened.
function errorText(err: unknown, fallback: string): string {
  if (!(err instanceof Error) || !err.message) return fallback;
  try {
    const parsed = JSON.parse(err.message) as { error?: unknown };
    if (typeof parsed.error === 'string' && parsed.error) return parsed.error;
  } catch { /* not JSON — fall through to the raw message */ }
  return err.message.slice(0, 300) || fallback;
}

function relativeDate(s: string | null): string {
  if (!s) return 'never';
  const diff = Date.now() - new Date(s).getTime();
  const days = Math.floor(diff / 86400000);
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days}d ago`;
  return formatDate(s);
}

// Minutes matter in the refresh log the way days do in the other tables: entries
// land every few minutes, and stamping the whole page "today" would say nothing
// about the thing being asked - when this feed was last actually fetched.
function relativeTime(s: string | null): string {
  if (!s) return 'never';
  const mins = Math.floor((Date.now() - new Date(s).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return relativeDate(s);
}

// How long a fetch took. Sub-second in milliseconds because that's the range
// most fetches sit in; above that, seconds - an 8.0s row is the fetch timeout
// and reads as one at a glance.
function formatDuration(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

// A person's handle, anywhere it appears in the panel. Routes to their public
// profile when there's somewhere to route to - a moderator looking at a row
// almost always wants the rest of what that account has been doing, and every
// other surface in the app already links a username.
//
// Falls back to plain text rather than a dead button when the panel is rendered
// without a navigator, and for an account that has since been deleted (its name
// survives in an audit row, but there is no profile behind it any more).
function Handle({ username, exists = true, onView }: {
  username: string;
  exists?: boolean;
  onView?: (username: string) => void;
}) {
  if (!onView || !exists) return <>@{username}</>;
  return (
    <button type="button" className={styles.userLink} onClick={() => onView(username)} title={`View @${username}`}>
      @{username}
    </button>
  );
}

// What a moderation delete actually did. A comment holding replies is kept as a
// content-less tombstone so the thread below it survives; one without replies is
// removed outright. The thread view has to show these differently - reporting a
// hard delete as "removed, its replies remain" would describe replies that never
// existed.
type RemovalOutcome = 'tombstoned' | 'removed' | null;

// ── Thread view ─────────────────────────────────────────────────────────────
// The conversation a comment sits in, unfiltered. A reported comment read on its
// own is often unjudgeable - "you too" is a pleasantry or an insult depending
// entirely on what it answers - and the report's snapshot can only hold the one
// comment.

function CommentThread({ commentId, url, highlightId, reloadKey, onViewProfile, onRemove }: {
  // Either identifies the thread. `url` is the fallback for a report whose
  // comment has since been deleted, which is exactly when context matters most.
  commentId?: string;
  url?: string | null;
  highlightId?: string;
  // Bumped by the caller after an action that changes the thread — a posted
  // reply, a hide, a restore — so the view refetches instead of mirroring
  // state it cannot know. Deletion still mirrors (see remove below); the rest
  // of the thread is untouched by it.
  reloadKey?: number;
  onViewProfile?: (username: string) => void;
  onRemove?: (id: string) => Promise<RemovalOutcome>;
}) {
  const [thread, setThread] = useState<AdminThread | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [removingId, setRemovingId] = useState<string | null>(null);

  const query = commentId
    ? `commentId=${encodeURIComponent(commentId)}`
    : `url=${encodeURIComponent(url ?? '')}`;

  useEffect(() => {
    let cancelled = false;
    setState('loading');
    apiGet<AdminThread>(`/api/v1/admin/comments/thread?${query}`)
      .then(d => { if (!cancelled) { setThread(d); setState('ready'); } })
      .catch(() => { if (!cancelled) setState('error'); });
    return () => { cancelled = true; };
    // reloadKey is in the deps on purpose: bumping it refetches.
  }, [query, reloadKey]);

  async function remove(id: string) {
    if (!onRemove) return;
    setRemovingId(id);
    // Mirror what the server did rather than refetching - the rest of the
    // thread is unchanged either way.
    const outcome = await onRemove(id);
    if (outcome === 'tombstoned') {
      setThread(prev => prev && {
        ...prev,
        comments: tombstone(prev.comments, id),
        total: prev.total - 1,
      });
    } else if (outcome === 'removed') {
      setThread(prev => prev && {
        ...prev,
        comments: pruneComment(prev.comments, id),
        total: prev.total - 1,
      });
    }
    setRemovingId(null);
  }

  if (state === 'loading') return <div className={styles.threadNote}>Loading thread…</div>;
  if (state === 'error' || !thread) return <div className={styles.threadNote}>Couldn’t load the thread.</div>;
  if (thread.comments.length === 0) {
    return <div className={styles.threadNote}>This thread is empty - every comment on it has been removed.</div>;
  }

  return (
    <div className={styles.thread}>
      <div className={styles.threadHead}>
        {thread.articleUrl
          ? <a className={styles.reportLink} href={thread.articleUrl} target="_blank" rel="noopener noreferrer">
              {thread.articleTitle || thread.articleUrl}
            </a>
          : <span>{thread.articleTitle || 'Thread'}</span>}
        <span className={styles.threadCount}>{thread.total} comment{thread.total === 1 ? '' : 's'}</span>
      </div>
      <ThreadNodes
        nodes={thread.comments}
        depth={0}
        highlightId={highlightId}
        removingId={removingId}
        onViewProfile={onViewProfile}
        onRemove={onRemove ? remove : undefined}
      />
    </div>
  );
}

// Empties a comment but keeps it in the tree, holding its replies up - what
// deleteCommentPreservingThread does to a comment that has any.
function tombstone(nodes: AdminThreadComment[], id: string): AdminThreadComment[] {
  return nodes.map(n => (n.id === id
    ? { ...n, deleted: true, body: '', title: null }
    : { ...n, replies: tombstone(n.replies, id) }));
}

// Drops a comment from the tree entirely - what happens to one with no replies.
// Its (empty) reply list is spliced in rather than discarded: the server only
// hard-deletes a leaf, so there is nothing to promote, but doing it this way
// means a race that added a reply mid-request loses nothing on screen.
function pruneComment(nodes: AdminThreadComment[], id: string): AdminThreadComment[] {
  return nodes.flatMap(n => (n.id === id
    ? n.replies
    : [{ ...n, replies: pruneComment(n.replies, id) }]));
}

function ThreadNodes({ nodes, depth, highlightId, removingId, onViewProfile, onRemove }: {
  nodes: AdminThreadComment[];
  depth: number;
  highlightId?: string;
  removingId: string | null;
  onViewProfile?: (username: string) => void;
  onRemove?: (id: string) => void;
}) {
  return (
    <>
      {nodes.map(n => (
        <div key={n.id} className={styles.threadItem} style={{ marginLeft: depth === 0 ? 0 : 14 }}>
          <div className={`${styles.threadComment} ${n.id === highlightId ? styles.threadHighlight : ''} ${n.deleted ? styles.threadDeleted : ''}`}>
            <div className={styles.threadMeta}>
              <Handle username={n.author} onView={onViewProfile} />
              <VisibilityChip visibility={n.visibility} />
              {n.edits > 0 && <span className={styles.threadEdits}>{n.edits} edit{n.edits === 1 ? '' : 's'}</span>}
              {/* A fact about the comment, not about which row was opened:
                  open reports, counted server-side. This used to key off
                  highlightId, which meant every comment an admin opened in the
                  Comments tab claimed to be reported — the mark an operator
                  reasonably read as "the AI filed this", which no code path
                  in the app can do. The ring (threadHighlight) still marks the
                  comment you came for. */}
              {n.openReports > 0 && (
                <span
                  className={styles.threadReported}
                  title={`${n.openReports} open report${n.openReports === 1 ? '' : 's'} name this comment`}
                >
                  reported{n.openReports > 1 ? ` ×${n.openReports}` : ''}
                </span>
              )}
              {n.hidden && (
                <span
                  className={styles.threadHidden}
                  title={n.hiddenReason || 'Hidden by moderation — restore it from the comment panel'}
                >
                  hidden
                </span>
              )}
              <span className={styles.threadWhen} title={new Date(n.createdAt).toLocaleString()}>
                {relativeDate(n.createdAt)}
              </span>
              {/* A tombstone has no content left to remove */}
              {onRemove && !n.deleted && (
                <button
                  className={styles.threadRemove}
                  disabled={removingId === n.id}
                  onClick={() => onRemove(n.id)}
                  title="Remove this comment. Replies below it survive."
                >
                  {removingId === n.id ? 'Removing…' : 'Remove'}
                </button>
              )}
            </div>
            {n.deleted ? (
              <div className={styles.threadBodyGone}>This comment was removed. Its replies remain.</div>
            ) : (
              <>
                {n.title && <div className={styles.threadTitle}>{n.title}</div>}
                {/* Sanitized server-side on write - see sanitizeCommentHtml */}
                <div className={styles.threadBody} dangerouslySetInnerHTML={{ __html: n.body }} />
              </>
            )}
          </div>
          {n.replies.length > 0 && (
            <ThreadNodes
              nodes={n.replies}
              depth={depth + 1}
              highlightId={highlightId}
              removingId={removingId}
              onViewProfile={onViewProfile}
              onRemove={onRemove}
            />
          )}
        </div>
      ))}
    </>
  );
}

// ── One report ──────────────────────────────────────────────────────────────
// Shared by the queue and the single-report view the bell's alert opens, so the
// two can't drift into showing different things about the same report.
function ReportCard({ report: r, busy, threadOpen, onToggleThread, onResolve, onViewProfile, onRemoveComment }: {
  report: ModerationReport;
  busy: boolean;
  threadOpen: boolean;
  onToggleThread: () => void;
  onResolve: (r: ModerationReport, status: 'resolved' | 'dismissed') => void;
  onViewProfile?: (username: string) => void;
  onRemoveComment: (id: string) => Promise<RemovalOutcome>;
}) {
  return (
    <div className={styles.reportCard}>
      <div className={styles.reportHead}>
        <span className={styles.reportCategory}>{r.categoryLabel}</span>
        <span className={styles.reportKind}>
          {r.targetType === 'blogPost' ? 'post' : r.targetType}
        </span>
        {/* One report is an incident; the fifth about the same person is a
            pattern worth seeing without a search. */}
        {r.reportsAgainstSubject > 1 && (
          <span
            className={styles.reportRepeat}
            title={`@${r.subject} has been reported ${r.reportsAgainstSubject} times in total`}
          >
            {r.reportsAgainstSubject}× reported
          </span>
        )}
        {r.status !== 'open' && (
          <span className={`${styles.reportStatus} ${r.status === 'resolved' ? styles.reportUpheld : styles.reportDismissed}`}>
            {r.status === 'resolved' ? 'Upheld' : 'Dismissed'}
            {r.resolvedBy && ` by @${r.resolvedBy}`}
          </span>
        )}
        <span className={styles.reportWhen} title={new Date(r.createdAt).toLocaleString()}>
          {relativeDate(r.createdAt)}
        </span>
      </div>

      <div className={styles.reportTarget}>
        {r.targetUrl
          ? <a className={styles.reportLink} href={r.targetUrl} target="_blank" rel="noopener noreferrer">{r.targetLabel}</a>
          : r.targetLabel}
      </div>

      {/* The content as it read when reported, so the report can still be judged
          after an edit or a delete. */}
      {r.snapshot && <div className={styles.reportSnapshot}>{r.snapshot}</div>}

      {r.note && (
        <div className={styles.reportNote}>
          <span className={styles.reportNoteLabel}>Reporter said:</span> {r.note}
        </div>
      )}

      {/* Only a comment has a conversation around it. A post report already
          links to the post, where the thread is on the page. */}
      {r.targetType === 'comment' && (
        <button className={styles.threadToggle} onClick={onToggleThread} aria-expanded={threadOpen}>
          {threadOpen ? '▾ Hide thread' : '▸ View thread'}
        </button>
      )}
      {threadOpen && r.targetType === 'comment' && (
        <CommentThread
          commentId={r.targetId}
          url={r.targetUrl}
          highlightId={r.targetId}
          onViewProfile={onViewProfile}
          onRemove={onRemoveComment}
        />
      )}

      <div className={styles.reportFoot}>
        <span className={styles.reportMeta}>
          <Handle username={r.subject} exists={r.subjectExists} onView={onViewProfile} />
          {!r.subjectExists && <span className={styles.mutedText}> (deleted)</span>}
          {' reported by '}
          <Handle username={r.reporter} exists={r.reporterExists} onView={onViewProfile} />
          {!r.reporterExists && <span className={styles.mutedText}> (deleted)</span>}
        </span>
        {r.status === 'open' && (
          <span className={styles.reportBtns}>
            <button
              className={`${styles.adminToggle} ${styles.banBtn}`}
              disabled={busy}
              onClick={() => onResolve(r, 'resolved')}
              title="This report is valid - I've acted on it, or I'm about to"
            >
              {busy ? 'Saving…' : 'Uphold'}
            </button>
            <button
              className={styles.adminToggle}
              disabled={busy}
              onClick={() => onResolve(r, 'dismissed')}
              title="No action needed"
            >
              Dismiss
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

const VISIBILITY_ORDER = ['public', 'friends', 'private'] as const;

function VisibilityChip({ visibility }: { visibility: string }) {
  const cls = visibility === 'public' ? styles.visPublic
    : visibility === 'friends' ? styles.visFriends
    : styles.visPrivate;
  return <span className={`${styles.visChip} ${cls}`}>{visibility}</span>;
}

/* Stacked bar of the public/friends/private split, with a matching legend */
function VisibilityMeter({ counts }: { counts: VisibilityCounts }) {
  const total = VISIBILITY_ORDER.reduce((n, k) => n + counts[k], 0);
  return (
    <div className={styles.meterBlock}>
      <div className={styles.meterTrack}>
        {total === 0
          ? <div className={styles.meterEmpty} />
          : VISIBILITY_ORDER.map(k => counts[k] > 0 && (
              <div
                key={k}
                className={`${styles.meterFill} ${k === 'public' ? styles.visPublic : k === 'friends' ? styles.visFriends : styles.visPrivate}`}
                style={{ width: `${(counts[k] / total) * 100}%` }}
                title={`${k}: ${counts[k]}`}
              />
            ))}
      </div>
      <div className={styles.meterLegend}>
        {VISIBILITY_ORDER.map(k => (
          <span key={k} className={styles.meterLegendItem}>
            <i className={`${styles.meterSwatch} ${k === 'public' ? styles.visPublic : k === 'friends' ? styles.visFriends : styles.visPrivate}`} />
            {k} <strong>{counts[k]}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}

/* Trend over the window: % change when there's a baseline, absolute otherwise.
   The window is the picker's, so the badge names it — a "+12% (90d)" sitting
   over a 7-day chart is a contradiction an operator would act on. */
function TrendBadge({ points, days }: { points: HistoryPoint[]; days: number }) {
  const first = points[0]?.total ?? 0;
  const last = points[points.length - 1]?.total ?? 0;
  const delta = last - first;

  let text: string;
  if (first === 0) text = delta > 0 ? `+${delta} new` : 'no change';
  else {
    const pct = (delta / first) * 100;
    text = `${pct >= 0 ? '+' : ''}${Math.abs(pct) < 10 ? pct.toFixed(1) : Math.round(pct)}% (${shortRange(days)})`;
  }
  const cls = delta > 0 ? styles.trendUp : delta < 0 ? styles.trendDown : styles.trendFlat;
  return <span className={`${styles.trendBadge} ${cls}`}>{text}</span>;
}

/* ── Chart hover ─────────────────────────────────────────────────────────────
   Both charts had a `<title>` on the last point and on each bar, which is the
   cheapest tooltip there is and not really one: it only appears over the mark
   itself (a 4px dot, or a bar 2px wide on a 90-day window), it waits out the
   browser's delay, and it can't be styled. So the answer to "how many users
   joined on that day" was a hit-testing exercise. This is a readout that
   follows the pointer anywhere over the plot and always names a day.

   The charts stretch with `preserveAspectRatio="none"`, so the x axis maps
   linearly from rendered pixels to viewBox units, and one fraction serves for
   both the SVG guide line and the HTML tooltip's `left`. That's the whole
   reason this can be a fraction rather than two coordinate systems. */

interface ChartHover { index: number; frac: number }

/**
 * @param count  number of data points
 * @param mode   'nearest' snaps to the closest point (a line's vertices);
 *               'band' picks the slot the pointer is inside (a bar's column).
 */
function useChartHover(count: number, mode: 'nearest' | 'band') {
  const [hover, setHover] = useState<ChartHover | null>(null);

  // Pointer events rather than mouse events: the same handler then covers a
  // finger on the touchscreen, where there is no hover at all and a tap is the
  // only way to ask.
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (count === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0) return;
    const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const index = mode === 'nearest'
      ? Math.round(frac * (count - 1))
      : Math.min(count - 1, Math.floor(frac * count));
    setHover({ index, frac });
  }

  return {
    hover,
    handlers: {
      onPointerMove,
      onPointerLeave: () => setHover(null),
      // A finger that has left the glass isn't pointing at anything any more,
      // and without this the readout stays stuck on a touchscreen.
      onPointerCancel: () => setHover(null),
    },
  };
}

function chartDate(iso: string): string {
  return new Date(iso + 'T00:00:00').toLocaleDateString('en', {
    month: 'short', day: 'numeric', year: 'numeric',
  });
}

/** The floating readout. `frac` positions it; the ends flip it so it stays in. */
function ChartTooltip({ frac, label, value }: { frac: number; label: string; value: string }) {
  // Nudged rather than measured: at the edges the tooltip is anchored by its
  // near side instead of its centre, which keeps it inside the card without
  // needing to know how wide it came out.
  const align = frac < 0.15 ? 'translateX(0)'
    : frac > 0.85 ? 'translateX(-100%)'
    : 'translateX(-50%)';
  return (
    <div className={styles.chartTip} style={{ left: `${frac * 100}%`, transform: align }}>
      <span className={styles.chartTipValue}>{value}</span>
      <span className={styles.chartTipLabel}>{label}</span>
    </div>
  );
}

/* Hand-rolled line chart with area fill - one point per day */
function LineChart({ points, gradientId, noun }: {
  points: HistoryPoint[];
  gradientId: string;
  /** What one unit is, for the readout: "users", "sites", "comments". */
  noun: string;
}) {
  const W = 600, H = 140, PAD_B = 18, PAD_T = 10;
  const totals = points.map(p => p.total);
  const min = Math.min(...totals);
  const max = Math.max(...totals);
  const span = Math.max(1, max - min);
  const plotH = H - PAD_B - PAD_T;

  const x = (i: number) => (i / Math.max(1, points.length - 1)) * W;
  const y = (t: number) => PAD_T + plotH - ((t - min) / span) * plotH;

  const line = points.map((p, i) => `${x(i).toFixed(1)},${y(p.total).toFixed(1)}`).join(' ');
  const area = `0,${H - PAD_B} ${line} ${W},${H - PAD_B}`;
  const lastPt = points[points.length - 1];

  const { hover, handlers } = useChartHover(points.length, 'nearest');
  const hovered = hover ? points[hover.index] : null;

  return (
    <div className={styles.chartWrap} {...handlers}>
      <svg viewBox={`0 0 ${W} ${H}`} className={styles.chart} preserveAspectRatio="none"
        aria-label={`Cumulative total over the ${rangePhrase(points.length)}`}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" className={styles.areaTop} />
            <stop offset="100%" className={styles.areaBottom} />
          </linearGradient>
        </defs>
        <polygon points={area} fill={`url(#${gradientId})`} />
        <polyline points={line} className={styles.line} fill="none" vectorEffect="non-scaling-stroke" />

        {/* The guide is drawn at the snapped point, not under the cursor: it has
            to agree with the number in the readout, or it reads as lag. */}
        {hovered && (
          <>
            <line
              x1={x(hover!.index)} y1={PAD_T} x2={x(hover!.index)} y2={H - PAD_B}
              className={styles.chartGuide} vectorEffect="non-scaling-stroke"
            />
            <circle cx={x(hover!.index)} cy={y(hovered.total)} r={4} className={styles.chartMarker} />
          </>
        )}

        {/* The end-of-series dot is redundant while a point is being inspected,
            and two dots on one line invite the question of which is which. */}
        {lastPt && !hovered && (
          <circle cx={W} cy={y(lastPt.total)} r={3.5} className={styles.lineDot} />
        )}

        {points.map((p, i) => (
          i % 30 === 0 && (
            <text key={p.date} x={Math.max(x(i), 24)} y={H - 4} className={styles.axisLabel} textAnchor="middle">
              {new Date(p.date + 'T00:00:00').toLocaleDateString('en', { month: 'short', day: 'numeric' })}
            </text>
          )
        ))}
      </svg>

      {hovered && (
        <ChartTooltip
          frac={hover!.frac}
          label={chartDate(hovered.date)}
          value={`${hovered.total.toLocaleString()} ${noun}`}
        />
      )}
    </div>
  );
}

/* Hand-rolled bar chart - one bar per day, no chart library needed */
function SignupChart({ signups }: { signups: AdminStats['signups'] }) {
  const W = 600, H = 140, PAD_B = 18;
  const max = Math.max(1, ...signups.map(s => s.count));
  const barW = W / signups.length;

  const { hover, handlers } = useChartHover(signups.length, 'band');
  const hovered = hover ? signups[hover.index] : null;

  return (
    <div className={styles.chartWrap} {...handlers}>
      <svg viewBox={`0 0 ${W} ${H}`} className={styles.chart} preserveAspectRatio="none"
        aria-label={`Signups per day, ${rangePhrase(signups.length)}`}>
        {/* Behind the bars: the highlight is a full-height band so a day with
            no signups still has something to point at. A zero bar is 1.5px
            tall, which is nothing to aim a cursor at and, on the day you most
            want to check, exactly what you'd be aiming at. */}
        {hover && (
          <rect
            x={hover.index * barW} y={0} width={barW} height={H - PAD_B}
            className={styles.chartBand}
          />
        )}
        {signups.map((s, i) => {
          const h = (s.count / max) * (H - PAD_B - 8);
          const x = i * barW;
          return (
            <g key={s.date}>
              <rect
                x={x + barW * 0.18}
                y={H - PAD_B - h}
                width={barW * 0.64}
                height={Math.max(h, s.count > 0 ? 3 : 1.5)}
                rx={2}
                className={`${s.count > 0 ? styles.bar : styles.barEmpty} ${hover?.index === i ? styles.barHover : ''}`}
              />
              {i % 7 === 0 && (
                <text x={x + barW / 2} y={H - 4} className={styles.axisLabel} textAnchor="middle">
                  {new Date(s.date + 'T00:00:00').toLocaleDateString('en', { month: 'short', day: 'numeric' })}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {hovered && (
        <ChartTooltip
          frac={hover!.frac}
          label={chartDate(hovered.date)}
          value={`${hovered.count} new ${hovered.count === 1 ? 'user' : 'users'}`}
        />
      )}
    </div>
  );
}

/**
 * "Updated just now / 3m ago" for the panel's status line. Ticks on its own
 * so the label keeps ageing without re-rendering the page behind it, and says
 * *when the numbers were fetched* — the panel is the thing left open all
 * morning, and a view that never says how fresh it is gets reloaded by hand.
 */
function DataUpdated({ at }: { at: Date }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick(n => n + 1), 15_000);
    return () => clearInterval(t);
  }, []);
  const secs = Math.max(0, Math.round((Date.now() - at.getTime()) / 1000));
  const label = secs < 10 ? 'just now' : secs < 60 ? `${secs}s ago` : `${Math.floor(secs / 60)}m ago`;
  return (
    <span className={styles.updatedText} title={at.toLocaleString()}>
      Updated {label}
    </span>
  );
}

/**
 * The record of one account, fetched when its row is opened: what was done to
 * it, and anything it did. This is the evidence a ban or a promotion is
 * decided on — a previous ban, a demotion, a pattern of moderation — and it
 * used to mean opening the audit log and typing a name into it.
 */
function UserAuditHistory({ userId }: { userId: string }) {
  const [state, setState] = useState<{ loading: boolean; failed: boolean; entries: AuditEntry[] }>(
    { loading: true, failed: false, entries: [] },
  );

  useEffect(() => {
    let cancelled = false;
    setState({ loading: true, failed: false, entries: [] });
    apiGet<{ entries: AuditEntry[] }>(`/api/v1/admin/audit?subjectId=${encodeURIComponent(userId)}`)
      .then(d => { if (!cancelled) setState({ loading: false, failed: false, entries: d.entries }); })
      .catch(() => { if (!cancelled) setState({ loading: false, failed: true, entries: [] }); });
    return () => { cancelled = true; };
  }, [userId]);

  return (
    <div className={styles.historyBlock}>
      <div className={styles.historyTitle}>Admin actions recorded against or by this account</div>
      {state.loading && <div className={styles.mutedText}>Loading…</div>}
      {state.failed && <div className={styles.mutedText}>Couldn't load the history.</div>}
      {!state.loading && !state.failed && state.entries.length === 0 && (
        <div className={styles.mutedText}>None recorded.</div>
      )}
      {!state.loading && !state.failed && state.entries.length > 0 && (
        <ul className={styles.historyList}>
          {state.entries.slice(0, 10).map(e => (
            <li key={e.id}>
              <span className={e.destructive ? styles.auditDestructive : styles.auditAction}>{e.label}</span>
              {' · '}<span>{e.targetLabel}</span>
              {' · '}<span className={styles.mutedText}>{relativeDate(e.createdAt)}</span>
            </li>
          ))}
          {state.entries.length > 10 && (
            <li className={styles.mutedText}>and {state.entries.length - 10} more in the audit log</li>
          )}
        </ul>
      )}
    </div>
  );
}

export default function AdminPage({
  currentUsername, tab: routeTab, reportId, navigate, onViewProfile,
}: Props) {
  // Only tightens the nav now. The console used to become a drill-down below
  // this width - the tab list, then one tab with a back button - because a
  // 180px rail could not share a screen with a table of users. Two rows of
  // pills can, so the same nav serves both widths and the extra screen, the
  // back button and the "which of the two things does a bare /admin mean"
  // question all go away with it.
  const compact = useMediaQuery('(max-width: 720px)');

  // A bare /admin resolves to the first view at every width, because there is
  // now only one answer. It used to mean the tab list on a phone and Overview
  // on a wide screen, which is why the address was allowed to stay bare.
  useEffect(() => {
    if (!routeTab) navigate(adminPathFor(ADMIN_TABS[0]), true);
  }, [routeTab, navigate]);

  const tab: Tab = routeTab ?? ADMIN_TABS[0];

  // The other half of saying where you are, and the half that survives the
  // window being one of nine. Reset on unmount the way every other titled page
  // here does, so leaving the console does not leave its name in the tab strip.
  useEffect(() => {
    document.title = `${TAB_LABELS[tab]} · Admin · Newt`;
    return () => { document.title = 'Newt'; };
  }, [tab]);

  // Derived, never addressed. See the note on ADMIN_SECTIONS: putting the
  // section in the URL would have broken every existing /admin/<tab> link and
  // the report deep link the notification bell depends on.
  const section = sectionForTab(tab);
  const subTabs = tabsInSection(section);
  const focusReportId = reportId ?? null;
  const [stats, setStats] = useState<AdminStats | null>(null);
  // The Overview's range picker — the same control, the same URL param and the
  // same validated ranges as Analytics, because "last 90 days" should mean one
  // window on both tabs. Initialized from the address bar like Analytics is,
  // so an overview link carries its range.
  const [overviewDays, setOverviewDays] = useState(() => rangeFromUrl(30));
  // Read by refreshStats, which the live pulse and Retry also call and which
  // therefore must not become a different function every time the range moves.
  const overviewDaysRef = useRef(overviewDays);
  overviewDaysRef.current = overviewDays;
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [comments, setComments] = useState<AdminComment[]>([]);
  const [posts, setPosts] = useState<AdminBlogPost[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [auditCursor, setAuditCursor] = useState<string | null>(null);
  const [auditLoadingMore, setAuditLoadingMore] = useState(false);
  const [errors, setErrors] = useState<ErrorEntry[]>([]);
  const [errorCounts, setErrorCounts] = useState({ server: 0, feed: 0 });
  const [errorCursor, setErrorCursor] = useState<string | null>(null);
  const [errorsLoadingMore, setErrorsLoadingMore] = useState(false);
  const [errorSource, setErrorSource] = useState<'all' | 'server' | 'feed'>('all');
  const [retentionDays, setRetentionDays] = useState(30);
  const [feedHealth, setFeedHealth] = useState<FeedHealth[]>([]);
  const [feedTotals, setFeedTotals] = useState({ total: 0, healthy: 0 });
  // The Feeds tab: the searchable list of everything being polled, and the log
  // of refresh attempts underneath it.
  const [feedList, setFeedList] = useState<AdminFeed[]>([]);
  const [feedListTotal, setFeedListTotal] = useState(0);
  const [feedListNext, setFeedListNext] = useState<number | null>(null);
  const [feedListLoadingMore, setFeedListLoadingMore] = useState(false);
  const [feedFilter, setFeedFilter] = useState<FeedStatus>('all');
  // Sorted on the server for the same reason it is searched there: the list
  // pages, so ordering the loaded rows would order a page rather than the list.
  const [feedSort, setFeedSort] = useState<FeedSort>('checked');
  const [feedDir, setFeedDir] = useState<'asc' | 'desc'>('desc');
  // Searched on the server, so it can reach past the loaded page - the list is
  // every feed on the instance, and filtering only what's rendered would answer
  // "not found" for feeds that are plainly there.
  const [feedSearch, setFeedSearch] = useState('');
  const [dormantAfterDays, setDormantAfterDays] = useState(14);
  const [disableAfterFailures, setDisableAfterFailures] = useState(20);
  // The blocklist, and the feeds left switched off by rules that have since been
  // removed - those need a decision, so the panel has to be able to mention them.
  const [blockedDomains, setBlockedDomains] = useState<BlockedDomain[]>([]);
  const [orphanedBlocks, setOrphanedBlocks] = useState(0);
  const [blockPattern, setBlockPattern] = useState('');
  const [blockNote, setBlockNote] = useState('');
  const [blockBusy, setBlockBusy] = useState(false);
  const [blockError, setBlockError] = useState('');
  // Set while a per-feed action is in flight, so the row's buttons can be
  // disabled without freezing the whole table.
  const [feedBusy, setFeedBusy] = useState<string | null>(null);
  // Bumped by any action that changes what the feed list should contain. The
  // list is server-filtered and server-sorted, so a row cannot be patched in
  // place - disabling a feed may move it out of the active filter entirely.
  const [feedReloadKey, setFeedReloadKey] = useState(0);
  const [feedLog, setFeedLog] = useState<FeedLogEntry[]>([]);
  const [feedLogCursor, setFeedLogCursor] = useState<string | null>(null);
  const [feedLogLoadingMore, setFeedLogLoadingMore] = useState(false);
  const [feedLogOutcome, setFeedLogOutcome] = useState<'all' | 'success' | 'unchanged' | 'failed'>('all');
  // Set by "History" on a feed row: the same log, narrowed to one feed. Kept as
  // the whole feed rather than an id so the heading can name it without a lookup.
  const [feedLogFor, setFeedLogFor] = useState<AdminFeed | null>(null);
  const [feedLogSummary, setFeedLogSummary] = useState({ success: 0, unchanged: 0, failed: 0 });
  const [feedLogRetentionDays, setFeedLogRetentionDays] = useState(7);
  // Which stack trace is unrolled. One at a time - a trace is tall enough that
  // two open at once turns the table into scrolling.
  const [openTrace, setOpenTrace] = useState<string | null>(null);
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [reportCursor, setReportCursor] = useState<string | null>(null);
  const [reportsLoadingMore, setReportsLoadingMore] = useState(false);
  // The queue defaults to what's waiting; 'all' reads back through everything
  // already handled.
  const [reportFilter, setReportFilter] = useState<ReportStatus | 'all'>('open');
  const [openReports, setOpenReports] = useState(0);
  // The single report the bell sent us to, fetched by id. Null while it loads;
  // 'missing' once we know there's nothing there (deleted, or a stale alert).
  const [focused, setFocused] = useState<ModerationReport | 'missing' | null>(null);
  // Which comment's thread is expanded, keyed by the row or card that opened it
  // so two places can't fight over one piece of state.
  const [threadFor, setThreadFor] = useState<string | null>(null);
  // Failures stack rather than replace: two tabs failing to load is two facts,
  // and a banner that silently swaps one for the other hides the first. Each is
  // dismissible, and Retry re-runs everything the current view reads.
  const [failures, setFailures] = useState<{ id: number; text: string }[]>([]);
  const failureId = useRef(0);
  const pushError = useCallback((text: string) => {
    setFailures(prev => (prev.some(f => f.text === text)
      ? prev
      : [...prev.slice(-4), { id: ++failureId.current, text }]));
  }, []);
  const dismissError = useCallback((id: number) => {
    setFailures(prev => prev.filter(f => f.id !== id));
  }, []);
  // When the numbers were last fetched, for the "Updated …" line: the panel is
  // the thing left open all morning, and a view that never says how fresh it
  // is asks to be reloaded by hand.
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  // A list the reader has paged deeper than its first page is theirs: the live
  // refresh skips it, because replacing page one under three pages of reading
  // would yank their place. Each is set by its tab's load-more, cleared by any
  // refresh that starts again from page one — so the flag always describes the
  // array beside it, across tab switches included.
  const [reportsExpanded, setReportsExpanded] = useState(false);
  const [commentsExpanded, setCommentsExpanded] = useState(false);
  const [postsExpanded, setPostsExpanded] = useState(false);
  const [errorsExpanded, setErrorsExpanded] = useState(false);
  const [auditExpanded, setAuditExpanded] = useState(false);
  const [feedListExpanded, setFeedListExpanded] = useState(false);
  const [feedLogExpanded, setFeedLogExpanded] = useState(false);
  const [commentsCursor, setCommentsCursor] = useState<string | null>(null);
  const [commentsLoadingMore, setCommentsLoadingMore] = useState(false);
  const [postsCursor, setPostsCursor] = useState<string | null>(null);
  const [postsLoadingMore, setPostsLoadingMore] = useState(false);
  // Destructive actions confirmed in the panel rather than in a browser
  // dialog: a confirm() can't name the consequence the way the row can, and
  // half the console already confirmed this way.
  const [confirmFeedDelete, setConfirmFeedDelete] = useState<string | null>(null);
  const [confirmUnblock, setConfirmUnblock] = useState<string | null>(null);
  // The affirmative counterpart. Feed and blocklist actions have consequences
  // that aren't visible in the table they leave behind - "switched off 12 feeds"
  // is the whole outcome of adding a block rule, and silence would hide it.
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  // The reply composer: which row has it open, what is typed, and the nonce
  // that makes an open thread refetch after an action changes what it says —
  // a posted reply, a hide, a restore. Deletion still mirrors in place.
  const [replyForId, setReplyForId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [threadNonce, setThreadNonce] = useState(0);
  const [query, setQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [userFilter, setUserFilter] = useState<UserFilter>('all');
  const [userSort, setUserSort] = useState<UserSort>('joined');
  const [userDir, setUserDir] = useState<'asc' | 'desc'>('desc');
  const [commentFilter, setCommentFilter] = useState<CommentFilter>('all');
  const [commentSort, setCommentSort] = useState<CommentSort>('posted');
  const [commentDir, setCommentDir] = useState<'asc' | 'desc'>('desc');
  const [auditFilter, setAuditFilter] = useState<AuditFilter>('all');
  const [postFilter, setPostFilter] = useState<PostFilter>('all');
  const [postSort, setPostSort] = useState<PostSort>('updated');
  const [postDir, setPostDir] = useState<'asc' | 'desc'>('desc');
  /**
   * Which row is unrolled, per table. One at a time within a table: the panel
   * is several lines tall, and the whole point of moving the long text, the
   * counts nobody scans and the verbs down into it was to stop these tables
   * being something you scroll.
   *
   * One piece of state each rather than one shared. The ids come from different
   * tables and mean different things, and a single key would leave a row
   * "already open" on a tab it was never opened on the moment two of them
   * collided. Switching tabs clears all of them - see switchTab.
   */
  const [openUserId, setOpenUserId] = useState<string | null>(null);
  const [openCommentId, setOpenCommentId] = useState<string | null>(null);
  const [openPostId, setOpenPostId] = useState<string | null>(null);
  const [openFeedId, setOpenFeedId] = useState<string | null>(null);
  const [openAuditId, setOpenAuditId] = useState<string | null>(null);

  async function copyToClipboard(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(k => (k === key ? null : k)), 1500);
    } catch { /* clipboard unavailable (e.g. insecure context) - ignore */ }
  }

  // Each list is searched, then narrowed by its chips, then ordered. The search
  // runs first so the chip counts can describe what searching found - see
  // countBy - and so a filter can never hide a row the search matched without
  // the chip saying how many it is hiding.

  // Email is off the users table now but still searched: it is the thing you
  // paste in from a support mail, and it was never something anyone scanned a
  // column of.
  const searchedUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter(u =>
      u.username.toLowerCase().includes(q) || (u.email ?? '').toLowerCase().includes(q));
  }, [users, query]);

  const filteredUsers = useMemo(() => sortedBy(
    searchedUsers.filter(u => matchesUserFilter(u, userFilter)),
    userSort, userDir, userSortValue, u => u.username,
  ), [searchedUsers, userFilter, userSort, userDir]);

  const userFilterCounts = useMemo(
    () => countBy(searchedUsers, USER_FILTER_LABELS, matchesUserFilter),
    [searchedUsers],
  );

  // Clicking a column sorts by it; clicking the one already sorted flips the
  // direction. Each starts in the direction that answers the question it is
  // there for - most sites, newest join, most recently seen - except a name
  // or a title, where anything but A-Z as a first click would be perverse.
  function sortUsersBy(key: UserSort) {
    if (userSort === key) { setUserDir(d => (d === 'desc' ? 'asc' : 'desc')); return; }
    setUserSort(key);
    setUserDir(key === 'username' ? 'asc' : 'desc');
  }

  const searchedComments = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return comments;
    return comments.filter(c =>
      c.author.toLowerCase().includes(q)
      || c.articleTitle.toLowerCase().includes(q)
      || (c.title ?? '').toLowerCase().includes(q)
      || c.snippet.toLowerCase().includes(q)
    );
  }, [comments, query]);

  const filteredComments = useMemo(() => sortedBy(
    searchedComments.filter(c => matchesCommentFilter(c, commentFilter)),
    commentSort, commentDir, commentSortValue, c => c.author,
  ), [searchedComments, commentFilter, commentSort, commentDir]);

  const commentFilterCounts = useMemo(
    () => countBy(searchedComments, COMMENT_FILTER_LABELS, matchesCommentFilter),
    [searchedComments],
  );

  function sortCommentsBy(key: CommentSort) {
    if (commentSort === key) { setCommentDir(d => (d === 'desc' ? 'asc' : 'desc')); return; }
    setCommentSort(key);
    setCommentDir(key === 'author' ? 'asc' : 'desc');
  }

  const searchedAudit = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return audit;
    return audit.filter(e =>
      e.actor.toLowerCase().includes(q)
      || e.label.toLowerCase().includes(q)
      || e.action.toLowerCase().includes(q)
      || e.targetLabel.toLowerCase().includes(q)
    );
  }, [audit, query]);

  // Not sorted: the log is append-only and pages from the server newest-first,
  // so its order is the record. Offering to reorder it would be offering to
  // reorder a page of it, which is worse than not offering.
  const filteredAudit = useMemo(
    () => searchedAudit.filter(e => matchesAuditFilter(e, auditFilter)),
    [searchedAudit, auditFilter],
  );

  const auditFilterCounts = useMemo(
    () => countBy(searchedAudit, AUDIT_FILTER_LABELS, matchesAuditFilter),
    [searchedAudit],
  );

  const filteredReports = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return reports;
    return reports.filter(r =>
      r.subject.toLowerCase().includes(q)
      || r.reporter.toLowerCase().includes(q)
      || r.targetLabel.toLowerCase().includes(q)
      || r.categoryLabel.toLowerCase().includes(q)
      || r.note.toLowerCase().includes(q)
      || r.snapshot.toLowerCase().includes(q)
    );
  }, [reports, query]);

  const searchedPosts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return posts;
    return posts.filter(p =>
      p.author.toLowerCase().includes(q)
      || p.title.toLowerCase().includes(q)
      || p.excerpt.toLowerCase().includes(q)
    );
  }, [posts, query]);

  const filteredPosts = useMemo(() => sortedBy(
    searchedPosts.filter(p => matchesPostFilter(p, postFilter)),
    postSort, postDir, postSortValue, p => p.title,
  ), [searchedPosts, postFilter, postSort, postDir]);

  const postFilterCounts = useMemo(
    () => countBy(searchedPosts, POST_FILTER_LABELS, matchesPostFilter),
    [searchedPosts],
  );

  function sortPostsBy(key: PostSort) {
    if (postSort === key) { setPostDir(d => (d === 'desc' ? 'asc' : 'desc')); return; }
    setPostSort(key);
    setPostDir(key === 'author' || key === 'title' ? 'asc' : 'desc');
  }

  // ── Fetching ─────────────────────────────────────────────────────────────
  // Every list and panel is fetched by a named callback, for one reason: the
  // same fetch is needed from three directions — when the tab opens, when its
  // filters change, and when the live pulse fires — and a callback is the only
  // shape all three can share. Where a URL can change between calls (filter,
  // search, sort), a sequence number makes the latest request win, so a slow
  // response for an old filter can never land on top of a new one.

  const statsSeq = useRef(0);
  const refreshStats = useCallback(() => {
    const seq = ++statsSeq.current;
    apiGet<AdminStats>(`/api/v1/admin/stats?days=${overviewDaysRef.current}`)
      .then(s => {
        if (seq !== statsSeq.current) return;
        setStats(s);
        setOpenReports(s.totals.openReports);
        setLastUpdated(new Date());
      })
      .catch(() => pushError('Could not load admin data'));
  }, [pushError]);

  // The range is a filter like any other: moving it re-reads the census, and
  // the address bar keeps it so a view can be linked. Runs on mount too, which
  // is why the mount effect below no longer fetches stats itself.
  useEffect(() => {
    rangeToUrl(overviewDays);
    refreshStats();
  }, [overviewDays, refreshStats]);

  const refreshUsers = useCallback(() => {
    apiGet<AdminUser[]>('/api/v1/admin/users')
      .then(setUsers)
      .catch(() => pushError('Could not load the user list'));
  }, [pushError]);

  // Feed health is standing state rather than a log, so it doesn't care about
  // any filter. Fetched on mount rather than when the tab opens, because the
  // count badges the nav — a badge that only appears after you've visited the
  // tab is no use as the reason to visit it.
  const refreshFeedHealth = useCallback(() => {
    apiGet<{ feeds: FeedHealth[]; total: number; healthy: number }>('/api/v1/admin/feeds/health')
      .then(d => {
        setFeedHealth(d.feeds);
        setFeedTotals({ total: d.total, healthy: d.healthy });
      })
      .catch(() => pushError('Could not load feed health'));
  }, [pushError]);

  // The hand-crank behind each failing row (§4.6): try that one feed right now
  // instead of waiting out the scheduler's cycle, then re-read the standing
  // health so the row, the totals and the bell's badge all agree afterwards -
  // a retry that fixed the feed should REMOVE it from this list, and only the
  // server knows whether it did. One crank at a time is plenty for an admin
  // working a list; the button says which one is turning.
  const [retryingFeedId, setRetryingFeedId] = useState<string | null>(null);
  const retryFeed = useCallback(async (id: string) => {
    setRetryingFeedId(id);
    try {
      await apiPost(`/api/v1/admin/feeds/${encodeURIComponent(id)}/retry`, {});
      refreshFeedHealth();
    } catch {
      pushError('That retry could not be sent');
    } finally {
      setRetryingFeedId(null);
    }
  }, [pushError, refreshFeedHealth]);

  useEffect(() => {
    refreshUsers();
    refreshFeedHealth();
    // Mount only; the pulse below owns currency from here on. Stats are fetched
    // by the range effect above, which runs on mount as well.
  }, [refreshUsers, refreshFeedHealth]);

  // Detail tables are fetched the first time their tab is opened - they're the
  // two heaviest payloads and most sessions only ever look at the overview -
  // then kept current by the pulse like everything else.
  const [loadedComments, setLoadedComments] = useState(false);
  const [loadedPosts, setLoadedPosts] = useState(false);
  const [loadedAudit, setLoadedAudit] = useState(false);

  const refreshComments = useCallback(() => {
    setCommentsExpanded(false);
    apiGet<{ comments: AdminComment[]; nextCursor: string | null }>('/api/v1/admin/comments')
      .then(d => { setComments(d.comments); setCommentsCursor(d.nextCursor); })
      .catch(() => pushError('Could not load comments'));
  }, [pushError]);

  const refreshPosts = useCallback(() => {
    setPostsExpanded(false);
    apiGet<{ posts: AdminBlogPost[]; nextCursor: string | null }>('/api/v1/admin/blog-posts')
      .then(d => { setPosts(d.posts); setPostsCursor(d.nextCursor); })
      .catch(() => pushError('Could not load posts'));
  }, [pushError]);

  const refreshAudit = useCallback(() => {
    setAuditExpanded(false);
    apiGet<{ entries: AuditEntry[]; nextCursor: string | null }>('/api/v1/admin/audit')
      .then(d => { setAudit(d.entries); setAuditCursor(d.nextCursor); })
      .catch(() => pushError('Could not load the audit log'));
  }, [pushError]);

  // The queue refetches whenever the status filter changes, so unlike the other
  // tabs it isn't guarded by a one-shot "loaded" flag.
  const reportsUrl = useMemo(
    () => `/api/v1/admin/reports${reportFilter === 'open' ? '' : `?status=${reportFilter}`}`,
    [reportFilter],
  );

  const reportsSeq = useRef(0);
  const refreshReports = useCallback(() => {
    const seq = ++reportsSeq.current;
    setReportsExpanded(false);
    apiGet<{ reports: ModerationReport[]; nextCursor: string | null }>(reportsUrl)
      .then(d => {
        if (seq !== reportsSeq.current) return;
        setReports(d.reports);
        setReportCursor(d.nextCursor);
      })
      .catch(() => { if (seq === reportsSeq.current) pushError('Could not load reports'); });
  }, [reportsUrl, pushError]);

  useEffect(() => {
    if (tab !== 'reports' || focusReportId) return;
    // The focused view shows one report fetched by id; loading the queue behind
    // it would be a wasted request the moderator never sees.
    refreshReports();
  }, [tab, focusReportId, refreshReports]);

  useEffect(() => {
    if (!focusReportId) { setFocused(null); return; }
    // No need to move the tab: /admin/reports/<id> resolves to the Reports tab
    // (see parseAdminTab), so arriving here at all means we are already on it.
    let cancelled = false;
    setFocused(null);
    apiGet<{ report: ModerationReport }>(`/api/v1/admin/reports/${encodeURIComponent(focusReportId)}`)
      .then(d => { if (!cancelled) setFocused(d.report); })
      // A report can legitimately be gone by the time the alert is clicked, so
      // this is an empty state rather than an error banner.
      .catch(() => { if (!cancelled) setFocused('missing'); });
    return () => { cancelled = true; };
  }, [focusReportId]);

  useEffect(() => {
    if (tab === 'comments' && !loadedComments) {
      setLoadedComments(true);
      refreshComments();
    }
    if (tab === 'blog' && !loadedPosts) {
      setLoadedPosts(true);
      refreshPosts();
    }
    if (tab === 'audit' && !loadedAudit) {
      setLoadedAudit(true);
      refreshAudit();
    }
    // One-shot by design; the pulse keeps the tab current after this.
  }, [tab, loadedComments, loadedPosts, loadedAudit, refreshComments, refreshPosts, refreshAudit]);

  // Unlike the tabs above, this one has no one-shot "loaded" guard: the source
  // filter goes to the server (the counts have to describe the whole log, not
  // the page), so switching it refetches - the same shape the report queue uses.
  const errorsSeq = useRef(0);
  const refreshErrors = useCallback(() => {
    const seq = ++errorsSeq.current;
    setErrorsExpanded(false);
    const q = errorSource === 'all' ? '' : `?source=${errorSource}`;
    apiGet<{
      entries: ErrorEntry[];
      counts: { server: number; feed: number };
      retentionDays: number;
      nextCursor: string | null;
    }>(`/api/v1/admin/errors${q}`)
      .then(d => {
        if (seq !== errorsSeq.current) return;
        setErrors(d.entries);
        setErrorCounts(d.counts);
        setRetentionDays(d.retentionDays);
        setErrorCursor(d.nextCursor);
      })
      .catch(() => { if (seq === errorsSeq.current) pushError('Could not load the error log'); });
  }, [errorSource, pushError]);

  useEffect(() => {
    if (tab !== 'errors') return;
    refreshErrors();
  }, [tab, refreshErrors]);

  // Every query the feed list makes carries the same search, filter and sort -
  // built in one place so "load more" cannot drift from the query that produced
  // the rows it is appending to, which would interleave two different orderings.
  const feedQuery = useCallback((extra?: Record<string, string>) => {
    const params = new URLSearchParams(extra);
    if (feedSearch.trim()) params.set('q', feedSearch.trim());
    if (feedFilter !== 'all') params.set('status', feedFilter);
    params.set('sort', feedSort);
    params.set('dir', feedDir);
    return params.toString();
  }, [feedSearch, feedFilter, feedSort, feedDir]);

  const feedsSeq = useRef(0);
  // The feed list searches, filters and sorts on the server, so every change
  // refetches rather than narrowing what's already loaded - a search that only
  // looked at the first page would report "no match" for feeds that are plainly
  // there. The effect below debounces the search box; the pulse calls this
  // directly, where there is no keystroke to wait for.
  //
  // `feedReloadKey` is bumped by the row actions: disabling a feed can move it
  // out of the current filter, so the list has to come back from the server
  // rather than be patched in place.
  const refreshFeeds = useCallback(() => {
    const seq = ++feedsSeq.current;
    setFeedListExpanded(false);
    apiGet<{
      feeds: AdminFeed[];
      total: number;
      nextOffset: number | null;
      dormantAfterDays: number;
      disableAfterFailures: number;
    }>(`/api/v1/admin/feeds?${feedQuery()}`)
      .then(d => {
        if (seq !== feedsSeq.current) return;
        setFeedList(d.feeds);
        setFeedListTotal(d.total);
        setFeedListNext(d.nextOffset);
        setDormantAfterDays(d.dormantAfterDays);
        setDisableAfterFailures(d.disableAfterFailures);
      })
      .catch(() => { if (seq === feedsSeq.current) pushError('Could not load feeds'); });
  }, [feedQuery, pushError]);

  useEffect(() => {
    if (tab !== 'feeds') return;
    const timer = setTimeout(() => { refreshFeeds(); }, feedSearch ? 300 : 0);
    return () => clearTimeout(timer);
  }, [tab, feedSearch, refreshFeeds, feedReloadKey]);

  // The blocklist. Reloaded alongside the feed list because the two are coupled:
  // adding a rule switches feeds off, and the rule's feed count is read from the
  // same table the list is showing.
  const refreshBlocked = useCallback(() => {
    apiGet<{ rules: BlockedDomain[]; orphanedBlocks: number }>('/api/v1/admin/blocked-domains')
      .then(d => {
        setBlockedDomains(d.rules);
        setOrphanedBlocks(d.orphanedBlocks);
      })
      .catch(() => pushError('Could not load the blocked domain list'));
  }, [pushError]);

  useEffect(() => {
    if (tab !== 'feeds') return;
    refreshBlocked();
  }, [tab, feedReloadKey, refreshBlocked]);

  const feedLogSeq = useRef(0);
  // The refresh log. Same shape as the error log: the outcome filter goes to the
  // server because the tallies have to describe the whole log rather than the
  // page, and narrowing to one feed is another server-side filter for the same
  // reason - its last check may be a hundred rows down.
  const refreshFeedLog = useCallback(() => {
    const seq = ++feedLogSeq.current;
    setFeedLogExpanded(false);
    const params = new URLSearchParams();
    if (feedLogOutcome !== 'all') params.set('outcome', feedLogOutcome);
    if (feedLogFor) params.set('feedId', feedLogFor.id);
    const qs = params.toString();
    apiGet<{
      entries: FeedLogEntry[];
      summary: { success: number; unchanged: number; failed: number };
      retentionDays: number;
      nextCursor: string | null;
    }>(`/api/v1/admin/feeds/log${qs ? `?${qs}` : ''}`)
      .then(d => {
        if (seq !== feedLogSeq.current) return;
        setFeedLog(d.entries);
        setFeedLogSummary(d.summary);
        setFeedLogRetentionDays(d.retentionDays);
        setFeedLogCursor(d.nextCursor);
      })
      .catch(() => { if (seq === feedLogSeq.current) pushError('Could not load the feed log'); });
  }, [feedLogOutcome, feedLogFor, pushError]);

  useEffect(() => {
    if (tab !== 'feeds') return;
    refreshFeedLog();
  }, [tab, refreshFeedLog]);

  // ── The pulse ─────────────────────────────────────────────────────────────
  // Two loops, both values-only: nothing reloads the document, nothing moves
  // scroll, and expanded rows and typed search survive — React reconciles new
  // numbers into the DOM already on screen. The first loop keeps what every
  // view reads: the stats census and feed health behind the badges and the
  // attention strip. The second keeps the tab being read current, skipping
  // lists the reader has paged deeper than their first page (a poll must not
  // yank them back to page one) and the panels that own their own state — AI,
  // front page and analytics each refresh themselves.

  useLiveRefresh(() => {
    refreshStats();
    refreshFeedHealth();
  });

  const refreshVisibleTab = useCallback(() => {
    switch (tab) {
      case 'users': refreshUsers(); break;
      case 'reports': if (!reportsExpanded && !focusReportId) refreshReports(); break;
      case 'comments': if (!commentsExpanded) refreshComments(); break;
      case 'blog': if (!postsExpanded) refreshPosts(); break;
      case 'feeds':
        if (!feedListExpanded) refreshFeeds();
        refreshBlocked();
        if (!feedLogExpanded) refreshFeedLog();
        break;
      case 'errors': if (!errorsExpanded) refreshErrors(); break;
      case 'audit': if (!auditExpanded) refreshAudit(); break;
      default: break; // overview, analytics, ai, frontpage
    }
  }, [tab, focusReportId, reportsExpanded, commentsExpanded, postsExpanded,
    feedListExpanded, feedLogExpanded, errorsExpanded, auditExpanded,
    refreshUsers, refreshReports, refreshComments, refreshPosts, refreshFeeds,
    refreshBlocked, refreshFeedLog, refreshErrors, refreshAudit]);

  useLiveRefresh(refreshVisibleTab);

  /** Re-runs everything the current view reads — the Retry in the failure stack. */
  function retryAll() {
    setFailures([]);
    refreshStats();
    refreshFeedHealth();
    refreshVisibleTab();
  }

  async function loadMoreFeeds() {
    if (feedListNext === null) return;
    setFeedListExpanded(true);
    setFeedListLoadingMore(true);
    try {
      const d = await apiGet<{ feeds: AdminFeed[]; total: number; nextOffset: number | null }>(
        `/api/v1/admin/feeds?${feedQuery({ offset: String(feedListNext) })}`);
      setFeedList(prev => [...prev, ...d.feeds]);
      setFeedListTotal(d.total);
      setFeedListNext(d.nextOffset);
    } catch {
      pushError('Could not load more feeds');
    }
    setFeedListLoadingMore(false);
  }

  // Clicking a column header sorts by it; clicking the one already sorted flips
  // the direction. Each column starts in the direction that answers the question
  // it is there for - "most failures" and "most subscribers" descending, but
  // titles and URLs A-Z, where descending would be perverse as a first click.
  function sortFeedsBy(key: FeedSort) {
    if (feedSort === key) {
      setFeedDir(d => (d === 'desc' ? 'asc' : 'desc'));
      return;
    }
    setFeedSort(key);
    setFeedDir(key === 'title' || key === 'url' ? 'asc' : 'desc');
  }

  // ── Feed and blocklist actions ─────────────────────────────────────────────
  // All of them bump feedReloadKey rather than patching the row: an action can
  // move a feed out of the active filter (disabling one while 'Healthy' is
  // selected), and a locally-patched row would sit there contradicting it.

  async function feedAction(feed: AdminFeed, action: 'disable' | 'enable' | 'delete') {
    // The delete is confirmed in the row itself (see confirmFeedDelete in the
    // render): a confirm() dialog can't carry the consequence the way the
    // panel can, and this console confirms destructive actions its own way
    // everywhere else.
    setFeedBusy(feed.id);
    try {
      if (action === 'delete') {
        await apiDelete(`/api/v1/admin/feeds/${feed.id}`);
        setConfirmFeedDelete(null);
      } else {
        await apiPost(`/api/v1/admin/feeds/${feed.id}/${action}`, {});
      }
      setFeedReloadKey(k => k + 1);
    } catch (err) {
      // The server's message is the informative one here - "still covered by a
      // block rule" is the whole reason an enable can fail.
      pushError(errorText(err, `Could not ${action} that feed`));
    }
    setFeedBusy(null);
  }

  async function addBlockedDomain(e: React.FormEvent) {
    e.preventDefault();
    const pattern = blockPattern.trim();
    if (!pattern || blockBusy) return;
    setBlockBusy(true);
    setBlockError('');
    try {
      const d = await apiPost<{ rule: BlockedDomain; disabled: number }>(
        '/api/v1/admin/blocked-domains', { pattern, note: blockNote.trim() });
      setBlockPattern('');
      setBlockNote('');
      // Said out loud because it is the surprising half of the action: adding a
      // rule does not only gate new subscriptions, it switches off what is
      // already stored, and that should never be discovered afterwards.
      if (d.disabled > 0) {
        setNotice(`Blocked ${d.rule.pattern} and switched off ${d.disabled} ${d.disabled === 1 ? 'feed' : 'feeds'}`);
      } else {
        setNotice(`Blocked ${d.rule.pattern} — no stored feeds matched it`);
      }
      setFeedReloadKey(k => k + 1);
    } catch (err) {
      // Shown next to the field rather than in the panel-wide banner: it is
      // almost always "that isn't a valid pattern", which is about the input.
      setBlockError(errorText(err, 'Could not add that rule'));
    }
    setBlockBusy(false);
  }

  // Two questions, asked as two panels — or one, when there is nothing to
  // revive. The old flow was two confirm() dialogs in a row, whose Cancel meant
  // "don't revive" and "do nothing" depending on which one was open; the row
  // now names both outcomes as buttons, so neither is a guess. `restore` says
  // which the admin picked.
  async function removeBlockedDomain(rule: BlockedDomain, restore: boolean) {
    setBlockBusy(true);
    try {
      const d = await apiDelete<{ restored: number }>(
        `/api/v1/admin/blocked-domains/${rule.id}${restore ? '?restore=1' : ''}`);
      setNotice(restore && d.restored > 0
        ? `Unblocked ${rule.pattern} and switched ${d.restored} ${d.restored === 1 ? 'feed' : 'feeds'} back on`
        : `Unblocked ${rule.pattern}`);
      setConfirmUnblock(null);
      setFeedReloadKey(k => k + 1);
    } catch {
      pushError('Could not remove that rule');
    }
    setBlockBusy(false);
  }

  async function loadMoreFeedLog() {
    if (!feedLogCursor) return;
    setFeedLogExpanded(true);
    setFeedLogLoadingMore(true);
    try {
      const params = new URLSearchParams({ cursor: feedLogCursor });
      if (feedLogOutcome !== 'all') params.set('outcome', feedLogOutcome);
      if (feedLogFor) params.set('feedId', feedLogFor.id);
      const d = await apiGet<{ entries: FeedLogEntry[]; nextCursor: string | null }>(
        `/api/v1/admin/feeds/log?${params.toString()}`);
      setFeedLog(prev => [...prev, ...d.entries]);
      setFeedLogCursor(d.nextCursor);
    } catch {
      pushError('Could not load more of the feed log');
    }
    setFeedLogLoadingMore(false);
  }

  async function loadMoreErrors() {
    if (!errorCursor) return;
    setErrorsExpanded(true);
    setErrorsLoadingMore(true);
    try {
      const src = errorSource === 'all' ? '' : `source=${errorSource}&`;
      const d = await apiGet<{ entries: ErrorEntry[]; nextCursor: string | null }>(
        `/api/v1/admin/errors?${src}cursor=${encodeURIComponent(errorCursor)}`);
      setErrors(prev => [...prev, ...d.entries]);
      setErrorCursor(d.nextCursor);
    } catch {
      pushError('Could not load more of the error log');
    }
    setErrorsLoadingMore(false);
  }

  async function loadMoreAudit() {
    if (!auditCursor) return;
    setAuditExpanded(true);
    setAuditLoadingMore(true);
    try {
      const d = await apiGet<{ entries: AuditEntry[]; nextCursor: string | null }>(
        `/api/v1/admin/audit?cursor=${encodeURIComponent(auditCursor)}`);
      setAudit(prev => [...prev, ...d.entries]);
      setAuditCursor(d.nextCursor);
    } catch {
      pushError('Could not load more of the audit log');
    }
    setAuditLoadingMore(false);
  }

  async function loadMoreReports() {
    if (!reportCursor) return;
    setReportsExpanded(true);
    setReportsLoadingMore(true);
    try {
      const sep = reportsUrl.includes('?') ? '&' : '?';
      const d = await apiGet<{ reports: ModerationReport[]; nextCursor: string | null }>(
        `${reportsUrl}${sep}cursor=${encodeURIComponent(reportCursor)}`);
      setReports(prev => [...prev, ...d.reports]);
      setReportCursor(d.nextCursor);
    } catch {
      pushError('Could not load more reports');
    }
    setReportsLoadingMore(false);
  }

  // The two detail tables page like the logs do: a backlog is work to get
  // through, and a cap with no way past it hides the oldest thing waiting.
  async function loadMoreComments() {
    if (!commentsCursor) return;
    setCommentsExpanded(true);
    setCommentsLoadingMore(true);
    try {
      const d = await apiGet<{ comments: AdminComment[]; nextCursor: string | null }>(
        `/api/v1/admin/comments?cursor=${encodeURIComponent(commentsCursor)}`);
      setComments(prev => [...prev, ...d.comments]);
      setCommentsCursor(d.nextCursor);
    } catch {
      pushError('Could not load more comments');
    }
    setCommentsLoadingMore(false);
  }

  async function loadMorePosts() {
    if (!postsCursor) return;
    setPostsExpanded(true);
    setPostsLoadingMore(true);
    try {
      const d = await apiGet<{ posts: AdminBlogPost[]; nextCursor: string | null }>(
        `/api/v1/admin/blog-posts?cursor=${encodeURIComponent(postsCursor)}`);
      setPosts(prev => [...prev, ...d.posts]);
      setPostsCursor(d.nextCursor);
    } catch {
      pushError('Could not load more posts');
    }
    setPostsLoadingMore(false);
  }

  // Closing a report records the moderator's judgement and nothing else - the
  // content actions live on their own rows in the Comments and Blog tabs, each
  // writing its own audit entry. See PATCH /admin/reports/:id.
  async function resolveReport(r: ModerationReport, status: 'resolved' | 'dismissed') {
    setBusyId(r.id);
    try {
      await apiPatch(`/api/v1/admin/reports/${r.id}`, { status });
      setOpenReports(n => Math.max(0, n - 1));
      // On the open queue the row has left the list it's filtered to; anywhere
      // else it stays, restamped with what was decided.
      setReports(prev => reportFilter === 'open'
        ? prev.filter(x => x.id !== r.id)
        : prev.map(x => x.id === r.id
            ? { ...x, status, resolvedBy: currentUsername, resolvedAt: new Date().toISOString() }
            : x));
      // The focused view has nowhere to filter a row out to - it holds exactly
      // one report - so it restamps in place and keeps showing the outcome.
      setFocused(prev => (prev && prev !== 'missing' && prev.id === r.id
        ? { ...prev, status, resolvedBy: currentUsername, resolvedAt: new Date().toISOString() }
        : prev));
    } catch {
      pushError('Could not update this report');
    } finally {
      setBusyId(null);
    }
  }

  // Removing a comment from inside a thread view. Goes through the same admin
  // endpoint the Comments tab uses, so it lands in the audit log identically -
  // the thread is a different way to reach the action, not a different action.
  //
  // Returns which of the two things the server did, so the thread can update
  // itself without a refetch: a comment holding replies is tombstoned in place,
  // one without them disappears entirely.
  async function removeThreadComment(id: string): Promise<RemovalOutcome> {
    try {
      const { deleted } = await apiDelete<{ ok: true; deleted: boolean }>(`/api/v1/admin/comments/${id}`);
      // Keep the Comments tab and the totals honest if they're already loaded.
      setComments(prev => deleted
        ? prev.map(x => x.id === id ? { ...x, deleted: true, snippet: '', title: null } : x)
        : prev.filter(x => x.id !== id));
      setStats(prev => prev ? {
        ...prev,
        totals: {
          ...prev.totals,
          comments: prev.totals.comments - 1,
          deletedComments: prev.totals.deletedComments + (deleted ? 1 : 0),
        },
      } : prev);
      return deleted ? 'tombstoned' : 'removed';
    } catch {
      pushError('Could not remove that comment');
      return null;
    }
  }


  async function toggleBan(u: AdminUser) {
    setBusyId(u.id);
    try {
      await apiPatch(`/api/v1/admin/users/${u.id}/ban`, { banned: !u.bannedAt });
      setUsers(prev => prev.map(x => x.id === u.id
        ? { ...x, bannedAt: u.bannedAt ? null : new Date().toISOString() }
        : x));
    } catch {
      pushError('Could not update ban status');
    } finally {
      setBusyId(null);
    }
  }

  async function deleteUser(u: AdminUser) {
    setBusyId(u.id);
    try {
      await apiDelete(`/api/v1/admin/users/${u.id}`);
      setUsers(prev => prev.filter(x => x.id !== u.id));
      // The open panel belonged to the row that just stopped existing.
      setOpenUserId(id => (id === u.id ? null : id));
      setStats(prev => prev ? {
        ...prev,
        totals: { ...prev.totals, users: prev.totals.users - 1 },
      } : prev);
    } catch {
      pushError('Could not delete account');
    } finally {
      setBusyId(null);
      setConfirmDeleteId(null);
    }
  }

  async function toggleAdmin(u: AdminUser) {
    setBusyId(u.id);
    try {
      await apiPatch(`/api/v1/admin/users/${u.id}/admin`, { isAdmin: !u.isAdmin });
      setUsers(prev => prev.map(x => x.id === u.id ? { ...x, isAdmin: !u.isAdmin } : x));
      setStats(prev => prev ? {
        ...prev,
        totals: { ...prev.totals, admins: prev.totals.admins + (u.isAdmin ? -1 : 1) },
      } : prev);
    } catch {
      pushError('Could not update admin status');
    } finally {
      setBusyId(null);
    }
  }

  // A comment holding replies becomes a tombstone rather than vanishing, so the
  // row stays in the table flagged as deleted. The server tells us which happened.
  async function deleteComment(c: AdminComment) {
    setBusyId(c.id);
    try {
      const { deleted } = await apiDelete<{ ok: true; deleted: boolean }>(`/api/v1/admin/comments/${c.id}`);
      setComments(prev => deleted
        ? prev.map(x => x.id === c.id ? { ...x, deleted: true, snippet: '', title: null } : x)
        : prev.filter(x => x.id !== c.id));
      // A comment with replies leaves a tombstone worth staying open on - the
      // thread under the panel is the point. One with none is gone, and so is
      // the row its panel was attached to.
      if (!deleted) setOpenCommentId(id => (id === c.id ? null : id));
      setStats(prev => prev ? {
        ...prev,
        totals: {
          ...prev.totals,
          comments: prev.totals.comments - 1,
          deletedComments: prev.totals.deletedComments + (deleted ? 1 : 0),
        },
      } : prev);
    } catch {
      pushError('Could not delete comment');
    } finally {
      setBusyId(null);
      setConfirmDeleteId(null);
    }
  }

  // Hide / restore — the reversible pair, and the restore is the approve.
  // Same column an enforcing moderation task writes, so the two are one state
  // with one way back. The row updates in place; the open thread refetches
  // through the nonce, because a hidden comment otherwise reads as ordinary
  // there until something reloads.
  async function setCommentHidden(c: AdminComment, hidden: boolean) {
    setBusyId(c.id);
    try {
      await apiPost(`/api/v1/admin/comments/${c.id}/${hidden ? 'hide' : 'unhide'}`, {});
      setComments(prev => prev.map(x => (x.id === c.id
        ? { ...x, hidden, hiddenReason: '' }
        : x)));
      setThreadNonce(n => n + 1);
    } catch {
      pushError(hidden ? 'Could not hide that comment' : 'Could not restore that comment');
    } finally {
      setBusyId(null);
    }
  }

  // A moderator's reply, posted as themselves into the thread's own tier. The
  // server declines deleted and hidden parents, and the composer is closed on
  // success — the thread refetch shows the reply where it was typed from.
  async function sendReply(c: AdminComment) {
    setBusyId(c.id);
    try {
      await apiPost(`/api/v1/admin/comments/${c.id}/reply`, { body: replyBody });
      setReplyForId(null);
      setReplyBody('');
      setThreadNonce(n => n + 1);
    } catch {
      pushError('Could not post that reply');
    } finally {
      setBusyId(null);
    }
  }

  async function unpublishPost(p: AdminBlogPost) {
    setBusyId(p.id);
    try {
      await apiPatch(`/api/v1/admin/blog-posts/${p.id}/visibility`, { visibility: 'private' });
      setPosts(prev => prev.map(x => x.id === p.id ? { ...x, visibility: 'private' } : x));
      setStats(prev => prev ? {
        ...prev,
        totals: { ...prev.totals, publishedPosts: prev.totals.publishedPosts - 1 },
      } : prev);
    } catch {
      pushError('Could not unpublish post');
    } finally {
      setBusyId(null);
    }
  }

  // The range rides along with the tab switch: both panels read and write the
  // same ?days=, and dropping it here would make the URL lie — the state says
  // 90 while the address says nothing, and a bookmark taken after the switch
  // carries the wrong window. The router matches on the pathname alone, so the
  // param disturbs nothing it lands on.
  const switchTab = (next: Tab) => navigate(adminPathFor(next) + window.location.search);

  // The two views where a number is the reason to open them rather than a
  // detail found once inside. Everything else reports its counts in its own
  // tables, where they are read rather than watched.
  const badgeForTab = (t: Tab) =>
    t === 'reports' ? openReports : t === 'feeds' ? feedHealth.length : 0;

  // A section carries what its views are asking for, so a report arriving while
  // you are reading the audit log is still visible. This is the whole reason
  // the badges survived the regrouping: with nine flat rows they rescued two
  // tabs from a list, and with four sections they summarise a group.
  const badgeForSection = (id: AdminSection) =>
    tabsInSection(id).reduce((n, t) => n + badgeForTab(t), 0);

  // One painted box that slides between sections - the navigation rail's
  // lozenge, running along the other axis. Sharing the hook rather than growing
  // a second highlight idiom is the point; see useRailMarker.
  const navRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef(new Map<string, HTMLButtonElement>());
  const marker = useRailMarker({
    activeId: section,
    elementFor: id => sectionRefs.current.get(id) ?? null,
    containerRef: navRef,
    deps: [compact],
  });

  // Four pills do not fit a narrow phone, so the row scrolls - and a lit pill
  // off the right-hand edge is a nav that has stopped saying where you are.
  useKeepActiveVisible({
    activeId: section,
    elementFor: id => sectionRefs.current.get(id) ?? null,
  });

  // What needs a person, as opposed to how big the database is. The stat grid
  // below gives thirteen numbers equal weight, which makes "3 open reports"
  // read exactly like "1,204 sites" - one is work waiting and the other is
  // trivia. These are only rendered when they are non-zero, so a quiet instance
  // shows nothing at all rather than three reassuring noughts.
  const attention = [
    { id: 'reports', n: openReports,
      label: openReports === 1 ? 'open report' : 'open reports',
      cue: 'Review the queue', go: () => switchTab('reports') },
    { id: 'feeds', n: feedHealth.length,
      label: feedHealth.length === 1 ? 'failing feed' : 'failing feeds',
      cue: 'Check feed health', go: () => switchTab('feeds') },
    { id: 'errors', n: stats?.totals.errors24h ?? 0,
      label: 'errors in 24h',
      cue: 'See what broke', go: () => switchTab('errors') },
    // A failing AI queue is the same kind of thing: work the instance was
    // supposed to do and couldn't, invisible until somebody opens the AI tab.
    { id: 'ai', n: stats?.totals.aiFailures24h ?? 0,
      label: 'AI calls failed in 24h',
      cue: 'Check the AI tab', go: () => switchTab('ai') },
  ].filter(x => x.n > 0);

  // The error log, grouped by what happened rather than listed occurrence by
  // occurrence: the same fault fifty times is one row saying "×50", not fifty
  // rows to scroll past. Grouped across the entries *loaded* — the note under
  // the table says so, and loading older widens the groups, the same bargain
  // the audit tab's chip counts make.
  const errorGroups = useMemo(() => {
    interface Group {
      key: string;
      source: 'server' | 'feed';
      message: string;
      status: number | null;
      feedUrl: string | null;
      username: string | null;
      count: number;
      firstAt: string;
      lastAt: string;
      entries: ErrorEntry[];
    }
    const by = new Map<string, Group>();
    for (const e of errors) {
      const key = `${e.source}|${e.status ?? ''}|${e.message}`;
      const g = by.get(key);
      if (g) {
        g.count++;
        g.entries.push(e);
        if (e.createdAt < g.firstAt) g.firstAt = e.createdAt;
        if (e.createdAt > g.lastAt) g.lastAt = e.createdAt;
      } else {
        by.set(key, {
          key, source: e.source, message: e.message, status: e.status,
          feedUrl: e.feedUrl, username: e.username, count: 1,
          firstAt: e.createdAt, lastAt: e.createdAt, entries: [e],
        });
      }
    }
    // Most recently seen first: the log is newest-first, and a group's place
    // in the triage list is set by its freshest occurrence.
    return [...by.values()].sort((a, b) => (a.lastAt < b.lastAt ? 1 : a.lastAt > b.lastAt ? -1 : 0));
  }, [errors]);

  /**
   * Everything a tab was holding, dropped when you leave it.
   *
   * An effect keyed on the tab rather than work done inside a click handler,
   * because the tab is the URL's now and there are three ways to change it: the
   * nav, a link, and the browser's Back button. Only one of those goes through
   * a click, and a Back that left the previous tab's expanded rows and search
   * text lying around would be the kind of bug that looks like the page
   * remembering something it shouldn't.
   */
  useEffect(() => {
    setQuery('');
    setConfirmDeleteId(null);
    // A half-confirmed destructive action belongs to the row it was started
    // in, like every other piece of row state here.
    setConfirmFeedDelete(null);
    setConfirmUnblock(null);
    // An expanded thread belongs to the row that opened it; leaving it open
    // would reopen under whatever row happens to share that id on the next tab.
    setThreadFor(null);
    // The open rows go with the search that found them. Coming back to a tab to
    // a panel unrolled halfway down a list you can no longer see the reason for
    // is worse than coming back to the list.
    setOpenUserId(null);
    setOpenCommentId(null);
    setOpenPostId(null);
    setOpenFeedId(null);
    setOpenAuditId(null);
    setOpenTrace(null);
    // Same for the log narrowed to one feed - it belongs to the row that opened
    // it, and coming back to the tab should show the whole timeline again.
    if (tab !== 'feeds') setFeedLogFor(null);
  }, [tab]);

  const totalSignups = stats?.signups.reduce((n, s) => n + s.count, 0) ?? 0;

  return (
    <div className={styles.page}>
      <div className={styles.console}>
        {/* Two shallow rows in place of one nine-row rail.

            The rail had to go because it was the console's *second* sidebar -
            ShellRail is already down the left of every page, and two columns of
            navigation side by side argue about which one is the navigation. Nine
            flat rows had a second problem: they gave a report queue and a list of
            stat cards identical weight, so the shape of the list said nothing
            about the shape of the work.

            Sections answer "which job", the sub-nav answers "which view of it".
            Four is the number that matters - it is the most that fits a narrow
            window without scrolling, which is the one thing the rail could never
            offer at any width. */}
        <nav
          className={`${styles.nav} ${subTabs.length > 1 ? '' : styles.navBare}`}
          ref={navRef}
          aria-label="Admin sections"
        >
          <div className={styles.navRow}>
            {/* Says where you are, which the pills never did - they name the
                section, not the screen. h1 rather than a decorative span: it is
                the page's heading whatever size it is set in, and a console with
                no h1 hands a screen reader a document that starts at the nav. */}
            <h1 className={styles.wordmark}>
              <ShieldIcon />
              Admin
            </h1>
            <div className={styles.sectionRow}>
              <span
                className={`${styles.lozenge} ${marker ? styles.lozengeOn : ''}`}
                style={marker ? { transform: `translateX(${marker.left}px)`, width: marker.width } : undefined}
                aria-hidden
              />
              {ADMIN_SECTIONS.map(sec => {
                const count = badgeForSection(sec.id);
                return (
                  <button
                    key={sec.id}
                    ref={el => { if (el) sectionRefs.current.set(sec.id, el); else sectionRefs.current.delete(sec.id); }}
                    className={`${styles.sectionItem} ${section === sec.id ? styles.sectionActive : ''}`}
                    aria-current={section === sec.id ? 'page' : undefined}
                    onClick={() => switchTab(sec.tabs[0])}
                  >
                    <span className={styles.sectionIcon} aria-hidden>{SECTION_ICONS[sec.id]}</span>
                    {sec.label}
                    {count > 0 && <span className={styles.navBadge}>{count}</span>}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Only where there is a choice. Overview and AI hold one view each,
              and a sub-nav of one is a row that says nothing twice. */}
          {subTabs.length > 1 && (
            <div className={styles.subRow}>
              {subTabs.map(t => {
                const count = badgeForTab(t);
                return (
                  <button
                    key={t}
                    className={`${styles.subItem} ${tab === t ? styles.subActive : ''}`}
                    aria-current={tab === t ? 'page' : undefined}
                    onClick={() => switchTab(t)}
                  >
                    {TAB_LABELS[t]}
                    {count > 0 && <span className={styles.subCount}>{count}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </nav>

        <div className={styles.content}>
          {/* Failures stack rather than replace — two things failing to load is
              two facts — each dismissible, with one Retry for the lot. */}
          {failures.map(f => (
            <div key={f.id} className={`${styles.error} ${styles.errorBanner}`}>
              <span>{f.text}</span>
              <button className={styles.noticeDismiss} onClick={() => dismissError(f.id)} aria-label="Dismiss">✕</button>
            </div>
          ))}
          {(failures.length > 0 || lastUpdated) && (
            <div className={styles.statusRow}>
              {failures.length > 0 && (
                <button className={styles.traceToggle} onClick={retryAll}>Retry now</button>
              )}
              {lastUpdated && <DataUpdated at={lastUpdated} />}
            </div>
          )}
          {/* Dismissible rather than timed: "switched off 12 feeds" is a result
              worth reading twice, and a toast that vanishes is the wrong shape
              for something that changed what the server is doing. */}
          {notice && (
            <div className={styles.notice}>
              {notice}
              <button className={styles.noticeDismiss} onClick={() => setNotice('')} aria-label="Dismiss">✕</button>
            </div>
          )}

          {tab === 'overview' && stats && (
            <div className={styles.body}>
              {/* Work waiting, above the census. Each one is a way in rather
                  than a number to note, which is the difference between a
                  dashboard and a hub - the Open reports stat card below was
                  already a button for exactly this reason, and this makes that
                  the rule instead of the exception. */}
              {attention.length > 0 && (
                <div className={styles.attention}>
                  {attention.map(item => (
                    <button key={item.id} className={styles.attentionCard} onClick={item.go}>
                      <span className={styles.attentionCount}>{item.n}</span>
                      <span className={styles.attentionLabel}>{item.label}</span>
                      <span className={styles.attentionCue}>{item.cue}<span aria-hidden> →</span></span>
                    </button>
                  ))}
                </div>
              )}
              {/* The same range control Analytics offers, because the Overview's
                  time-shaped numbers (the charts, the active count) are the same
                  question Analytics answers. The totals above are all-time and
                  deliberately do not move with it. Labels read stats.days — the
                  window the numbers on screen were actually fetched for — not
                  the picker, so a mid-flight range change can't mislabel old
                  data. */}
              <div className={styles.rangeRow}>
                <DateRangeSwitch value={overviewDays} onChange={setOverviewDays}
                  label="Overview date range" />
                <span className={styles.rangeNote}>
                  Charts and the active count cover this range; the totals above are all-time.
                </span>
              </div>
              <div className={styles.statGrid}>
                <div className={styles.statCard}>
                  <span className={styles.statValue}>{stats.totals.users}</span>
                  <span className={styles.statLabel}>Users</span>
                </div>
                {/* Same idea as Open reports below - a number that is only
                    interesting next to its trend, wired to the view that has
                    the trend: daily active users live in Analytics now. */}
                <button className={styles.statCard} onClick={() => switchTab('analytics')}
                  title="Daily active users and the full analytics view">
                  <span className={styles.statValue}>{stats.activeUsers}</span>
                  <span className={styles.statLabel}>Active ({shortRange(stats.days)})</span>
                </button>
                <div className={styles.statCard}>
                  <span className={styles.statValue}>{stats.totals.admins}</span>
                  <span className={styles.statLabel}>Admins</span>
                </div>
                <div className={styles.statCard}>
                  <span className={styles.statValue}>{stats.totals.totpUsers}</span>
                  <span className={styles.statLabel}>With 2FA</span>
                </div>
                <div className={styles.statCard}>
                  <span className={styles.statValue}>{stats.totals.sites}</span>
                  <span className={styles.statLabel}>Sites followed</span>
                </div>
                <div className={styles.statCard}>
                  <span className={styles.statValue}>{stats.totals.readingItems}</span>
                  <span className={styles.statLabel}>Saved articles</span>
                </div>
                <div className={styles.statCard}>
                  <span className={styles.statValue}>{stats.totals.comments}</span>
                  <span className={styles.statLabel}>Comments</span>
                </div>
                <div className={styles.statCard}>
                  <span className={styles.statValue}>{stats.totals.blogPosts}</span>
                  <span className={styles.statLabel}>Posts</span>
                </div>
                <div className={styles.statCard}>
                  <span className={styles.statValue}>{stats.totals.friendships}</span>
                  <span className={styles.statLabel}>Friendships</span>
                </div>
                <div className={styles.statCard}>
                  <span className={styles.statValue}>{stats.totals.blocks}</span>
                  <span className={styles.statLabel}>Blocks</span>
                </div>
                {/* Doubles as a nudge: a non-zero count here is work waiting,
                    so it links straight into the queue. */}
                <button className={styles.statCard} onClick={() => switchTab('reports')}>
                  <span className={styles.statValue}>{stats.totals.openReports}</span>
                  <span className={styles.statLabel}>Open reports</span>
                </button>
                {/* Same idea as Open reports above - a number that is only
                    interesting when it isn't zero, wired to the tab that
                    explains it. */}
                <button className={styles.statCard} onClick={() => switchTab('feeds')}>
                  <span className={styles.statValue}>{feedHealth.length}</span>
                  <span className={styles.statLabel}>Failing feeds</span>
                </button>
                <div className={styles.statCard}>
                  <span className={styles.statValue}>{formatBytes(stats.totals.imageBytes)}</span>
                  <span className={styles.statLabel}>Images ({stats.totals.images})</span>
                </div>
              </div>

              <div className={styles.chartBlock}>
                <div className={styles.chartTitle}>
                  New users - {rangePhrase(stats.days)}
                  <span className={styles.chartTotal}>{totalSignups} total</span>
                </div>
                <SignupChart signups={stats.signups} />
              </div>

              <div className={styles.chartBlock}>
                <div className={styles.chartTitle}>
                  Total users - {rangePhrase(stats.days)}
                  <TrendBadge points={stats.history.users} days={stats.days} />
                </div>
                <LineChart points={stats.history.users} gradientId="admin-users-grad" noun="users" />
              </div>

              <div className={styles.chartBlock}>
                <div className={styles.chartTitle}>
                  Sites followed - {rangePhrase(stats.days)}
                  <TrendBadge points={stats.history.sites} days={stats.days} />
                </div>
                <LineChart points={stats.history.sites} gradientId="admin-sites-grad" noun="sites" />
              </div>

              <div className={styles.chartBlock}>
                <div className={styles.chartTitle}>
                  Total comments - {rangePhrase(stats.days)}
                  <TrendBadge points={stats.history.comments} days={stats.days} />
                </div>
                <LineChart points={stats.history.comments} gradientId="admin-comments-grad" noun="comments" />
                <VisibilityMeter counts={stats.visibility.comments} />
                <div className={styles.chartFacts}>
                  <span>{stats.totals.commentReplies} replies</span>
                  <span>{stats.totals.comments - stats.totals.commentReplies} top-level</span>
                  <span>{stats.totals.commentEdits} edits recorded</span>
                  <span>{stats.totals.deletedComments} deleted</span>
                </div>
              </div>

              <div className={styles.chartBlock}>
                <div className={styles.chartTitle}>
                  Total posts - {rangePhrase(stats.days)}
                  <TrendBadge points={stats.history.blogPosts} days={stats.days} />
                </div>
                <LineChart points={stats.history.blogPosts} gradientId="admin-blog-grad" noun="posts" />
                <VisibilityMeter counts={stats.visibility.blogPosts} />
                <div className={styles.chartFacts}>
                  <span>{stats.totals.publishedPosts} published</span>
                  <span>{stats.totals.blogPosts - stats.totals.publishedPosts} drafts</span>
                </div>
              </div>
            </div>
          )}

          {tab === 'users' && (
            <div className={styles.body}>
              <input
                className={styles.searchInput}
                type="text"
                placeholder="Search by username or email…"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
              <div className={styles.filterRow}>
                {(Object.keys(USER_FILTER_LABELS) as UserFilter[]).map(f => (
                  <button
                    key={f}
                    className={`${styles.filterChip} ${userFilter === f ? styles.filterChipActive : ''}`}
                    onClick={() => setUserFilter(f)}
                  >
                    {USER_FILTER_LABELS[f]}
                    <span className={styles.errorCount}>{userFilterCounts[f]}</span>
                  </button>
                ))}
              </div>
              {/* ── One line per account, and everything else a press away ───
                  This was ten columns wide, which on any normal window meant a
                  table that scrolled sideways with the Actions column off the
                  end of it - so the two buttons you came here to press were the
                  two things you could not see.

                  What stayed up here is what you scan or sort by. Email went:
                  nobody reads a column of addresses, and it is still searched
                  and still one press away. 2FA and admin went from columns to
                  marks on the name, which is where the eye already is, and to
                  filters, which is the only way anyone actually asks about
                  them. The buttons went into the panel because a row you have
                  deliberately opened is a much better place to keep Delete than
                  a row you are scrolling past. */}
              <table className={`${styles.table} ${styles.expandable}`}>
                <thead>
                  <tr>
                    <th className={styles.expandCol}><span className={styles.srOnly}>Details</span></th>
                    <SortableTh label="Username" sortKey="username" active={userSort} dir={userDir} onSort={sortUsersBy} />
                    <SortableTh label="Joined" sortKey="joined" active={userSort} dir={userDir} onSort={sortUsersBy} className={styles.dropNarrow} />
                    <SortableTh label="Last active" sortKey="active" active={userSort} dir={userDir} onSort={sortUsersBy} />
                    <SortableTh label="Sites" sortKey="sites" active={userSort} dir={userDir} onSort={sortUsersBy} className={`${styles.num} ${styles.dropNarrow}`} />
                    <SortableTh label="Comments" sortKey="comments" active={userSort} dir={userDir} onSort={sortUsersBy} className={styles.num} />
                    <SortableTh label="Posts" sortKey="posts" active={userSort} dir={userDir} onSort={sortUsersBy} className={styles.num} />
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map(u => {
                    const isSelf = u.username === currentUsername;
                    const banned = !!u.bannedAt;
                    const open = openUserId === u.id;
                    const toggle = () => {
                      setOpenUserId(id => (id === u.id ? null : u.id));
                      // A half-confirmed delete belongs to the panel it was
                      // started in. Left standing, closing and reopening the row
                      // would show Confirm already armed under the pointer.
                      setConfirmDeleteId(null);
                    };
                    return (
                      <Fragment key={u.id}>
                        <tr
                          className={`${banned ? styles.bannedRow : ''} ${open ? styles.rowOpen : ''}`}
                          onClick={toggle}
                        >
                          <ExpandCell open={open} label={u.username} />
                          <td className={styles.userCell}>
                            {/* The name stays click-to-copy - that's what a
                                moderator reaches for here - so it keeps the
                                press to itself rather than opening the row. */}
                            <span
                              className={styles.copyable}
                              title="Click to copy"
                              onClick={e => { e.stopPropagation(); copyToClipboard(u.username, `${u.id}-username`); }}
                            >
                              {u.username}
                            </span>
                            {copiedKey === `${u.id}-username` && <span className={styles.copiedChip}>copied</span>}
                            {isSelf && <span className={styles.youBadge}>you</span>}
                            {u.isAdmin && <span className={styles.adminBadge}>admin</span>}
                            {u.isPersona && <span className={styles.personaBadge} title="An account the instance runs — Admin → AI → Personas">persona</span>}
                            {/* Only when it is on. An absent mark reads as off
                                once the column is gone, and a wall of grey OFF
                                chips was most of what the old 2FA column drew. */}
                            {u.totpEnabled && <span className={styles.totpBadge} title="Two-factor authentication is on">2FA</span>}
                            {banned && <span className={styles.bannedBadge}>banned</span>}
                          </td>
                          <td className={styles.dropNarrow}>{formatDate(u.createdAt)}</td>
                          <td>{relativeDate(u.lastActiveAt)}</td>
                          <td className={`${styles.num} ${styles.dropNarrow}`}>{u.sites}</td>
                          <td className={styles.num}>{u.comments}</td>
                          <td className={styles.num}>{u.blogPosts}</td>
                        </tr>
                        {open && (
                          <DetailRow>
                            <DetailPanel
                              facts={[
                                {
                                  label: 'Email',
                                  value: u.email ? (
                                    <>
                                      <span
                                        className={styles.copyable}
                                        title="Click to copy"
                                        onClick={() => copyToClipboard(u.email!, `${u.id}-email`)}
                                      >
                                        {u.email}
                                      </span>
                                      {copiedKey === `${u.id}-email` && <span className={styles.copiedChip}>copied</span>}
                                    </>
                                  ) : <span className={styles.mutedText}>none on file</span>,
                                },
                                {
                                  label: 'Account',
                                  value: (
                                    <>
                                      <span
                                        className={`${styles.copyable} ${styles.monoValue}`}
                                        title="Click to copy - this is the id the audit log records"
                                        onClick={() => copyToClipboard(u.id, `${u.id}-id`)}
                                      >
                                        {u.id}
                                      </span>
                                      {copiedKey === `${u.id}-id` && <span className={styles.copiedChip}>copied</span>}
                                    </>
                                  ),
                                },
                                {
                                  label: 'Two-factor',
                                  value: u.totpEnabled
                                    ? <span className={styles.badgeOn}>on</span>
                                    : <span className={styles.badgeOff}>off</span>,
                                },
                                // The two counts the old table never had room for,
                                // which is why they are worth the panel: how much
                                // of the library this account has actually built.
                                { label: 'Folders', value: u.siteFolders },
                                { label: 'Reading list', value: u.readingItems },
                                ...(banned
                                  ? [{ label: 'Banned', value: formatDate(u.bannedAt), danger: true }]
                                  : []),
                              ]}
                              actions={
                                <>
                                  <button
                                    className={`${styles.adminToggle} ${u.isAdmin ? styles.adminOn : ''}`}
                                    onClick={() => toggleAdmin(u)}
                                    disabled={isSelf || busyId === u.id}
                                    title={isSelf ? 'You cannot remove your own admin access' : u.isAdmin ? 'Revoke admin' : 'Make admin'}
                                  >
                                    {u.isAdmin ? 'Revoke admin' : 'Grant admin'}
                                  </button>
                                  <button
                                    className={`${styles.adminToggle} ${banned ? styles.unbanBtn : styles.banBtn}`}
                                    onClick={() => toggleBan(u)}
                                    disabled={isSelf || busyId === u.id}
                                    title={isSelf ? 'You cannot ban yourself' : banned ? `Banned ${formatDate(u.bannedAt)} - click to unban` : 'Ban: signs the user out and blocks sign-in'}
                                  >
                                    {banned ? 'Unban' : 'Ban'}
                                  </button>
                                  {confirmDeleteId === u.id ? (
                                    <>
                                      <button
                                        className={`${styles.adminToggle} ${styles.deleteConfirmBtn}`}
                                        onClick={() => deleteUser(u)}
                                        disabled={busyId === u.id}
                                      >
                                        Delete for good
                                      </button>
                                      <button className={styles.adminToggle} onClick={() => setConfirmDeleteId(null)}>
                                        Cancel
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      className={`${styles.adminToggle} ${styles.banBtn}`}
                                      onClick={() => setConfirmDeleteId(u.id)}
                                      disabled={isSelf || busyId === u.id}
                                      title={isSelf ? 'You cannot delete your own account' : 'Permanently delete this account and all its data'}
                                    >
                                      Delete
                                    </button>
                                  )}
                                  {onViewProfile && (
                                    <button
                                      className={`${styles.adminToggle} ${styles.detailProfileBtn}`}
                                      onClick={() => onViewProfile(u.username)}
                                      title={`View @${u.username}'s profile`}
                                    >
                                      View profile ↗
                                    </button>
                                  )}
                                </>
                              }
                            >
                              {/* The evidence the buttons above are decided on:
                                  what has been done to this account, and by
                                  whom, fetched when the row is opened. */}
                              <UserAuditHistory userId={u.id} />
                            </DetailPanel>
                          </DetailRow>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              {filteredUsers.length === 0 && (
                <div className={styles.emptyResult}>
                  {query.trim()
                    ? `No ${userFilter === 'all' ? '' : `${USER_FILTER_LABELS[userFilter].toLowerCase()} `}users match "${query}"`
                    : `No users under ${USER_FILTER_LABELS[userFilter]}`}
                </div>
              )}
            </div>
          )}

          {/* Opened from a report alert: one report, and the way back to the
              queue. Fetched by id, so it works whether or not the report is
              still open and however far down the list it has slid. */}
          {tab === 'reports' && focusReportId && (
            <div className={styles.body}>
              <button className={styles.backToQueue} onClick={() => navigate(adminPathFor('reports'))}>
                ← Back to the queue
              </button>
              {focused === null && <div className={styles.emptyResult}>Loading report…</div>}
              {focused === 'missing' && (
                <div className={styles.emptyResult}>
                  This report no longer exists. It may have been removed along with the account
                  that filed it.
                </div>
              )}
              {focused && focused !== 'missing' && (
                <div className={styles.reportList}>
                  <ReportCard
                    report={focused}
                    busy={busyId === focused.id}
                    threadOpen={threadFor === focused.id}
                    onToggleThread={() => setThreadFor(t => (t === focused.id ? null : focused.id))}
                    onResolve={resolveReport}
                    onViewProfile={onViewProfile}
                    onRemoveComment={removeThreadComment}
                  />
                </div>
              )}
            </div>
          )}

          {tab === 'reports' && !focusReportId && (
            <div className={styles.body}>
              <input
                className={styles.searchInput}
                type="text"
                placeholder="Search by person, reason or content…"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />

              {/* A row of filters, not a row of tabs: tablist promises
                  arrow-key navigation between panes, and these narrow one list
                  the way every other chip row here does. */}
              <div className={styles.filterRow} role="group" aria-label="Report status">
                {(['open', 'resolved', 'dismissed', 'all'] as const).map(f => (
                  <button
                    key={f}
                    aria-pressed={reportFilter === f}
                    className={`${styles.filterChip} ${reportFilter === f ? styles.filterChipActive : ''}`}
                    onClick={() => setReportFilter(f)}
                  >
                    {f === 'all' ? 'All' : f[0].toUpperCase() + f.slice(1)}
                    {f === 'open' && openReports > 0 && <span className={styles.filterCount}>{openReports}</span>}
                  </button>
                ))}
              </div>

              <div className={styles.tableNote}>
                Search and the chips look at the reports loaded so far — use
                "Load older" to widen both. Closing a report records your
                judgement and nothing else. To act on the content itself -
                remove a comment, unpublish a post, ban an account - use the
                Comments, Posts or Users tab; each writes its own entry in the
                audit log.
              </div>

              <div className={styles.reportList}>
                {filteredReports.map(r => (
                  <ReportCard
                    key={r.id}
                    report={r}
                    busy={busyId === r.id}
                    threadOpen={threadFor === r.id}
                    onToggleThread={() => setThreadFor(t => (t === r.id ? null : r.id))}
                    onResolve={resolveReport}
                    onViewProfile={onViewProfile}
                    onRemoveComment={removeThreadComment}
                  />
                ))}
              </div>

              {filteredReports.length === 0 && (
                <div className={styles.emptyResult}>
                  {query
                    ? `No reports match "${query}"`
                    : reportFilter === 'open'
                      ? 'Nothing waiting - the queue is clear'
                      : `No ${reportFilter === 'all' ? '' : reportFilter + ' '}reports`}
                </div>
              )}
              {reportCursor && !query && (
                <button className={styles.moreBtn} disabled={reportsLoadingMore} onClick={loadMoreReports}>
                  {reportsLoadingMore ? 'Loading…' : 'Load older reports'}
                </button>
              )}
            </div>
          )}

          {tab === 'comments' && (
            <div className={styles.body}>
              <input
                className={styles.searchInput}
                type="text"
                placeholder="Search by author, article or text…"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
              <FilterChips
                labels={COMMENT_FILTER_LABELS}
                active={commentFilter}
                counts={commentFilterCounts}
                onPick={setCommentFilter}
              />
              <div className={styles.tableNote}>
                Newest first, every visibility — "Load older" goes further back.
                Search and the chips look at what is loaded. Deleting a comment
                with replies leaves a “[deleted]” placeholder so the thread survives.
              </div>
              {/* Opening a row was already how you read the conversation a
                  comment sits in; now it is also where the rest of the row went.
                  Merging the two is the whole reason this tab got shorter - the
                  thread was a second expansion behind a button in a column that
                  had scrolled off the screen, so the panel and the thread are
                  one thing you open rather than two. */}
              <table className={`${styles.table} ${styles.expandable}`}>
                <thead>
                  <tr>
                    <th className={styles.expandCol}><span className={styles.srOnly}>Details</span></th>
                    <SortableTh label="Author" sortKey="author" active={commentSort} dir={commentDir} onSort={sortCommentsBy} />
                    <th>Comment</th>
                    <th className={styles.dropNarrow}>On</th>
                    <SortableTh label="Replies" sortKey="replies" active={commentSort} dir={commentDir} onSort={sortCommentsBy} className={`${styles.num} ${styles.dropNarrow}`} />
                    <SortableTh label="Posted" sortKey="posted" active={commentSort} dir={commentDir} onSort={sortCommentsBy} />
                  </tr>
                </thead>
                <tbody>
                  {filteredComments.map(c => {
                    const open = openCommentId === c.id;
                    const toggle = () => {
                      setOpenCommentId(id => (id === c.id ? null : c.id));
                      setConfirmDeleteId(null);
                      // The composer belongs to the row it was opened on;
                      // moving to another row closes it rather than carrying
                      // half-typed text into a different thread.
                      setReplyForId(null);
                      setReplyBody('');
                    };
                    return (
                      <Fragment key={c.id}>
                        <tr
                          className={`${c.deleted ? styles.bannedRow : ''} ${open ? styles.rowOpen : ''}`}
                          onClick={toggle}
                        >
                          <ExpandCell open={open} label={`${c.author}'s comment`} />
                          <td className={styles.userCell} onClick={e => e.stopPropagation()}>
                            <Handle username={c.author} onView={onViewProfile} />
                          </td>
                          <td className={styles.snippetCell}>
                            {c.deleted
                              ? <span className={styles.mutedText}>[deleted]</span>
                              : (
                                <>
                                  {c.title && <span className={styles.snippetTitle}>{c.title}</span>}
                                  <span className={styles.snippetBody}>{c.snippet || '-'}</span>
                                </>
                              )}
                            {/* The marks that were columns. Visibility is here
                                rather than in the panel because it is the one
                                thing on a moderation row you read before you
                                read the text. */}
                            {c.isReply && <span className={styles.replyBadge}>reply</span>}
                            <VisibilityChip visibility={c.visibility} />
                            {c.edits > 0 && (
                              <span className={styles.editBadge} title={`Edited ${c.edits} ${c.edits === 1 ? 'time' : 'times'}`}>
                                edited
                              </span>
                            )}
                            {/* What the AI screen thought, when it thought
                                something worth a mark: review and hide only —
                                an allow is the boring majority, and a chip row
                                full of it would teach everyone to ignore it. */}
                            {c.screening && (c.screening.verdict === 'review' || c.screening.verdict === 'hide') && (
                              <span
                                className={`${styles.aiBadge} ${c.screening.verdict === 'hide' ? styles.aiHide : styles.aiReview}`}
                                title={[
                                  `AI screen: ${c.screening.verdict}`,
                                  c.screening.category,
                                  c.screening.confidence > 0 ? `${Math.round(c.screening.confidence * 100)}% confidence` : '',
                                  c.screening.reason,
                                ].filter(Boolean).join(' · ')}
                              >
                                AI: {c.screening.verdict}
                              </span>
                            )}
                            {c.hidden && (
                              <span
                                className={styles.hiddenBadge}
                                title={c.hiddenReason ? `Hidden — ${c.hiddenReason}` : 'Hidden by moderation'}
                              >
                                hidden
                              </span>
                            )}
                            {/* The truthful count: open reports naming this
                                comment, server-side. Not the highlight mark
                                this tab used to borrow from the Reports tab. */}
                            {c.openReports > 0 && (
                              <span
                                className={styles.reportedBadge}
                                title={`${c.openReports} open report${c.openReports === 1 ? '' : 's'} name this comment`}
                              >
                                reported{c.openReports > 1 ? ` ×${c.openReports}` : ''}
                              </span>
                            )}
                          </td>
                          <td className={`${styles.emailCell} ${styles.dropNarrow}`} onClick={e => e.stopPropagation()}>
                            <a className={styles.link} href={c.articleUrl} target="_blank" rel="noreferrer noopener">
                              {c.articleTitle || c.articleUrl}
                            </a>
                          </td>
                          <td className={`${styles.num} ${styles.dropNarrow}`}>{c.replies}</td>
                          <td title={new Date(c.createdAt).toLocaleString()}>{relativeDate(c.createdAt)}</td>
                        </tr>
                        {open && (
                          <DetailRow>
                            <DetailPanel
                              facts={[
                                {
                                  label: 'On',
                                  value: (
                                    <a className={styles.link} href={c.articleUrl} target="_blank" rel="noreferrer noopener">
                                      {c.articleTitle || c.articleUrl}
                                    </a>
                                  ),
                                },
                                { label: 'Visibility', value: <VisibilityChip visibility={c.visibility} /> },
                                { label: 'Replies', value: c.replies },
                                { label: 'Edits', value: c.edits },
                                // The screen's whole answer in one line: the
                                // verdict with its category and confidence, or
                                // the failure when there is no verdict — both
                                // are things a moderator deciding what to do
                                // with this comment needs to have read.
                                ...(c.screening ? [{
                                  label: 'AI screen',
                                  value: (
                                    <span title={c.screening.reason || undefined}>
                                      {c.screening.verdict
                                        ? [
                                            c.screening.verdict,
                                            c.screening.category,
                                            c.screening.confidence > 0 ? `${Math.round(c.screening.confidence * 100)}%` : '',
                                            c.screening.reason,
                                          ].filter(Boolean).join(' · ')
                                        : `${c.screening.status} — ${c.screening.reason}`}
                                      {' · '}{relativeDate(c.screening.at)}
                                    </span>
                                  ),
                                }] : []),
                                ...(c.hidden ? [{
                                  label: 'Hidden',
                                  value: <span title={c.hiddenReason || undefined}>{c.hiddenReason || 'by moderation'}</span>,
                                }] : []),
                                ...(c.openReports > 0 ? [{
                                  label: 'Open reports',
                                  value: `${c.openReports} — see the Reports tab`,
                                }] : []),
                                { label: 'Posted', value: new Date(c.createdAt).toLocaleString() },
                                ...(c.updatedAt !== c.createdAt
                                  ? [{ label: 'Last edited', value: new Date(c.updatedAt).toLocaleString() }]
                                  : []),
                              ]}
                              actions={c.deleted ? (
                                <span className={styles.mutedText}>Already removed</span>
                              ) : (
                                <>
                                  {/* The reversible pair, in the order the
                                      decision runs: restore when hidden (the
                                      approve), hide when not. No confirm on
                                      either — both are undoable, and a confirm
                                      dialog on the safe action conditions
                                      people to click through the one on the
                                      unsafe action. */}
                                  {c.hidden ? (
                                    <button
                                      className={styles.adminToggle}
                                      onClick={() => setCommentHidden(c, false)}
                                      disabled={busyId === c.id}
                                      title="Restore this comment — it goes back to everyone who could see it before, intact"
                                    >
                                      Restore
                                    </button>
                                  ) : (
                                    <button
                                      className={styles.adminToggle}
                                      onClick={() => setCommentHidden(c, true)}
                                      disabled={busyId === c.id}
                                      title="Hide reversibly — readers stop seeing it, and you can restore it any time. Nothing is deleted."
                                    >
                                      Hide
                                    </button>
                                  )}
                                  {confirmDeleteId === c.id ? (
                                    <>
                                      <button
                                        className={`${styles.adminToggle} ${styles.deleteConfirmBtn}`}
                                        onClick={() => deleteComment(c)}
                                        disabled={busyId === c.id}
                                      >
                                        {c.replies > 0 ? 'Remove the text' : 'Delete for good'}
                                      </button>
                                      <button className={styles.adminToggle} onClick={() => setConfirmDeleteId(null)}>
                                        Cancel
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      className={`${styles.adminToggle} ${styles.banBtn}`}
                                      onClick={() => setConfirmDeleteId(c.id)}
                                      disabled={busyId === c.id}
                                      title={c.replies > 0
                                        ? 'Remove the content; the thread below it is kept'
                                        : 'Permanently delete this comment'}
                                    >
                                      Delete
                                    </button>
                                  )}
                                  <button
                                    className={styles.adminToggle}
                                    onClick={() => setReplyForId(id => (id === c.id ? null : c.id))}
                                    disabled={busyId === c.id || c.hidden}
                                    title={c.hidden
                                      ? 'Restore the comment before replying to it'
                                      : `Reply to @${c.author} as @${currentUsername}`}
                                  >
                                    {replyForId === c.id ? 'Close reply' : 'Reply'}
                                  </button>
                                </>
                              )}
                            >
                              {/* The composer, above the thread it posts into.
                                  Disabled on hidden comments because a reply
                                  under a hidden parent reads as an orphan to
                                  everyone else — the server refuses it too. */}
                              {replyForId === c.id && !c.deleted && !c.hidden && (
                                <div className={styles.replyBox}>
                                  <textarea
                                    className={styles.replyInput}
                                    value={replyBody}
                                    onChange={e => setReplyBody(e.target.value)}
                                    rows={3}
                                    maxLength={5000}
                                    placeholder={`Reply to @${c.author}…`}
                                  />
                                  <div className={styles.replyActions}>
                                    <button
                                      className={`${styles.adminToggle} ${styles.replyPostBtn}`}
                                      onClick={() => sendReply(c)}
                                      disabled={busyId === c.id || !replyBody.trim()}
                                    >
                                      {busyId === c.id ? 'Posting…' : 'Post reply'}
                                    </button>
                                    <button
                                      className={styles.adminToggle}
                                      onClick={() => { setReplyForId(null); setReplyBody(''); }}
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                  <span className={styles.replyHint}>
                                    Posted as @{currentUsername} in the thread’s own visibility. The AI screen
                                    and the explore triggers do not see it — a moderator’s word is not new
                                    discussion.
                                  </span>
                                </div>
                              )}
                              {/* Loaded with the panel, which is also why the
                                  panel is worth opening on a tombstone: what the
                                  removed comment was answering is often the whole
                                  question. The nonce refetches it after a hide,
                                  a restore or a posted reply — the three things
                                  done from here that change what the thread says. */}
                              <CommentThread
                                commentId={c.id}
                                url={c.articleUrl}
                                highlightId={c.id}
                                reloadKey={threadNonce}
                                onViewProfile={onViewProfile}
                                onRemove={removeThreadComment}
                              />
                            </DetailPanel>
                          </DetailRow>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              {filteredComments.length === 0 && (
                <div className={styles.emptyResult}>
                  {query.trim()
                    ? `No comments match "${query}"`
                    : commentFilter === 'all' ? 'No comments yet'
                    : `No ${COMMENT_FILTER_LABELS[commentFilter].toLowerCase()} comments`}
                </div>
              )}
              {commentsCursor && (
                <button className={styles.moreBtn} disabled={commentsLoadingMore} onClick={() => void loadMoreComments()}>
                  {commentsLoadingMore ? 'Loading…' : 'Load older comments'}
                </button>
              )}
            </div>
          )}

          {tab === 'blog' && (
            <div className={styles.body}>
              <input
                className={styles.searchInput}
                type="text"
                placeholder="Search by author, title or excerpt…"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
              <FilterChips
                labels={POST_FILTER_LABELS}
                active={postFilter}
                counts={postFilterCounts}
                onPick={setPostFilter}
              />
              <div className={styles.tableNote}>
                Newest first, drafts included - a draft is a post with
                private visibility. "Load older" goes further back. Unpublishing
                sets it back to private; the author’s content is left intact.
              </div>
              <table className={`${styles.table} ${styles.expandable}`}>
                <thead>
                  <tr>
                    <th className={styles.expandCol}><span className={styles.srOnly}>Details</span></th>
                    <SortableTh label="Author" sortKey="author" active={postSort} dir={postDir} onSort={sortPostsBy} />
                    <SortableTh label="Post" sortKey="title" active={postSort} dir={postDir} onSort={sortPostsBy} />
                    <SortableTh label="Comments" sortKey="comments" active={postSort} dir={postDir} onSort={sortPostsBy} className={`${styles.num} ${styles.dropNarrow}`} />
                    <SortableTh label="Updated" sortKey="updated" active={postSort} dir={postDir} onSort={sortPostsBy} />
                  </tr>
                </thead>
                <tbody>
                  {filteredPosts.map(p => {
                    const open = openPostId === p.id;
                    const draft = p.visibility === 'private';
                    return (
                      <Fragment key={p.id}>
                        <tr
                          className={open ? styles.rowOpen : ''}
                          onClick={() => setOpenPostId(id => (id === p.id ? null : p.id))}
                        >
                          <ExpandCell open={open} label={p.title} />
                          <td className={styles.userCell} onClick={e => e.stopPropagation()}>
                            <Handle username={p.author} onView={onViewProfile} />
                          </td>
                          <td className={styles.snippetCell}>
                            {/* The title is the link out to the post, so it
                                keeps its own click; the rest of the row opens
                                the panel. */}
                            <a
                              className={`${styles.link} ${styles.snippetTitle}`}
                              href={p.url}
                              target="_blank"
                              rel="noreferrer noopener"
                              onClick={e => e.stopPropagation()}
                            >
                              {p.title}
                            </a>
                            <span className={styles.snippetBody}>{p.excerpt || '-'}</span>
                            <VisibilityChip visibility={p.visibility} />
                            {!p.commentsEnabled && (
                              <span className={styles.editBadge} title="Comments are turned off for this post">
                                comments off
                              </span>
                            )}
                          </td>
                          <td className={`${styles.num} ${styles.dropNarrow}`}>
                            {p.commentsEnabled ? p.comments : <span className={styles.mutedText}>-</span>}
                          </td>
                          <td title={new Date(p.updatedAt).toLocaleString()}>{relativeDate(p.updatedAt)}</td>
                        </tr>
                        {open && (
                          <DetailRow>
                            <DetailPanel
                              facts={[
                                { label: 'Visibility', value: <VisibilityChip visibility={p.visibility} /> },
                                {
                                  label: 'Published',
                                  value: draft
                                    ? <span className={styles.mutedText}>never - still a draft</span>
                                    : formatDate(p.publishedAt),
                                },
                                { label: 'Updated', value: new Date(p.updatedAt).toLocaleString() },
                                {
                                  label: 'Comments',
                                  value: p.commentsEnabled
                                    ? p.comments
                                    : <span className={styles.mutedText}>turned off</span>,
                                },
                                {
                                  label: 'Address',
                                  value: (
                                    <a className={`${styles.link} ${styles.monoValue}`} href={p.url} target="_blank" rel="noreferrer noopener">
                                      /{p.slug}
                                    </a>
                                  ),
                                },
                              ]}
                              actions={
                                <button
                                  className={`${styles.adminToggle} ${styles.banBtn}`}
                                  onClick={() => unpublishPost(p)}
                                  disabled={draft || busyId === p.id}
                                  title={draft
                                    ? 'Already private'
                                    : 'Set back to private - removes it from public view without deleting it'}
                                >
                                  Unpublish
                                </button>
                              }
                            />
                          </DetailRow>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              {filteredPosts.length === 0 && (
                <div className={styles.emptyResult}>
                  {query.trim()
                    ? `No posts match "${query}"`
                    : postFilter === 'all' ? 'No posts yet'
                    : `No ${POST_FILTER_LABELS[postFilter].toLowerCase()} posts`}
                </div>
              )}
              {postsCursor && (
                <button className={styles.moreBtn} disabled={postsLoadingMore} onClick={() => void loadMorePosts()}>
                  {postsLoadingMore ? 'Loading…' : 'Load older posts'}
                </button>
              )}
            </div>
          )}

          {/* Mounted only while its tab is open, so it fetches its own data on
              open and drops it on leave. Unlike the tabs above, none of this
              panel's state belongs to AdminPage — it owns its list, its form
              and its errors. */}
          {tab === 'ai' && <AiTasksPanel />}

          {tab === 'feeds' && (
            <div className={styles.body}>
              {/* Three sections, narrowing as you go: what is broken, what
                  exists, and what actually happened. The last is the one the
                  other two can't answer - a feed with no errors and no recent
                  check isn't healthy, it isn't being polled. */}
              <div className={styles.sectionTitle}>
                Feed health
                <span className={styles.sectionNote}>
                  {feedTotals.healthy} of {feedTotals.total} feeds fetching normally
                </span>
              </div>
              {feedHealth.length === 0 ? (
                <div className={styles.emptyResult}>Every feed fetched successfully on its last check</div>
              ) : (
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Feed</th>
                      <th>Failures</th>
                      <th>Last error</th>
                      <th>Last worked</th>
                      <th><span className={styles.srOnly}>Action</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {feedHealth.map(f => (
                      <tr key={f.id}>
                        <td className={styles.emailCell}>
                          <a className={styles.errorLink} href={f.url} target="_blank" rel="noopener noreferrer">
                            {f.title || f.url}
                          </a>
                          {f.title && <div className={styles.mutedText}>{f.url}</div>}
                        </td>
                        <td>
                          {/* Marked once it has been reported to the admins, so
                              the row and the bell agree about what counts. */}
                          <span className={f.alerting ? styles.auditDestructive : styles.auditAction}>
                            {f.consecutiveFailures} in a row
                          </span>
                        </td>
                        {/* Wraps rather than clips. This cell used to be an
                            .emailCell - 170px with an ellipsis - which cut
                            every message off at about four words and left the
                            part naming the actual fault permanently unread.
                            The error is the only column here an admin can't
                            reconstruct from somewhere else, so it gets the room.

                            §4.6 asked for nowrap; what it was guarding against
                            is a table that shivers row to row, which the fixed
                            widths below already do - while two clamped lines
                            keep more of the fault legible than one did, and the
                            title still carries all of it. */}
                        <td className={styles.errorCell}>
                          <span className={styles.mutedText} title={f.lastError || undefined}>
                            {f.lastError || '-'}
                          </span>
                          {f.lastErrorAt && (
                            <div className={styles.mutedText} title={new Date(f.lastErrorAt).toLocaleString()}>
                              {relativeTime(f.lastErrorAt)}
                            </div>
                          )}
                        </td>
                        <td title={f.lastSuccessAt ? new Date(f.lastSuccessAt).toLocaleString() : undefined}>
                          {/* No success ever recorded is a different problem
                              from one that stopped working - most likely a URL
                              that was never a feed. */}
                          {f.lastSuccessAt
                            ? relativeTime(f.lastSuccessAt)
                            : <span className={styles.mutedText}>never</span>}
                        </td>
                        <td className={styles.healthAct}>
                          {/* The board's implied affordance, made real: the
                              scheduler owns the cadence, this crank is the
                              exception an admin takes for the row they are
                              staring at. POST /admin/feeds/:id/retry runs the
                              refresher's own primitive and reads the row back. */}
                          <button
                            type="button"
                            className={styles.retryBtn}
                            disabled={retryingFeedId !== null}
                            onClick={() => retryFeed(f.id)}
                          >
                            {retryingFeedId === f.id ? 'Retrying…' : 'Retry'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {/* ── Every feed, searchable ─────────────────────────────────
                  The health table above only lists what is currently broken,
                  which leaves the more common question unanswered: is this URL
                  even here, who subscribes to it, and when was it last read. */}
              <div className={styles.sectionTitle}>
                All feeds
                <span className={styles.sectionNote}>
                  {feedListTotal} {feedListTotal === 1 ? 'feed' : 'feeds'}
                  {feedSearch.trim() || feedFilter !== 'all' ? ' matching' : ' polled by this instance'}
                </span>
              </div>
              <input
                className={styles.searchInput}
                type="text"
                placeholder="Search every feed by address or title…"
                value={feedSearch}
                onChange={e => setFeedSearch(e.target.value)}
              />
              {/* No counts on these: the list is filtered and paged on the
                  server, so this browser has never seen the whole of it and any
                  number here would describe the page rather than the instance. */}
              <FilterChips labels={FEED_STATUS_LABELS} active={feedFilter} onPick={setFeedFilter} />
              <div className={styles.tableNote}>
                Feeds are shared: one fetch serves every subscriber, and two spellings
                of the same address are one feed here. A dormant feed is one nobody has
                opened in {dormantAfterDays} days - the scheduler stops polling it until
                someone does, so a stale "last checked" on those is by design, not a fault.
                {' '}A feed that fails {disableAfterFailures} times in a row switches itself
                off and stops being fetched; nothing is ever deleted automatically, so
                switching one back on is all it takes to retry.
              </div>
              <table className={`${styles.table} ${styles.expandable}`}>
                <thead>
                  <tr>
                    <th className={styles.expandCol}><span className={styles.srOnly}>Details</span></th>
                    {/* Sorting happens on the server, so these order the whole
                        list rather than the loaded page. */}
                    <SortableTh label="Feed" sortKey="title" active={feedSort} dir={feedDir} onSort={sortFeedsBy} />
                    <SortableTh label="Subscribers" sortKey="subscribers" active={feedSort} dir={feedDir} onSort={sortFeedsBy} className={`${styles.num} ${styles.dropNarrow}`} />
                    <SortableTh label="Articles" sortKey="articles" active={feedSort} dir={feedDir} onSort={sortFeedsBy} className={`${styles.num} ${styles.dropNarrow}`} />
                    <SortableTh label="Last checked" sortKey="checked" active={feedSort} dir={feedDir} onSort={sortFeedsBy} />
                  </tr>
                </thead>
                <tbody>
                  {feedList.map(f => {
                    const open = openFeedId === f.id;
                    // Why it is off. The three reasons need different responses,
                    // and "blocked" in particular is not a fault to investigate.
                    const offReason = f.disabledAt
                      ? (f.disabledReason === 'blocked' ? 'blocked'
                        : f.disabledReason === 'manual' ? 'switched off'
                        : 'off after repeated failures')
                      : null;
                    return (
                      <Fragment key={f.id}>
                        <tr
                          className={`${f.disabledAt ? styles.rowInactive : ''} ${open ? styles.rowOpen : ''}`}
                          onClick={() => {
                            setOpenFeedId(id => (id === f.id ? null : f.id));
                            // A half-confirmed delete belongs to the row it was
                            // started in, same as every other confirm here.
                            setConfirmFeedDelete(null);
                          }}
                        >
                          <ExpandCell open={open} label={f.title || f.url} />
                          <td className={styles.snippetCell}>
                            <a
                              className={`${styles.errorLink} ${styles.snippetTitle}`}
                              href={f.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={e => e.stopPropagation()}
                            >
                              {f.title || f.url}
                            </a>
                            {/* The state marks that were three columns. A
                                healthy feed carries none of them, which is what
                                makes the ones that do stand out. */}
                            {offReason && <span className={styles.offBadge}>{offReason}</span>}
                            {!f.disabledAt && f.consecutiveFailures > 0 && (
                              <span className={styles.offBadge} title={f.lastError || undefined}>
                                failing ×{f.consecutiveFailures}
                              </span>
                            )}
                            {f.dormant && (
                              <span className={styles.editBadge} title={`Nobody has opened this in ${dormantAfterDays} days, so it isn't being polled`}>
                                dormant
                              </span>
                            )}
                          </td>
                          <td className={`${styles.num} ${styles.dropNarrow}`}>{f.subscribers}</td>
                          <td className={`${styles.num} ${styles.dropNarrow}`}>{f.items}</td>
                          <td title={f.lastCheckedAt ? new Date(f.lastCheckedAt).toLocaleString() : undefined}>
                            {relativeTime(f.lastCheckedAt)}
                          </td>
                        </tr>
                        {open && (
                          <DetailRow>
                            <DetailPanel
                              facts={[
                                {
                                  label: 'Address',
                                  value: (
                                    <a className={`${styles.errorLink} ${styles.monoValue}`} href={f.url} target="_blank" rel="noopener noreferrer">
                                      {f.url}
                                    </a>
                                  ),
                                },
                                { label: 'Subscribers', value: f.subscribers },
                                { label: 'Articles', value: f.items },
                                {
                                  label: 'Failures in a row',
                                  value: f.consecutiveFailures || '0',
                                  danger: f.consecutiveFailures > 0,
                                },
                                {
                                  label: 'Last success',
                                  value: f.lastSuccessAt
                                    ? new Date(f.lastSuccessAt).toLocaleString()
                                    : <span className={styles.mutedText}>never</span>,
                                },
                                ...(f.lastError && f.disabledReason !== 'blocked'
                                  ? [{ label: 'Last error', value: f.lastError, danger: true }]
                                  : []),
                              ]}
                              actions={
                                <>
                                  {/* Narrows the log below to this feed - the
                                      fastest way to tell a feed that is quiet
                                      from one that is stuck. */}
                                  <button className={styles.adminToggle} onClick={() => setFeedLogFor(f)}>
                                    History
                                  </button>
                                  <button
                                    className={styles.adminToggle}
                                    disabled={feedBusy === f.id}
                                    onClick={() => feedAction(f, f.disabledAt ? 'enable' : 'disable')}
                                  >
                                    {f.disabledAt ? 'Switch on' : 'Switch off'}
                                  </button>
                                  {confirmFeedDelete === f.id ? (
                                    <>
                                      <button
                                        className={`${styles.adminToggle} ${styles.deleteConfirmBtn}`}
                                        disabled={feedBusy === f.id}
                                        onClick={() => void feedAction(f, 'delete')}
                                      >
                                        Delete for good
                                      </button>
                                      <button
                                        className={styles.adminToggle}
                                        onClick={() => setConfirmFeedDelete(null)}
                                      >
                                        Cancel
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      className={`${styles.adminToggle} ${styles.banBtn}`}
                                      disabled={feedBusy === f.id}
                                      onClick={() => setConfirmFeedDelete(f.id)}
                                    >
                                      Delete
                                    </button>
                                  )}
                                </>
                              }
                            >
                              {/* The consequence, in the row that carries it,
                                  instead of a browser dialog that can't say it. */}
                              {confirmFeedDelete === f.id && (
                                <div className={styles.confirmNote}>
                                  Delete <strong>{f.title || f.url}</strong>? This removes the feed and its
                                  stored articles. Anyone subscribed keeps the subscription, and the feed will
                                  be recreated if they open it again — switch it off instead if you want it to
                                  stay gone without the delete.
                                </div>
                              )}
                            </DetailPanel>
                          </DetailRow>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              {feedList.length === 0 && (
                <div className={styles.emptyResult}>
                  {feedSearch.trim()
                    ? `No feeds match "${feedSearch.trim()}"`
                    : feedFilter === 'failing'
                      ? 'No feed is currently failing'
                      : feedFilter === 'dormant'
                        ? 'Every feed has been opened recently'
                        : feedFilter === 'disabled'
                          ? 'No feed has been switched off'
                          : feedFilter === 'blocked'
                            ? 'No feed is blocked by a domain rule'
                            : feedFilter === 'healthy'
                              ? 'No feed is currently healthy'
                              : 'No feeds yet'}
                </div>
              )}
              {feedListNext !== null && (
                <button className={styles.moreBtn} disabled={feedListLoadingMore} onClick={loadMoreFeeds}>
                  {feedListLoadingMore ? 'Loading…' : `Load more feeds (${feedListTotal - feedList.length} left)`}
                </button>
              )}

              {/* ── Blocked domains ────────────────────────────────────────
                  Hosts this instance refuses to poll. A rule stops new
                  subscriptions *and* switches off what is already stored -
                  otherwise blocking a domain would only close the front door
                  while the server carried on fetching it. */}
              <div className={styles.sectionTitle}>
                Blocked domains
                <span className={styles.sectionNote}>
                  {blockedDomains.length} {blockedDomains.length === 1 ? 'rule' : 'rules'}
                </span>
              </div>
              <div className={styles.tableNote}>
                <strong>example.com</strong> blocks that domain and everything under it
                (news.example.com), but never notexample.com. <strong>.xyz</strong> — with the
                leading dot — blocks a whole domain extension. Adding a rule switches off the
                feeds already stored that match it; removing one asks whether to bring them back.
              </div>
              <form className={styles.blockForm} onSubmit={addBlockedDomain}>
                <input
                  className={styles.searchInput}
                  type="text"
                  placeholder="example.com or .xyz"
                  value={blockPattern}
                  onChange={e => { setBlockPattern(e.target.value); setBlockError(''); }}
                />
                <input
                  className={styles.searchInput}
                  type="text"
                  placeholder="Why (optional)"
                  value={blockNote}
                  onChange={e => setBlockNote(e.target.value)}
                  maxLength={200}
                />
                <button className={styles.moreBtn} type="submit" disabled={blockBusy || !blockPattern.trim()}>
                  {blockBusy ? 'Working…' : 'Block'}
                </button>
              </form>
              {blockError && <div className={styles.error}>{blockError}</div>}
              {orphanedBlocks > 0 && (
                <div className={styles.tableNote}>
                  {orphanedBlocks} {orphanedBlocks === 1 ? 'feed is' : 'feeds are'} still switched off by a rule
                  that has since been removed. Removing a rule doesn't revive them on its own — use the
                  "Blocked" filter above and switch on the ones you want back.
                </div>
              )}
              {blockedDomains.length === 0 ? (
                <div className={styles.emptyResult}>No domains are blocked</div>
              ) : (
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Pattern</th>
                      <th>Covers</th>
                      <th>Feeds</th>
                      <th>Added</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {blockedDomains.map(r => (
                      <tr key={r.id}>
                        <td className={styles.emailCell}>
                          {r.pattern}
                          {r.note && <div className={styles.mutedText}>{r.note}</div>}
                        </td>
                        <td className={styles.mutedText}>
                          {r.kind === 'suffix' ? 'the extension' : 'the domain and subdomains'}
                        </td>
                        {/* The count is what says whether the pattern did what
                            was meant - a rule matching nothing usually means it
                            was typed slightly wrong. */}
                        <td>{r.feeds}</td>
                        <td title={new Date(r.createdAt).toLocaleString()}>
                          {relativeTime(r.createdAt)}
                          {r.createdByUsername && (
                            <div className={styles.mutedText}>by {r.createdByUsername}</div>
                          )}
                        </td>
                        <td>
                          {/* Two outcomes, named as buttons instead of asked as
                              two dialogs in a row: "unblock?" and "and revive
                              its feeds?" used to share one Cancel, so half the
                              time it meant the other thing. */}
                          {confirmUnblock === r.id ? (
                            <div className={styles.unblockRow}>
                              {r.feeds > 0 && (
                                <button
                                  className={styles.traceToggle}
                                  disabled={blockBusy}
                                  onClick={() => void removeBlockedDomain(r, true)}
                                  title="Remove the rule and start fetching its feeds again"
                                >
                                  Unblock &amp; revive {r.feeds} {r.feeds === 1 ? 'feed' : 'feeds'}
                                </button>
                              )}
                              <button
                                className={styles.traceToggle}
                                disabled={blockBusy}
                                onClick={() => void removeBlockedDomain(r, false)}
                                title={r.feeds > 0
                                  ? 'Remove the rule; its feeds stay switched off'
                                  : 'Remove the rule; new subscriptions to it are allowed again'}
                              >
                                {r.feeds > 0 ? 'Unblock, keep off' : 'Unblock'}
                              </button>
                              <button
                                className={styles.traceToggle}
                                disabled={blockBusy}
                                onClick={() => setConfirmUnblock(null)}
                              >
                                {r.feeds > 0 ? 'Keep blocked' : 'Cancel'}
                              </button>
                            </div>
                          ) : (
                            <button
                              className={styles.traceToggle}
                              disabled={blockBusy}
                              onClick={() => setConfirmUnblock(r.id)}
                            >
                              Unblock
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {/* ── The refresh log ────────────────────────────────────────
                  Successes and 304s included, deliberately. A log of failures
                  can only say what broke; this one also says the refresher ran,
                  which is what you need when a feed looks frozen. */}
              <div className={styles.sectionTitle}>
                {feedLogFor ? 'Refresh log for this feed' : 'Refresh log'}
                <span className={styles.sectionNote}>
                  {feedLogFor
                    ? (feedLogFor.title || feedLogFor.url)
                    : `${feedLogSummary.success + feedLogSummary.unchanged + feedLogSummary.failed} checks in the last 24 hours`}
                </span>
              </div>
              <div className={styles.filterRow}>
                {(['all', 'success', 'unchanged', 'failed'] as const).map(o => (
                  <button
                    key={o}
                    className={`${styles.filterChip} ${feedLogOutcome === o ? styles.filterChipActive : ''}`}
                    onClick={() => setFeedLogOutcome(o)}
                  >
                    {o === 'all' ? 'All' : o === 'success' ? 'Updated' : o === 'unchanged' ? 'No change' : 'Failed'}
                    {/* Tallies are the last 24 hours across every feed, so they
                        stay the same when the log is narrowed to one - they
                        describe the instance, not the rows below. */}
                    <span className={styles.errorCount}>
                      {o === 'all'
                        ? feedLogSummary.success + feedLogSummary.unchanged + feedLogSummary.failed
                        : feedLogSummary[o]}
                    </span>
                  </button>
                ))}
                {feedLogFor && (
                  <button className={styles.filterChip} onClick={() => setFeedLogFor(null)}>
                    ✕ Show every feed
                  </button>
                )}
              </div>
              <div className={styles.tableNote}>
                One line per attempt, newest first. "No change" is a 304 - the feed was
                reached and had nothing new, which is most of a healthy day's work.
                Entries older than {feedLogRetentionDays} days are removed automatically.
              </div>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Feed</th>
                    <th>Result</th>
                    <th>Took</th>
                    <th>Articles</th>
                  </tr>
                </thead>
                <tbody>
                  {feedLog.map(e => (
                    <tr key={e.id}>
                      <td title={new Date(e.createdAt).toLocaleString()}>{relativeTime(e.createdAt)}</td>
                      <td className={styles.emailCell}>
                        <a className={styles.errorLink} href={e.feedUrl} target="_blank" rel="noopener noreferrer">
                          {e.feedTitle || e.feedUrl}
                        </a>
                      </td>
                      <td>
                        <span className={e.outcome === 'failed' ? styles.auditDestructive : styles.auditAction}>
                          {e.outcome === 'success' ? 'Updated' : e.outcome === 'unchanged' ? 'No change' : 'Failed'}
                          {/* Blank for our own blog feeds, which never go over
                              HTTP - so there is no status to report. */}
                          {e.status !== null && ` ${e.status}`}
                        </span>
                      </td>
                      <td>{formatDuration(e.durationMs)}</td>
                      <td className={styles.emailCell}>
                        {e.outcome === 'failed'
                          ? <span className={styles.mutedText}>{e.error || 'reason not recorded'}</span>
                          : e.items !== null
                            ? <>{e.items} items{e.newItems ? `, ${e.newItems} new` : ''}</>
                            : <span className={styles.mutedText}>-</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {feedLog.length === 0 && (
                <div className={styles.emptyResult}>
                  {feedLogFor
                    ? 'This feed has not been checked within the retention window'
                    : feedLogOutcome === 'all'
                      ? 'No refreshes recorded yet - the scheduler checks stale feeds every few minutes'
                      : 'No attempts with that result'}
                </div>
              )}
              {feedLogCursor && (
                <button className={styles.moreBtn} disabled={feedLogLoadingMore} onClick={loadMoreFeedLog}>
                  {feedLogLoadingMore ? 'Loading…' : 'Load older entries'}
                </button>
              )}
            </div>
          )}

          {tab === 'frontpage' && <AdminFrontPagePanel />}

          {tab === 'analytics' && <AdminAnalyticsPanel />}

          {tab === 'errors' && (
            <div className={styles.body}>
              <div className={styles.sectionTitle}>Recent errors</div>
              <div className={styles.filterRow}>
                {(['all', 'server', 'feed'] as const).map(s => (
                  <button
                    key={s}
                    className={`${styles.filterChip} ${errorSource === s ? styles.filterChipActive : ''}`}
                    onClick={() => setErrorSource(s)}
                  >
                    {s === 'all' ? 'All' : s === 'server' ? 'Server' : 'Feeds'}
                    <span className={styles.errorCount}>
                      {s === 'all' ? errorCounts.server + errorCounts.feed : errorCounts[s]}
                    </span>
                  </button>
                ))}
              </div>
              <div className={styles.tableNote}>
                Unhandled server errors and feeds that failed to load, newest first,
                <strong> grouped by message</strong> across the entries loaded so far —
                loading older widens the groups. Entries older than {retentionDays} days
                are removed automatically - this is a diagnostic log, not a record like
                the audit trail. Requests that failed because someone asked for
                something invalid (a 4xx) aren't errors and aren't listed. Opening a
                group carries every occurrence loaded, with its trace; which feeds are
                broken right now is in{' '}
                <button className={styles.traceToggle} onClick={() => switchTab('feeds')}>
                  Feeds
                </button>.
              </div>
              {/* Grouped rather than listed occurrence by occurrence: the same
                  fault fifty times is one row saying "×50", not fifty rows to
                  scroll past. The trace still comes with the row that opens. */}
              <table className={`${styles.table} ${styles.expandable}`}>
                <thead>
                  <tr>
                    <th className={styles.expandCol}><span className={styles.srOnly}>Details</span></th>
                    <th>When</th>
                    <th>Source</th>
                    <th>What happened</th>
                    <th className={styles.dropNarrow}>Where</th>
                  </tr>
                </thead>
                <tbody>
                  {errorGroups.map(g => {
                    const open = openTrace === g.key;
                    // The newest occurrence stands in for the group's "where":
                    // same message, and the freshest request is the one worth
                    // looking at first.
                    const newest = g.entries[0];
                    return (
                      <Fragment key={g.key}>
                        <tr
                          className={open ? styles.rowOpen : ''}
                          onClick={() => setOpenTrace(id => (id === g.key ? null : g.key))}
                        >
                          <ExpandCell open={open} label={g.message} />
                          <td title={`First seen ${new Date(g.firstAt).toLocaleString()} · last seen ${new Date(g.lastAt).toLocaleString()}`}>
                            {relativeTime(g.lastAt)}
                          </td>
                          <td>
                            {/* Feed rows carry a status now too, when the failure
                                had one: a 404 and a timeout are different problems
                                and used to read identically here. */}
                            <span className={g.source === 'server' ? styles.auditDestructive : styles.auditAction}>
                              {g.source === 'server' ? 'Server' : 'Feed'}{g.status ? ` ${g.status}` : ''}
                            </span>
                          </td>
                          <td className={styles.emailCell}>
                            {g.message}
                            {g.count > 1 && (
                              <span className={styles.groupCount} title={`Seen ${g.count} times in the loaded window`}>
                                ×{g.count}
                              </span>
                            )}
                          </td>
                          <td className={`${styles.emailCell} ${styles.dropNarrow}`} onClick={ev => ev.stopPropagation()}>
                            {g.source === 'feed'
                              ? (g.feedUrl
                                  ? <a className={styles.errorLink} href={g.feedUrl} target="_blank" rel="noopener noreferrer">{g.feedUrl}</a>
                                  : <span className={styles.mutedText}>-</span>)
                              : <span className={styles.mutedText}>{newest.method} {newest.path}</span>}
                          </td>
                        </tr>
                        {open && (
                          <DetailRow>
                            <DetailPanel
                              facts={[
                                { label: 'Last seen', value: new Date(g.lastAt).toLocaleString() },
                                { label: 'First seen', value: new Date(g.firstAt).toLocaleString() },
                                { label: 'Occurrences', value: g.count > 1 ? `${g.count} in the loaded window` : '1' },
                                {
                                  label: g.source === 'feed' ? 'Feed' : 'Request',
                                  value: g.source === 'feed'
                                    ? (g.feedUrl
                                        ? <a className={`${styles.errorLink} ${styles.monoValue}`} href={g.feedUrl} target="_blank" rel="noopener noreferrer">{g.feedUrl}</a>
                                        : <span className={styles.mutedText}>not recorded</span>)
                                    : <span className={styles.monoValue}>{newest.method} {newest.path}</span>,
                                },
                                {
                                  label: 'User',
                                  value: newest.username
                                    ? <Handle username={newest.username} exists onView={onViewProfile} />
                                    : <span className={styles.mutedText}>{g.source === 'feed' ? 'not applicable' : 'anonymous'}</span>,
                                },
                                ...(g.status ? [{ label: 'Status', value: g.status, danger: true }] : []),
                              ]}
                            >
                              {/* The stack trace is the reason this table exists,
                                  and it is also twenty lines - so it goes below
                                  the facts, once per occurrence, newest first. */}
                              {g.entries.slice(0, 10).map(e => (
                                <div key={e.id} className={styles.occurrence}>
                                  <div className={styles.mutedText}>
                                    {relativeTime(e.createdAt)}{e.status ? ` · ${e.status}` : ''}
                                  </div>
                                  {e.detail
                                    ? <pre className={styles.trace}>{e.detail}</pre>
                                    : <p className={styles.mutedText}>No further detail was recorded.</p>}
                                </div>
                              ))}
                              {g.entries.length > 10 && (
                                <p className={styles.mutedText}>
                                  and {g.entries.length - 10} more loaded — the log itself pages past these.
                                </p>
                              )}
                            </DetailPanel>
                          </DetailRow>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              {errors.length === 0 && (
                <div className={styles.emptyResult}>
                  {errorSource === 'all'
                    ? 'Nothing has gone wrong in the retention window'
                    : `No ${errorSource === 'server' ? 'server' : 'feed'} errors recorded`}
                </div>
              )}
              {errorCursor && (
                <button className={styles.moreBtn} disabled={errorsLoadingMore} onClick={loadMoreErrors}>
                  {errorsLoadingMore ? 'Loading…' : 'Load older entries'}
                </button>
              )}
            </div>
          )}

          {tab === 'audit' && (
            <div className={styles.body}>
              <input
                className={styles.searchInput}
                type="text"
                placeholder="Search by admin, action or target…"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
              <FilterChips
                labels={AUDIT_FILTER_LABELS}
                active={auditFilter}
                counts={auditFilterCounts}
                onPick={setAuditFilter}
              />
              <div className={styles.tableNote}>
                Every moderation action, newest first. This log is append-only - nothing
                in the app writes to it except the actions themselves, and nothing edits
                or removes an entry once written. Counts on the chips - and the search -
                are of the entries loaded so far, not of the whole log; "Load older"
                widens both.
              </div>
              <table className={`${styles.table} ${styles.expandable}`}>
                <thead>
                  <tr>
                    <th className={styles.expandCol}><span className={styles.srOnly}>Details</span></th>
                    <th>When</th>
                    <th>Admin</th>
                    <th>Action</th>
                    <th>Target</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAudit.map(e => {
                    const open = openAuditId === e.id;
                    // The metadata summary is a sentence, not a cell - it was
                    // the column that made this table too wide to read. It is
                    // the reason the row opens at all, so a row with none says
                    // so rather than opening on nothing.
                    const detail = e.metadata ? summarizeMetadata(e.metadata) : '';
                    return (
                      <Fragment key={e.id}>
                        <tr
                          className={open ? styles.rowOpen : ''}
                          onClick={() => setOpenAuditId(id => (id === e.id ? null : e.id))}
                        >
                          <ExpandCell open={open} label={`${e.label} ${e.targetLabel}`} />
                          <td title={new Date(e.createdAt).toLocaleString()}>{relativeDate(e.createdAt)}</td>
                          <td onClick={ev => ev.stopPropagation()}>
                            <Handle username={e.actor} exists={e.actorExists} onView={onViewProfile} />
                            {/* The account is gone; the name survives in the row */}
                            {!e.actorExists && <span className={styles.mutedText}> (deleted)</span>}
                          </td>
                          <td>
                            <span className={e.destructive ? styles.auditDestructive : styles.auditAction}>
                              {e.label}
                            </span>
                          </td>
                          <td className={styles.emailCell}>{e.targetLabel}</td>
                        </tr>
                        {open && (
                          <DetailRow>
                            <DetailPanel
                              facts={[
                                { label: 'When', value: new Date(e.createdAt).toLocaleString() },
                                { label: 'Action', value: e.label, danger: e.destructive },
                                { label: 'Target', value: e.targetLabel },
                                { label: 'Kind', value: e.targetType },
                                {
                                  label: 'Record',
                                  value: (
                                    <span
                                      className={`${styles.copyable} ${styles.monoValue}`}
                                      title="Click to copy - the id this action was recorded against"
                                      onClick={() => copyToClipboard(e.targetId, `${e.id}-target`)}
                                    >
                                      {e.targetId}
                                    </span>
                                  ),
                                },
                                {
                                  label: 'Details',
                                  value: detail || <span className={styles.mutedText}>none recorded</span>,
                                },
                              ]}
                            />
                          </DetailRow>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              {filteredAudit.length === 0 && (
                <div className={styles.emptyResult}>
                  {query.trim()
                    ? `No entries match "${query}"`
                    : auditFilter === 'all' ? 'No moderation actions recorded yet'
                    : `No ${AUDIT_FILTER_LABELS[auditFilter].toLowerCase()} entries loaded`}
                </div>
              )}
              {auditCursor && !query && (
                <button className={styles.moreBtn} disabled={auditLoadingMore} onClick={loadMoreAudit}>
                  {auditLoadingMore ? 'Loading…' : 'Load older entries'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
