import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { publicFeedPage, parseTopics, PAGE_MAX, OFFSET_MAX, CACHE_MS } from '../lib/frontPage';
import logger from '../lib/logger';

// GET /api/v1/public/feed: the signed-out front page.
//
// **Public on purpose.** There is no auth middleware on this router, which is
// the whole point of it: it is what a visitor sees before they have an account.
// What keeps that safe is in lib/frontPage. It reads only from the reviewed
// suggested directory, never from anything an account added, and it touches no
// per-user table, so there is nothing private for it to leak.
//
// Metered per IP, the only key an anonymous caller has, and well under the
// general API limit: a person reading the front page loads a page every few
// seconds at most. The page itself is cached server-side for a minute, so the
// limit is about refusing a scraper's bandwidth, not about protecting the
// database.

const router = Router();

const publicFeedLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again in a minute.' },
});

const LIMIT_DEFAULT = 12;

router.get('/feed', publicFeedLimiter, async (req: Request, res: Response): Promise<void> => {
  // Clamped rather than refused: these come from the page's own "load more",
  // and a nonsense value is better answered with a sensible page than an error.
  const offset = Math.min(OFFSET_MAX, Math.max(0, parseInt(String(req.query.offset ?? '0'), 10) || 0));
  const limit = Math.min(PAGE_MAX, Math.max(1, parseInt(String(req.query.limit ?? LIMIT_DEFAULT), 10) || LIMIT_DEFAULT));
  try {
    const page = await publicFeedPage(offset, limit, parseTopics(req.query.topics));
    // Matches the server-side cache, so a proxy or the browser may reuse it for
    // the same minute the server would have.
    res.set('Cache-Control', `public, max-age=${CACHE_MS / 1000}`);
    // The last page answers hasMore false; past OFFSET_MAX there is no next one
    // either, whatever the query found.
    res.json({ ...page, hasMore: page.hasMore && offset + limit < OFFSET_MAX });
  } catch (err) {
    logger.error(err, 'Public feed error');
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
