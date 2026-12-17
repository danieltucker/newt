import { Router, Response } from 'express';
import prisma from '../lib/prisma';
import { requireAuth, requireAdmin, AuthRequest } from '../middleware/auth';
import { ensureFeeds, refreshStaleFeeds } from '../lib/feedRefresh';
import { feedUnreadCounts, siteUnreadCounts } from '../lib/unread';
import { canonicalFeedKey, extractSnippet } from '../lib/feedUtils';
import {
  normalizeFeedUrl, vouchedFeedKeys, resolveSiteFeed, siteHostOf, siteAddressOf, isHexColor, mapWithConcurrency,
} from '../lib/siteAddress';
import { blockedRuleFor, blockedMessage } from '../lib/feedBlocklist';
import { perUserLimiter } from '../lib/rateLimit';
import { searchArticles } from '../lib/articleSearch';
import { SUGGESTED_FEEDS, SUGGESTED_CATEGORIES } from '../lib/suggestedFeeds';
import {
  SUBSCRIPTION_SELECT, FEED_FOLDER_SELECT,
  MAX_FEEDS_PER_USER, MAX_FEED_FOLDERS, MAX_FEED_URL, MAX_FEED_NAME,
} from '../lib/feedSubscriptions';
import logger from '../lib/logger';
import { parseBlogFeedUrl } from '../lib/blogFeed';

const router = Router();
router.use(requireAuth);

// Adding a feed makes the server fetch an address of the user's choosing, and
// discovery can cost several requests per attempt. Metered per account so it
// survives IP rotation, the way the bookmark and comment limits do.
const feedWriteLimiter = perUserLimiter({
  windowMs: 60 * 60_000, max: 240,
  message: 'Too many feed changes — please slow down for a moment.',
});
router.use((req, res, next) => {
  if (req.method === 'GET') { next(); return; }
  feedWriteLimiter(req, res, next);
});

// How long a batch add will wait for its feeds to fetch before answering
// anyway. Long enough that a handful of ordinary feeds are populated by the
// time the picker closes; short enough that one dead origin can't stall it.
const WARMUP_MS = 6000;

// How recently a feed must have been checked for the Refresh button to leave it
// alone. Short enough that pressing it after a few minutes away really does go
// and look; long enough that repeated presses cost nothing.
const REFRESH_MIN_AGE_MS = 60_000;

const P2002 = 'P2002';
function isDuplicate(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === P2002;
}

// Confirms a category belongs to this user. `undefined` means "not supplied",
// `null` means Uncategorised — a real destination, not a missing one — so the
// two can't be collapsed.
async function resolveFeedFolder(userId: string, raw: unknown): Promise<string | null | 'invalid'> {
  if (raw === null || raw === '' || raw === undefined) return null;
  if (typeof raw !== 'string') return 'invalid';
  const folder = await prisma.feedFolder.findFirst({
    where: { id: raw, userId },
    select: { id: true },
  });
  return folder ? folder.id : 'invalid';
}

// ── The subscription list ────────────────────────────────────────────────────

// Everything the manager and the filter bar need in one call: the categories,
// the subscriptions, and — for each — the shared Feed's own title and health, so
// a feed that has stopped returning anything can say so.
router.get('/', async (req: AuthRequest, res: Response): Promise<void> => {
  const [folders, subs] = await Promise.all([
    prisma.feedFolder.findMany({
      where: { userId: req.userId! },
      orderBy: { position: 'asc' },
      select: FEED_FOLDER_SELECT,
    }),
    prisma.feedSubscription.findMany({
      where: { userId: req.userId! },
      orderBy: { position: 'asc' },
      select: SUBSCRIPTION_SELECT,
    }),
  ]);

  // Resolved against the shared Feed table by canonical key, so the manager can
  // show the publisher's own title without a fetch of its own.
  const keys = [...new Set(subs.map(s => canonicalFeedKey(s.url)))];
  const feeds = keys.length === 0 ? [] : await prisma.feed.findMany({
    where: { canonicalKey: { in: keys } },
    select: { id: true, canonicalKey: true, title: true, lastCheckedAt: true },
  });
  const byKey = new Map(feeds.map(f => [f.canonicalKey, f]));
  // Each site's unread count, for the sidebar's badges. Counted from the same
  // read/dismissed state the river writes (see lib/unread), in one grouped
  // query, so the badge and the river's "new" markers are always the same set.
  // This is what replaces the per-bookmark badge cache in v2.
  const unread = await feedUnreadCounts(req.userId!, feeds.map(f => f.id));

  // A person you follow is a site whose feed is their blog on this instance.
  // Their avatar stands in for a favicon, which would otherwise be this
  // instance's own icon on every person in the sidebar. parseBlogFeedUrl only
  // recognises this deployment's origin, so a lookalike URL elsewhere doesn't
  // get anybody's face.
  const usernameBySub = new Map<string, string>();
  for (const s of subs) {
    const target = parseBlogFeedUrl(s.url);
    if (target?.kind === 'user') usernameBySub.set(s.id, target.username.toLowerCase());
  }
  const people = usernameBySub.size === 0 ? [] : await prisma.user.findMany({
    where: { username: { in: [...new Set(usernameBySub.values())], mode: 'insensitive' }, bannedAt: null },
    select: { username: true, avatar: true },
  });
  const avatarByUsername = new Map(people.map(u => [u.username.toLowerCase(), u.avatar]));

  res.json({
    folders,
    subscriptions: subs.map(s => {
      const feed = byKey.get(canonicalFeedKey(s.url));
      return {
        ...s,
        title: feed?.title ?? '',
        lastCheckedAt: feed?.lastCheckedAt ?? null,
        // No row means nothing unread (GROUP BY omits zeros), not "unknown".
        unreadCount: feed ? (unread.get(feed.id) ?? 0) : 0,
        iconUrl: avatarByUsername.get(usernameBySub.get(s.id) ?? '') ?? null,
      };
    }),
  });
});

// The curated list, in full.
//
// One list, sent whole: the first-run picker and the manager's Discover tab both
// draw all of it, from a single fetch. Followed sites come back too, flagged -
// they used to be filtered out here, which made the directory quietly incompleter
// ("PC Gamer isn't even there" was a followed PC Gamer). Explore shows them as
// tiles you already follow; the surfaces that only make sense for adding carry
// the flag through and filter, exactly where this used to do it for them.
router.get('/suggested', async (req: AuthRequest, res: Response): Promise<void> => {
  const subs = await prisma.feedSubscription.findMany({
    where: { userId: req.userId! },
    select: { url: true },
  });
  const subscribed = new Set(subs.map(s => canonicalFeedKey(s.url)));
  res.json({
    categories: SUGGESTED_CATEGORIES,
    feeds: SUGGESTED_FEEDS.map(f => (
      subscribed.has(canonicalFeedKey(f.url)) ? { ...f, subscribed: true } : f
    )),
  });
});

// ── Preview before following ─────────────────────────────────────────────────
//
// What an Explore directory tile opens: enough of the site's newest stories to
// read before committing, instead of trusting a blurb. The rows served are ones
// this instance has already fetched — the front-page river keeps every
// directory feed warm whether or not anyone follows it (lib/frontPage), and
// ensureFeeds below stamps the demand that keeps the scheduler interested the
// same way every other entrance does.
//
// **Only addresses in the suggested directory, and only what is already in the
// database.** Not because directory URLs are magically safe - they went through
// the same gate as everything else when they were added - but because this
// route would otherwise be an authenticated "go fetch this URL and show me
// what comes back", which is exactly the surface lib/safeFetch exists to make
// expensive. A directory entry was reviewed by a person before it got here;
// every other address still goes through POST / with its checks and blocklist.
const PREVIEW_LIMIT_DEFAULT = 8;
const PREVIEW_LIMIT_MAX = 20;

// Metered like search: the client caches per modal open, but opening and closing
// previews quickly is precisely keystroke-shaped traffic.
const previewLimiter = perUserLimiter({
  windowMs: 60_000, max: 60,
  message: 'Too many previews — please slow down for a moment.',
});

