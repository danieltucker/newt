import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import prisma from '../lib/prisma';
import { requireAuth, AuthRequest } from '../middleware/auth';
import { normalizeImagePath } from '../lib/images';
import {
  normalizeProfileLinks, readProfileLinks, MAX_PROFILE_LINKS, type ProfileLink,
} from '../lib/profileLinks';
import { isHttpUrl } from '../lib/comments';
import { recordArticleOpen } from '../lib/articleOpens';
import { perUserLimiter } from '../lib/rateLimit';
import logger from '../lib/logger';

const router = Router();
router.use(requireAuth);

// What the owner sees of their own account. Wider than PUBLIC_USER_SELECT — it
// carries the email — so it is spelled out once here rather than at each use.
const ACCOUNT_SELECT = {
  username: true, email: true, firstName: true, lastName: true, avatar: true,
  coverImage: true, coverTheme: true, profileLinks: true, totpEnabled: true,
} as const;

type AccountRow = {
  profileLinks: unknown;
  [k: string]: unknown;
};

// The Json column comes back as Prisma.JsonValue; the client wants the parsed
// list. Anything unrecognisable reads as no links (see readProfileLinks).
function toAccountJson(user: AccountRow) {
  return { ...user, profileLinks: readProfileLinks(user.profileLinks) };
}

// A gradient preset is named by the client's own table (utils/coverGradient.ts),
// which the server deliberately does not duplicate — see profileLinks.ts for the
// same reasoning. All the server enforces is that the id is a short slug, so an
// unknown one falls back to the username-derived gradient rather than breaking.
const COVER_THEME_RE = /^[a-z0-9][a-z0-9-]{0,23}$/;

// Avatars are stored as small base64 data URLs (client downscales to 128px
// before upload) — no image processing dependencies needed server-side.
const AVATAR_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const AVATAR_MAX_CHARS = 150_000; // ~110 KB decoded

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

router.get('/', async (req: AuthRequest, res: Response): Promise<void> => {
  const user = await prisma.user.findUnique({
    where: { id: req.userId! },
    select: ACCOUNT_SELECT,
  });
  if (!user) { res.status(404).json({ error: 'Not found' }); return; }
  res.json(toAccountJson(user));
});

// ── Reading activity (§4.7's graph) ───────────────────────────────────────────
// Articles opened per day over a recent window - the contribution grid on the
// profile, with real numbers instead of the design's sample. Counted from
// ArticleOpen: followed out to the publisher, read in Newt, or marked done on
// the reading list, once per article, on the day it was first opened. It was
// ReadFeedItem, which is a different fact - scrolling past a card writes one,
// and so does every story "Mark all read" clears. Self-only by construction:
// the router sits behind requireAuth, there is no username to enumerate, and
// another reader's habits stay nobody's business but their own.
//
// Days are keyed on the READER's local calendar: the client passes its
// getTimezoneOffset() minutes (UTC-minus-local, ±14h enforced) and each stamp
// is shifted before it is sliced to a date. Grouping in UTC instead would move
// every evening read across midnight for anyone west of Greenwich - the graph
// claims days, so it had better mean theirs.
const ACTIVITY_WINDOW_DAYS = 161; // 23 weeks, so the grid always fits 22 whole ones

// An explicit reader-local range (?from=YYYY-MM-DD&to=YYYY-MM-DD, inclusive)
// instead of the trailing window - what the month view asks for, one month at
// a time. String comparison is enough: ISO dates order the same way their
// calendars do. Capped at a year so a stray parameter can't ask for a decade.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const RANGE_MAX_DAYS = 366;

