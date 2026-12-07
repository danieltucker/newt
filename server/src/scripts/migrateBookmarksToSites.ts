// Turns every bookmark into a site, once, after the v2.0 deploy.
//
//   Locally:     npm run migrate-bookmarks --workspace=server -- --dry-run
//   Production:  docker compose exec server node dist/scripts/migrateBookmarksToSites.js --dry-run
//
// Flags:
//   --dry-run       Decide everything and print it; write nothing.
//   --final         Also remove bookmarks whose site couldn't be reached. Run
//                   this last, before upgrading to v2.0.1 (which drops the
//                   bookmark tables).
//   --user <name>   Only this account.
//
// What happens to a bookmark (the rules live in lib/bookmarkMigration, with
// tests; this file only does the fetching and the writing):
//   - it has a feed            → a site, in the folder of the same name, pinned → favorite
//   - its site has no feed     → removed (also: private address, gone domain, blocked)
//   - its site didn't answer   → left alone, tried again next run (removed by --final)
// Converted and removed bookmarks are deleted, so a second run only looks at
// what's left. Each person whose bookmarks changed gets one notification
// listing what became a site and what was removed.
//
// It lives under src/ rather than server/scripts/ so that tsc compiles it into
// dist/: the production image only carries what the build stage built, and
// server/scripts/ isn't part of that.
import 'dotenv/config';
import prisma from '../lib/prisma';
import { resolveFeedUrl } from '../lib/feedDiscovery';
import { blockedRuleFor, blockedMessage } from '../lib/feedBlocklist';
import { ensureFeeds, refreshStaleFeeds } from '../lib/feedRefresh';
import { MAX_FEEDS_PER_USER, MAX_FEED_FOLDERS } from '../lib/feedSubscriptions';
import { bookmarkHref } from '../lib/siteAddress';
import {
  planUserMigration, noticeBody, FeedOutcome, MigrationBookmark, MigrationPlan,
} from '../lib/bookmarkMigration';

// Discovery is sequential with a pause between sites: this is a one-off batch
// job with no one waiting on it, and there's no reason to hit anybody's
// server in a burst.
const DISCOVERY_PAUSE_MS = 300;

interface Args { dryRun: boolean; final: boolean; user: string | null }

