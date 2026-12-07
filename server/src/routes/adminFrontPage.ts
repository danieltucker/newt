import { Router, Response } from 'express';
import prisma from '../lib/prisma';
import { requireAuth, requireAdmin, AuthRequest } from '../middleware/auth';
import logger from '../lib/logger';
import { recordAdminAction, ADMIN_ACTIONS } from '../lib/adminAudit';
import { perUserLimiter } from '../lib/rateLimit';
import { SUGGESTED_FEEDS, SUGGESTED_CATEGORIES } from '../lib/suggestedFeeds';
import { canonicalFeedKey } from '../lib/feedUtils';
import { loadBlockRules, matchRule, hostOf } from '../lib/feedBlocklist';
import { clearFrontPageCache } from '../lib/frontPage';

// Admin → Front page: which suggested-directory feeds the signed-out front page
// shows. See FrontPageFeed in schema.prisma for why this is a list of flags
// against the directory rather than a list of feeds.
//
// Only directory entries can be flagged. The front page is the instance
// speaking to strangers, and the directory is the list of feeds somebody
// reviewed before shipping, so an arbitrary URL is refused here rather than
// trusted because an admin typed it.

const router = Router();
router.use(requireAuth, requireAdmin);

// Generous: this is a page of toggles, and an admin working down it clicks
// quickly. It exists so a stolen admin session can't hammer the audit table.
const writeLimiter = perUserLimiter({
  windowMs: 60_000, max: 120,
  message: 'Too many changes, please slow down for a moment.',
});

const entryByKey = new Map(SUGGESTED_FEEDS.map(f => [canonicalFeedKey(f.url), f]));

router.get('/', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const [flags, rules] = await Promise.all([
      prisma.frontPageFeed.findMany({ select: { feedKey: true } }),
      loadBlockRules(),
    ]);
    const flagged = new Set(flags.map(f => f.feedKey));
    const feeds = SUGGESTED_FEEDS.map(f => {
      const host = hostOf(f.url);
      return {
        name: f.name, url: f.url, site: f.site, category: f.category, blurb: f.blurb,
        frontPage: flagged.has(canonicalFeedKey(f.url)),
        // Shown, not hidden: a flagged feed on a blocked host is silently left
        // off the front page, and the admin should be able to see why.
        blocked: Boolean(host && matchRule(rules, host)),
      };
    });
    res.json({
      categories: SUGGESTED_CATEGORIES,
      feeds,
      // Whether the front page is using the admin's picks or falling back to
      // the whole directory, so the panel can say which.
      curated: feeds.some(f => f.frontPage && !f.blocked),
    });
  } catch (err) {
    logger.error(err, 'Admin front page list error');
    res.status(500).json({ error: 'Server error' });
  }
});

// PUT /api/v1/admin/front-page { url, frontPage: boolean }
router.put('/', writeLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const url = typeof body.url === 'string' ? body.url : '';
  if (typeof body.frontPage !== 'boolean') {
    res.status(400).json({ error: 'frontPage must be true or false' });
    return;
  }
  const on = body.frontPage;
  const key = url ? canonicalFeedKey(url) : '';
  const entry = key ? entryByKey.get(key) : undefined;
  if (!entry) {
    res.status(400).json({ error: 'Only feeds in the suggested directory can go on the front page' });
    return;
  }

  try {
    const user = await prisma.user.findUnique({ where: { id: req.userId! }, select: { username: true } });
    const actor = user?.username ?? 'unknown';
    await prisma.$transaction(async tx => {
      const existing = await tx.frontPageFeed.findUnique({ where: { feedKey: key } });
      // Idempotent, and quiet about it: no audit row for a change that changed
      // nothing, so a double click doesn't read as two decisions.
      if (on === Boolean(existing)) return;
      if (on) {
        await tx.frontPageFeed.create({
          data: { feedKey: key, createdById: req.userId!, createdByUsername: actor },
        });
      } else {
        await tx.frontPageFeed.delete({ where: { feedKey: key } });
      }
      await recordAdminAction(tx, {
        actorId: req.userId!,
        actorUsername: actor,
        action: on ? ADMIN_ACTIONS.frontPageAdd : ADMIN_ACTIONS.frontPageRemove,
        targetType: 'frontPageFeed',
        targetId: key,
        targetLabel: entry.name,
      });
    });
    clearFrontPageCache();
    res.json({ url: entry.url, frontPage: on });
  } catch (err) {
    logger.error(err, 'Admin front page update error');
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