router.get('/suggested/articles', previewLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  const typed = normalizeFeedUrl(rawUrl);
  const key = typed ? canonicalFeedKey(typed) : '';
  // Matched canonically, so https/www/case spellings of the same address find
  // the entry - the client sends the directory's own string, a hand-edited
  // request may not.
  const entry = SUGGESTED_FEEDS.find(f => canonicalFeedKey(f.url) === key);
  if (!entry) {
    res.status(404).json({ error: 'That site is not in the suggested directory' });
    return;
  }

  try {
    const feeds = await ensureFeeds([entry.url]);
    const feed = feeds[0];
    if (!feed) { res.json({ articles: [] }); return; }

    if (!feed.lastCheckedAt) {
      // Nothing has ever been fetched for this one. Wait briefly rather than
      // answering empty on a brand-new instance; a dead origin must not hold
      // the modal open past WARMUP_MS either (same shape as /batch above).
      await Promise.race([
        refreshStaleFeeds(feeds),
        new Promise(resolve => setTimeout(resolve, WARMUP_MS)),
      ]);
    } else {
      // Data exists - serve it now, catch up behind the scenes.
      refreshStaleFeeds(feeds).catch(() => {});
    }

    // Newest stories first, one card per story (the river's linkKey rule), no
    // paging: this is a preview, and the follow decision does not need more
    // than a screenful. NULLS LAST for the same reason the front page asks
    // for it - the undated item belongs at the bottom of a preview.
    const limit = Math.min(PREVIEW_LIMIT_MAX, Math.max(1,
      parseInt(req.query.limit as string || '') || PREVIEW_LIMIT_DEFAULT));
    const rows = await prisma.$queryRaw<PreviewRow[]>`
      SELECT i."id", i."title", i."link", i."pubDate", i."fetchedAt",
             i."readTime", i."snippet", i."imageUrl"
      FROM (
        SELECT DISTINCT ON (inner_i."linkKey")
               inner_i."id", inner_i."title", inner_i."link", inner_i."pubDate",
               inner_i."fetchedAt", inner_i."firstSeenAt",
               inner_i."readTime", inner_i."snippet", inner_i."imageUrl"
        FROM "FeedItem" inner_i
        WHERE inner_i."feedId" = ${feed.id}
        ORDER BY inner_i."linkKey", inner_i."pubDate" DESC, inner_i."firstSeenAt" DESC, inner_i."id" ASC
      ) i
      ORDER BY i."pubDate" DESC NULLS LAST, i."firstSeenAt" DESC, i."id" ASC
      LIMIT ${limit}
    `;

    res.json({
      articles: rows.map(r => ({
        id: r.id,
        title: r.title,
        link: r.link,
        pubDate: r.pubDate,
        fetchedAt: r.fetchedAt,
        readTime: r.readTime,
        snippet: r.snippet,
        imageUrl: r.imageUrl,
      })),
    });
  } catch (err) {
    logger.error(err, 'Feed preview error');
    res.status(500).json({ error: 'Server error' });
  }
});

interface PreviewRow {
  id: string;
  title: string;
  link: string;
  pubDate: Date | null;
  fetchedAt: Date;
  readTime: number | null;
  snippet: string | null;
  imageUrl: string | null;
}

/**
 * Follow a site.
 *
 * `url` is whatever the user typed: a feed, a site's front page, or a bare
 * hostname. It's resolved to a real feed before anything is written, so the
 * failure mode is an explanation ("No RSS or Atom feed found at example.com")
 * rather than a subscription that silently never produces an article. A site
 * must have a feed; that's the v2 rule, and lib/siteAddress is where it lives.
 *
 * Addresses the server already vouches for (the suggested directory, feeds
 * this instance polls successfully) skip discovery but not the address check
 * or the blocklist. `skipValidation`, which older clients send for exactly
 * those, is no longer read: the server decides what it vouches for.
 *
 * `siteUrl`, optional, is the site this feed belongs to when the caller knows
 * better than the typed address does (an OPML outline's htmlUrl). It sets the
 * tile's favicon and tint. Without it, the typed address is the site.
 */
router.post('/', async (req: AuthRequest, res: Response): Promise<void> => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
  if (!rawUrl || rawUrl.length > MAX_FEED_URL) {
    res.status(400).json({ error: 'A feed or site address is required' });
    return;
  }

  const feedFolderId = await resolveFeedFolder(req.userId!, body.feedFolderId);
  if (feedFolderId === 'invalid') { res.status(404).json({ error: 'That folder no longer exists' }); return; }

  try {
    const count = await prisma.feedSubscription.count({ where: { userId: req.userId! } });
    if (count >= MAX_FEEDS_PER_USER) {
      res.status(400).json({ error: `You can follow up to ${MAX_FEEDS_PER_USER} sites` });
      return;
    }

    // A blocked address is turned away before anything is fetched for it. The
    // check runs again on the resolved address below, which is the one that
    // matters (a shortener or a redirect through a clean host would otherwise
    // walk straight past the rule); this one just saves the round trip.
    const typed = normalizeFeedUrl(rawUrl);
    if (typed) {
      const early = await blockedRuleFor(typed);
      if (early) { res.status(403).json({ error: blockedMessage(early) }); return; }
    }

    const vouched = typed ? await vouchedFeedKeys([typed]) : new Set<string>();
    const resolved = await resolveSiteFeed(rawUrl, vouched);
    if (!resolved.ok) { res.status(400).json({ error: resolved.error, reason: resolved.reason }); return; }
    const url = resolved.url;

    const blocked = await blockedRuleFor(url);
    if (blocked) { res.status(403).json({ error: blockedMessage(blocked) }); return; }

    // The unique index is on the literal URL, but "the same feed spelled
    // differently" is still the same feed, and the whole point of resolving
    // above is that two people typing "npr.org" and the real feed URL land in
    // the same place. Check canonically before writing.
    const key = canonicalFeedKey(url);
    const existing = await prisma.feedSubscription.findMany({
      where: { userId: req.userId! },
      select: { id: true, url: true },
    });
    if (existing.some(s => canonicalFeedKey(s.url) === key)) {
      res.status(409).json({ error: "You're already following that site" });
      return;
    }

    const name = typeof body.name === 'string' && body.name.trim()
      ? body.name.trim().slice(0, MAX_FEED_NAME)
      : '';
    // Where clicking the site goes. An explicit siteUrl wins. Otherwise it's
    // the page the person typed, unless what they typed was the feed itself,
    // which nobody wants to "visit": then just the feed's host.
    const siteDomain = typeof body.siteUrl === 'string' && body.siteUrl.trim()
      ? siteAddressOf(body.siteUrl)
      : typed && canonicalFeedKey(typed) === canonicalFeedKey(url)
        ? siteHostOf(url)
        : siteAddressOf(rawUrl);

    const sub = await prisma.feedSubscription.create({
      data: { userId: req.userId!, url, name, position: count, feedFolderId, siteDomain },
      select: SUBSCRIPTION_SELECT,
    });

    // Pull it into the shared Feed table now so the first render of the river
    // isn't missing the thing that was just added.
    ensureFeeds([url]).then(feeds => refreshStaleFeeds(feeds)).catch(() => {});

    res.status(201).json({ ...sub, title: resolved.title, lastCheckedAt: null, unreadCount: 0 });
  } catch (err) {
    if (isDuplicate(err)) { res.status(409).json({ error: "You're already following that site" }); return; }
    logger.error(err, 'Add feed error');
    res.status(500).json({ error: 'Server error' });
  }
});

// How many addresses a batch resolves at once. Each resolution can be several
// requests to one origin, so this bounds the burst one OPML import produces
// while keeping a 50-feed file to seconds rather than minutes.
const BATCH_RESOLVE_CONCURRENCY = 6;

