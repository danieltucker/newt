// A profile's outbound link. Defined beside the platform table it goes with, and
// re-exported here so a consumer of ProfileUser needs only the one import.
import type { ProfileLink } from './utils/profileLinks';
export type { ProfileLink };

// One feed the user follows. It has an id of its own so it can be renamed,
// re-pointed at a new URL, or moved to another category and still be the same
// subscription. `name` is "" when the user hasn't set one - see feedLabel.
export interface FeedSubscription {
  id: string;
  url: string;
  name: string;
  position: number;
  /** Which category it's filed under. Null is Uncategorised, a real place. */
  feedFolderId: string | null;
  /** The publisher's own title, from the shared Feed row. May be "". */
  title?: string;
  lastCheckedAt?: string | null;
  /** Favorites fill the tile grid at the top of the sidebar. */
  favorite?: boolean;
  /** When it became a favorite; orders the favorites, oldest first. */
  favoritedAt?: string | null;
  /** A tint somebody chose (#RRGGBB). Null means derive it from the site. */
  color?: string | null;
  /**
   * Where the site lives, as bookmarks stored it: host plus any path, no
   * scheme unless http (`github.com/someone`). Null means the feed's own host.
   * See utils/site for everything derived from it.
   */
  siteDomain?: string | null;
  /** Articles neither read nor dismissed, capped at 100. From GET /feeds and every read-state change. */
  unreadCount?: number;
  /** An icon to use instead of the favicon: a followed person's avatar. */
  iconUrl?: string | null;
}

/**
 * A folder of sites - "Tech news", "Local", "Auto". Called a "category" before
 * v2 and still `feedFolderId` in the API; the interface says Folder.
 */
export interface FeedFolder {
  id: string;
  name: string;
  color: string;
  position: number;
}

/** One of the curated feeds offered on first run and in Discover. */
export interface SuggestedFeed {
  name: string;
  url: string;
  site: string;
  blurb: string;
  category: string;
  /** Set when the publisher paywalls what the feed links to: 'metered' for a
   *  free allowance, 'subscriber' for all of it. Absent means free to read. */
  access?: 'metered' | 'subscriber';
  /**
   * True when the reader already follows this one. The endpoint lists the whole
   * directory either way - Explore shows these as tiles you're on - and the
   * surfaces that only make sense for adding filter them out themselves.
   */
  subscribed?: boolean;
}

export interface FeedArticle {
  id: string;
  feedUrl: string;
  title: string;
  link: string;
  source: string;
  /** The category of the subscription it arrived through, for filtering. */
  feedFolderId?: string | null;
  /** The site (subscription) it arrived through. */
  subscriptionId?: string | null;
  /** Whether that site is a favorite: more room in magazine, a gold byline. */
  favorite?: boolean;
  pubDate: string | null;
  fetchedAt: string;
  readTime: number | null;
  snippet: string | null;
  /**
   * More of the piece, for the magazine's favorite-site rule: when the site
   * is a favorite and `snippet` was truncated, the server re-extracts the
   * lead from the stored content at a longer budget. Null or absent
   * everywhere else - the 200-char snippet stays the default, this is the
   * extra a feature card may spend words on.
   */
  longSnippet?: string | null;
  imageUrl: string | null;
  categories: string[];
  read?: boolean;
}

