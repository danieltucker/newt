// The admin console's list logic, extracted from AdminPage.tsx so the part
// that decides what a list shows and in what order is testable without a DOM:
// filter predicates, the sort-key readers behind each table's headers, and the
// two combinators (sortedBy, countBy) every list tab shares.
//
// These deliberately operate on loaded arrays. Only the feed list pages on the
// server, and the reports, audit, error, comment and post lists now page for
// the same reason: filtering or sorting only what has been loaded would answer
// questions about a page, not the instance.

// ── Row shapes the list logic reads ──────────────────────────────────────────

export interface AdminUser {
  id: string;
  username: string;
  email: string | null;
  isAdmin: boolean;
  /** An account the instance runs (Admin → AI → Personas), not a person. */
  isPersona: boolean;
  bannedAt: string | null;
  totpEnabled: boolean;
  createdAt: string;
  sites: number;
  siteFolders: number;
  readingItems: number;
  comments: number;
  blogPosts: number;
  lastActiveAt: string | null;
}

/**
 * The latest AI screening of a comment, or null when no moderate task has
 * ever run on it. `reason` is the screen's one line — its verdict's reason,
 * or the error when the run failed — and `status` says which of those it is.
 */
export interface AdminCommentScreening {
  status: string;
  verdict: string;
  category: string;
  confidence: number;
  reason: string;
  at: string;
}