// Follow several at once: the first-run picker, the feed manager's Discover tab
// and OPML import all hand over a list. Reports per-URL outcomes rather than
// failing the batch: one dead address in a list of ten shouldn't cost the
// other nine.
//
// Every address has to resolve to a real feed, the same rule the single add
// applies. Before v2 this route only checked the URL parsed, so an OPML file
// could add rows that never produced an article. Vouched addresses (the
// directory, feeds already polled here) skip the fetch, which is what keeps the
// first-run picker fast.
router.post('/batch', async (req: AuthRequest, res: Response): Promise<void> => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const raw = body.feeds;
  if (!Array.isArray(raw) || raw.length === 0) {
    res.status(400).json({ error: 'feeds must be a non-empty array' });
    return;
  }
  if (raw.length > 50) { res.status(400).json({ error: 'Too many feeds at once' }); return; }

  type Incoming = { url?: unknown; name?: unknown; category?: unknown; feedFolderId?: unknown; siteUrl?: unknown };
  const items = raw as Incoming[];

  try {
    const [existing, ownFolders] = await Promise.all([
      prisma.feedSubscription.findMany({ where: { userId: req.userId! }, select: { url: true } }),
      prisma.feedFolder.findMany({ where: { userId: req.userId! }, select: { id: true, name: true } }),
    ]);
    const seen = new Set(existing.map(s => canonicalFeedKey(s.url)));
    let position = existing.length;

    // `category` is a name, not an id: the first-run picker offers folders that
    // don't exist yet ("Tech", "News"), and making the client create them first
    // would mean a half-finished set of empty folders if it stopped halfway.
    // Matched case-insensitively against what the user already has so a second
    // import doesn't produce "Tech" twice.
    const folderIdByName = new Map(ownFolders.map(f => [f.name.toLowerCase(), f.id]));
    let folderCount = ownFolders.length;

    const added: unknown[] = [];
    const skipped: { url: string; reason: string }[] = [];

    // ── 1. Resolve, concurrently ──
    // Nothing is written here, so running these side by side is safe. Anything
    // that can be ruled out without a fetch (malformed, blocked as typed,
    // already followed) is ruled out first, so it costs no outbound request.
    const typed = items.map(i => normalizeFeedUrl(i.url));
    const vouched = await vouchedFeedKeys(typed.filter((u): u is string => u !== null));
    type Outcome = { url: string } | { skip: string };
    const outcomes = await mapWithConcurrency(items, BATCH_RESOLVE_CONCURRENCY, async (_item, i): Promise<Outcome> => {
      const t = typed[i];
      if (!t) return { skip: 'Not a valid address' };
      const early = await blockedRuleFor(t);
      if (early) return { skip: blockedMessage(early) };
      if (seen.has(canonicalFeedKey(t))) return { skip: 'Already following' };
      const resolved = await resolveSiteFeed(t, vouched);
      return resolved.ok ? { url: resolved.url } : { skip: resolved.error };
    });

    // ── 2. Write, in order ──
    // Sequential, because position, the folder-by-name map and `seen` are all
    // shared state, and because two items can resolve to the same feed.
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const outcome = outcomes[i];
      const reportUrl = typed[i] ?? String(item.url ?? '');
      if ('skip' in outcome) { skipped.push({ url: reportUrl, reason: outcome.skip }); continue; }
      const url = outcome.url;
      if (position >= MAX_FEEDS_PER_USER) { skipped.push({ url: reportUrl, reason: 'Site limit reached' }); continue; }

      const key = canonicalFeedKey(url);
      if (seen.has(key)) { skipped.push({ url: reportUrl, reason: 'Already following' }); continue; }

      // Reported per URL like every other rejection here: one blocked address
      // in an OPML import shouldn't cost the other forty-nine.
      const blocked = await blockedRuleFor(url);
      if (blocked) { skipped.push({ url: reportUrl, reason: blockedMessage(blocked) }); continue; }

      let feedFolderId: string | null = null;
      if (typeof item.feedFolderId === 'string' && item.feedFolderId) {
        const owned = ownFolders.find(f => f.id === item.feedFolderId);
        if (owned) feedFolderId = owned.id;
      } else if (typeof item.category === 'string' && item.category.trim()) {
        const catName = item.category.trim().slice(0, 100);
        const hit = folderIdByName.get(catName.toLowerCase());
        if (hit) {
          feedFolderId = hit;
        } else if (folderCount < MAX_FEED_FOLDERS) {
          const created = await prisma.feedFolder.create({
            data: {
              userId: req.userId!,
              name: catName,
              color: colorForCategory(catName),
              position: folderCount,
            },
            select: FEED_FOLDER_SELECT,
          });
          feedFolderId = created.id;
          folderIdByName.set(catName.toLowerCase(), created.id);
          folderCount++;
        }
      }

      const name = typeof item.name === 'string' ? item.name.trim().slice(0, MAX_FEED_NAME) : '';
      // An OPML outline's htmlUrl is the site; without one, the feed's host.
      const siteDomain = typeof item.siteUrl === 'string' && item.siteUrl.trim()
        ? siteAddressOf(item.siteUrl)
        : siteHostOf(url);
      try {
        const sub = await prisma.feedSubscription.create({
          data: { userId: req.userId!, url, name, position, feedFolderId, siteDomain },
          select: SUBSCRIPTION_SELECT,
        });
        added.push(sub);
        seen.add(key);
        position++;
      } catch (err) {
        if (isDuplicate(err)) { skipped.push({ url: reportUrl, reason: 'Already following' }); continue; }
        throw err;
      }
    }

    // Warm the new feeds up before answering, but never hang on them.
    //
    // This is what the first-run picker calls, so the very next thing that
    // happens is the user looking at their feed. Fire-and-forget left them on an
    // empty one for the few seconds the fetches took — the worst possible first
    // impression, and indistinguishable from the thing being broken. Waiting
    // unboundedly is no good either (a dozen slow origins would hold the
    // request open), so it waits up to WARMUP_MS and then lets the rest finish
    // in the background, where the next page load will pick them up.
    const urls = (added as { url: string }[]).map(s => s.url);
    if (urls.length > 0) {
      const warmup = ensureFeeds(urls).then(feeds => refreshStaleFeeds(feeds)).catch(() => {});
      await Promise.race([warmup, new Promise(resolve => setTimeout(resolve, WARMUP_MS))]);
    }

    res.status(201).json({ added, skipped });
  } catch (err) {
    logger.error(err, 'Batch feed add error');
    res.status(500).json({ error: 'Server error' });
  }
});