export interface ReadingListItem {
  id: string;
  url: string;
  title: string;
  source: string;
  readTime: string;
  tag: string;
  notes: string;
  /**
   * The article's lead, captured at save time (the longest form the saving
   * card had - a favorite site's longer excerpt when there was one), so the
   * magazine view here can show snippets like the feed's. Empty for manual
   * adds, which have no feed text to capture, and for rows saved before the
   * column existed until the archive backfill fills them.
   */
  snippet: string;
  imageUrl: string;
  /** Moved out of the active reading list and onto a Library shelf. */
  inLibrary: boolean;
  /** Which Library shelf. Null means Unsorted, not "unknown". */
  folderId: string | null;
  savedAt: string;
  /**
   * When this was first opened from the list - the fact Pond cleanup weighs
   * a month-old story against. Absent or null means never (or before the
   * column existed); the server sets it once via POST /:id/opened and never
   * rewrites it. Optional because nothing on the client ever supplies it -
   * save payloads and fixtures simply don't carry it.
   */
  openedAt?: string | null;
  /**
   * Set by the server on a save that found this article already saved in the
   * place it was headed, and handed back the copy that was there instead of
   * making a second one. Never stored, and absent on everything read back from
   * the list - it describes what one request did, not what the row is.
   */
  duplicate?: boolean;
}

/** A shelf in the Library. Self-only - never rendered on a public profile. */
/**
 * What an opener already knows about an article it is sending to the reader.
 * The reader resolves content by URL, but when the archive has no row for the
 * URL - a hand-saved link, an expired feed - this is all the headline it will
 * get, so a Library row hands its own along rather than leaving the reader to
 * print the domain.
 */
export type ArticleMeta = Partial<Pick<ReadingListItem, 'title' | 'source' | 'imageUrl' | 'readTime' | 'snippet'>>;

export interface ReadingFolder {
  id: string;
  name: string;
  color: string;
  position: number;
  /** Library items on this shelf, computed server-side. */
  itemCount: number;
  /**
   * Set on a shelf the app owns rather than the user - only "archived" so far,
   * the shelf the reading list files an article onto when it is cleared off the
   * list. Null on every shelf a person made.
   *
   * What it changes here is that the shelf cannot be deleted: its rows are what
   * hold up the save count on an article the user has finished with. Renaming
   * and recolouring are still theirs, and the identity survives both because it
   * lives in this field rather than in the name.
   */
  system?: string | null;
}

export type CommentVisibility = 'public' | 'friends' | 'private';

// A comment thread hangs off an article's canonical URL, so the same
// conversation shows on the feed card and the saved reading-list card alike.
export interface ArticleComment {
  id: string;
  parentId: string | null;
  title: string | null;      // root comments only
  body: string;              // sanitized HTML from the rich editor
  visibility: CommentVisibility;
  deleted: boolean;          // a tombstone: content wiped, kept to hold up its replies
  createdAt: string;
  updatedAt: string;
  mine: boolean;
  // Server-decided: true only when the viewer is an admin looking at someone
  // else's live comment. The client never infers this - see toNode in
  // server/src/routes/comments.ts.
  canModerate?: boolean;
  author: { username: string; displayName: string; avatar: string | null };
  replies: ArticleComment[];
}

export interface CommentPrefs {
  showPublic: boolean;
  defaultVisibility: CommentVisibility;
  sort: 'newest' | 'oldest';
  autoExpand: boolean;
}

// One version of a comment's content. `editedAt` on a revision is when it was
// replaced; on `current` it's the comment's last-updated time.
export interface CommentRevision {
  title: string | null;
  body: string;
  visibility: CommentVisibility;
  editedAt: string;
}

export interface CommentHistory {
  current: CommentRevision;
  revisions: CommentRevision[];   // newest-first; empty for edits made before history tracking
}

// ── Friends & notifications ────────────────────────────────────────────────
export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  avatar: string | null;
  // Server-set on every public user shape (see toPublicUser). Optional here only
  // because older cached payloads may predate it; treat absent as false.
}

export interface FriendRequest {
  id: string;
  user: PublicUser;
  createdAt: string;
}

export interface FriendRequests {
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
}

export type FriendRelation = 'none' | 'friends' | 'incoming' | 'outgoing';

export interface FriendSearchResult extends PublicUser {
  relation: FriendRelation;
}

