import { canonicalFeedKey } from './feedUtils';
import { deriveColor, siteHostOf, siteAddressOf } from './siteAddress';
import type { FeedFailure } from './feedDiscovery';

// v2 turns bookmarks into sites: a bookmark whose site has a feed becomes a
// subscription, and one without a feed is removed, because a reader has
// nothing to show for it. (Decision log, docs/v2-plan.md, 2026-12-04.)
//
// This file decides what happens to every bookmark and does none of it. The
// script (src/scripts/migrateBookmarksToSites.ts) does the network and the
// database: it runs discovery, hands the outcomes in here, and applies the
// plan that comes back. Keeping the decisions pure is what lets them be tested
// properly, and this is the one piece of v2 that deletes user data.

/** What the script learned about one bookmark's feed. */
export type FeedOutcome =
  | { ok: true; url: string }
  | { ok: false; reason: FeedFailure; error: string }
  | { ok: false; reason: 'blocked'; error: string };

export interface MigrationBookmark {
  id: string;
  name: string;
  domain: string;
  color: string;
  pinned: boolean;
  /** The bookmark folder it was in, if any. */
  folder: { name: string; color: string } | null;
}

export interface MigrationSubscription {
  id: string;
  url: string;
  favorite: boolean;
  color: string | null;
  siteDomain: string | null;
}

export interface MigrationInput {
  bookmarks: MigrationBookmark[];
  outcomes: Map<string, FeedOutcome>;
  subscriptions: MigrationSubscription[];
  feedFolders: { id: string; name: string }[];
  /** `--final`: give up on unreachable sites too, rather than keeping them for another run. */
  final: boolean;
  maxSubscriptions: number;
  maxFolders: number;
}

/** Where a new site gets filed. */
export type FolderRef = { existingId: string } | { newKey: string } | null;

export interface SiteCreate {
  bookmarkIds: string[];
  url: string;
  name: string;
  folder: FolderRef;
  favorite: boolean;
  color: string | null;
  siteDomain: string | null;
}

export interface SiteMerge {
  subscriptionId: string;
  bookmarkIds: string[];
  /** Only the fields that change. Never un-favorites, never overwrites a chosen colour. */
  data: { favorite?: true; color?: string; siteDomain?: string };
}

export interface BookmarkNote {
  bookmarkId: string;
  name: string;
  domain: string;
  reason: string;
}

export interface MigrationPlan {
  newFolders: { key: string; name: string; color: string }[];
  creates: SiteCreate[];
  merges: SiteMerge[];
  /** Became a site, or was folded into one the user already followed. Deleted after. */
  converted: BookmarkNote[];
  /** No feed. Deleted. */
  removed: BookmarkNote[];
  /** Couldn't tell this time. Left alone for the next run. */
  kept: BookmarkNote[];
}

// Failures that won't change on another try. `unreachable` is the only one
// that might, and it's kept unless the run is --final.
const PERMANENT: ReadonlySet<string> = new Set([
  'invalid', 'private-address', 'no-host', 'no-feed', 'empty', 'blocked',
]);

const REASON_TEXT: Record<string, string> = {
  'invalid': 'not a web address',
  'private-address': 'on a private network',
  'no-host': 'the site no longer exists',
  'no-feed': 'no RSS feed',
  'empty': 'its feed is empty',
  'blocked': 'blocked on this instance',
  'unreachable': "couldn't be reached",
  'limit': 'site limit reached',
};

/**
 * The colour to carry over, or null for "keep deriving it".
 *
 * Bookmarks stored their derived tint as a literal, so every bookmark has a
 * colour and most of them are just the default. Only one that differs from
 * what its domain derives was actually chosen by someone.
 */