// Keeps the suggested categories looking like themselves when created by name.
function colorForCategory(name: string): string {
  const known = SUGGESTED_CATEGORIES.find(c => c.name.toLowerCase() === name.toLowerCase());
  if (known) return known.color;
  const PALETTE = ['#5E6AD2', '#FF4500', '#EA4C89', '#1DB954', '#F48024', '#A259FF',
    '#E0479E', '#00A8E8', '#FF6600', '#24A0ED', '#7C5CFC', '#0FB57B'];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

// Reorder sites, and move them between folders, in one call: the sidebar's
// drag-and-drop sends the new order of every site it touched. `feedFolderId`
// is optional per row; when present (a string, or null for unfiled) the site is
// moved there. Every row is scoped to the caller, and every folder named has to
// be theirs, so this can't file a site into somebody else's folder or move
// somebody else's site.
router.put('/reorder', async (req: AuthRequest, res: Response): Promise<void> => {
  const rows = req.body;
  if (!Array.isArray(rows) || rows.length > MAX_FEEDS_PER_USER) {
    res.status(400).json({ error: 'An array of { id, position } is expected' }); return;
  }
  type Row = { id: string; position: number; feedFolderId?: string | null };
  const valid = rows.every((r: unknown) => {
    const row = r as Record<string, unknown>;
    return row && typeof row.id === 'string'
      && Number.isInteger(row.position) && (row.position as number) >= 0
      && (row.feedFolderId === undefined || row.feedFolderId === null || typeof row.feedFolderId === 'string');
  });
  if (!valid) { res.status(400).json({ error: 'An array of { id, position } is expected' }); return; }

  const folderIds = [...new Set((rows as Row[]).map(r => r.feedFolderId).filter((f): f is string => typeof f === 'string'))];
  if (folderIds.length > 0) {
    const owned = await prisma.feedFolder.findMany({
      where: { id: { in: folderIds }, userId: req.userId! },
      select: { id: true },
    });
    if (owned.length !== folderIds.length) { res.status(404).json({ error: 'That folder no longer exists' }); return; }
  }

  await prisma.$transaction((rows as Row[]).map(r =>
    prisma.feedSubscription.updateMany({
      where: { id: r.id, userId: req.userId! },
      data: { position: r.position, ...(r.feedFolderId !== undefined ? { feedFolderId: r.feedFolderId } : {}) },
    })));
  res.json({ ok: true });
});

// Change a site: rename it, move it to another folder, favorite it, tint it, or
// re-point it at a different feed URL. The row survives all of these, which is
// the reason it exists: a feed that moves address is still the same site, and
// keeps its name, folder and favorite.
router.patch('/:id', async (req: AuthRequest, res: Response): Promise<void> => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  try {
    const existing = await prisma.feedSubscription.findFirst({
      where: { id: req.params.id, userId: req.userId! },
      select: { id: true, url: true, favorite: true },
    });
    if (!existing) { res.status(404).json({ error: 'Not found' }); return; }

    const data: Record<string, unknown> = {};

    if ('name' in body) {
      if (typeof body.name !== 'string') { res.status(400).json({ error: 'name must be a string' }); return; }
      data.name = body.name.trim().slice(0, MAX_FEED_NAME);
    }

    if ('feedFolderId' in body) {
      const folderId = await resolveFeedFolder(req.userId!, body.feedFolderId);
      if (folderId === 'invalid') { res.status(404).json({ error: 'That folder no longer exists' }); return; }
      data.feedFolderId = folderId;
    }

    if ('favorite' in body) {
      if (typeof body.favorite !== 'boolean') { res.status(400).json({ error: 'favorite must be true or false' }); return; }
      // Stamped only on a change: favoritedAt orders the favorites, and sending
      // `favorite: true` again (a double click, a retry) mustn't move a site to
      // the end of the row.
      if (body.favorite !== existing.favorite) {
        data.favorite = body.favorite;
        data.favoritedAt = body.favorite ? new Date() : null;
      }
    }

    if ('color' in body) {
      // null hands the tint back to the domain; anything else must be #RRGGBB,
      // because it's interpolated into a style on every tile.
      if (body.color !== null && !isHexColor(body.color)) {
        res.status(400).json({ error: 'color must be #RRGGBB or null' }); return;
      }
      data.color = body.color === null ? null : (body.color as string).toUpperCase();
    }

    if ('siteDomain' in body) {
      if (body.siteDomain === null) data.siteDomain = null;
      else {
        const address = typeof body.siteDomain === 'string' ? siteAddressOf(body.siteDomain) : null;
        if (!address) { res.status(400).json({ error: 'siteDomain must be a web address or null' }); return; }
        data.siteDomain = address;
      }
    }

    if ('url' in body) {
      const typed = normalizeFeedUrl(body.url);
      if (!typed) { res.status(400).json({ error: 'A valid http(s) feed URL is required' }); return; }
      if (canonicalFeedKey(typed) === canonicalFeedKey(existing.url)) {
        // The same feed spelled differently. Nothing to resolve.
        data.url = typed;
      } else {
        // Re-pointing is adding a feed by another route, so it gets the same
        // checks the add does: the blocklist (before v2 it didn't, so a site
        // could be moved onto a blocked domain after being added), resolution
        // to a real feed, and the canonical duplicate check.
        const early = await blockedRuleFor(typed);
        if (early) { res.status(403).json({ error: blockedMessage(early) }); return; }
        const resolved = await resolveSiteFeed(typed, await vouchedFeedKeys([typed]));
        if (!resolved.ok) { res.status(400).json({ error: resolved.error, reason: resolved.reason }); return; }
        const blocked = await blockedRuleFor(resolved.url);
        if (blocked) { res.status(403).json({ error: blockedMessage(blocked) }); return; }
        const key = canonicalFeedKey(resolved.url);
        const others = await prisma.feedSubscription.findMany({
          where: { userId: req.userId!, NOT: { id: existing.id } },
          select: { url: true },
        });
        if (others.some(s => canonicalFeedKey(s.url) === key)) {
          res.status(409).json({ error: "You're already following that site" }); return;
        }
        data.url = resolved.url;
      }
    }

    if (Object.keys(data).length === 0) { res.json({ ok: true }); return; }

    const sub = await prisma.feedSubscription.update({
      where: { id: existing.id },
      data,
      select: SUBSCRIPTION_SELECT,
    });

    if (typeof data.url === 'string' && data.url !== existing.url) {
      ensureFeeds([data.url]).then(feeds => refreshStaleFeeds(feeds)).catch(() => {});
    }

    res.json(sub);
  } catch (err) {
    if (isDuplicate(err)) { res.status(409).json({ error: "You're already following that site" }); return; }
    logger.error(err, 'Update feed error');
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const result = await prisma.feedSubscription.deleteMany({
      where: { id: req.params.id, userId: req.userId! },
    });
    if (result.count === 0) { res.status(404).json({ error: 'Not found' }); return; }
    res.json({ ok: true });
  } catch (err) {
    logger.error(err, 'Delete feed error');
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Categories ───────────────────────────────────────────────────────────────

router.post('/folders', async (req: AuthRequest, res: Response): Promise<void> => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 100) : '';
  if (!name) { res.status(400).json({ error: 'A name is required' }); return; }

  const count = await prisma.feedFolder.count({ where: { userId: req.userId! } });
  if (count >= MAX_FEED_FOLDERS) {
    res.status(400).json({ error: `You can have up to ${MAX_FEED_FOLDERS} categories` });
    return;
  }
  const color = typeof body.color === 'string' && body.color ? body.color.slice(0, 32) : colorForCategory(name);

  const folder = await prisma.feedFolder.create({
    data: { userId: req.userId!, name, color, position: count },
    select: FEED_FOLDER_SELECT,
  });
  res.status(201).json(folder);
});

router.patch('/folders/:id', async (req: AuthRequest, res: Response): Promise<void> => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const data: Record<string, unknown> = {};
  if (typeof body.name === 'string' && body.name.trim()) data.name = body.name.trim().slice(0, 100);
  if (typeof body.color === 'string' && body.color) data.color = body.color.slice(0, 32);
  if (Object.keys(data).length === 0) { res.status(400).json({ error: 'Nothing to update' }); return; }

  const result = await prisma.feedFolder.updateMany({
    where: { id: req.params.id, userId: req.userId! },
    data,
  });
  if (result.count === 0) { res.status(404).json({ error: 'Not found' }); return; }
  res.json({ ok: true });
});

// Deleting a category never unsubscribes you from what was in it — the feeds
// fall back to Uncategorised (ON DELETE SET NULL). Returns their ids so the
// client can re-file them without a refetch.
router.delete('/folders/:id', async (req: AuthRequest, res: Response): Promise<void> => {
  const folder = await prisma.feedFolder.findFirst({
    where: { id: req.params.id, userId: req.userId! },
    select: { id: true },
  });
  if (!folder) { res.status(404).json({ error: 'Not found' }); return; }

  const orphans = await prisma.feedSubscription.findMany({
    where: { feedFolderId: folder.id },
    select: { id: true },
  });
  await prisma.feedFolder.delete({ where: { id: folder.id } });
  res.json({ ok: true, uncategorizedIds: orphans.map(o => o.id) });
});

router.put('/folders/reorder', async (req: AuthRequest, res: Response): Promise<void> => {
  const items = req.body;
  if (!Array.isArray(items)) { res.status(400).json({ error: 'Array expected' }); return; }
  await prisma.$transaction(
    (items as { id: string; position: number }[]).map(({ id, position }) =>
      prisma.feedFolder.updateMany({ where: { id, userId: req.userId! }, data: { position } })
    )
  );
  res.json({ ok: true });
});

