import { Router, Response } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { requireAuth, requireAdmin, AuthRequest } from '../middleware/auth';
import logger from '../lib/logger';
import { deleteCommentPreservingThread } from '../lib/commentDeletion';
import { assembleThread } from '../lib/commentTree';
import {
  canonicalArticleKey, sanitizeCommentHtml, isBlankHtml, commentTextLength,
  MAX_COMMENT_BODY, MAX_COMMENT_TEXT,
} from '../lib/comments';
import { excerptOf } from '../lib/blog';
import { perUserLimiter } from '../lib/rateLimit';
import { recordAdminAction, ADMIN_ACTIONS, actionLabel, isDestructive } from '../lib/adminAudit';
import { categoryLabel, isResolution, MAX_REPORT_NOTE } from '../lib/reports';
import { ERROR_LOG_RETENTION_DAYS } from '../lib/errorLog';
import { FEED_LOG_RETENTION_DAYS } from '../lib/feedLog';
import { FEED_FAILURE_ALERT_THRESHOLD } from '../lib/adminAlerts';
import { canonicalFeedKey } from '../lib/feedUtils';
import { DEMAND_WINDOW_MS } from '../lib/feedScheduler';
import { FEED_FAILURE_DISABLE_THRESHOLD, retryFeedNow } from '../lib/feedRefresh';
import {
  normalizeBlockPattern, applyBlockRule, invalidateBlockCache, feedsBlockedByNoRule,
  blockedRuleFor, ruleMatchesHost, hostOf, MAX_BLOCK_NOTE,
} from '../lib/feedBlocklist';
import { REPORT_RANGES } from '../lib/analytics';

const router = Router();
router.use(requireAuth, requireAdmin);

// The acting admin's username, denormalised into every audit row so the record
// stays readable if that account is later deleted. Resolved once per request,
// outside the transaction — it's a read, and holding the tx open for it buys
// nothing.
async function actorName(userId: string): Promise<string> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { username: true } });
  return u?.username ?? 'unknown';
}

// The stats window is a query parameter now (?days=), because the Overview grew
// the same range control Analytics has. It is validated against REPORT_RANGES —
// the Analytics report's own list — so the two views can never disagree about
// what "90 days" means, and an unknown value is clamped to the default rather
// than refused: this is a dashboard, and a nonsense parameter deserves a
// sensible page, not an error. The old constants (30 for signups, 90 for the
// cumulative charts) became the default.
const STATS_DEFAULT_DAYS = 30;

function statsWindowDays(asked: unknown): number {
  const n = Number(asked);
  return (REPORT_RANGES as readonly number[]).includes(n) ? n : STATS_DEFAULT_DAYS;
}

// The two detail tables page at this size: big enough that spot-checking and
// moderation never reach for "load older" on a normal day, small enough that a
// busy instance can't turn the admin panel into a full table dump — one page
// at a time, which is what paging is for.
const DETAIL_LIMIT = 200;
const SNIPPET_CHARS = 160;
// The audit view pages instead of capping — see GET /audit.
const AUDIT_PAGE = 50;
// The report queue pages for the same reason: it is work to get through, and a
// cap would silently hide the oldest thing waiting.
const REPORT_PAGE = 50;
// The error log pages too — the first occurrence of a fault is often the most
// informative one, and it's the one a cap would cut.
const ERROR_PAGE = 50;
// Failing feeds don't page: the list is standing state, not history, and if it
// is longer than this the problem isn't a particular feed.
const FAILING_FEED_LIMIT = 100;
// The full feed list and the refresh log both page — every feed on the instance
// is a long list, and the log is longer still.
const FEED_PAGE = 50;
const FEED_LOG_PAGE = 50;
// How far back the log's outcome tallies look. A day covers roughly 48 checks
// of a feed at the 30-minute stale window, which is enough to see a pattern
// without the number being dominated by last week.
const FEED_LOG_SUMMARY_MS = 24 * 60 * 60 * 1000;

const VISIBILITIES = ['public', 'friends', 'private'] as const;
type VisibilityCounts = Record<(typeof VISIBILITIES)[number], number>;

// groupBy returns only the visibilities actually present; zero-fill the rest so
// the client can render a stable three-part meter.
function visibilityCounts(rows: { visibility: string; _count: { _all: number } }[]): VisibilityCounts {
  const counts: VisibilityCounts = { public: 0, friends: 0, private: 0 };
  for (const row of rows) {
    if (row.visibility in counts) counts[row.visibility as keyof VisibilityCounts] = row._count._all;
  }
  return counts;
}

// Daily buckets of "date → cumulative total", zero-filled across the window.
// Deletions aren't tracked historically, so totals reflect rows that still
// exist, bucketed by when they were created.
function cumulativeSeries(baseline: number, created: { createdAt: Date }[], start: Date, days: number): { date: string; total: number }[] {
  const perDay = new Map<string, number>();
  for (const row of created) {
    const key = row.createdAt.toISOString().slice(0, 10);
    perDay.set(key, (perDay.get(key) ?? 0) + 1);
  }
  const series: { date: string; total: number }[] = [];
  let running = baseline;
  for (let i = 0; i < days; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    const key = d.toISOString().slice(0, 10);
    running += perDay.get(key) ?? 0;
    series.push({ date: key, total: running });
  }
  return series;
}

