import { Router, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { optionalAuth, AuthRequest } from '../middleware/auth';
import {
  analyticsEnabled, isBot, optedOut, validateEvent, recordEvents, MAX_BATCH, CleanEvent,
} from '../lib/analytics';
import logger from '../lib/logger';

// POST /api/v1/events { events: [...] }: first-party analytics ingestion.
//
// Open to signed-out visitors on purpose (the front page and the signup funnel
// are most of what it measures). optionalAuth attaches the account when there
// is one. lib/analytics has the rules this route applies, in order: switched
// off, opted out, a bot, then each event validated against fixed lists.
//
// Always 204, whether anything was stored or not. The answer tells a caller
// nothing about what was kept, so there is nothing to probe, and the page
// that sent it has no use for one.

const router = Router();

// Per IP, the only key an anonymous caller has. A page sends a batch about once
// a second at its busiest, so 120 a minute is a person with room to spare.
const eventLimiter = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests.' },
});

router.post('/', eventLimiter, optionalAuth, async (req: AuthRequest, res: Response): Promise<void> => {
  res.status(204);
  const ua = req.get('user-agent') ?? '';
  if (!analyticsEnabled() || optedOut(name => req.get(name)) || isBot(ua)) {
    res.end();
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const raw = Array.isArray(body.events) ? body.events.slice(0, MAX_BATCH) : [];
  const ownHost = req.hostname || null;
  const events = raw.map(e => validateEvent(e, ownHost)).filter((e): e is CleanEvent => e !== null);

  try {
    await recordEvents(events, { ip: req.ip ?? '', ua, userId: req.userId ?? null });
  } catch (err) {
    // Losing an analytics event is not worth an error page for anybody.
    logger.warn({ err }, 'Analytics events not recorded');
  }
  res.end();
});

export default router;