// Admin-only: force-refreshing every feed fans one action out into many
// outbound requests, so it stays behind requireAdmin to avoid abuse and
// amplification.
router.post('/refresh-all', requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  const rows = await prisma.feedSubscription.findMany({
    where: { userId: req.userId! },
    select: { url: true },
  });
  if (rows.length === 0) { res.json({ refreshed: 0 }); return; }
  const feeds = await ensureFeeds(rows.map(r => r.url));
  // Force regardless of staleness — this is an explicit user action. Still
  // claim-protected and concurrency-limited inside refreshStaleFeeds.
  await refreshStaleFeeds(feeds, { force: true });
  res.json({ refreshed: feeds.length });
});

// ── The river ────────────────────────────────────────────────────────────────

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

// Resolves the subscriptions in scope for a request. `folder` narrows to one
// category ('none' = Uncategorised); absent means everything, which is the
// point of the unified feed.
/**
 * One page of the river: one row per story, newest first.
 *
 * ── One card per story ──
 * Two feeds carrying the same article is ordinary, not exceptional: an
 * aggregator links to a piece you also follow directly, or one publisher is
 * reachable at two feed addresses (arstechnica.com/feed and
 * feeds.arstechnica.com/arstechnica/index are different subscriptions dealing
 * identical items). Each is its own FeedItem row — they have to be, since items
 * are shared and read state hangs off them — so the river would deal the story
 * once per feed.
 *
 * `linkKey` is the canonical article URL, the same key comments thread on, so it
 * identifies the story rather than the route it arrived by. It is NOT NULL
 * precisely so this cannot collapse the key-less rows together; see the column
 * note in schema.prisma.
 *
 * ── Why this is raw SQL and not `distinct: ['linkKey']` ──
 * Because Prisma's `distinct` is not a SQL DISTINCT. It emits the plain SELECT
 * with an OFFSET and **no LIMIT**, reads the entire remainder of the table into
 * the process, and dedupes and slices there. Measured on a 38-feed dev account:
 * rendering ten cards shipped **4,198 rows and 11.7MB** out of Postgres, 7.3MB
 * of which was the `content` column — full article HTML that this endpoint does
 * not even return. Every feed load and every "load more" paid it, and it grows
 * with the account.
 *
 * `DISTINCT ON` does it in the database and returns the ten rows asked for.
 * Postgres requires the ORDER BY of a DISTINCT ON to lead with the distinct
 * expression, which is why this is a subquery: the inner sort picks *which copy
 * of each story survives*, the outer one orders the river.
 *
 * The inner order is the surviving copy rule, unchanged: the most recent time
 * the story surfaced. Keeping the *earliest* copy would file a story that
 * resurfaced this morning back at its original date, halfway down the feed.
 * `firstSeenAt` is the tiebreak rather than `fetchedAt` because fetchedAt is
 * rewritten on every poll (and en masse on a 304), which made the winner flip
 * between refreshes — the card swapped its title and source, and a story you had
 * read came back unread. `id` settles the rest, so the choice is total and
 * stable.
 *
 * Only the columns the response actually uses are selected. `content` is the
 * big one and is never returned here - and never selected here either: the
 * favorite-site longSnippet rule in the /articles handler fetches it in a
 * second, targeted query for the rows that need it, because selecting it on
 * every page was 7.3MB of the 11.7MB the old query moved.
 */
interface StoryRow {
  id: string;
  feedId: string;
  title: string;
  link: string;
  pubDate: Date | null;
  fetchedAt: Date;
  firstSeenAt: Date;
  readTime: number | null;
  snippet: string | null;
  imageUrl: string | null;
  categories: string[];
}

async function storyPage(
  userId: string,
  feedIds: string[],
  includeDismissed: boolean,
  offset: number,
  limit: number,
): Promise<StoryRow[]> {
  if (feedIds.length === 0) return [];
  return prisma.$queryRaw<StoryRow[]>`
    SELECT s."id", s."feedId", s."title", s."link", s."pubDate", s."fetchedAt",
           s."readTime", s."snippet", s."imageUrl", s."categories"
    FROM (
      SELECT DISTINCT ON (i."linkKey")
             i."id", i."feedId", i."title", i."link", i."pubDate", i."fetchedAt",
             i."firstSeenAt", i."readTime", i."snippet", i."imageUrl", i."categories"
      FROM "FeedItem" i
      WHERE i."feedId" = ANY(${feedIds}::text[])
        AND (${includeDismissed}::boolean OR NOT EXISTS (
          SELECT 1 FROM "DismissedFeedItem" d
          WHERE d."userId" = ${userId} AND d."itemId" = i."id"))
      ORDER BY i."linkKey", i."pubDate" DESC, i."firstSeenAt" DESC, i."id" ASC
    ) s
    -- firstSeenAt, never fetchedAt. fetchedAt is rewritten on every poll and en
    -- masse on a 304, so ordering the river by it would reshuffle the cards
    -- under the reader each time the scheduler ran. It is carried out of the
    -- subquery for this sort alone; the response does not return it.
    ORDER BY s."pubDate" DESC, s."firstSeenAt" DESC, s."id" ASC
    OFFSET ${offset} LIMIT ${limit}
  `;
}

// ── Counting stories rather than rows ────────────────────────────────────────
//
// The river shows one card per `linkKey` (see storyPage above), so its totals
// have to count keys, not FeedItem rows, or the counts describe a feed nobody is
// looking at: "Load more · 40 remaining" for 31 articles, and an Unread chip
// permanently ahead of the list beneath it.
//
// `COUNT(DISTINCT …)` is the one thing Prisma cannot express - `count()` takes
// no `distinct`, and doing it through `groupBy`/`findMany` means shipping one
// row per story to the process to call `.length` on.
//
// Both counts assume read and dismissed state is uniform across the copies of a
// story, which is what storyItemIds() below guarantees.
// Both numbers in one pass. They were two calls differing only in whether the
// read filter applied, which meant scanning every item in every one of the
// user's feeds twice per request - and a third time for the page itself. An
// aggregate FILTER answers the second from the same scan.
async function countStories(
  userId: string,
  feedIds: string[],
  includeDismissed: boolean,
): Promise<{ total: number; unread: number }> {
  if (feedIds.length === 0) return { total: 0, unread: 0 };
  const rows = await prisma.$queryRaw<{ total: bigint; unread: bigint }[]>`
    SELECT COUNT(DISTINCT i."linkKey") AS total,
           COUNT(DISTINCT i."linkKey") FILTER (
             WHERE NOT EXISTS (
               SELECT 1 FROM "ReadFeedItem" r
               WHERE r."userId" = ${userId} AND r."itemId" = i."id")
           ) AS unread
    FROM "FeedItem" i
    WHERE i."feedId" = ANY(${feedIds}::text[])
      AND (${includeDismissed}::boolean OR NOT EXISTS (
        SELECT 1 FROM "DismissedFeedItem" d
        WHERE d."userId" = ${userId} AND d."itemId" = i."id"))
  `;
  return {
    total: Number(rows[0]?.total ?? 0),
    unread: Number(rows[0]?.unread ?? 0),
  };
}

/**
 * Stories whose *every* copy arrived after `since` — what "new since you
 * loaded" means once the river is deduped.
 *
 * The `MIN(firstSeenAt) > since` is the whole point of grouping here rather than
 * counting rows: an article you have had all week, arriving a second time
 * through another feed, is not news. Counting rows would announce it, and then
 * nothing would visibly change when the reader pressed the pill, because
 * dedupe would fold it straight back into the card already on screen.
 */