export function chosenColor(bookmarkColor: string, host: string | null): string | null {
  if (!bookmarkColor || !/^#[0-9a-f]{6}$/i.test(bookmarkColor)) return null;
  if (host && deriveColor(host).toUpperCase() === bookmarkColor.toUpperCase()) return null;
  return bookmarkColor.toUpperCase();
}

export function planUserMigration(input: MigrationInput): MigrationPlan {
  const plan: MigrationPlan = { newFolders: [], creates: [], merges: [], converted: [], removed: [], kept: [] };

  const subsByKey = new Map(input.subscriptions.map(s => [canonicalFeedKey(s.url), s]));
  const folderIdByName = new Map(input.feedFolders.map(f => [f.name.trim().toLowerCase(), f.id]));
  const newFolderByKey = new Map<string, { key: string; name: string; color: string }>();
  const createByKey = new Map<string, SiteCreate>();
  const mergeById = new Map<string, SiteMerge>();
  let subscriptionCount = input.subscriptions.length;

  const note = (b: MigrationBookmark, reason: string): BookmarkNote =>
    ({ bookmarkId: b.id, name: b.name, domain: b.domain, reason: REASON_TEXT[reason] ?? reason });

  for (const b of input.bookmarks) {
    const outcome = input.outcomes.get(b.id);
    // No outcome means the script never got to it (interrupted, or filtered
    // out). Never delete on the absence of information.
    if (!outcome) { plan.kept.push(note(b, 'unreachable')); continue; }

    if (!outcome.ok) {
      if (PERMANENT.has(outcome.reason) || input.final) plan.removed.push(note(b, outcome.reason));
      else plan.kept.push(note(b, outcome.reason));
      continue;
    }

    const host = siteHostOf(b.domain);
    const address = siteAddressOf(b.domain);
    const color = chosenColor(b.color, host);
    const key = canonicalFeedKey(outcome.url);

    // Already following it, before the migration or earlier in this one
    // through another bookmark: fold this bookmark into that site.
    const existing = subsByKey.get(key);
    if (existing) {
      const merge = mergeById.get(existing.id) ?? { subscriptionId: existing.id, bookmarkIds: [], data: {} };
      merge.bookmarkIds.push(b.id);
      if (b.pinned && !existing.favorite) merge.data.favorite = true;
      if (color && !existing.color && !merge.data.color) merge.data.color = color;
      if (address && !existing.siteDomain && !merge.data.siteDomain) merge.data.siteDomain = address;
      mergeById.set(existing.id, merge);
      plan.converted.push(note(b, 'merged'));
      continue;
    }
    const pending = createByKey.get(key);
    if (pending) {
      pending.bookmarkIds.push(b.id);
      pending.favorite = pending.favorite || b.pinned;
      pending.color = pending.color ?? color;
      plan.converted.push(note(b, 'merged'));
      continue;
    }

    // Over the cap isn't the bookmark's fault and isn't permanent (the person
    // can unfollow something), so it's kept rather than removed.
    if (subscriptionCount >= input.maxSubscriptions) { plan.kept.push(note(b, 'limit')); continue; }

    let folder: FolderRef = null;
    if (b.folder) {
      const fkey = b.folder.name.trim().toLowerCase();
      const existingId = folderIdByName.get(fkey);
      if (existingId) folder = { existingId };
      else if (newFolderByKey.has(fkey)) folder = { newKey: fkey };
      else if (input.feedFolders.length + newFolderByKey.size < input.maxFolders) {
        newFolderByKey.set(fkey, { key: fkey, name: b.folder.name.trim().slice(0, 100), color: b.folder.color });
        folder = { newKey: fkey };
      }
      // Past the folder cap the site is still created, just unfiled.
    }

    const create: SiteCreate = {
      bookmarkIds: [b.id],
      url: outcome.url,
      name: b.name.trim().slice(0, 100),
      folder,
      favorite: b.pinned,
      color,
      siteDomain: address,
    };
    createByKey.set(key, create);
    subscriptionCount++;
    plan.converted.push(note(b, 'created'));
  }

  plan.newFolders = [...newFolderByKey.values()];
  plan.creates = [...createByKey.values()];
  plan.merges = [...mergeById.values()];
  return plan;
}

/** How many names a notice lists before it says "and N more". */
const NOTICE_LIST_MAX = 40;

function list(notes: BookmarkNote[], withReason: boolean): string {
  const shown = notes.slice(0, NOTICE_LIST_MAX).map(n =>
    withReason ? `${n.name} (${n.domain}): ${n.reason}` : `${n.name} (${n.domain})`);
  const more = notes.length - shown.length;
  return shown.map(s => `- ${s}`).join('\n') + (more > 0 ? `\n- and ${more} more` : '');
}

/**
 * The text of the notification a user gets, or null when this run changed
 * nothing of theirs (a re-run where everything was already done).
 *
 * Plain text with line breaks; the bell renders `body` as-is. Lists what was
 * removed by name and domain, because that's what someone needs to find a
 * site again somewhere else.
 */
export function noticeBody(plan: MigrationPlan): string | null {
  if (plan.converted.length === 0 && plan.removed.length === 0) return null;
  const parts = [
    'Newt is an RSS reader now, so your bookmarks have become sites you follow. ' +
    'Pinned bookmarks are now favorites.',
  ];
  if (plan.converted.length > 0) {
    parts.push(`Now sites (${plan.converted.length}):\n${list(plan.converted, false)}`);
  }
  if (plan.removed.length > 0) {
    parts.push(
      `Removed, because Newt can only follow sites that publish a feed (${plan.removed.length}):\n` +
      list(plan.removed, true),
    );
  }
  if (plan.kept.length > 0) {
    parts.push(`${plan.kept.length} more couldn't be checked this time and will be tried again.`);
  }
  return parts.join('\n\n');
}