router.get('/stats', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const days = statsWindowDays(req.query.days);
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - (days - 1));

    const histStart = new Date(since);

    // Tombstoned comments are rows without content — they're structural, so they
    // never count as comments and are reported on their own.
    const liveComments = { deletedAt: null };

    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [
      users, admins, totpUsers, sites, siteFolders, readingItems, feedArticles,
      comments, deletedComments, commentReplies, commentEdits,
      blogPosts, publishedPosts, images, imageBytes, friendships,
      blocks, openReports, errors24h, aiFailures24h,
      recentUsers, activeTokens,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { isAdmin: true } }),
      prisma.user.count({ where: { totpEnabled: true } }),
      // Sites followed and their folders: what bookmarks and bookmark folders
      // were before v2.
      prisma.feedSubscription.count(),
      prisma.feedFolder.count(),
      prisma.readingListItem.count(),
      prisma.feedItem.count(),
      prisma.comment.count({ where: liveComments }),
      prisma.comment.count({ where: { deletedAt: { not: null } } }),
      prisma.comment.count({ where: { ...liveComments, parentId: { not: null } } }),
      prisma.commentRevision.count(),
      prisma.blogPost.count(),
      prisma.blogPost.count({ where: { visibility: { not: 'private' } } }),
      prisma.image.count(),
      prisma.image.aggregate({ _sum: { size: true } }),
      prisma.friendship.count({ where: { status: 'accepted' } }),
      prisma.block.count(),
      prisma.report.count({ where: { status: 'open' } }),
      // For the console's attention strip, which asks "what needs me?" rather
      // than "how big is the database". A 24-hour window because that is the
      // span over which an error is still news; the Errors table itself keeps
      // the longer history.
      prisma.errorLog.count({ where: { createdAt: { gte: dayAgo } } }),
      // Failed model calls in the same 24-hour window. A queue that is failing
      // is work waiting like an open report, and until now the only way to see
      // it was to open the AI tab and notice.
      prisma.siteModelUsage.count({ where: { outcome: 'failed', createdAt: { gte: dayAgo } } }),
      prisma.user.findMany({
        where: { createdAt: { gte: since } },
        select: { createdAt: true },
      }),
      // Sessions created inside the selected window ≈ recently active users.
      // The window follows the range picker rather than staying at 7 days:
      // "active" over 90 days answers a different, equally fair question.
      prisma.refreshToken.groupBy({
        by: ['userId'],
        where: { createdAt: { gte: new Date(Date.now() - days * 24 * 60 * 60 * 1000) } },
      }),
    ]);

    // Cumulative history: baseline before the window + per-day additions within it
    const [
      userBaseline, userCreated,
      siteBaseline, siteCreated,
      commentBaseline, commentCreated,
      postBaseline, postCreated,
      commentVisibility, postVisibility,
    ] = await Promise.all([
      prisma.user.count({ where: { createdAt: { lt: histStart } } }),
      prisma.user.findMany({ where: { createdAt: { gte: histStart } }, select: { createdAt: true } }),
      prisma.feedSubscription.count({ where: { createdAt: { lt: histStart } } }),
      prisma.feedSubscription.findMany({ where: { createdAt: { gte: histStart } }, select: { createdAt: true } }),
      prisma.comment.count({ where: { ...liveComments, createdAt: { lt: histStart } } }),
      prisma.comment.findMany({ where: { ...liveComments, createdAt: { gte: histStart } }, select: { createdAt: true } }),
      prisma.blogPost.count({ where: { createdAt: { lt: histStart } } }),
      prisma.blogPost.findMany({ where: { createdAt: { gte: histStart } }, select: { createdAt: true } }),
      prisma.comment.groupBy({ by: ['visibility'], where: liveComments, _count: { _all: true } }),
      prisma.blogPost.groupBy({ by: ['visibility'], _count: { _all: true } }),
    ]);

    // Bucket signups per day over the window (zero-filled)
    const signups: { date: string; count: number }[] = [];
    for (let i = 0; i < days; i++) {
      const d = new Date(since);
      d.setDate(d.getDate() + i);
      signups.push({ date: d.toISOString().slice(0, 10), count: 0 });
    }
    const byDate = new Map(signups.map(s => [s.date, s]));
    for (const u of recentUsers) {
      const key = u.createdAt.toISOString().slice(0, 10);
      const bucket = byDate.get(key);
      if (bucket) bucket.count++;
    }

    res.json({
      // Echoed so the panel can label its own cards without guessing.
      days,
      totals: {
        users, admins, totpUsers, sites, siteFolders, readingItems, feedArticles,
        comments, deletedComments, commentReplies, commentEdits,
        blogPosts, publishedPosts,
        images, imageBytes: imageBytes._sum.size ?? 0,
        friendships, blocks, openReports, errors24h, aiFailures24h,
      },
      activeUsers: activeTokens.length,
      signups,
      history: {
        users: cumulativeSeries(userBaseline, userCreated, histStart, days),
        sites: cumulativeSeries(siteBaseline, siteCreated, histStart, days),
        comments: cumulativeSeries(commentBaseline, commentCreated, histStart, days),
        blogPosts: cumulativeSeries(postBaseline, postCreated, histStart, days),
      },
      visibility: {
        comments: visibilityCounts(commentVisibility),
        blogPosts: visibilityCounts(postVisibility),
      },
    });
  } catch (err) {
    logger.error(err, 'Admin stats error');
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/users', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        username: true,
        email: true,
        isAdmin: true,
        // So the list can tell an account the instance runs from one a person
        // made. Admin-only by construction: this route is behind requireAdmin,
        // and the public surfaces deliberately carry no such marker (see the
        // Persona model comment for that decision).
        isPersona: true,
        bannedAt: true,
        totpEnabled: true,
        createdAt: true,
        _count: { select: { feedSubscriptions: true, feedFolders: true, readingList: true, comments: true, blogPosts: true } },
        refreshTokens: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { createdAt: true },
        },
      },
    });
    res.json(users.map(u => ({
      id: u.id,
      username: u.username,
      email: u.email,
      isAdmin: u.isAdmin,
      isPersona: u.isPersona,
      bannedAt: u.bannedAt,
      totpEnabled: u.totpEnabled,
      createdAt: u.createdAt,
      sites: u._count.feedSubscriptions,
      siteFolders: u._count.feedFolders,
      readingItems: u._count.readingList,
      comments: u._count.comments,
      blogPosts: u._count.blogPosts,
      lastActiveAt: u.refreshTokens[0]?.createdAt ?? null,
    })));
  } catch (err) {
    logger.error(err, 'Admin users error');
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/v1/admin/comments — newest comments across every user, ignoring the
// visibility rules that govern the rest of the app: moderation can't work on a
// filtered view. Tombstones are included (flagged) so a moderator can see where
// content was removed without loading the bodies that no longer exist.
// GET /api/v1/admin/comments — the moderation list, newest first, paged at
// DETAIL_LIMIT. A backlog is work to get through, and a cap with no way past
// it hides the oldest thing waiting — the same reasoning the report queue's
// paging carries, at a page size generous enough to rarely need it.
router.get('/comments', async (req: AuthRequest, res: Response): Promise<void> => {
  const { cursor } = req.query as Record<string, string | undefined>;
  try {
    const rows = await prisma.comment.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: DETAIL_LIMIT + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        articleTitle: true,
        articleUrl: true,
        title: true,
        body: true,
        visibility: true,
        parentId: true,
        deletedAt: true,
        hiddenAt: true,
        hiddenReason: true,
        createdAt: true,
        updatedAt: true,
        user: { select: { username: true } },
        _count: { select: { replies: true, revisions: true } },
      },
    });
    const page = rows.slice(0, DETAIL_LIMIT);

    // Two enrichment queries for the whole page, because the three things a
    // moderation row wants to know beyond its text all live in other tables:
    // what the AI screen thought of it, and how many *open* reports name it.
    // The report count is the truthful one — the Comments tab used to borrow
    // the Reports tab's "reported" chip, which marked whichever comment was
    // highlighted rather than whichever had been reported, so every comment
    // an admin opened claimed to be reported.
    const ids = page.map(c => c.id);
    const [screenings, reports] = await Promise.all([
      ids.length > 0 ? prisma.aiJob.findMany({
        where: { subjectId: { in: ids }, task: { kind: 'moderate' } },
        orderBy: { createdAt: 'desc' },
        select: {
          subjectId: true, status: true, verdict: true, category: true,
          confidence: true, note: true, finishedAt: true, createdAt: true,
        },
      }) : Promise.resolve([]),
      ids.length > 0 ? prisma.report.groupBy({
        by: ['targetId'],
        where: { targetType: 'comment', targetId: { in: ids }, status: 'open' },
        _count: { _all: true },
      }) : Promise.resolve([]),
    ]);

    // Newest first, so the first row per comment is its latest screening.
    // Failed screens are included: "the model never got a verdict on this
    // one" is information a moderator needs, not noise to filter out.
    const screeningBy = new Map<string, (typeof screenings)[number]>();
    for (const s of screenings) {
      if (!screeningBy.has(s.subjectId)) screeningBy.set(s.subjectId, s);
    }
    const reportedBy = new Map(reports.map(r => [r.targetId, r._count._all]));

    res.json({
      comments: page.map(c => {
        const s = screeningBy.get(c.id);
        return {
          id: c.id,
          author: c.user.username,
          articleTitle: c.articleTitle,
          articleUrl: c.articleUrl,
          title: c.title,
          // Bodies are sanitized HTML; the table wants a short plain-text line
          snippet: c.deletedAt ? '' : excerptOf(c.body, SNIPPET_CHARS),
          visibility: c.visibility,
          isReply: c.parentId !== null,
          replies: c._count.replies,
          edits: c._count.revisions,
          deleted: c.deletedAt !== null,
          hidden: c.hiddenAt !== null,
          hiddenReason: c.hiddenReason,
          screening: s ? {
            status: s.status,
            verdict: s.verdict,
            category: s.category,
            confidence: s.confidence,
            // The note is the screening's reason — or, on a failed run, its
            // error. Either way it is the one line the screen has to say.
            reason: s.note,
            at: (s.finishedAt ?? s.createdAt).toISOString(),
          } : null,
          openReports: reportedBy.get(c.id) ?? 0,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
        };
      }),
      nextCursor: rows.length > DETAIL_LIMIT ? page[page.length - 1].id : null,
    });
  } catch (err) {
    logger.error(err, 'Admin comments error');
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/v1/admin/blog-posts — newest posts across every user, drafts included
// (a draft is just visibility === 'private'), paged at DETAIL_LIMIT like the
// comments list. commentCount joins through articleKey, the same key Comment
// threads on.
router.get('/blog-posts', async (req: AuthRequest, res: Response): Promise<void> => {
  const { cursor } = req.query as Record<string, string | undefined>;
  try {
    const rows = await prisma.blogPost.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: DETAIL_LIMIT + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        title: true,
        slug: true,
        excerpt: true,
        body: true,
        visibility: true,
        commentsEnabled: true,
        url: true,
        articleKey: true,
        publishedAt: true,
        createdAt: true,
        updatedAt: true,
        user: { select: { username: true } },
      },
    });

    // One grouped count for the whole page rather than a per-row subquery
    const threadCounts = await prisma.comment.groupBy({
      by: ['articleKey'],
      where: { articleKey: { in: rows.map(r => r.articleKey) }, deletedAt: null },
      _count: { _all: true },
    });
    const byKey = new Map(threadCounts.map(t => [t.articleKey, t._count._all]));

    const page = rows.slice(0, DETAIL_LIMIT);
    res.json({
      posts: page.map(p => ({
        id: p.id,
        author: p.user.username,
        title: p.title,
        slug: p.slug,
        excerpt: p.excerpt || excerptOf(p.body, SNIPPET_CHARS),
        visibility: p.visibility,
        commentsEnabled: p.commentsEnabled,
        url: p.url,
        comments: byKey.get(p.articleKey) ?? 0,
        publishedAt: p.publishedAt,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      })),
      nextCursor: rows.length > DETAIL_LIMIT ? page[page.length - 1].id : null,
    });
  } catch (err) {
    logger.error(err, 'Admin blog posts error');
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/v1/admin/comments/thread?commentId=<id>  |  ?url=<article url>
//
// The whole conversation a comment sits in, unfiltered — every tier, every
// author, tombstones included. A reported comment read on its own is very often
// unjudgeable: "you too" is a pleasantry or an insult depending entirely on what
// it answers, and the report's snapshot can only ever hold the one comment.
//
// Two ways in, because a report can outlive its target. `commentId` is the
// direct route; `url` is the fallback for a report whose comment has since been
// deleted, resolved through the same canonical key comments thread on.
//
// Declared before DELETE /comments/:id — "thread" is not an id.
router.get('/comments/thread', async (req: AuthRequest, res: Response): Promise<void> => {
  const { commentId, url } = req.query as Record<string, string | undefined>;

  try {
    let articleKey: string | null = null;

    if (commentId) {
      const anchor = await prisma.comment.findUnique({
        where: { id: commentId },
        select: { articleKey: true },
      });
      articleKey = anchor?.articleKey ?? null;
    }
    // Either no commentId was given, or the comment is gone — fall back to the
    // URL the report captured.
    if (!articleKey && url) {
      articleKey = canonicalArticleKey(url);
    }
    if (!articleKey) { res.status(404).json({ error: 'Not found' }); return; }

    const rows = await prisma.comment.findMany({
      where: { articleKey },
      orderBy: { createdAt: 'asc' },
      take: 500,
      select: {
        id: true, parentId: true, title: true, body: true, visibility: true,
        articleTitle: true, articleUrl: true, deletedAt: true,
        hiddenAt: true, hiddenReason: true,
        createdAt: true, updatedAt: true,
        user: { select: { username: true } },
        _count: { select: { revisions: true } },
      },
    });

    // Which of these comments have open reports, so the thread's "reported"
    // mark is a fact about the comment rather than a fact about which row the
    // moderator clicked open. One grouped query for the whole thread.
    const reported = rows.length > 0 ? await prisma.report.groupBy({
      by: ['targetId'],
      where: { targetType: 'comment', targetId: { in: rows.map(r => r.id) }, status: 'open' },
      _count: { _all: true },
    }) : [];
    const reportedBy = new Map(reported.map(r => [r.targetId, r._count._all]));

    // A tombstone keeps its place in the tree but has no content left to show.
    // Unlike the reader's view it keeps its author here: who wrote the comment
    // that was removed is exactly the sort of thing a moderator is looking for.
    const nodes = rows.map(c => ({
      id: c.id,
      parentId: c.parentId,
      author: c.user.username,
      title: c.deletedAt ? null : c.title,
      body: c.deletedAt ? '' : c.body,
      visibility: c.visibility,
      deleted: c.deletedAt !== null,
      // Hidden by a moderation run — the model's or an admin's, one column,
      // one state. The moderator's thread view is where that becomes visible
      // with a reason attached, because a hidden comment is still *here* for
      // an admin and reads as ordinary otherwise.
      hidden: c.hiddenAt !== null,
      hiddenReason: c.hiddenReason,
      openReports: reportedBy.get(c.id) ?? 0,
      edits: c._count.revisions,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      replies: [] as unknown[],
    }));

    const meta = rows.find(r => r.articleTitle) ?? rows[0];
    res.json({
      articleTitle: meta?.articleTitle ?? '',
      articleUrl: meta?.articleUrl ?? url ?? '',
      total: rows.length,
      // Oldest-first: a moderator is reading a conversation, not a feed.
      comments: assembleThread(nodes, 'oldest'),
    });
  } catch (err) {
    logger.error(err, 'Admin comment thread error');
    res.status(500).json({ error: 'Server error' });
  }
});

// DELETE /api/v1/admin/comments/:id — moderation delete of anyone's comment.
// Shares deleteCommentPreservingThread with the author's own delete, so replies
// below a removed comment survive here exactly as they do there.
router.delete('/comments/:id', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    // Read before deleting: afterwards there is no body left to describe, and
    // the audit row is the only place this comment will still exist.
    const before = await prisma.comment.findUnique({
      where: { id: req.params.id },
      select: {
        articleTitle: true, articleUrl: true, body: true, visibility: true,
        user: { select: { username: true } },
      },
    });
    if (!before) { res.status(404).json({ error: 'Not found' }); return; }
    const actorUsername = await actorName(req.userId!);

    const result = await prisma.$transaction(async tx => {
      const outcome = await deleteCommentPreservingThread(req.params.id, undefined, tx);
      if (outcome === 'not-found') return outcome;
      await recordAdminAction(tx, {
        actorId: req.userId!,
        actorUsername,
        action: ADMIN_ACTIONS.commentDelete,
        targetType: 'comment',
        targetId: req.params.id,
        targetLabel: `@${before.user.username} on ${before.articleTitle || before.articleUrl}`,
        metadata: {
          outcome,
          visibility: before.visibility,
          snippet: excerptOf(before.body, SNIPPET_CHARS),
        },
      });
      return outcome;
    });

    if (result === 'not-found') { res.status(404).json({ error: 'Not found' }); return; }
    res.json({ ok: true, deleted: result !== 'removed' });
  } catch (err) {
    logger.error(err, 'Admin delete comment error');
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Hide / restore / reply ───────────────────────────────────────────────────
// The reversible pair and the moderator's own voice, alongside the delete
// above. Hide sets the same column an enforcing moderation task sets
// (Comment.hiddenAt), so a comment hidden by a person and one hidden by the
// model are one state with one way back — and *restore* is the approve an
// admin needs the moment they disagree with the screen, which until now meant
// writing SQL. Nothing here may touch deletedAt: the tombstone stays the
// author's irreversible mark, per the schema's comment on the column.

/** Shared throttle for the three writes. Admin-only, but a write is a write. */
const commentActionLimiter = perUserLimiter({
  windowMs: 60_000,
  max: 30,
  message: 'Moderation actions are coming fast — take a moment.',
});

// POST /api/v1/admin/comments/:id/hide  { reason? }
router.post('/comments/:id/hide', commentActionLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  const { reason } = req.body as { reason?: unknown };
  if (reason !== undefined && reason !== null && typeof reason !== 'string') {
    res.status(400).json({ error: 'reason must be a string' });
    return;
  }
  try {
    // Read before acting, same bargain as the delete: afterwards the audit row
    // is the only place this comment's context still exists.
    const before = await prisma.comment.findUnique({
      where: { id: req.params.id },
      select: {
        articleTitle: true, articleUrl: true, body: true, visibility: true,
        hiddenAt: true, deletedAt: true,
        user: { select: { username: true } },
      },
    });
    if (!before) { res.status(404).json({ error: 'Not found' }); return; }
    if (before.deletedAt) {
      res.status(409).json({ error: 'That comment has been deleted — there is nothing left to hide.' });
      return;
    }
    if (before.hiddenAt) {
      res.status(409).json({ error: 'That comment is already hidden.' });
      return;
    }
    const actorUsername = await actorName(req.userId!);
    const text = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';

    await prisma.$transaction(async tx => {
      await tx.comment.update({
        where: { id: req.params.id },
        data: { hiddenAt: new Date(), hiddenReason: text || `hidden by @${actorUsername}` },
      });
      await recordAdminAction(tx, {
        actorId: req.userId!,
        actorUsername,
        action: ADMIN_ACTIONS.commentHide,
        targetType: 'comment',
        targetId: req.params.id,
        targetLabel: `@${before.user.username} on ${before.articleTitle || before.articleUrl}`,
        metadata: {
          reason: text,
          visibility: before.visibility,
          snippet: excerptOf(before.body, SNIPPET_CHARS),
        },
      });
    });
    res.json({ ok: true });
  } catch (err) {
    logger.error(err, 'Admin hide comment error');
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/v1/admin/comments/:id/unhide — restore. The approve.
router.post('/comments/:id/unhide', commentActionLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const before = await prisma.comment.findUnique({
      where: { id: req.params.id },
      select: {
        articleTitle: true, articleUrl: true, body: true, visibility: true,
        hiddenAt: true, hiddenReason: true, deletedAt: true,
        user: { select: { username: true } },
      },
    });
    if (!before) { res.status(404).json({ error: 'Not found' }); return; }
    if (before.deletedAt) {
      res.status(409).json({ error: 'That comment has been deleted — restoring does not bring deleted content back.' });
      return;
    }
    if (!before.hiddenAt) {
      res.status(409).json({ error: 'That comment is not hidden.' });
      return;
    }
    const actorUsername = await actorName(req.userId!);

    await prisma.$transaction(async tx => {
      await tx.comment.update({
        where: { id: req.params.id },
        data: { hiddenAt: null, hiddenReason: '' },
      });
      await recordAdminAction(tx, {
        actorId: req.userId!,
        actorUsername,
        action: ADMIN_ACTIONS.commentUnhide,
        targetType: 'comment',
        targetId: req.params.id,
        targetLabel: `@${before.user.username} on ${before.articleTitle || before.articleUrl}`,
        metadata: {
          // What the screen — or an earlier admin — had said about it. The
          // rate at which these overrides happen is the number the shadow-mode
          // experiment in lib/ai/moderate.ts exists to produce.
          previousReason: before.hiddenReason,
          visibility: before.visibility,
          snippet: excerptOf(before.body, SNIPPET_CHARS),
        },
      });
    });
    res.json({ ok: true });
  } catch (err) {
    logger.error(err, 'Admin unhide comment error');
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/v1/admin/comments/:id/reply  { body }
//
// A moderator answering in the thread, as themselves. The comment row is the
// record — it is publicly attributable the moment it is public — so no audit
// row: AdminAction is for what an admin did to *somebody else's* content, and
// this is the admin writing their own.
router.post('/comments/:id/reply', commentActionLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  const { body } = req.body as { body?: unknown };
  // The same gates the public comment route applies, minus the visibility
  // ladder: the moderator is answering inside a thread they can already see,
  // and the reply inherits the thread's tier rather than choosing one.
  if (typeof body !== 'string' || body.length > MAX_COMMENT_BODY) {
    res.status(400).json({ error: `body must be a string of ≤${MAX_COMMENT_BODY} characters` });
    return;
  }
  if (isBlankHtml(body)) { res.status(400).json({ error: 'Reply is empty' }); return; }
  if (commentTextLength(body) > MAX_COMMENT_TEXT) {
    res.status(400).json({ error: `Reply is too long — keep it under ${MAX_COMMENT_TEXT.toLocaleString()} characters` });
    return;
  }
  try {
    const parent = await prisma.comment.findUnique({
      where: { id: req.params.id },
      select: {
        id: true, articleKey: true, articleUrl: true, articleTitle: true,
        visibility: true, deletedAt: true, hiddenAt: true, userId: true,
      },
    });
    if (!parent) { res.status(404).json({ error: 'Not found' }); return; }
    if (parent.deletedAt) {
      res.status(409).json({ error: 'You can’t reply to a deleted comment' });
      return;
    }
    if (parent.hiddenAt) {
      // A reply under a hidden parent reads as an orphan to everyone else —
      // the thread assembly lifts parentless replies to root level. Restore
      // first, or the reply is floating over content nobody can see.
      res.status(409).json({ error: 'That comment is hidden — restore it before replying to it.' });
      return;
    }

    const created = await prisma.comment.create({
      data: {
        userId: req.userId!,
        articleKey: parent.articleKey,
        articleUrl: parent.articleUrl,
        articleTitle: parent.articleTitle,
        parentId: parent.id,
        // The thread's own tier: a public thread gets a public reply, and a
        // friends or private thread stays at that tier. A moderator speaking
        // in a private thread is speaking into it, not about it.
        visibility: parent.visibility,
        body: sanitizeCommentHtml(body),
      },
      select: { id: true },
    });

    // The person being answered hears about it, same as any reply — unless the
    // admin is answering themselves. Best-effort: a reply that lands but does
    // not notify is still a reply.
    if (parent.userId !== req.userId) {
      await prisma.notification.create({
        data: {
          userId: parent.userId,
          type: 'comment_reply',
          actorId: req.userId!,
          articleKey: parent.articleKey,
          articleUrl: parent.articleUrl,
          articleTitle: parent.articleTitle,
          commentId: created.id,
        },
      }).catch(err => logger.warn(err, 'Moderation reply notification failed'));
    }

    // Deliberately no screenNewComment and no onCommentPosted. The screen
    // exists to catch abuse from the community; a moderator's reply is neither
    // community nor abuse-shaped, and screening it would be the instance
    // moderating itself in a loop. The explore triggers count comments as a
    // signal of discussion worth exploring, and a moderator's reply is not
    // new discussion — letting it nudge a threshold would let moderation
    // shape what gets generated.
    res.status(201).json({ ok: true, id: created.id });
  } catch (err) {
    logger.error(err, 'Admin reply comment error');
    res.status(500).json({ error: 'Server error' });
  }
});

// PATCH /api/v1/admin/blog-posts/:id/visibility — moderation takedown. Narrowing
// to 'private' unpublishes without destroying the author's draft; widening is
// deliberately not offered, since publishing on someone's behalf isn't
// moderation.
router.patch('/blog-posts/:id/visibility', async (req: AuthRequest, res: Response): Promise<void> => {
  const { visibility } = req.body as { visibility?: unknown };
  if (visibility !== 'private') {
    res.status(400).json({ error: 'Admins may only unpublish a post (visibility: "private")' });
    return;
  }
  try {
    const before = await prisma.blogPost.findUnique({
      where: { id: req.params.id },
      select: { title: true, visibility: true, slug: true, user: { select: { username: true } } },
    });
    if (!before) { res.status(404).json({ error: 'Not found' }); return; }
    // Already private — nothing changed, so nothing to record. Without this an
    // idle click would write an audit row describing a no-op.
    if (before.visibility === 'private') { res.json({ ok: true }); return; }
    const actorUsername = await actorName(req.userId!);

    await prisma.$transaction(async tx => {
      await tx.blogPost.update({ where: { id: req.params.id }, data: { visibility } });
      await recordAdminAction(tx, {
        actorId: req.userId!,
        actorUsername,
        action: ADMIN_ACTIONS.postUnpublish,
        targetType: 'blogPost',
        targetId: req.params.id,
        targetLabel: `“${before.title}” by @${before.user.username}`,
        metadata: { slug: before.slug, visibility: { from: before.visibility, to: 'private' } },
      });
    });

    res.json({ ok: true });
  } catch (err) {
    logger.error(err, 'Admin blog visibility error');
    res.status(500).json({ error: 'Server error' });
  }
});

router.patch('/users/:id/admin', async (req: AuthRequest, res: Response): Promise<void> => {
  const { isAdmin } = req.body as { isAdmin?: unknown };
  if (typeof isAdmin !== 'boolean') {
    res.status(400).json({ error: 'isAdmin (boolean) required' });
    return;
  }
  // Self-demotion is blocked so the system can never end up with zero admins
  if (req.params.id === req.userId && !isAdmin) {
    res.status(400).json({ error: 'You cannot remove your own admin access' });
    return;
  }
  try {
    const before = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: { username: true, isAdmin: true },
    });
    if (!before) { res.status(404).json({ error: 'Not found' }); return; }
    if (before.isAdmin === isAdmin) { res.json({ ok: true }); return; }   // no-op
    const actorUsername = await actorName(req.userId!);

    await prisma.$transaction(async tx => {
      await tx.user.update({ where: { id: req.params.id }, data: { isAdmin } });
      await recordAdminAction(tx, {
        actorId: req.userId!,
        actorUsername,
        action: isAdmin ? ADMIN_ACTIONS.userPromote : ADMIN_ACTIONS.userDemote,
        targetType: 'user',
        targetId: req.params.id,
        targetLabel: `@${before.username}`,
        metadata: { isAdmin: { from: before.isAdmin, to: isAdmin } },
      });
    });

    res.json({ ok: true });
  } catch (err) {
    logger.error(err, 'Admin toggle error');
    res.status(500).json({ error: 'Server error' });
  }
});

router.patch('/users/:id/ban', async (req: AuthRequest, res: Response): Promise<void> => {
  const { banned } = req.body as { banned?: unknown };
  if (typeof banned !== 'boolean') {
    res.status(400).json({ error: 'banned (boolean) required' });
    return;
  }
  if (req.params.id === req.userId) {
    res.status(400).json({ error: 'You cannot ban yourself' });
    return;
  }
  try {
    const before = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: { username: true, bannedAt: true },
    });
    if (!before) { res.status(404).json({ error: 'Not found' }); return; }
    if (!!before.bannedAt === banned) { res.json({ ok: true }); return; }   // no-op
    const actorUsername = await actorName(req.userId!);

    const revoked = await prisma.$transaction(async tx => {
      await tx.user.update({
        where: { id: req.params.id },
        data: { bannedAt: banned ? new Date() : null },
      });
      // Revoke every session — combined with the ban check in requireAuth,
      // the user is locked out immediately, not at token expiry.
      const { count } = banned
        ? await tx.refreshToken.deleteMany({ where: { userId: req.params.id } })
        : { count: 0 };
      await recordAdminAction(tx, {
        actorId: req.userId!,
        actorUsername,
        action: banned ? ADMIN_ACTIONS.userBan : ADMIN_ACTIONS.userUnban,
        targetType: 'user',
        targetId: req.params.id,
        targetLabel: `@${before.username}`,
        metadata: { sessionsRevoked: count, previouslyBannedAt: before.bannedAt },
      });
      return count;
    });

    res.json({ ok: true, sessionsRevoked: revoked });
  } catch (err) {
    logger.error(err, 'Admin ban error');
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/users/:id', async (req: AuthRequest, res: Response): Promise<void> => {
  if (req.params.id === req.userId) {
    res.status(400).json({ error: 'You cannot delete your own account' });
    return;
  }
  try {
    // The heaviest action in the panel, and the only one with nothing left to
    // inspect afterwards — so the audit row carries a census of what the
    // cascade took with it.
    const before = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: {
        username: true, email: true, isAdmin: true, createdAt: true,
        _count: { select: { feedSubscriptions: true, feedFolders: true, readingList: true, comments: true, blogPosts: true } },
      },
    });
    if (!before) { res.status(404).json({ error: 'Not found' }); return; }
    const actorUsername = await actorName(req.userId!);

    await prisma.$transaction(async tx => {
      // Sites, folders, reading list, read state and sessions all cascade
      await tx.user.delete({ where: { id: req.params.id } });
      await recordAdminAction(tx, {
        actorId: req.userId!,
        actorUsername,
        action: ADMIN_ACTIONS.userDelete,
        targetType: 'user',
        targetId: req.params.id,
        targetLabel: `@${before.username}`,
        metadata: {
          email: before.email,
          wasAdmin: before.isAdmin,
          registeredAt: before.createdAt,
          cascaded: {
            sites: before._count.feedSubscriptions,
            siteFolders: before._count.feedFolders,
            readingItems: before._count.readingList,
            comments: before._count.comments,
            blogPosts: before._count.blogPosts,
          },
        },
      });
    });

    res.json({ ok: true });
  } catch (err) {
    logger.error(err, 'Admin delete error');
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Reports ──────────────────────────────────────────────────────────────────

// One report, as the moderation UI reads it. Shared by the queue and the
// single-report fetch the bell's alert opens, so the two can't drift into
// describing the same row differently.
//
// `reportsAgainstSubject` counts every report naming this person, this one
// included — so its smallest value is 1, and anything above that is a pattern.
function toReportJson(r: Prisma.ReportGetPayload<object>, reportsAgainstSubject: number) {
  return {
    id: r.id,
    reporter: r.reporterUsername,
    // Null once that account is gone — the username above survives
    reporterExists: r.reporterId !== null,
    subject: r.subjectUsername,
    subjectExists: r.subjectId !== null,
    targetType: r.targetType,
    targetId: r.targetId,
    targetLabel: r.targetLabel,
    targetUrl: r.targetUrl,
    snapshot: r.snapshot,
    category: r.category,
    categoryLabel: categoryLabel(r.category),
    note: r.note,
    status: r.status,
    resolvedBy: r.resolvedByUsername,
    resolutionNote: r.resolutionNote,
    resolvedAt: r.resolvedAt,
    reportsAgainstSubject,
    createdAt: r.createdAt,
  };
}

// GET /api/v1/admin/reports?status=open&cursor= — the moderation queue.
//
// Paginated like the audit trail rather than capped like the detail tables: the
// queue is work to get through, and a cap would quietly hide the oldest thing
// waiting, which is exactly the one that needs attention.
//
// Each row carries `priorReports` — how many other reports name the same person.
// One report is an incident; the fifth about the same account is a pattern, and
// a moderator should not have to run a search to notice the difference.
router.get('/reports', async (req: AuthRequest, res: Response): Promise<void> => {
  const { cursor, status, category } = req.query as Record<string, string | undefined>;
  try {
    const where = {
      // Defaults to the open queue — the reason anyone opens this tab. Pass
      // status=all to read back through everything already handled.
      ...(status === 'all' ? {} : { status: status || 'open' }),
      ...(category ? { category } : {}),
    };

    const rows = await prisma.report.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: REPORT_PAGE + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    const page = rows.slice(0, REPORT_PAGE);

    // One grouped count for the whole page rather than a per-row subquery.
    // Keyed on subjectId, so it follows the person rather than the content.
    const subjectIds = [...new Set(page.map(r => r.subjectId).filter((id): id is string => id !== null))];
    const priorBySubject = new Map<string, number>();
    if (subjectIds.length > 0) {
      const grouped = await prisma.report.groupBy({
        by: ['subjectId'],
        where: { subjectId: { in: subjectIds } },
        _count: { _all: true },
      });
      for (const g of grouped) {
        if (g.subjectId) priorBySubject.set(g.subjectId, g._count._all);
      }
    }

    res.json({
      reports: page.map(r =>
        toReportJson(r, r.subjectId ? (priorBySubject.get(r.subjectId) ?? 1) : 1)),
      nextCursor: rows.length > REPORT_PAGE ? page[page.length - 1].id : null,
    });
  } catch (err) {
    logger.error(err, 'Admin reports error');
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/v1/admin/reports/count — the queue depth, for the tab's badge.
router.get('/reports/count', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    res.json({ open: await prisma.report.count({ where: { status: 'open' } }) });
  } catch (err) {
    logger.error(err, 'Admin report count error');
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/v1/admin/reports/:id — one report, whatever its status or age.
//
// This is what the bell's alert opens. Fetching it directly rather than hunting
// for it in the paged queue is the only approach that always works: by the time
// a moderator clicks the alert the report may have been handled by a colleague
// (so it has left the open filter) or pushed onto page three by newer arrivals.
router.get('/reports/:id', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const r = await prisma.report.findUnique({ where: { id: req.params.id } });
    if (!r) { res.status(404).json({ error: 'Not found' }); return; }

    const reportsAgainstSubject = r.subjectId
      ? await prisma.report.count({ where: { subjectId: r.subjectId } })
      : 1;

    res.json({ report: toReportJson(r, reportsAgainstSubject) });
  } catch (err) {
    logger.error(err, 'Admin report error');
    res.status(500).json({ error: 'Server error' });
  }
});

// PATCH /api/v1/admin/reports/:id { status: 'resolved' | 'dismissed', note? }
//
// Closing a report records *the moderator's judgement*, nothing more. Acting on
// the content — deleting the comment, unpublishing the post, banning the author
// — stays with the endpoints that already do those things, each writing its own
// audit row. Folding them together here would make one click mean two different
// things and leave the audit trail unable to say which.
router.patch('/reports/:id', async (req: AuthRequest, res: Response): Promise<void> => {
  const { status, note } = req.body as { status?: unknown; note?: unknown };
  if (!isResolution(status)) {
    res.status(400).json({ error: "status must be 'resolved' or 'dismissed'" });
    return;
  }
  if (note !== undefined && note !== null && typeof note !== 'string') {
    res.status(400).json({ error: 'note must be a string' });
    return;
  }
  const resolutionNote = typeof note === 'string' ? note.trim().slice(0, MAX_REPORT_NOTE) : '';

  try {
    const before = await prisma.report.findUnique({
      where: { id: req.params.id },
      select: { status: true, category: true, targetLabel: true, targetType: true, subjectUsername: true, reporterUsername: true },
    });
    if (!before) { res.status(404).json({ error: 'Not found' }); return; }
    // Already handled — answer with what it was decided, rather than silently
    // overwriting another moderator's judgement.
    if (before.status !== 'open') {
      res.status(409).json({ error: `This report was already ${before.status}` });
      return;
    }
    const actorUsername = await actorName(req.userId!);

    await prisma.$transaction(async tx => {
      await tx.report.update({
        where: { id: req.params.id },
        data: {
          status,
          resolvedById: req.userId!,
          resolvedByUsername: actorUsername,
          resolutionNote,
          resolvedAt: new Date(),
        },
      });
      await recordAdminAction(tx, {
        actorId: req.userId!,
        actorUsername,
        action: status === 'resolved' ? ADMIN_ACTIONS.reportResolve : ADMIN_ACTIONS.reportDismiss,
        targetType: 'report',
        targetId: req.params.id,
        targetLabel: before.targetLabel,
        metadata: {
          category: before.category,
          reportedType: before.targetType,
          subject: before.subjectUsername,
          reporter: before.reporterUsername,
          ...(resolutionNote ? { note: resolutionNote } : {}),
        },
      });
    });

    res.json({ ok: true });
  } catch (err) {
    logger.error(err, 'Admin resolve report error');
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/v1/admin/audit — the moderation record, newest first.
//
// Cursor-paginated rather than capped like the other detail tables: those are
// for spot-checking current state, but an audit trail is only worth having if
// you can read all the way back through it.
//
// Read-only by construction. There is no PATCH or DELETE here, and there never
// should be — a trail somebody can edit answers no question worth asking.
router.get('/audit', async (req: AuthRequest, res: Response): Promise<void> => {
  const { cursor, actor, action, targetType, subjectId } = req.query as Record<string, string | undefined>;
  try {
    const where = {
      ...(actor ? { actorUsername: actor } : {}),
      ...(action ? { action } : {}),
      ...(targetType ? { targetType } : {}),
      // One account's whole record: what was done to it, and anything it did.
      // What the Users tab shows beside a row — a ban, a promotion, a delete —
      // is the evidence a moderation decision is made on.
      ...(subjectId ? { OR: [{ targetType: 'user', targetId: subjectId }, { actorId: subjectId }] } : {}),
    };

    const rows = await prisma.adminAction.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: AUDIT_PAGE + 1,          // one extra row tells us another page exists
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    const page = rows.slice(0, AUDIT_PAGE);
    res.json({
      entries: page.map(r => ({
        id: r.id,
        actor: r.actorUsername,
        // Null once that admin's account is gone — the username above survives
        actorExists: r.actorId !== null,
        action: r.action,
        label: actionLabel(r.action),
        destructive: isDestructive(r.action),
        targetType: r.targetType,
        targetId: r.targetId,
        targetLabel: r.targetLabel,
        metadata: r.metadata,
        createdAt: r.createdAt,
      })),
      nextCursor: rows.length > AUDIT_PAGE ? page[page.length - 1].id : null,
    });
  } catch (err) {
    logger.error(err, 'Admin audit error');
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Errors ───────────────────────────────────────────────────────────────────
// What's broken, in two halves that answer different questions: the incidents
// themselves (ErrorLog), and the standing health of the feed subscriptions,
// which is state rather than history and so doesn't belong in a log.

// GET /api/v1/admin/errors?cursor=&source=
// Paged like the audit trail, for the same reason: a cap would hide the oldest
// thing without saying so, and here the oldest thing may be the first symptom.
router.get('/errors', async (req: AuthRequest, res: Response): Promise<void> => {
  const { cursor, source } = req.query as Record<string, string | undefined>;
  try {
    const where = source === 'server' || source === 'feed' ? { source } : {};

    const [rows, counts] = await Promise.all([
      prisma.errorLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: ERROR_PAGE + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      }),
      // Unfiltered on purpose: the tallies label the filter chips, so they have
      // to describe the whole log rather than the slice currently shown.
      prisma.errorLog.groupBy({ by: ['source'], _count: { _all: true } }),
    ]);

    const page = rows.slice(0, ERROR_PAGE);
    res.json({
      entries: page.map(r => ({
        id: r.id,
        source: r.source,
        message: r.message,
        detail: r.detail,
        method: r.method,
        path: r.path,
        status: r.status,
        username: r.username,
        feedUrl: r.feedUrl,
        createdAt: r.createdAt,
      })),
      counts: {
        server: counts.find(c => c.source === 'server')?._count._all ?? 0,
        feed: counts.find(c => c.source === 'feed')?._count._all ?? 0,
      },
      retentionDays: ERROR_LOG_RETENTION_DAYS,
      nextCursor: rows.length > ERROR_PAGE ? page[page.length - 1].id : null,
    });
  } catch (err) {
    logger.error(err, 'Admin error log error');
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/v1/admin/feeds/health — the feeds currently failing, worst first.
// Only feeds with a live failure run: a feed that broke last month and has
// worked ever since has consecutiveFailures 0 and is not a problem to show.
router.get('/feeds/health', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const [failing, total, healthy] = await Promise.all([
      prisma.feed.findMany({
        where: { consecutiveFailures: { gt: 0 } },
        orderBy: [{ consecutiveFailures: 'desc' }, { lastErrorAt: 'desc' }],
        take: FAILING_FEED_LIMIT,
        select: {
          id: true, fetchUrl: true, title: true, consecutiveFailures: true,
          lastError: true, lastErrorAt: true, lastSuccessAt: true,
        },
      }),
      prisma.feed.count(),
      prisma.feed.count({ where: { consecutiveFailures: 0 } }),
    ]);

    res.json({
      feeds: failing.map(f => ({
        id: f.id,
        url: f.fetchUrl,
        title: f.title,
        consecutiveFailures: f.consecutiveFailures,
        lastError: f.lastError,
        lastErrorAt: f.lastErrorAt,
        lastSuccessAt: f.lastSuccessAt,
        // Crossing the alert threshold is what an admin was told about, so the
        // list marks the same line rather than making them count.
        alerting: f.consecutiveFailures >= FEED_FAILURE_ALERT_THRESHOLD,
      })),
      total,
      healthy,
    });
  } catch (err) {
    logger.error(err, 'Admin feed health error');
    res.status(500).json({ error: 'Server error' });
  }
});

// How many people subscribe to each feed, keyed the way Feed rows are.
//
// FeedSubscription stores the URL a user typed, while Feed dedupes on
// canonicalFeedKey — so http://x.com/feed and https://www.x.com/feed/ are two
// subscription rows pointing at one feed, and counting the rows per literal URL
// would report both as separate feeds with one subscriber each. Canonicalising
// has to happen here rather than in SQL, since that function is TypeScript.
//
// One grouped query for the whole instance: the distinct-URL count is on the
// order of the feed count (hundreds), not the subscription count.
async function subscribersByFeedKey(): Promise<Map<string, number>> {
  const rows = await prisma.feedSubscription.groupBy({
    by: ['url'],
    _count: { _all: true },
  });
  const byKey = new Map<string, number>();
  for (const row of rows) {
    const key = canonicalFeedKey(row.url);
    byKey.set(key, (byKey.get(key) ?? 0) + row._count._all);
  }
  return byKey;
}

// The columns the feed list can be ordered by, split by where the sort can
// actually happen.
//
// Most map onto a Feed column, so the database orders and pages them and the
// request touches one page of rows. `subscribers` and `articles` do not: both
// are counts aggregated across other tables (and `subscribers` is keyed by
// canonicalFeedKey, which is a TypeScript function, not SQL). Ordering by those
// means counting for every matching feed before the page can be cut — see the
// note in the handler for why that is acceptable and where it stops being so.
const FEED_SORT_COLUMNS = {
  checked: 'lastCheckedAt',
  success: 'lastSuccessAt',
  requested: 'lastRequestedAt',
  failures: 'consecutiveFailures',
  title: 'title',
  url: 'fetchUrl',
} as const;
const FEED_SORT_COMPUTED = ['subscribers', 'articles'] as const;

type FeedSortKey = keyof typeof FEED_SORT_COLUMNS | (typeof FEED_SORT_COMPUTED)[number];

function isFeedSort(v: string): v is FeedSortKey {
  return v in FEED_SORT_COLUMNS || (FEED_SORT_COMPUTED as readonly string[]).includes(v);
}

// GET /api/v1/admin/feeds?q=&offset=&status=&sort=&dir=
//
// Every feed the instance polls, searchable, filterable and sortable.
// /feeds/health answers "what is broken"; this answers the questions either side
// of it — is this URL even subscribed to, when was it last looked at, is anyone
// actually reading it, and is it still being polled at all.
//
// Offset-paged rather than cursor-paged, unlike the logs: this is a search over
// standing state where a total ("31 of 412 feeds") is worth having, and rows
// don't stream in at the head the way log entries do.
router.get('/feeds', async (req: AuthRequest, res: Response): Promise<void> => {
  const { q, offset, status, sort, dir } = req.query as Record<string, string | undefined>;
  const skip = Math.max(0, Math.min(10_000, Number.parseInt(offset ?? '0', 10) || 0));
  const term = (q ?? '').trim();
  const dormantBefore = new Date(Date.now() - DEMAND_WINDOW_MS);

  // Unknown values fall back rather than 400: a sort key is a UI detail, and an
  // older client asking for one this build dropped should still get its list.
  const sortKey: FeedSortKey = sort && isFeedSort(sort) ? sort : 'checked';
  const desc = dir !== 'asc';

  try {
    // ANDed as a list rather than spread into one object: search and the dormant
    // filter both want an OR, and spreading would leave only the last one.
    const filters: Prisma.FeedWhereInput[] = [];
    if (term) {
      filters.push({
        OR: [
          { fetchUrl: { contains: term, mode: 'insensitive' } },
          { title: { contains: term, mode: 'insensitive' } },
        ],
      });
    }
    // 'failing' is a live failure run on a feed still being polled; 'disabled'
    // is one that has stopped. They were the same thing before disabling
    // existed, and conflating them now would bury the feeds that need a decision
    // among the ones that are merely having a bad hour.
    if (status === 'failing') filters.push({ consecutiveFailures: { gt: 0 }, disabledAt: null });
    if (status === 'healthy') filters.push({ consecutiveFailures: 0, disabledAt: null });
    if (status === 'disabled') filters.push({ disabledAt: { not: null } });
    if (status === 'blocked') filters.push({ disabledReason: 'blocked' });
    if (status === 'dormant') {
      filters.push({ OR: [{ lastRequestedAt: null }, { lastRequestedAt: { lt: dormantBefore } }] });
    }
    const where: Prisma.FeedWhereInput = filters.length > 0 ? { AND: filters } : {};

    const select = {
      id: true, fetchUrl: true, canonicalKey: true, title: true,
      lastCheckedAt: true, lastSuccessAt: true, lastRequestedAt: true,
      consecutiveFailures: true, lastError: true, lastErrorAt: true,
      disabledAt: true, disabledReason: true,
    } as const;

    const subscribers = await subscribersByFeedKey();

    let rows: Prisma.FeedGetPayload<{ select: typeof select }>[];
    let total: number;
    let itemsByFeed: Map<string, number>;

    if (sortKey === 'subscribers' || sortKey === 'articles') {
      // The count-ordered path. Every matching feed has to be counted before the
      // page can be cut, so this reads ids for the whole result set rather than
      // one page — bounded by the feed count, which is the same order as the
      // subscriber map already loaded above and is in the hundreds on a real
      // instance. If a deployment ever outgrows that, this is the branch to
      // replace with a materialised count column, not the whole handler.
      const all = await prisma.feed.findMany({ where, select });
      total = all.length;

      const counts = await prisma.feedItem.groupBy({
        by: ['feedId'],
        where: { feedId: { in: all.map(f => f.id) } },
        _count: { _all: true },
      });
      itemsByFeed = new Map(counts.map(c => [c.feedId, c._count._all]));

      const valueOf = (f: (typeof all)[number]): number =>
        sortKey === 'subscribers'
          ? subscribers.get(f.canonicalKey) ?? 0
          : itemsByFeed.get(f.id) ?? 0;

      // id as the tiebreak so equal counts — which is most of them, since most
      // feeds have one subscriber — page stably instead of reshuffling between
      // requests and showing the same feed twice.
      all.sort((a, b) => {
        const diff = valueOf(a) - valueOf(b);
        if (diff !== 0) return desc ? -diff : diff;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
      rows = all.slice(skip, skip + FEED_PAGE);
    } else {
      const column = FEED_SORT_COLUMNS[sortKey];
      // Nulls last whichever direction, for both orderings of every column: a
      // feed that has never succeeded has no date to compare, and floating those
      // to the top of an ascending sort would bury the oldest real value, which
      // is the thing being looked for.
      const orderBy: Prisma.FeedOrderByWithRelationInput[] = [
        { [column]: { sort: desc ? 'desc' : 'asc', nulls: 'last' } } as Prisma.FeedOrderByWithRelationInput,
        { id: 'asc' },
      ];

      [rows, total] = await Promise.all([
        prisma.feed.findMany({ where, orderBy, skip, take: FEED_PAGE, select }),
        prisma.feed.count({ where }),
      ]);

      // Stored articles per feed, one grouped query for the page
      const counts = await prisma.feedItem.groupBy({
        by: ['feedId'],
        where: { feedId: { in: rows.map(r => r.id) } },
        _count: { _all: true },
      });
      itemsByFeed = new Map(counts.map(c => [c.feedId, c._count._all]));
    }

    res.json({
      feeds: rows.map(f => ({
        id: f.id,
        url: f.fetchUrl,
        title: f.title,
        lastCheckedAt: f.lastCheckedAt,
        lastSuccessAt: f.lastSuccessAt,
        lastRequestedAt: f.lastRequestedAt,
        consecutiveFailures: f.consecutiveFailures,
        lastError: f.lastError,
        lastErrorAt: f.lastErrorAt,
        disabledAt: f.disabledAt,
        disabledReason: f.disabledReason,
        subscribers: subscribers.get(f.canonicalKey) ?? 0,
        items: itemsByFeed.get(f.id) ?? 0,
        // The scheduler has stopped polling this one until somebody opens it
        // again — which is by design, and looks identical to neglect otherwise.
        // Meaningless once a feed is disabled, since nothing polls it either way.
        dormant: !f.disabledAt && (!f.lastRequestedAt || f.lastRequestedAt < dormantBefore),
      })),
      total,
      offset: skip,
      nextOffset: skip + rows.length < total ? skip + rows.length : null,
      sort: sortKey,
      dir: desc ? 'desc' : 'asc',
      dormantAfterDays: Math.round(DEMAND_WINDOW_MS / 86_400_000),
      // So the panel can explain the automatic behaviour in the same words the
      // refresher implements it in, rather than hardcoding a number that drifts.
      disableAfterFailures: FEED_FAILURE_DISABLE_THRESHOLD,
    });
  } catch (err) {
    logger.error(err, 'Admin feed list error');
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Feed actions ────────────────────────────────────────────────────────────
// Disable is the reversible one and the one to reach for; delete is here because
// a feed that was never a feed (a typo, a spam URL) has no reason to stay in the
// table. Neither touches FeedSubscription: those belong to users, and removing
// somebody's subscription without telling them is not an admin action this
// offers. A disabled feed simply stops producing articles.

/** Shared shape for the three actions below: fetch, act, audit, answer. */
async function feedAction(
  req: AuthRequest,
  res: Response,
  action: 'disable' | 'enable' | 'delete',
): Promise<void> {
  const { id } = req.params;
  try {
    const feed = await prisma.feed.findUnique({
      where: { id },
      select: { id: true, fetchUrl: true, title: true, disabledAt: true, disabledReason: true },
    });
    if (!feed) { res.status(404).json({ error: 'That feed no longer exists' }); return; }

    // Re-enabling a feed whose host is still blocked would be undone by the next
    // refresh, which reads as the button not working. Say so instead.
    if (action === 'enable' && feed.disabledReason === 'blocked') {
      const rule = await blockedRuleFor(feed.fetchUrl);
      if (rule) {
        res.status(409).json({
          error: `That feed's address is covered by the block rule "${rule.pattern}". Remove the rule first.`,
        });
        return;
      }
    }

    const actor = await actorName(req.userId!);
    const label = feed.title || feed.fetchUrl;

    await prisma.$transaction(async tx => {
      if (action === 'delete') {
        // FeedItem cascades. FeedFetchLog and ErrorLog do not — they hold plain
        // columns rather than a relation precisely so the history of a deleted
        // feed survives it.
        await tx.feed.delete({ where: { id } });
      } else {
        await tx.feed.update({
          where: { id },
          data: action === 'disable'
            ? { disabledAt: new Date(), disabledReason: 'manual' }
            // Clearing the failure run as well: leaving it at 20 would put the
            // feed one bad fetch away from switching itself straight back off,
            // which makes the retry look like it never happened.
            : { disabledAt: null, disabledReason: null, consecutiveFailures: 0, failureAlertedAt: null },
        });
      }

      await recordAdminAction(tx, {
        actorId: req.userId!,
        actorUsername: actor,
        action: action === 'disable' ? ADMIN_ACTIONS.feedDisable
          : action === 'enable' ? ADMIN_ACTIONS.feedEnable
          : ADMIN_ACTIONS.feedDelete,
        targetType: 'feed',
        targetId: feed.id,
        targetLabel: label,
        metadata: { url: feed.fetchUrl, previousReason: feed.disabledReason },
      });
    });

    res.json({ ok: true });
  } catch (err) {
    logger.error(err, `Admin feed ${action} error`);
    res.status(500).json({ error: 'Server error' });
  }
}

router.post('/feeds/:id/disable', (req: AuthRequest, res) => feedAction(req, res, 'disable'));
router.post('/feeds/:id/enable', (req: AuthRequest, res) => feedAction(req, res, 'enable'));
router.delete('/feeds/:id', (req: AuthRequest, res) => feedAction(req, res, 'delete'));

// POST /api/v1/admin/feeds/:id/retry — the health table's per-row hand-crank.
// A failing feed waits up to a full scheduler cycle for its next turn; an admin
// staring at the row wants the attempt NOW, and the answer with it. The fetch
// itself is the scheduler's own primitive (retryFeedNow), so this route adds no
// fetching logic of its own - only the lookup, the crank, and the row read back
// afterwards so the client can update the line without refetching the list.
router.post('/feeds/:id/retry', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const SELECT = {
      id: true, title: true, consecutiveFailures: true,
      lastError: true, lastErrorAt: true, lastSuccessAt: true,
    } as const;
    const before = await prisma.feed.findUnique({ where: { id: req.params.id }, select: SELECT });
    if (!before) { res.status(404).json({ error: 'Not found' }); return; }

    // refreshOne takes the columns doRefresh needs; lastCheckedAt/etag/
    // lastModified come along because the same row already carries them.
    const fetchable = await prisma.feed.findUnique({
      where: { id: req.params.id },
      select: { id: true, fetchUrl: true, lastCheckedAt: true, etag: true, lastModified: true },
    });
    if (!fetchable) { res.status(404).json({ error: 'Not found' }); return; }

    await retryFeedNow(fetchable);

    const after = await prisma.feed.findUnique({ where: { id: req.params.id }, select: SELECT });
    res.json({
      feed: after && {
        id: after.id,
        url: fetchable.fetchUrl,
        title: after.title,
        consecutiveFailures: after.consecutiveFailures,
        lastError: after.lastError,
        lastErrorAt: after.lastErrorAt,
        lastSuccessAt: after.lastSuccessAt,
        alerting: after.consecutiveFailures >= FEED_FAILURE_ALERT_THRESHOLD,
      },
    });
  } catch (err) {
    logger.error(err, 'Admin feed retry error');
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/v1/admin/feeds/log?cursor=&outcome=&feedId=&q=
//
// Every refresh attempt, newest first — the successes and the 304s as well as
// the failures. The error log can only say what broke; this says whether the
// refresher ran at all, which is the first thing to establish when a feed looks
// stuck. `summary` tallies the last 24 hours across the whole log (not the
// filtered page), so the chips can be labelled with what they'd show.
router.get('/feeds/log', async (req: AuthRequest, res: Response): Promise<void> => {
  const { cursor, outcome, feedId, q } = req.query as Record<string, string | undefined>;
  const term = (q ?? '').trim();

  try {
    const where: Prisma.FeedFetchLogWhereInput = {
      ...(outcome === 'success' || outcome === 'unchanged' || outcome === 'failed' ? { outcome } : {}),
      ...(feedId ? { feedId } : {}),
      ...(term
        ? {
            OR: [
              { feedUrl: { contains: term, mode: 'insensitive' as const } },
              { feedTitle: { contains: term, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [rows, tallies] = await Promise.all([
      prisma.feedFetchLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: FEED_LOG_PAGE + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      }),
      prisma.feedFetchLog.groupBy({
        by: ['outcome'],
        where: { createdAt: { gte: new Date(Date.now() - FEED_LOG_SUMMARY_MS) } },
        _count: { _all: true },
      }),
    ]);

    const page = rows.slice(0, FEED_LOG_PAGE);
    const tally = (name: string) => tallies.find(t => t.outcome === name)?._count._all ?? 0;

    res.json({
      entries: page.map(r => ({
        id: r.id,
        feedId: r.feedId,
        feedUrl: r.feedUrl,
        feedTitle: r.feedTitle,
        outcome: r.outcome,
        status: r.status,
        durationMs: r.durationMs,
        items: r.items,
        newItems: r.newItems,
        error: r.error,
        createdAt: r.createdAt,
      })),
      summary: {
        success: tally('success'),
        unchanged: tally('unchanged'),
        failed: tally('failed'),
      },
      retentionDays: FEED_LOG_RETENTION_DAYS,
      nextCursor: rows.length > FEED_LOG_PAGE ? page[page.length - 1].id : null,
    });
  } catch (err) {
    logger.error(err, 'Admin feed log error');
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Blocked domains ─────────────────────────────────────────────────────────
// Hosts this instance refuses to poll. See feedBlocklist for what the two rule
// kinds mean and why matching is done on whole labels.

// GET /api/v1/admin/blocked-domains
//
// Reports how many stored feeds each rule currently covers, because a rule with
// no effect and a rule holding back forty feeds look identical otherwise — and
// the count is the only way to tell a rule that worked from one whose pattern
// was subtly wrong.
router.get('/blocked-domains', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const [rules, feeds, strays] = await Promise.all([
      prisma.blockedDomain.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.feed.findMany({ select: { id: true, fetchUrl: true, disabledAt: true } }),
      feedsBlockedByNoRule(),
    ]);

    const counts = new Map<string, number>();
    for (const rule of rules) {
      const shape = { kind: rule.kind === 'suffix' ? 'suffix' as const : 'domain' as const, pattern: rule.pattern };
      let n = 0;
      for (const f of feeds) {
        const host = hostOf(f.fetchUrl);
        if (host && ruleMatchesHost(shape, host)) n++;
      }
      counts.set(rule.id, n);
    }

    res.json({
      rules: rules.map(r => ({
        id: r.id,
        pattern: r.pattern,
        kind: r.kind,
        note: r.note,
        createdByUsername: r.createdByUsername,
        createdAt: r.createdAt,
        feeds: counts.get(r.id) ?? 0,
      })),
      // Feeds switched off by a rule that has since been removed. They are not
      // revived automatically — see feedsBlockedByNoRule — so the panel needs to
      // be able to say they are sitting there waiting for a decision.
      orphanedBlocks: strays.length,
    });
  } catch (err) {
    logger.error(err, 'Admin blocked domain list error');
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/v1/admin/blocked-domains { pattern, note }
//
// Adding a rule also switches off the feeds already stored that it covers —
// otherwise blocking a domain would only gate new subscriptions while the server
// carried on fetching the host it was just told to stop fetching.
router.post('/blocked-domains', async (req: AuthRequest, res: Response): Promise<void> => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const raw = typeof body.pattern === 'string' ? body.pattern : '';
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, MAX_BLOCK_NOTE) : '';

  const parsed = normalizeBlockPattern(raw);
  if (!parsed) {
    res.status(400).json({
      error: 'Enter a domain (example.com) or an extension (.xyz). Wildcards and IP addresses are not supported.',
    });
    return;
  }

  try {
    const existing = await prisma.blockedDomain.findUnique({ where: { pattern: parsed.pattern } });
    if (existing) {
      // Normalisation means the stored rule may not look like what was typed —
      // say which one it collided with rather than a bare "already exists".
      res.status(409).json({ error: `"${parsed.pattern}" is already blocked` });
      return;
    }

    const actor = await actorName(req.userId!);
    const rule = await prisma.$transaction(async tx => {
      const created = await tx.blockedDomain.create({
        data: {
          pattern: parsed.pattern,
          kind: parsed.kind,
          note,
          createdById: req.userId!,
          createdByUsername: actor,
        },
      });
      await recordAdminAction(tx, {
        actorId: req.userId!,
        actorUsername: actor,
        action: ADMIN_ACTIONS.domainBlock,
        targetType: 'domain',
        targetId: created.id,
        targetLabel: parsed.pattern,
        metadata: { kind: parsed.kind, note },
      });
      return created;
    });

    // After the commit, and outside it: this can touch a lot of feed rows, and
    // holding the transaction open across it would lock them for the duration.
    // The rule existing is what matters — a sweep that failed here would be
    // redone by the refresher, which checks every feed against the rules anyway.
    invalidateBlockCache();
    const disabled = await applyBlockRule(parsed);

    res.status(201).json({
      rule: {
        id: rule.id,
        pattern: rule.pattern,
        kind: rule.kind,
        note: rule.note,
        createdByUsername: rule.createdByUsername,
        createdAt: rule.createdAt,
        feeds: disabled,
      },
      disabled,
    });
  } catch (err) {
    logger.error(err, 'Admin block domain error');
    res.status(500).json({ error: 'Server error' });
  }
});

// DELETE /api/v1/admin/blocked-domains/:id?restore=1
//
// Removing a rule does not revive the feeds it disabled unless `restore` is set.
// The default is deliberate: a block is usually added for a reason that outlives
// the rule, and silently restarting fetches to a host an admin objected to is
// not a decision this should make on its own. `restore` is the panel offering
// the choice explicitly.
router.delete('/blocked-domains/:id', async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;
  const restore = req.query.restore === '1' || req.query.restore === 'true';

  try {
    const rule = await prisma.blockedDomain.findUnique({ where: { id } });
    if (!rule) { res.status(404).json({ error: 'That rule no longer exists' }); return; }

    const actor = await actorName(req.userId!);
    await prisma.$transaction(async tx => {
      await tx.blockedDomain.delete({ where: { id } });
      await recordAdminAction(tx, {
        actorId: req.userId!,
        actorUsername: actor,
        action: ADMIN_ACTIONS.domainUnblock,
        targetType: 'domain',
        targetId: rule.id,
        targetLabel: rule.pattern,
        metadata: { kind: rule.kind, restored: restore },
      });
    });
    invalidateBlockCache();

    let restored = 0;
    if (restore) {
      // Only the feeds no *remaining* rule covers — two overlapping rules
      // (".xyz" and "spam.xyz") must not have one's removal undo the other.
      const eligible = await feedsBlockedByNoRule();
      if (eligible.length > 0) {
        const result = await prisma.feed.updateMany({
          where: { id: { in: eligible.map(f => f.id) }, disabledReason: 'blocked' },
          // The failure run is cleared for the same reason the manual enable
          // clears it: a feed coming back should get a clean slate rather than
          // sitting one bad fetch from switching itself off.
          data: { disabledAt: null, disabledReason: null, consecutiveFailures: 0, failureAlertedAt: null },
        });
        restored = result.count;
      }
    }

    res.json({ ok: true, restored });
  } catch (err) {
    logger.error(err, 'Admin unblock domain error');
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