async function countNewStories(userId: string, feedIds: string[], since: Date): Promise<number> {
  if (feedIds.length === 0) return 0;
  const rows = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*) AS count FROM (
      SELECT i."linkKey"
      FROM "FeedItem" i
      WHERE i."feedId" = ANY(${feedIds}::text[])
        AND NOT EXISTS (
          SELECT 1 FROM "DismissedFeedItem" d
          WHERE d."userId" = ${userId} AND d."itemId" = i."id")
      GROUP BY i."linkKey"
      HAVING MIN(i."firstSeenAt") > ${since}
    ) fresh
  `;
  return Number(rows[0]?.count ?? 0);
}

/**
 * Every row that is the same story as the given ones, the given ones included.
 *
 * Read and dismissed state hangs off a FeedItem, but a FeedItem is one feed's
 * copy of an article and the river now shows one card for all of them. Without
 * this, dismissing that card would hide the copy you pressed and promote its
 * twin into the same slot on the next load - the story would come back, once,
 * for no reason the reader could see. Marking read had the quieter version of
 * the same fault: the Unread chip counted a story that the list showed as read.
 *
 * Deliberately not scoped to the feeds this user follows. "I'm done with this"
 * is about the article, and if they subscribe to something else carrying it
 * next month they still are.
 */
async function storyItemIds(itemIds: string[]): Promise<string[]> {
  if (itemIds.length === 0) return [];
  const rows = await prisma.feedItem.findMany({
    where: { id: { in: itemIds } },
    select: { linkKey: true },
  });
  const linkKeys = [...new Set(rows.map(r => r.linkKey))];
  if (linkKeys.length === 0) return itemIds;
  const siblings = await prisma.feedItem.findMany({
    where: { linkKey: { in: linkKeys } },
    select: { id: true },
  });
  return [...new Set([...itemIds, ...siblings.map(s => s.id)])];
}

async function scopedFeeds(userId: string, folderParam: unknown, feedParam?: unknown, favoritesParam?: unknown) {
  const where: { userId: string; feedFolderId?: string | null; id?: string; favorite?: boolean } = { userId };
  if (typeof folderParam === 'string' && folderParam && folderParam !== 'all') {
    where.feedFolderId = folderParam === 'none' ? null : folderParam;
  }
  // One subscription, by id — what the Site filter picks.
  //
  // That filter used to sift the loaded page in the client, so it could only
  // offer sites it had already dealt a card from: narrowing to a publisher that
  // had been quiet for a page or two meant paging the river until one of its
  // articles turned up, and by then the filter was only reachable *because* you
  // had already found the thing you wanted it for.
  //
  // It narrows the query instead, on the same axis as `folder` and composing
  // with it, so `total` and `unread` are counted against the site exactly the
  // way they are counted against a category and paging measures against the
  // right number. An id belonging to someone else simply matches nothing, which
  // is the right answer and is why this needs no separate ownership check.
  if (typeof feedParam === 'string' && feedParam && feedParam !== 'all') {
    where.id = feedParam;
  }
  // Favorite sites only: the Favorites filter and the favorites band on Today.
  // The same axis again, composing with the other two, so counts and paging
  // stay honest when it's on.
  if (favoritesParam === true || favoritesParam === 'true' || favoritesParam === '1') {
    where.favorite = true;
  }
  const subs = await prisma.feedSubscription.findMany({
    where,
    orderBy: { position: 'asc' },
    select: { id: true, url: true, name: true, feedFolderId: true, favorite: true },
  });
  return subs;
}

/**
 * The Feed ids reachable through subscriptions this caller follows.
 *
 * Read-state writes act on item ids the client sends up, and they must be
 * anchored to something the caller actually follows before they land - see
 * POST /articles/read for why. Resolved through the same canonical-key bridge
 * lib/unread's badge counts use: a subscription names a URL, the shared Feed
 * table owns the ids the items hang off.
 */
async function ownedFeedIds(userId: string): Promise<string[]> {
  const subs = await prisma.feedSubscription.findMany({
    where: { userId },
    select: { url: true },
  });
  if (subs.length === 0) return [];
  const keys = [...new Set(subs.map(s => canonicalFeedKey(s.url)))];
  const feeds = await prisma.feed.findMany({
    where: { canonicalKey: { in: keys } },
    select: { id: true },
  });
  return feeds.map(f => f.id);
}

// ── Search ───────────────────────────────────────────────────────────────────

// Metered even though it's a GET, which the write limiter above deliberately
// lets through. Search is the one read a user can fire on every keystroke, and
// each one is a GIN lookup; the client debounces, but the client is not the
// thing to trust about how often the server is asked.
const searchLimiter = perUserLimiter({
  windowMs: 60_000, max: 120,
  message: 'Too many searches — please slow down for a moment.',
});

const SEARCH_LIMIT_DEFAULT = 8;
const SEARCH_LIMIT_MAX = 25;

/**
 * Search across everything the user follows — the whole archive, not the page
 * the reader happens to be looking at.
 *
 * `mode=tag` matches the article's categories instead of its text, which is what
 * the search box's `#tag` prefix asks for.
 *
 * The query and — far more importantly — the subscription scoping both live in
 * lib/articleSearch now, because the search page asks the same question through
 * its own endpoint. Two copies of that scoping rule is how one of them ends up
 * searching the whole instance.
 */
router.get('/search', searchLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  const raw   = typeof req.query.q === 'string' ? req.query.q : '';
  const tagged = req.query.mode === 'tag';
  const limit = Math.min(SEARCH_LIMIT_MAX, Math.max(1,
    parseInt(req.query.limit as string || '') || SEARCH_LIMIT_DEFAULT));

  try {
    const articles = await searchArticles(req.userId!, raw, { tagged, limit });
    res.json({ articles });
  } catch (err) {
    logger.error(err, 'Feed search error');
    res.status(500).json({ error: 'Server error' });
  }
});

// A snippet ending in an ellipsis is one extractSnippet cut off: there is more
// of the piece behind it. Both forms, because the mark can arrive from the
// feed's own text as well as from our own cut.
const TRUNCATED_SNIPPET = /(…|\.\.\.)\s*$/;

// How much of the piece a favorite site's article gets in the magazine. The
// stored snippet is fixed at the 200-char ingest budget; the stored content is
// the whole piece, and this is the budget the longer lead is re-extracted
// under - enough for a paragraph or two of feature copy, short enough that a
// screenful of cards stays a screenful of cards.
const LONG_SNIPPET_CHARS = 600;