router.get('/reading-activity', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const offRaw = Number(req.query.tzOff);
    const tzOff = Number.isFinite(offRaw) && Math.abs(offRaw) <= 840 ? offRaw : 0;

    const fromRaw = typeof req.query.from === 'string' ? req.query.from : null;
    const toRaw = typeof req.query.to === 'string' ? req.query.to : null;
    const ranged = fromRaw !== null || toRaw !== null;
    if (ranged && (!DATE_RE.test(fromRaw ?? '') || !DATE_RE.test(toRaw ?? '') || (fromRaw as string) > (toRaw as string))) {
      res.status(400).json({ error: 'from and to must be YYYY-MM-DD, from no later than to' });
      return;
    }

    let since: Date;
    let fromKey: string | null = null;
    let untilKey: string | null = null;
    if (ranged) {
      since = new Date(`${fromRaw}T00:00:00Z`);
      fromKey = fromRaw;
      untilKey = toRaw;
      const spanDays = Math.round((Date.parse(`${toRaw}T00:00:00Z`) - since.getTime()) / 86_400_000);
      if (spanDays > RANGE_MAX_DAYS) {
        res.status(400).json({ error: `range capped at ${RANGE_MAX_DAYS} days` });
        return;
      }
      untilKey = toRaw;
    } else {
      since = new Date(Date.now() - ACTIVITY_WINDOW_DAYS * 86_400_000);
    }

    const rows = await prisma.articleOpen.findMany({
      where: { userId: req.userId!, openedAt: { gte: since } },
      select: { openedAt: true, readTime: true },
    });
    // `minutes` is what those articles run to, from the same estimate every card
    // shows - not time measured, which nothing here does. An article with no
    // estimate counts as an article and adds nothing.
    const days = new Map<string, { count: number; minutes: number }>();
    for (const r of rows) {
      const local = new Date(r.openedAt.getTime() - tzOff * 60_000);
      const key = local.toISOString().slice(0, 10);
      // Both bounds are enforced here, not trusted to the query: the reported
      // set is the contract, and a stamp whose shifted day falls outside the
      // requested range - early or late - is not this range's business.
      if (fromKey && key < fromKey) continue;
      if (untilKey && key > untilKey) continue;
      const day = days.get(key) ?? { count: 0, minutes: 0 };
      day.count += 1;
      day.minutes += r.readTime ?? 0;
      days.set(key, day);
    }
    const list = [...days.entries()]
      .map(([date, d]) => ({ date, ...d }))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    // The total is the sum of what is being reported, not of everything the
    // lower bound caught: in range mode a stamp past the requested month's
    // last day was skipped above and must not inflate the number either.
    const total = list.reduce((sum, d) => sum + d.count, 0);
    res.json({ days: list, total, windowDays: ranged ? undefined : ACTIVITY_WINDOW_DAYS });
  } catch (err) {
    logger.error(err, 'Reading activity error');
    res.status(500).json({ error: 'Server error' });
  }
});

// "I opened this one." A person opens a few articles a minute at the very most;
// the cap is there because each call for an unseen URL is a stored row.
const openLimiter = perUserLimiter({
  windowMs: 60_000, max: 60,
  message: 'Too many changes — please slow down for a moment.',
});

router.post('/reading-activity', openLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  const url: unknown = req.body?.url;
  if (!isHttpUrl(url)) { res.status(400).json({ error: 'url must be an http(s) URL' }); return; }
  try {
    await recordArticleOpen(req.userId!, url);
    res.json({ ok: true });
  } catch (err) {
    logger.error(err, 'Record article open error');
    res.status(500).json({ error: 'Server error' });
  }
});

