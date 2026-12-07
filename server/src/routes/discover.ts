import { Router, Response } from 'express';
import { requireAuth, AuthRequest } from '../middleware/auth';
import { perUserLimiter } from '../lib/rateLimit';
import { discover } from '../lib/discover';
import logger from '../lib/logger';

/**
 * Explore's search. See lib/discover for what it searches and in what order.
 *
 * Signed-in only. Two of the three tiers depend on who is asking (whose posts
 * they can see, whose they follow), and the first one is narrowed by what they
 * subscribe to, so there is no coherent signed-out version. The signed-out
 * front page is a separate, public feed.
 */
const router = Router();
router.use(requireAuth);

// The same ceiling as the search page, which asks for a similar amount of work
// per request: one ranked archive query and one ranked post query, plus the
// lookups that scope them.
const discoverLimiter = perUserLimiter({
  windowMs: 60_000, max: 60,
  message: 'Too many searches — please slow down for a moment.',
});

const LIMIT_DEFAULT = 20;
const LIMIT_MAX = 50;
// Every tier is drawn to the end of the page asked for (lib/discover), so the
// cost of a page grows with its depth. Past a few hundred results nobody is
// reading, they are re-searching.
const MAX_OFFSET = 400;

router.get('/', discoverLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  const raw = typeof req.query.q === 'string' ? req.query.q : '';
  const limit = Math.min(LIMIT_MAX, Math.max(1,
    parseInt(req.query.limit as string || '') || LIMIT_DEFAULT));
  const offset = Math.min(MAX_OFFSET, Math.max(0,
    parseInt(req.query.offset as string || '') || 0));

  try {
    const { results, more } = await discover(req.userId!, raw, { limit, offset });
    res.json({ results, more, offset });
  } catch (err) {
    logger.error(err, 'Discover search error');
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