router.get('/articles', async (req: AuthRequest, res: Response): Promise<void> => {
  // A page of the river costs the database a full DISTINCT ON sort; nobody
  // legitimately pages five thousand articles deep in one sitting, so a cap
  // here keeps a hand-built offset from being a cheap load's shape. The limit
  // was already clamped below; this closes the other axis.
  const MAX_OFFSET = 5000;
  const offset     = Math.min(MAX_OFFSET, Math.max(0, parseInt(req.query.offset as string || '0') || 0));
  const limit      = Math.min(200, Math.max(1, parseInt(req.query.limit as string || '10') || 10));
  const includeAll = req.query.includeAll === 'true';
  // Stamped before the query, not after: anything that lands between here and
  // the read is genuinely not in this response, and the client will be told
  // about it by /articles/new-count rather than silently missing it.
  const loadedAt   = new Date();

  try {
    const subs = await scopedFeeds(req.userId!, req.query.folder, req.query.feed, req.query.favorites);
    if (subs.length === 0) {
      res.json({ articles: [], total: 0, unread: 0, hasMore: false, loadedAt: loadedAt.toISOString() });
      return;
    }

    const feeds = await ensureFeeds(subs.map(s => s.url));
    const neverFetched = feeds.some(f => !f.lastCheckedAt);
    if (neverFetched) {
      // First load of at least one feed — wait, but not indefinitely. A dead
      // origin must not hold the river's first paint hostage any longer than
      // an OPML import makes anyone wait (WARMUP_MS above); whatever hasn't
      // arrived finishes in the background and the next load picks it up.
      await Promise.race([
        refreshStaleFeeds(feeds),
        new Promise(resolve => setTimeout(resolve, WARMUP_MS)),
      ]);
    } else {
      // Data exists — serve immediately, refresh stale feeds behind the scenes
      refreshStaleFeeds(feeds).catch(() => {});
    }

    // A subscription's own name wins over the publisher's title, and its
    // category rides along on every article: the filter bar groups by both
    // without a second request.
    const subByKey = new Map(subs.map(s => [canonicalFeedKey(s.url), s]));
    const feedById = new Map(feeds.map(f => [f.id, f]));

    const feedIds = feeds.map(f => f.id);
    // `unread` spans the whole river, not the page being returned. The client
    // shows it on the Unread filter chip, which sits next to site tiles whose
    // badges are counted the same way (see lib/unread.ts) — a chip counting only
    // the ten loaded articles would say "1" beside a tile saying "19".
    //
    // Counted on the first page only: the totals describe the scope, and a
    // "load more" cannot change what page one measured within a session —
    // arrivals wait behind the banner by design. Skipping the scan on deeper
    // pages cuts one of three full-archive queries per request; the client
    // keeps page one's numbers and measures hasMore against them either way.
    const [items, counts] = await Promise.all([
      storyPage(req.userId!, feedIds, includeAll, offset, limit),
      offset === 0 ? countStories(req.userId!, feedIds, includeAll) : null,
    ]);

    const reads = await prisma.readFeedItem.findMany({
      where: { userId: req.userId!, itemId: { in: items.map(i => i.id) } },
      select: { itemId: true },
    });
    const readIds = new Set(reads.map(r => r.itemId));

    // The favorite-site rule, given words to spend: "favorites get more of
    // the page" has always meant more room, and when the piece has more in
    // it than the 200-char snippet shows, the magazine can spend that room
    // on the words. Only for favorites, only when the snippet was cut, and
    // re-extracted with the same rules as the ingest one (extractSnippet) -
    // never a second truncation that could drift from it. Null everywhere
    // else, so the client's fallback to `snippet` is the whole default.
    //
    // A second, targeted query rather than a column on the page query: the
    // page's never-selects-content rule is a performance one (the bodies
    // were 7.3MB of the old query's 11.7MB - see the storyPage note), and
    // only the handful of rows on a page that are favorites with a cut
    // snippet ever need the bodies. A page with no favorite needing more
    // costs nothing at all.
    const longOf = new Map<string, string | null>();
    const longCandidateIds = items
      .filter(i => {
        const feed = feedById.get(i.feedId);
        const sub = feed ? subByKey.get(canonicalFeedKey(feed.fetchUrl)) : undefined;
        return !!sub?.favorite && !!i.snippet && TRUNCATED_SNIPPET.test(i.snippet);
      })
      .map(i => i.id);
    if (longCandidateIds.length > 0) {
      const contents = await prisma.feedItem.findMany({
        where: { id: { in: longCandidateIds } },
        select: { id: true, content: true },
      });
      for (const row of contents) {
        longOf.set(row.id, row.content ? extractSnippet(row.content, LONG_SNIPPET_CHARS) : null);
      }
    }

    const articles = items.map(i => {
      const feed = feedById.get(i.feedId);
      const sub = feed ? subByKey.get(canonicalFeedKey(feed.fetchUrl)) : undefined;
      return {
        read: readIds.has(i.id),
        id: i.id,
        feedUrl: feed?.fetchUrl ?? '',
        title: i.title,
        link: i.link,
        // Falls through to the hostname rather than to nothing: some feeds
        // carry no <title>, and a card with a blank byline reads as broken.
        source: sub?.name || feed?.title || hostOf(feed?.fetchUrl ?? ''),
        feedFolderId: sub?.feedFolderId ?? null,
        // Which site it came through, and whether that's a favorite: the river
        // gives favorites' articles more room and a gold byline.
        subscriptionId: sub?.id ?? null,
        favorite: sub?.favorite ?? false,
        pubDate: i.pubDate,
        fetchedAt: i.fetchedAt,
        readTime: i.readTime,
        snippet: i.snippet,
        longSnippet: longOf.get(i.id) ?? null,
        imageUrl: i.imageUrl,
        categories: i.categories,
      };
    });

    res.json({
      articles,
      // Present on the first page only - see the counting note above. The
      // client's types treat them as optional for exactly this reason.
      ...(counts ? { total: counts.total, unread: counts.unread } : {}),
      // Only meaningful alongside the totals; the client measures hasMore
      // against its own loaded count either way.
      ...(counts ? { hasMore: offset + articles.length < counts.total } : {}),
      // The watermark the client hands back to /articles/new-count. Only page 0
      // is a load; a "load more" is the same view reaching further down it, and
      // adopting its timestamp would quietly forgive everything that arrived in
      // between.
      loadedAt: loadedAt.toISOString(),
    });
  } catch (err) {
    logger.error(err, 'Feed articles error');
    res.status(500).json({ error: 'Server error' });
  }
});

// ── New since you loaded ─────────────────────────────────────────────────────
//
// The feed deliberately does not restock itself. Articles appearing under the
// cursor while you're reading push down whatever you were looking at and change
// what your next click lands on, so arrivals are counted here and inserted only
// when the reader asks for them.
//
// Counts against `firstSeenAt`, which is written once when an item is created.
// `fetchedAt` would be wrong: a 304 rewrites it for every item in the feed at
// once, so an unchanged feed would report its whole contents as new.
router.get('/articles/new-count', async (req: AuthRequest, res: Response): Promise<void> => {
  const raw = req.query.since;
  const since = typeof raw === 'string' ? new Date(raw) : null;
  if (!since || isNaN(since.getTime())) {
    res.status(400).json({ error: 'since must be an ISO timestamp' });
    return;
  }

  try {
    const subs = await scopedFeeds(req.userId!, req.query.folder, req.query.feed, req.query.favorites);
    if (subs.length === 0) { res.json({ count: 0 }); return; }

    // ensureFeeds, not a plain lookup: it records the demand that keeps the
    // background scheduler interested in these feeds, and polling for new
    // articles is exactly the demand it should be measuring.
    const feeds = await ensureFeeds(subs.map(s => s.url));
    // Stories, not rows — the river deals one card per story, so a count of
    // rows would promise more than pressing the pill could deliver.
    const count = await countNewStories(req.userId!, feeds.map(f => f.id), since);
    res.json({ count });
  } catch (err) {
    logger.error(err, 'Feed new-count error');
    res.status(500).json({ error: 'Server error' });
  }
});

// Go and fetch this user's own feeds now, rather than waiting out the 30-minute
// staleness window or the scheduler's next tick. This is what the Refresh button
// calls, and it answers only once the fetches are done — the point of pressing
// it is to find out whether there is anything new, so returning before looking
// would make it a button that lies.
//
// Scoped to the active category and site for the same reason mark-all-read is:
// what you are looking at is what you meant. Filtered to one publisher, this
// goes and asks that publisher rather than fanning out across the whole list.
//
// `refresh-all` above stays admin-only and is a different thing: it forces every
// feed on the instance. This one is bounded by one account's subscriptions, and
// metered by the same per-user limiter as every other feed write.
router.post('/refresh', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const subs = await scopedFeeds(req.userId!, req.body?.folder ?? req.query.folder, req.body?.feed ?? req.query.feed, req.body?.favorites ?? req.query.favorites);
    if (subs.length === 0) { res.json({ checked: 0 }); return; }

    const feeds = await ensureFeeds(subs.map(s => s.url));
    // Forced, but not unconditionally: a feed checked seconds ago has nothing
    // to tell us, and without this floor holding the button down would fan one
    // account's fifty subscriptions into fifty outbound requests per press.
    // Everything older than the floor is fetched regardless of the ordinary
    // 30-minute staleness window, which is the point of asking.
    const cutoff = Date.now() - REFRESH_MIN_AGE_MS;
    const due = feeds.filter(f => !f.lastCheckedAt || f.lastCheckedAt.getTime() < cutoff);
    await refreshStaleFeeds(due, { force: true });
    res.json({ checked: due.length });
  } catch (err) {
    logger.error(err, 'Feed refresh error');
    res.status(500).json({ error: 'Server error' });
  }
});