router.patch('/', async (req: AuthRequest, res: Response): Promise<void> => {
  const { firstName, lastName, avatar, email, coverImage, coverTheme, profileLinks } =
    req.body as Record<string, unknown>;
  const data: Record<string, string | null | ProfileLink[]> = {};

  if ('email' in req.body) {
    if (email !== null && email !== '') {
      if (typeof email !== 'string' || email.length > 254 || !EMAIL_RE.test(email)) {
        res.status(400).json({ error: 'Enter a valid email address' }); return;
      }
      data.email = email.toLowerCase();
    } else {
      data.email = null;
    }
  }

  if ('firstName' in req.body) {
    if (firstName !== null && (typeof firstName !== 'string' || firstName.length > 100)) {
      res.status(400).json({ error: 'firstName must be a string of ≤100 characters' }); return;
    }
    data.firstName = (firstName as string | null) || null;
  }
  if ('lastName' in req.body) {
    if (lastName !== null && (typeof lastName !== 'string' || lastName.length > 100)) {
      res.status(400).json({ error: 'lastName must be a string of ≤100 characters' }); return;
    }
    data.lastName = (lastName as string | null) || null;
  }
  if ('avatar' in req.body) {
    if (avatar !== null && avatar !== '') {
      if (typeof avatar !== 'string' || avatar.length > AVATAR_MAX_CHARS || !AVATAR_RE.test(avatar)) {
        res.status(400).json({ error: 'avatar must be a PNG/JPEG/WebP data URL under 110 KB' }); return;
      }
      data.avatar = avatar;
    } else {
      data.avatar = null;
    }
  }

  // ── Profile cover ──
  // The image is one of our own uploads named by its path (never a data URL, and
  // never a third-party host), so a cover is stored as a reference and costs the
  // profile payload a few dozen bytes rather than a few hundred kilobytes.
  if ('coverImage' in req.body) {
    if (coverImage === null || coverImage === '') {
      data.coverImage = null;
    } else {
      const path = normalizeImagePath(coverImage);
      if (!path) {
        res.status(400).json({ error: 'coverImage must be an uploaded image path, or empty' }); return;
      }
      data.coverImage = path;
    }
  }

  if ('coverTheme' in req.body) {
    if (coverTheme === null || coverTheme === '') {
      data.coverTheme = null;                      // back to the derived gradient
    } else if (typeof coverTheme !== 'string' || !COVER_THEME_RE.test(coverTheme)) {
      res.status(400).json({ error: 'coverTheme must be a gradient name, or empty' }); return;
    } else {
      data.coverTheme = coverTheme;
    }
  }

  if ('profileLinks' in req.body) {
    const links = normalizeProfileLinks(profileLinks);
    if (!links) {
      res.status(400).json({
        error: `Links must be up to ${MAX_PROFILE_LINKS} ordinary http(s) addresses`,
      });
      return;
    }
    data.profileLinks = links;
  }

  if (Object.keys(data).length === 0) { res.status(400).json({ error: 'Nothing to update' }); return; }

  try {
    const user = await prisma.user.update({
      where: { id: req.userId! },
      data,
      select: ACCOUNT_SELECT,
    });
    res.json(toAccountJson(user));
  } catch (err: unknown) {
    if ((err as { code?: string }).code === 'P2002') {
      res.status(409).json({ error: 'That email is already in use' });
      return;
    }
    logger.error(err, 'Account update error');
    res.status(500).json({ error: 'Server error' });
  }
});

// ── First-admin bootstrap via setup token ─────────────────────────────────────
// Claimable only while the instance has zero admins; afterwards the token is
// inert and admins are managed from the admin panel.

router.get('/admin-claim', async (_req: AuthRequest, res: Response): Promise<void> => {
  if (!process.env.ADMIN_SETUP_TOKEN) { res.json({ claimable: false }); return; }
  const admins = await prisma.user.count({ where: { isAdmin: true } });
  res.json({ claimable: admins === 0 });
});

const claimLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again later.' },
});

router.post('/admin-claim', claimLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  const expected = process.env.ADMIN_SETUP_TOKEN;
  const { token } = req.body as { token?: unknown };
  if (!expected || typeof token !== 'string') {
    res.status(400).json({ error: 'Admin setup is not enabled' }); return;
  }
  const admins = await prisma.user.count({ where: { isAdmin: true } });
  if (admins > 0) { res.status(403).json({ error: 'An admin already exists' }); return; }

  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(403).json({ error: 'Invalid setup token' }); return;
  }
  await prisma.user.update({ where: { id: req.userId! }, data: { isAdmin: true } });
  logger.info({ userId: req.userId }, 'First admin claimed via setup token');
  res.json({ ok: true });
});

// Stricter limit — each attempt verifies the current password, so this is
// a brute-force surface just like login.
const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again later.' },
});

router.post('/password', passwordLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  const { currentPassword, newPassword } = req.body as Record<string, unknown>;
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    res.status(400).json({ error: 'currentPassword and newPassword required' }); return;
  }
  if (newPassword.length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters' }); return;
  }
  try {
    const user = await prisma.user.findUnique({ where: { id: req.userId! } });
    if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
      // 403, not 401 — a 401 would make the client think its access token
      // expired and silently refresh + retry the request.
      res.status(403).json({ error: 'Current password is incorrect' }); return;
    }
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({ where: { id: req.userId! }, data: { passwordHash } });
    // Invalidate every session — anyone holding a stolen refresh token is out.
    // The current session survives until its access token expires (≤15 min).
    await prisma.refreshToken.deleteMany({ where: { userId: req.userId! } });
    res.json({ ok: true });
  } catch (err) {
    logger.error(err, 'Password change error');
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