export interface AdminComment {
  id: string;
  author: string;
  articleTitle: string;
  articleUrl: string;
  title: string | null;
  snippet: string;
  visibility: string;
  isReply: boolean;
  replies: number;
  edits: number;
  deleted: boolean;
  /** Hidden by a moderation run — the model's or an admin's, one column. */
  hidden: boolean;
  hiddenReason: string;
  screening: AdminCommentScreening | null;
  /** Open reports naming this comment. The truthful count the row's chip reads. */
  openReports: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminBlogPost {
  id: string;
  author: string;
  title: string;
  slug: string;
  excerpt: string;
  visibility: string;
  commentsEnabled: boolean;
  url: string;
  comments: number;
  publishedAt: string;
  createdAt: string;
  updatedAt: string;
}

// One entry in the moderation record. `metadata` is whatever the server thought
// worth preserving for that action - shape varies by action, so it's rendered
// generically rather than typed per-verb.
export interface AuditEntry {
  id: string;
  actor: string;
  actorExists: boolean;
  action: string;
  label: string;
  destructive: boolean;
  targetType: string;
  targetId: string;
  targetLabel: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

// ── The user list ─────────────────────────────────────────────────────────
// Sorted and filtered in the browser: every account is loaded in one response,
// so there is nothing a round trip would reach that the array doesn't already
// hold.

export type UserSort = 'username' | 'joined' | 'active' | 'sites' | 'comments' | 'posts';
export type UserFilter = 'all' | 'admins' | 'banned' | 'totp' | 'noTotp' | 'idle';

export function matchesUserFilter(u: AdminUser, f: UserFilter): boolean {
  switch (f) {
    case 'admins': return u.isAdmin;
    case 'banned': return !!u.bannedAt;
    case 'totp': return u.totpEnabled;
    case 'noTotp': return !u.totpEnabled;
    case 'idle': return !u.lastActiveAt;
    default: return true;
  }
}

/** Sort keys to the field they read. Dates compare as epoch, absent last. */
export function userSortValue(u: AdminUser, key: UserSort): string | number {
  switch (key) {
    case 'username': return u.username.toLowerCase();
    case 'joined': return new Date(u.createdAt).getTime();
    // Never-active sorts as the beginning of time rather than as absent, so
    // "least recently active" puts the accounts that never showed up first -
    // which is the question that ordering is asked for.
    case 'active': return u.lastActiveAt ? new Date(u.lastActiveAt).getTime() : 0;
    case 'sites': return u.sites;
    case 'comments': return u.comments;
    case 'posts': return u.blogPosts;
  }
}

// ── The comment and post lists ────────────────────────────────────────────
// Both are moderation queues, so both filter on the two things a moderator
// actually narrows by - who can see it, and whether it is still there - plus
// the two the AI screen contributes: whether the model flagged it, and
// whether it is hidden. "AI-flagged" is review-or-hide only; an allow verdict
// is the boring majority and a chip row full of it would teach everyone to
// ignore the chip row.

export type CommentSort = 'posted' | 'author' | 'replies' | 'edits';
export type CommentFilter =
  | 'all' | 'public' | 'friends' | 'private' | 'replies' | 'edited'
  | 'aiFlagged' | 'hidden' | 'deleted';

export function matchesCommentFilter(c: AdminComment, f: CommentFilter): boolean {
  switch (f) {
    case 'public': return c.visibility === 'public';
    case 'friends': return c.visibility === 'friends';
    case 'private': return c.visibility === 'private';
    case 'replies': return c.isReply;
    case 'edited': return c.edits > 0;
    case 'aiFlagged': return !!c.screening
      && (c.screening.verdict === 'review' || c.screening.verdict === 'hide');
    case 'hidden': return c.hidden;
    case 'deleted': return c.deleted;
    default: return true;
  }
}

export function commentSortValue(c: AdminComment, key: CommentSort): string | number {
  switch (key) {
    case 'author': return c.author.toLowerCase();
    case 'replies': return c.replies;
    case 'edits': return c.edits;
    case 'posted': return new Date(c.createdAt).getTime();
  }
}

export type PostSort = 'published' | 'updated' | 'author' | 'title' | 'comments';
export type PostFilter = 'all' | 'public' | 'friends' | 'drafts' | 'commentsOff';

export function matchesPostFilter(p: AdminBlogPost, f: PostFilter): boolean {
  switch (f) {
    case 'public': return p.visibility === 'public';
    case 'friends': return p.visibility === 'friends';
    // A draft is a post with private visibility - the same thing the tab's own
    // note says, so the filter is named after what an author would call it.
    case 'drafts': return p.visibility === 'private';
    case 'commentsOff': return !p.commentsEnabled;
    default: return true;
  }
}

export function postSortValue(p: AdminBlogPost, key: PostSort): string | number {
  switch (key) {
    case 'author': return p.author.toLowerCase();
    case 'title': return p.title.toLowerCase();
    case 'comments': return p.comments;
    case 'updated': return new Date(p.updatedAt).getTime();
    // A draft has never been published. Sorted as the end of time rather than
    // as zero, so "newest first" keeps the unpublished ones at the top where
    // they are the thing most likely to need looking at.
    case 'published': return p.visibility === 'private'
      ? Number.MAX_SAFE_INTEGER
      : new Date(p.publishedAt).getTime();
  }
}

// ── The audit log ─────────────────────────────────────────────────────────

// The audit log's one useful cut. Destructive is already the distinction the
// entries carry (it is what colours the action red), and "what has been
// removed around here lately" is the question the log is opened with.
export type AuditFilter = 'all' | 'destructive' | 'routine';

export function matchesAuditFilter(e: Pick<AuditEntry, 'destructive'>, f: AuditFilter): boolean {
  if (f === 'destructive') return e.destructive;
  if (f === 'routine') return !e.destructive;
  return true;
}

// ── The combinators ───────────────────────────────────────────────────────

/**
 * Order a loaded list by one of its own keys.
 *
 * The tiebreak is not decoration: without it, sorting a hundred accounts by a
 * count they mostly share leaves their order down to whatever the server sent,
 * and the list appears to reshuffle itself every time it reloads.
 */
export function sortedBy<T, K extends string>(
  items: T[],
  key: K,
  dir: 'asc' | 'desc',
  value: (item: T, k: K) => string | number,
  tiebreak: (item: T) => string,
): T[] {
  const d = dir === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => {
    const av = value(a, key);
    const bv = value(b, key);
    if (av === bv) return tiebreak(a).localeCompare(tiebreak(b));
    return av > bv ? d : -d;
  });
}

/**
 * Counts for a row of chips.
 *
 * Measured against what search has already found rather than against the whole
 * list, so with something typed in the box the chips describe the search - "3
 * of these are admins" is the useful reading, not "there are 3 admins here
 * somewhere".
 */
export function countBy<T, F extends string>(
  items: T[],
  labels: Record<F, string>,
  matches: (item: T, f: F) => boolean,
): Record<F, number> {
  return Object.fromEntries(
    (Object.keys(labels) as F[]).map(f => [f, items.filter(i => matches(i, f)).length]),
  ) as Record<F, number>;
}