// Marks items read for this user (idempotent) and redraws the unread badge on
// the site tiles whose feed those items belong to. The badge is recomputed from
// read-state rather than decremented, so it always matches what the feed shows.
// Returns the sites whose unread counts this changed, so the sidebar's badges
// can update without a refetch.
router.post('/articles/read', async (req: AuthRequest, res: Response): Promise<void> => {
  const ids: unknown = req.body?.itemIds;
  if (!Array.isArray(ids) || ids.some(i => typeof i !== 'string')) {
    res.status(400).json({ error: 'itemIds must be an array of strings' });
    return;
  }
  const itemIds = (ids as string[]).slice(0, 200);
  if (itemIds.length === 0) { res.json({ sites: [] }); return; }

  try {
    // Anchor to the caller's own feeds BEFORE widening to story siblings.
    // Item ids reach the client through public endpoints, so an authenticated
    // caller could otherwise post ids from feeds it does not follow and
    // pre-mark a publisher's future arrivals read or dismissed before ever
    // subscribing - news that shows up already invisible, indistinguishable
    // from a broken feed, on data the reader cannot audit. Widening to
    // siblings stays deliberate ("I'm done with this" is about the article),
    // but the anchor keeps the entry honest: only stories the caller's own
    // feeds deal can be acted on. See ownedFeedIds.
    const owned = await ownedFeedIds(req.userId!);
    const anchored = owned.length === 0 ? [] : (await prisma.feedItem.findMany({
      where: { id: { in: itemIds }, feedId: { in: owned } },
      select: { id: true },
    })).map(r => r.id);
    if (anchored.length === 0) { res.json({ sites: [] }); return; }

    // Every copy of each story, not just the card that was scrolled past — the
    // river shows one card per story and the Unread chip counts stories, so
    // marking one row read has to mean the story is read. See storyItemIds.
    const allIds = await storyItemIds(anchored);

    // Only items becoming read for the first time can move a badge; a re-scroll
    // over already-read items is a no-op.
    const already = await prisma.readFeedItem.findMany({
      where: { userId: req.userId!, itemId: { in: allIds } },
      select: { itemId: true },
    });
    const alreadyRead = new Set(already.map(r => r.itemId));
    const fresh = allIds.filter(id => !alreadyRead.has(id));
    if (fresh.length === 0) { res.json({ sites: [] }); return; }

    const items = await prisma.feedItem.findMany({
      where: { id: { in: fresh } },
      select: { id: true, feedId: true },
    });
    await prisma.readFeedItem.createMany({
      data: items.map(i => ({ userId: req.userId!, itemId: i.id })),
      skipDuplicates: true,
    });

    const feedIds = [...new Set(items.map(i => i.feedId))];
    res.json(await badgeUpdates(req.userId!, feedIds));
  } catch (err) {
    logger.error(err, 'Mark articles read error');
    res.status(500).json({ error: 'Server error' });
  }
});

// Marks everything in scope read in one shot — including the pages the client
// hasn't scrolled to yet, which is the point of "mark all read". Honours the
// active category filter, so "mark all read" while looking at Tech doesn't
// silently clear the news you hadn't got to.
router.post('/articles/read-all', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const subs = await scopedFeeds(req.userId!, req.body?.folder ?? req.query.folder, req.body?.feed ?? req.query.feed, req.body?.favorites ?? req.query.favorites);
    if (subs.length === 0) { res.json({ itemIds: [], sites: [] }); return; }

    const feeds = await ensureFeeds(subs.map(s => s.url));
    const items = await prisma.feedItem.findMany({
      where: {
        feedId: { in: feeds.map(f => f.id) },
        dismissals: { none: { userId: req.userId! } },
        reads: { none: { userId: req.userId! } },
      },
      select: { id: true, feedId: true },
      take: 5000,
    });
    if (items.length === 0) { res.json({ itemIds: [], sites: [] }); return; }

    await prisma.readFeedItem.createMany({
      data: items.map(i => ({ userId: req.userId!, itemId: i.id })),
      skipDuplicates: true,
    });

    const feedIds = [...new Set(items.map(i => i.feedId))];
    res.json({ itemIds: items.map(i => i.id), ...(await badgeUpdates(req.userId!, feedIds)) });
  } catch (err) {
    logger.error(err, 'Mark all articles read error');
    res.status(500).json({ error: 'Server error' });
  }
});

// A site's badge counts items that are neither read nor dismissed, so
// dismissing one has to recompute it — otherwise the sidebar keeps advertising
// an article the feed no longer shows.
// Takes every copy of the story, not one item: dismissing and restoring both
// act on all of them now, so the badges that change are those of every feed
// that was carrying it.
async function badgesForItems(userId: string, itemIds: string[]) {
  if (itemIds.length === 0) return { sites: [] };
  const items = await prisma.feedItem.findMany({
    where: { id: { in: itemIds } },
    select: { feedId: true },
  });
  if (items.length === 0) return { sites: [] };
  return badgeUpdates(userId, [...new Set(items.map(i => i.feedId))]);
}

// The sites whose badges a read-state change moved.
async function badgeUpdates(userId: string, feedIds: string[]) {
  return { sites: await siteUnreadCounts(userId, feedIds) };
}

router.delete('/articles/:articleId', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const target = await prisma.feedItem.findUnique({
      where: { id: req.params.articleId },
      select: { id: true, linkKey: true },
    });
    if (!target) { res.status(404).json({ error: 'Not found' }); return; }

    // The same anchor as mark-read: an article is dismissible because it is
    // yours. A story qualifies when any feed you follow carries a copy of it -
    // the pressed one included - so ids lifted from public endpoints cannot
    // pre-dismiss a publisher's future arrivals (see POST /articles/read).
    const owned = await ownedFeedIds(req.userId!);
    const anchored = owned.length > 0 && !!(await prisma.feedItem.findFirst({
      where: { linkKey: target.linkKey, feedId: { in: owned } },
      select: { id: true },
    }));
    if (!anchored) { res.status(404).json({ error: 'Not found' }); return; }

    // All copies. Dismissing only the one the card happened to be drawn from
    // would promote its twin into the same slot on the next load, and the
    // article you just threw away would come back.
    const ids = await storyItemIds([target.id]);
    await prisma.dismissedFeedItem.createMany({
      data: ids.map(itemId => ({ userId: req.userId!, itemId })),
      skipDuplicates: true,
    });
    res.json({ ok: true, ...(await badgesForItems(req.userId!, ids)) });
  } catch (err) {
    logger.error(err, 'Dismiss article error');
    res.status(500).json({ error: 'Server error' });
  }
});

// Undo of the above. A dismissed card stays on screen greyed out until the feed
// is reloaded, and this is what its Undo calls.
router.post('/articles/:articleId/restore', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const target = await prisma.feedItem.findUnique({
      where: { id: req.params.articleId },
      select: { id: true, linkKey: true },
    });
    if (!target) { res.status(404).json({ error: 'Not found' }); return; }

    // The same anchor as the dismissal it undoes - an undo that accepted ids
    // the dismissal refused would just move the poisoning somewhere quieter.
    const owned = await ownedFeedIds(req.userId!);
    const anchored = owned.length > 0 && !!(await prisma.feedItem.findFirst({
      where: { linkKey: target.linkKey, feedId: { in: owned } },
      select: { id: true },
    }));
    if (!anchored) { res.status(404).json({ error: 'Not found' }); return; }

    // Undo has to cover exactly what the dismissal covered, or a restored
    // article stays half-dismissed and never comes back.
    const ids = await storyItemIds([target.id]);
    await prisma.dismissedFeedItem.deleteMany({
      where: { userId: req.userId!, itemId: { in: ids } },
    });
    res.json({ ok: true, ...(await badgesForItems(req.userId!, ids)) });
  } catch (err) {
    logger.error(err, 'Restore article error');
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
