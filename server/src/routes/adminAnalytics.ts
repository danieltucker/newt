import { Router, Response } from 'express';
import { requireAuth, requireAdmin, AuthRequest } from '../middleware/auth';
import { analyticsReport, REPORT_RANGES } from '../lib/analytics';
import logger from '../lib/logger';

// GET /api/v1/admin/analytics?days=30: the Admin → Analytics report.
//
// Admin-only, and aggregate-only: there is no route here, or anywhere, that
// returns one visitor's or one account's events. See lib/analytics.

const router = Router();
router.use(requireAuth, requireAdmin);

router.get('/', async (req: AuthRequest, res: Response): Promise<void> => {
  const asked = Number(req.query.days);
  const days = (REPORT_RANGES as readonly number[]).includes(asked) ? asked : 30;
  try {
    res.json(await analyticsReport(days));
  } catch (err) {
    logger.error(err, 'Admin analytics report error');
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
