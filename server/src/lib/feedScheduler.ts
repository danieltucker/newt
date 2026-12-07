import prisma from './prisma';
import { refreshStaleFeeds, pruneArticleArchive, FEED_STALE_MS } from './feedRefresh';
import logger from './logger';
import { runNightly as runAnalyticsNightly, dayOf } from './analytics';

// The scheduler decouples feed refreshing from request handlers: it walks feeds
// that are both (a) demanded recently and (b) stale, and refreshes them through
// the same claim-protected, concurrency-limited path the routes use. Feeds that
// nobody has opened within DEMAND_WINDOW_MS go dormant and cost nothing until
// someone requests them again (which bumps lastRequestedAt in ensureFeeds).
const TICK_INTERVAL_MS = 5 * 60 * 1000;             // walk the table every 5 min
// Exported so the admin feed list can mark the feeds this window has dropped:
// "not checked for 3 weeks" is alarming until you know it means dormant, and
// the panel should say which it is rather than leave an admin to infer it.
export const DEMAND_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;  // ignore feeds unopened for 14 days
const BATCH            = 50;                          // feeds refreshed per tick
// How often the archive retention sweep runs. Daily rather than per tick: it
// deletes rows that are already years old, so nothing about it is urgent, and
// it walks three anti-joins that there is no reason to run every five minutes.
const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;

let lastPruneAt = 0;
// The UTC day the analytics rollup last ran for. It runs on the first tick of
// each new day (and on the first tick after boot, which is how a server that
// was down overnight catches up). It rides on this scheduler because it is the
// one timer the server already has; FEED_SCHEDULER=false stops both.
let lastAnalyticsDay = '';

let timer: ReturnType<typeof setInterval> | null = null;

async function tick(): Promise<void> {
  const now = Date.now();
  const staleBefore = new Date(now - FEED_STALE_MS);
  const demandAfter = new Date(now - DEMAND_WINDOW_MS);
  try {
    const feeds = await prisma.feed.findMany({
      where: {
        // Disabled feeds are excluded here only to keep them out of the batch —
        // claimFeed is what actually enforces it, so a feed switched off between
        // this query and the fetch is still not fetched.
        disabledAt: null,
        lastRequestedAt: { gte: demandAfter },
        OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: staleBefore } }],
      },
      // Oldest checks first so a large table is worked fairly across ticks.
      orderBy: { lastCheckedAt: { sort: 'asc', nulls: 'first' } },
      take: BATCH,
      select: { id: true, fetchUrl: true, lastCheckedAt: true, etag: true, lastModified: true },
    });
    // Before the early return: an instance with nothing stale to fetch is
    // exactly the kind that would otherwise never prune.
    if (Date.now() - lastPruneAt > PRUNE_INTERVAL_MS) {
      lastPruneAt = Date.now();
      await pruneArticleArchive().catch(err => logger.warn({ err }, 'Archive prune failed'));
    }
    const today = dayOf(new Date());
    if (today !== lastAnalyticsDay) {
      lastAnalyticsDay = today;
      await runAnalyticsNightly().catch(err => logger.warn({ err }, 'Analytics nightly pass failed'));
    }

    if (feeds.length === 0) return;
    await refreshStaleFeeds(feeds);
    logger.info({ count: feeds.length }, 'Feed scheduler refreshed feeds');
  } catch (err) {
    logger.warn({ err }, 'Feed scheduler tick failed');
  }
}

export function startFeedScheduler(): void {
  if (timer) return;
  // Give the server a moment to finish booting before the first sweep.
  setTimeout(() => { tick().catch(() => {}); }, 15_000).unref?.();
  timer = setInterval(() => { tick().catch(() => {}); }, TICK_INTERVAL_MS);
  timer.unref?.(); // don't keep the process alive on shutdown
  logger.info('Feed scheduler started');
}

export function stopFeedScheduler(): void {
  if (timer) { clearInterval(timer); timer = null; }
}