function parseArgs(argv: string[]): Args {
  const i = argv.indexOf('--user');
  return {
    dryRun: argv.includes('--dry-run'),
    final: argv.includes('--final'),
    user: i >= 0 ? argv[i + 1] ?? null : null,
  };
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Discovery results, shared across users in one run: two people with the same bookmark are one lookup. */
const discoveryCache = new Map<string, FeedOutcome>();

async function outcomeFor(b: { domain: string; feedUrl: string | null }): Promise<FeedOutcome> {
  let outcome: FeedOutcome;
  if (b.feedUrl) {
    // Discovery already found this one when the bookmark was added. The feed
    // health checks take care of it if it has since died.
    outcome = { ok: true, url: b.feedUrl };
  } else {
    const href = bookmarkHref(b.domain);
    const cached = discoveryCache.get(href);
    if (cached) {
      outcome = cached;
    } else {
      const resolved = await resolveFeedUrl(href);
      outcome = resolved.ok
        ? { ok: true, url: resolved.url }
        : { ok: false, reason: resolved.reason, error: resolved.error };
      discoveryCache.set(href, outcome);
      await sleep(DISCOVERY_PAUSE_MS);
    }
  }
  // The blocklist applies to migrated sites exactly as it does to added ones.
  if (outcome.ok) {
    const rule = await blockedRuleFor(outcome.url);
    if (rule) return { ok: false, reason: 'blocked', error: blockedMessage(rule) };
  }
  return outcome;
}

async function apply(userId: string, plan: MigrationPlan, body: string | null): Promise<void> {
  await prisma.$transaction(async tx => {
    const folderIdByKey = new Map<string, string>();
    let folderPosition = await tx.feedFolder.count({ where: { userId } });
    for (const f of plan.newFolders) {
      const created = await tx.feedFolder.create({
        data: { userId, name: f.name, color: f.color, position: folderPosition++ },
        select: { id: true },
      });
      folderIdByKey.set(f.key, created.id);
    }

    let position = await tx.feedSubscription.count({ where: { userId } });
    const now = new Date();
    for (const c of plan.creates) {
      const feedFolderId = c.folder === null ? null
        : 'existingId' in c.folder ? c.folder.existingId
        : folderIdByKey.get(c.folder.newKey) ?? null;
      await tx.feedSubscription.create({
        data: {
          userId, url: c.url, name: c.name, position: position++, feedFolderId,
          favorite: c.favorite, favoritedAt: c.favorite ? now : null,
          color: c.color, siteDomain: c.siteDomain,
        },
      });
    }

    for (const m of plan.merges) {
      if (Object.keys(m.data).length === 0) continue;
      await tx.feedSubscription.update({
        where: { id: m.subscriptionId },
        data: { ...m.data, ...(m.data.favorite ? { favoritedAt: now } : {}) },
      });
    }

    const done = [...plan.converted, ...plan.removed].map(n => n.bookmarkId);
    if (done.length > 0) await tx.bookmark.deleteMany({ where: { userId, id: { in: done } } });

    if (body) {
      await tx.notification.create({ data: { userId, type: 'system_notice', body } });
    }
  }, { timeout: 60_000 });
}

function printPlan(username: string, plan: MigrationPlan, total: number): void {
  console.log(`\n${username}: ${total} bookmarks → ${plan.converted.length} sites ` +
    `(${plan.creates.length} new, ${plan.converted.length - plan.creates.length} folded into existing), ` +
    `${plan.removed.length} removed, ${plan.kept.length} kept for next run` +
    (plan.newFolders.length ? `, ${plan.newFolders.length} new folders` : ''));
  for (const c of plan.creates) {
    console.log(`  + ${c.name.padEnd(24)} ${c.url}${c.favorite ? '  ★' : ''}`);
  }
  for (const n of plan.removed) console.log(`  - ${n.name.padEnd(24)} ${n.domain}  (${n.reason})`);
  for (const n of plan.kept) console.log(`  ? ${n.name.padEnd(24)} ${n.domain}  (${n.reason})`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  console.log(`Bookmarks → sites${args.dryRun ? ' (dry run: nothing will be written)' : ''}${args.final ? ' (final run)' : ''}`);

  const users = await prisma.user.findMany({
    where: { bookmarks: { some: {} }, ...(args.user ? { username: args.user } : {}) },
    select: { id: true, username: true },
    orderBy: { username: 'asc' },
  });
  if (users.length === 0) { console.log('No bookmarks left to migrate.'); return; }

  const totals = { converted: 0, removed: 0, kept: 0 };
  const newFeedUrls: string[] = [];

  for (const user of users) {
    const rows = await prisma.bookmark.findMany({
      where: { userId: user.id },
      orderBy: [{ folderId: 'asc' }, { position: 'asc' }],
      select: {
        id: true, name: true, domain: true, color: true, pinned: true, feedUrl: true,
        folder: { select: { name: true, color: true } },
      },
    });

    const outcomes = new Map<string, FeedOutcome>();
    for (const b of rows) outcomes.set(b.id, await outcomeFor(b));

    const [subscriptions, feedFolders] = await Promise.all([
      prisma.feedSubscription.findMany({
        where: { userId: user.id },
        select: { id: true, url: true, favorite: true, color: true, siteDomain: true },
      }),
      prisma.feedFolder.findMany({ where: { userId: user.id }, select: { id: true, name: true } }),
    ]);

    const bookmarks: MigrationBookmark[] = rows.map(b => ({
      id: b.id, name: b.name, domain: b.domain, color: b.color, pinned: b.pinned, folder: b.folder,
    }));
    const plan = planUserMigration({
      bookmarks, outcomes, subscriptions, feedFolders,
      final: args.final, maxSubscriptions: MAX_FEEDS_PER_USER, maxFolders: MAX_FEED_FOLDERS,
    });

    printPlan(user.username, plan, rows.length);
    totals.converted += plan.converted.length;
    totals.removed += plan.removed.length;
    totals.kept += plan.kept.length;

    if (!args.dryRun) {
      await apply(user.id, plan, noticeBody(plan));
      newFeedUrls.push(...plan.creates.map(c => c.url));
    }
  }

  console.log(`\nTotal: ${totals.converted} became sites, ${totals.removed} removed, ${totals.kept} kept for another run.`);
  if (totals.kept > 0 && !args.final) {
    console.log('Run again later to retry the kept ones; run with --final before upgrading to v2.0.1.');
  }

  // Pull the new sites into the shared Feed table so their articles are in the
  // river the next time each person opens Newt. Best effort: the scheduler
  // would get there anyway once the sites are looked at.
  if (newFeedUrls.length > 0) {
    console.log(`Fetching ${newFeedUrls.length} new sites…`);
    await ensureFeeds([...new Set(newFeedUrls)]).then(f => refreshStaleFeeds(f)).catch(err => {
      console.warn('Some feeds could not be fetched now; the scheduler will retry them.', err?.message ?? err);
    });
  }
}

main()
  .catch(err => { console.error(err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