// ── Blocking ───────────────────────────────────────────────────────────────
// A block is a wall, not a mute: one row makes the pair mutually invisible.
// Only your own side is ever listed - who has blocked *you* is deliberately
// unknowable. See server/src/lib/blocks.ts.
export interface BlockedUser extends PublicUser {
  blockedAt: string;
}

// ── Reports ────────────────────────────────────────────────────────────────
export type ReportCategory = 'spam' | 'harassment' | 'hate' | 'sexual' | 'violence' | 'other';
export type ReportTargetType = 'comment' | 'blogPost' | 'user';
export type ReportStatus = 'open' | 'resolved' | 'dismissed';

// What a moderator sees in the queue. `snapshot` is the content as it read when
// reported, so the report survives the author editing or deleting it.
export interface ModerationReport {
  id: string;
  reporter: string;
  reporterExists: boolean;
  subject: string;
  subjectExists: boolean;
  targetType: ReportTargetType;
  targetId: string;
  targetLabel: string;
  targetUrl: string | null;
  snapshot: string;
  category: ReportCategory;
  categoryLabel: string;
  note: string;
  status: ReportStatus;
  resolvedBy: string | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  // Total reports naming this person, this one included - so the smallest is 1.
  reportsAgainstSubject: number;
  createdAt: string;
}

// One comment in the moderator's thread view: the whole conversation around a
// reported comment, unfiltered by visibility. Unlike ArticleComment a tombstone
// keeps its author here - who wrote the removed comment is what a moderator is
// usually looking for.
export interface AdminThreadComment {
  id: string;
  parentId: string | null;
  author: string;
  title: string | null;
  body: string;
  visibility: CommentVisibility;
  deleted: boolean;
  /** Hidden by a moderation run — the model's or an admin's. */
  hidden: boolean;
  hiddenReason: string;
  /** Open reports naming this comment. Drives the "reported" mark, so the
   *  mark is a fact about the comment rather than about which row was opened. */
  openReports: number;
  edits: number;
  createdAt: string;
  updatedAt: string;
  replies: AdminThreadComment[];
}

export interface AdminThread {
  articleTitle: string;
  articleUrl: string;
  total: number;
  comments: AdminThreadComment[];
}

export type NotificationType =
  | 'friend_request' | 'friend_accept' | 'comment_reply' | 'friend_comment' | 'friend_post'
  // Moderator-only: a user filed a report. Carries no actor - see
  // notifyAdminsOfReport in server/src/routes/reports.ts.
  | 'report_new'
  // Admin-only, all from server/src/lib/adminAlerts.ts. 'user_new' carries the
  // new account as its actor, so the bell links to their profile; the two feed
  // types are actorless (a feed is not a person) and put the feed URL in
  // articleUrl. 'feed_failing' repeats while a feed stays broken; 'feed_disabled'
  // fires once, when the refresher gives up and stops polling it.
  | 'user_new' | 'feed_failing' | 'feed_disabled'
  // From the instance itself, with its message in `body`. First used for the
  // v2 notice listing which bookmarks became sites and which were removed.
  | 'system_notice';

export interface AppNotification {
  id: string;
  type: NotificationType;
  actor: PublicUser | null;
  articleUrl: string | null;
  articleTitle: string | null;
  commentId: string | null;
  // Set on 'report_new' only: which report the alert opens in the moderation
  // queue. Null on every other type.
  reportId: string | null;
  /** Plain text with line breaks; set on 'system_notice' only. */
  body?: string | null;
  read: boolean;
  createdAt: string;
}

export interface AuthState {
  accessToken: string | null;
  username: string | null;
}

// ── Public profiles (/u/<username>) ────────────────────────────────────────
export interface ProfileUser {
  // Sent by toPublicUser server-side. Needed because unblocking is keyed on the
  // user id, not the username.
  id: string;
  username: string;
  displayName: string;
  avatar: string | null;
  // Set by toPublicUser server-side, like the fields above. An AI persona's
  createdAt: string;
  // The banner behind the avatar. An uploaded image wins; failing that a named
  // gradient; failing that one derived from the username. See coverStyle().
  coverImage: string | null;
  coverTheme: string | null;
  // The owner's links out, in the order they arranged them.
  profileLinks: ProfileLink[];
  commentCount: number;
  postCount: number;
  isSelf: boolean;
  relation: FriendRelation;
  // True only on the *blocker's* view of someone they blocked: a stub profile
  // with no content and an Unblock button. Someone who was blocked gets a 404
  // instead, so this never tells anyone they've been blocked.
  blocked: boolean;
  // RSS URL for this person's public posts - offered for copying, and what the
  // Follow button subscribes a folder to.
  blogFeedUrl: string;
}

// One of the profile owner's comments, with the article it was posted on.
export interface ProfileComment {
  id: string;
  title: string | null;
  body: string;
  visibility: CommentVisibility;
  articleUrl: string;
  articleTitle: string;
  createdAt: string;
  updatedAt: string;
}

// ── Blog posts (/u/<username>/<slug>) ──────────────────────────────────────
// Visibility reuses the comment tiers exactly, and 'private' doubles as the
// draft state - publishing is just widening it.

// List-view shape: everything but the body.
export interface BlogPostSummary {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  // Cover image as a site-relative /api/v1/images/<id> path, '' for none.
  heroImage: string;
  // The author's own labels, already lowercased and deduped by the server (see
  // normalizeTags). Displayed with a '#', never stored with one.
  tags: string[];
  visibility: CommentVisibility;
  commentsEnabled: boolean;
  // Absolute canonical URL. Also the key its comment thread hangs on, so it is
  // what gets handed to CommentsPanel rather than anything recomputed locally.
  url: string;
  // How many comments the thread has, counted server-side (blogs list route).
  // Absent on payloads that didn't ask for it; cards show it when present.
  commentCount?: number;
  publishedAt: string;
  updatedAt: string;
  author?: PublicUser;
}

export interface BlogPost extends BlogPostSummary {
  body: string;              // sanitized HTML from the rich editor
  articleKey?: string;
  isSelf?: boolean;
}

// One entry in a profile's merged Activity tab: either a post the owner wrote or
// a comment they shared. The `kind` tag is what the renderer switches on.
export type ProfileActivityItem =
  | { kind: 'post'; at: string; post: BlogPostSummary }
  | { kind: 'comment'; at: string; comment: ProfileComment };

// ── Site pages (/s/<domain>) ────────────────────────────────────────────────
// One publisher's corner of this account: what it has dealt into the feed, and
// what the user saved from it. Assembled by the server from records that share
// no id - the sites followed and the articles saved - only a hostname.

export interface SiteSubscription {
  id: string;
  url: string;
  name: string;
  /** The folder it's filed in. Null is Unfiled, a real state. */
  folder: { id: string; name: string; color: string } | null;
  favorite: boolean;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  /** Broken *now* - three consecutive failures or more. See the Feed model. */
  failing: boolean;
}

/** A feed item on a site page. Carries `dismissed` because this page shows
 *  dismissed articles - the river doesn't. */
export interface SiteArticle extends FeedArticle {
  dismissed?: boolean;
}

export interface SiteOverview {
  domain: string;
  name: string;
  homeUrl: string;
  subscriptions: SiteSubscription[];
  counts: { articles: number; unread: number; saved: number; library: number };
  articles: SiteArticle[];
  hasMore: boolean;
  saved: ReadingListItem[];
  /**
   * What the suggested directory knows about this site, present only when the
   * page fell back to the directory sample - you follow none of it and nothing
   * else in your account dealt a story from it. The blurb is the publisher's
   * pitch the directory carries; access says what the paywall would look like
   * from the other side of Following. Absent for sites the account owns.
   */
  directory?: { blurb: string; category: string; access?: 'metered' | 'subscriber' } | null;
}
