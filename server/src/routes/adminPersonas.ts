import { Router, Response } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import prisma from '../lib/prisma';
import { requireAuth, requireAdmin, AuthRequest } from '../middleware/auth';
import logger from '../lib/logger';
import { recordAdminAction, ADMIN_ACTIONS } from '../lib/adminAudit';
import { perUserLimiter } from '../lib/rateLimit';
import { SUGGESTED_FEEDS } from '../lib/suggestedFeeds';
import { canonicalFeedKey } from '../lib/feedUtils';
import { slugify } from '../lib/blog';
import { LlmError } from '../lib/llm/chat';
import { siteModelConfigured } from '../lib/llm/siteModels';
import { isHttpUrl } from '../lib/comments';
import {
  MAX_PERSONALITY, MAX_TARGET_PER_WEEK, personaDisplayName, generateForPersona,
  type PersonaTargets,
} from '../lib/personas';

/**
 * Admin → AI → Personas: the accounts the instance runs, and the endpoints
 * that make them write.
 *
 * Every route here is behind requireAdmin, and that is not incidental — it is
 * most of the abuse story. A persona writes into threads real people are
 * reading, so the ability to summon one is the ability to put words in front
 * of an audience under a name that is not yours. Only the operator's own
 * admins get that, and every manual use of it lands in the audit log (the
 * nightly pass is logged rather than audited — see lib/personas.ts).
 *
 * Kept out of routes/admin.ts for the same reason the v1.22.0 version was:
 * that file is moderation and feed observability, and nothing here shares a
 * helper with it. This one is about the instance speaking.
 */

const router = Router();
router.use(requireAuth, requireAdmin);

/**
 * Generation is slow and costs the operator, so it is rate limited even though
 * only admins can reach it — the same bargain the v1.22.0 version of this
 * router made. Per admin, not per instance: a shared cap would mean one admin
 * bulk-generating locks the others out, and the thing being protected is a
 * self-hosted box whose real constraint is that it serves the model one
 * request at a time.
 */
const generateLimiter = perUserLimiter({
  windowMs: 60 * 60_000,
  max: 20,
  message: 'Too many manual generations in the last hour — give the model a moment.',
});

const writeLimiter = perUserLimiter({
  windowMs: 60_000, max: 60,
  message: 'Too many changes, please slow down for a moment.',
});

/** Most sites one persona follows. Beyond this the generator has more material
 * than it can read in a window, and the picker is unusable anyway. */
const MAX_SITES = 20;

// The directory, keyed canonically, for the sites allowlist. A persona should
// never pull an arbitrary URL into the instance's polling the way a real
// user's subscription does — the same reasoning as the front page's
// directory-only rule, one feature over (see lib/frontPage.ts).
const directoryByKey = new Map(SUGGESTED_FEEDS.map(f => [canonicalFeedKey(f.url), f]));

const PERSONA_SELECT = {
  id: true,
  personality: true,
  commentsPerWeek: true,
  asksPerWeek: true,
  postsPerWeek: true,
  siteModelId: true,
  siteModel: { select: { label: true, baseUrl: true, model: true } },
  enabled: true,
  createdAt: true,
  user: {
    select: {
      id: true, username: true, firstName: true, lastName: true,
      _count: { select: { comments: true, blogPosts: true, researchThreads: true } },
      feedSubscriptions: { select: { url: true, name: true } },
    },
  },
} as const;

function toJson(row: {
  id: string; personality: string; commentsPerWeek: number; asksPerWeek: number;
  postsPerWeek: number; siteModelId: string | null;
  siteModel: { label: string; baseUrl: string; model: string } | null;
  enabled: boolean; createdAt: Date;
  user: {
    id: string; username: string; firstName: string | null; lastName: string | null;
    _count: { comments: number; blogPosts: number; researchThreads: number };
    feedSubscriptions: { url: string; name: string }[];
  };
}, lastRun: LastRunRow | null) {
  return {
    id: row.id,
    personality: row.personality,
    commentsPerWeek: row.commentsPerWeek,
    asksPerWeek: row.asksPerWeek,
    postsPerWeek: row.postsPerWeek,
    siteModelId: row.siteModelId,
    // Resolved for display. Null means the persona follows the instance
    // default, which is a real state and not a missing value — the UI says
    // "site default" rather than leaving the cell blank.
    siteModel: row.siteModel
      ? { label: row.siteModel.label || row.siteModel.baseUrl, model: row.siteModel.model }
      : null,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    displayName: personaDisplayName(row.user),
    username: row.user.username,
    firstName: row.user.firstName,
    lastName: row.user.lastName,
    sites: row.user.feedSubscriptions.map(s => ({ url: s.url, name: s.name })),
    counts: {
      comments: row.user._count.comments,
      posts: row.user._count.blogPosts,
      asks: row.user._count.researchThreads,
    },
    // The most recent run, so the row can answer "is it working?" without
    // opening anything: null until the persona has run once.
    lastRun: lastRun ? {
      origin: lastRun.origin,
      comments: lastRun.comments,
      asks: lastRun.asks,
      posts: lastRun.posts,
      notes: lastRun.notes,
      failed: lastRun.failed,
      error: lastRun.error,
      createdAt: lastRun.createdAt.toISOString(),
    } : null,
  };
}

/** A run row as the two list reads select it. */
interface LastRunRow {
  origin: string;
  comments: number;
  asks: number;
  posts: number;
  notes: string;
  failed: boolean;
  error: string;
  createdAt: Date;
}

const RUN_SELECT = {
  id: true, personaId: true, label: true,
  dueComments: true, dueAsks: true, duePosts: true,
  comments: true, asks: true, posts: true,
  notes: true, origin: true, failed: true, error: true,
  durationMs: true, createdAt: true,
} as const;

router.get('/', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const [rows, configured] = await Promise.all([
      prisma.persona.findMany({ orderBy: { createdAt: 'asc' }, select: PERSONA_SELECT }),
      // Said up front so the panel can explain a disabled Generate button
      // before the admin reads a row of controls, like AiTasksPanel's notice.
      siteModelConfigured(),
    ]);
    // The most recent run per persona. One indexed findFirst each (the index
    // is personaId+createdAt) rather than one big fetch-and-reduce: a reduce
    // over the newest 200 runs would drop the history of a persona whose runs
    // have aged out of that window — a paused-for-three-months persona would
    // read as "has not run yet", which is the one thing this field must never
    // get wrong. Persona count is single digits by construction; the queries
    // run in parallel and each is an index lookup.
    const lastRuns = await Promise.all(rows.map(r =>
      prisma.personaRun.findFirst({
        where: { personaId: r.id },
        orderBy: { createdAt: 'desc' },
        select: RUN_SELECT,
      }),
    ));
    res.json({
      personas: rows.map((r, i) => toJson(r, lastRuns[i] ?? null)),
      directory: SUGGESTED_FEEDS.map(f => ({
        name: f.name, url: f.url, site: f.site, category: f.category,
      })),
      siteModelConfigured: configured,
    });
  } catch (err) {
    logger.error(err, 'Admin persona list error');
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * GET /api/v1/admin/personas/runs — the recent runs, newest first.
 *
 * The Queue section's window onto persona generation: runs are recorded
 * whether they worked or not, so this is where "did the nightly pass manage
 * to write for Maya, and if not why not" is answered. Twenty rows is the whole
 * of a busy week for a handful of personas.
 */
router.get('/runs', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const runs = await prisma.personaRun.findMany({
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: RUN_SELECT,
    });
    res.json({ runs: runs.map(r => ({ ...r, createdAt: r.createdAt.toISOString() })) });
  } catch (err) {
    logger.error(err, 'Admin persona runs error');
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * A username nobody has, derived from the name the admin typed. The password
 * is random and never shown to anybody: a persona is not a login, and this is
 * the row that makes sure it never becomes one (login also refuses the flag,
 * in routes/auth.ts — defence in depth, not redundancy for its own sake).
 */
async function freeUsername(base: string): Promise<string> {
  let root = base.replace(/[^a-z0-9_]/g, '').slice(0, 20);
  if (root.length < 3) root = `${root}reader`.slice(0, 20);
  let candidate = root;
  for (let i = 0; i < 5; i++) {
    const taken = await prisma.user.findUnique({ where: { username: candidate }, select: { id: true } });
    if (!taken) return candidate;
    candidate = `${root}_${crypto.randomBytes(3).toString('hex')}`;
  }
  return `${root}_${crypto.randomBytes(6).toString('hex')}`;
}

interface SiteInput { name: string; url: string; site: string }

/** The sites list, validated against the directory. Null means "refuse", with
 * the reason in the error string — the allowlist is the whole safety story for
 * what a persona can make the instance poll. */
function readSites(raw: unknown): { entries: SiteInput[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: 'sites must be a list of feed URLs' };
  const entries: SiteInput[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') return { error: 'sites must be a list of feed URLs' };
    const entry = directoryByKey.get(canonicalFeedKey(item));
    if (!entry) {
      return { error: 'A persona can only follow feeds from the suggested directory' };
    }
    const key = canonicalFeedKey(entry.url);
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ name: entry.name, url: entry.url, site: entry.site });
    if (entries.length > MAX_SITES) {
      return { error: `At most ${MAX_SITES} sites per persona` };
    }
  }
  return { entries };
}

function readTarget(raw: unknown, fallback: number): number | string {
  if (raw === undefined || raw === null || raw === '') return fallback;
  // A number or a refusal, nothing else: Number(true) is 1 and Number([]) is
  // 0, so coercion would turn a malformed request into a plausible-looking
  // pace nobody chose.
  if (typeof raw !== 'number') {
    return `targets must be whole numbers from 0 to ${MAX_TARGET_PER_WEEK} per week`;
  }
  if (!Number.isInteger(raw) || raw < 0 || raw > MAX_TARGET_PER_WEEK) {
    return `targets must be whole numbers from 0 to ${MAX_TARGET_PER_WEEK} per week`;
  }
  return raw;
}

function readPersonality(raw: unknown): { value: string } | { error: string } {
  if (raw === undefined || raw === null) return { value: '' };
  if (typeof raw !== 'string') return { error: 'personality must be text' };
  // Truncated rather than refused, exactly as AiTask.prompt and the old
  // Persona.guidance were: this is admin-authored prompt text and the ceiling
  // is a cost bound, not a quality judgement.
  return { value: raw.slice(0, MAX_PERSONALITY) };
}

router.post('/', writeLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  const body = (req.body ?? {}) as Record<string, unknown>;

  const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : '';
  if (!firstName || firstName.length > 40) {
    res.status(400).json({ error: 'A persona needs a first name (up to 40 characters)' });
    return;
  }
  const lastName = typeof body.lastName === 'string' ? body.lastName.trim().slice(0, 40) : '';

  const personality = readPersonality(body.personality);
  if ('error' in personality) { res.status(400).json({ error: personality.error }); return; }

  const commentsPerWeek = readTarget(body.commentsPerWeek, 3);
  if (typeof commentsPerWeek === 'string') { res.status(400).json({ error: commentsPerWeek }); return; }
  const asksPerWeek = readTarget(body.asksPerWeek, 1);
  if (typeof asksPerWeek === 'string') { res.status(400).json({ error: asksPerWeek }); return; }
  const postsPerWeek = readTarget(body.postsPerWeek, 0);
  if (typeof postsPerWeek === 'string') { res.status(400).json({ error: postsPerWeek }); return; }

  const sites = readSites(body.sites ?? []);
  if ('error' in sites) { res.status(400).json({ error: sites.error }); return; }

  let siteModelId: string | null = null;
  if (body.siteModelId !== undefined && body.siteModelId !== null && body.siteModelId !== '') {
    if (typeof body.siteModelId !== 'string') {
      res.status(400).json({ error: 'siteModelId must be an endpoint id or null' });
      return;
    }
    const model = await prisma.siteModel.findUnique({
      where: { id: body.siteModelId }, select: { id: true },
    });
    if (!model) { res.status(400).json({ error: 'That model endpoint no longer exists' }); return; }
    siteModelId = model.id;
  }

  const enabled = body.enabled === undefined ? true : body.enabled === true;
  const displayName = [firstName, lastName].filter(Boolean).join(' ') || firstName;
  const username = await freeUsername(slugify(`${firstName} ${lastName}`));
  const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12);

  try {
    const persona = await prisma.$transaction(async tx => {
      // The user and its configuration are written together or not at all —
      // the same bargain the v1.22.0 version made, and the reason
      // User.isPersona exists: a Persona row whose user lacks the flag would
      // be an account the instance runs that nothing knows is the instance's.
      const user = await tx.user.create({
        data: {
          username,
          passwordHash,
          isPersona: true,
          firstName: firstName || null,
          lastName: lastName || null,
          feedSubscriptions: {
            create: sites.entries.map((s, i) => ({
              url: s.url, name: s.name, siteDomain: s.site, position: i,
            })),
          },
        },
        select: { id: true },
      });
      const row = await tx.persona.create({
        data: {
          userId: user.id, personality: personality.value, commentsPerWeek, asksPerWeek, postsPerWeek,
          siteModelId, enabled,
        },
        select: { id: true },
      });
      await recordAdminAction(tx, {
        actorId: req.userId!,
        actorUsername: req.username ?? 'unknown',
        action: ADMIN_ACTIONS.personaCreate,
        targetType: 'persona',
        targetId: row.id,
        targetLabel: displayName,
        metadata: { sites: sites.entries.map(s => s.name) },
      });
      return row.id;
    });
    res.status(201).json({ id: persona, username });
  } catch (err) {
    if ((err as { code?: string }).code === 'P2002') {
      res.status(409).json({ error: 'That name is already taken — try a different spelling' });
      return;
    }
    logger.error(err, 'Admin persona create error');
    res.status(500).json({ error: 'Server error' });
  }
});

async function loadPersona(id: string) {
  return prisma.persona.findUnique({
    where: { id },
    select: {
      id: true, personality: true, commentsPerWeek: true, asksPerWeek: true,
      postsPerWeek: true, siteModelId: true, enabled: true,
      user: { select: { id: true, username: true, firstName: true, lastName: true } },
    },
  });
}

router.patch('/:id', writeLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  const existing = await loadPersona(req.params.id);
  if (!existing) { res.status(404).json({ error: 'Not found' }); return; }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const changed: string[] = [];

  try {
    const personaId = await prisma.$transaction(async tx => {
      // ── The name, on the user row ──
      let firstName: string | null = null;
      let lastName: string | null = null;
      if (body.firstName !== undefined || body.lastName !== undefined) {
        const fn = body.firstName !== undefined
          ? (typeof body.firstName === 'string' ? body.firstName.trim() : '')
          : existing.user.firstName;
        const ln = body.lastName !== undefined
          ? (typeof body.lastName === 'string' ? body.lastName.trim().slice(0, 40) : '')
          : existing.user.lastName;
        if (!fn || fn.length > 40) {
          throw Object.assign(new Error('A persona needs a first name (up to 40 characters)'), { status: 400 });
        }
        firstName = fn || null;
        lastName = ln || null;
        await tx.user.update({
          where: { id: existing.user.id },
          data: { firstName, lastName },
        });
        changed.push('name');
      }

      // ── The configuration ──
      const data: Record<string, unknown> = {};
      if (body.personality !== undefined) {
        const personality = readPersonality(body.personality);
        if ('error' in personality) {
          throw Object.assign(new Error(personality.error), { status: 400 });
        }
        data.personality = personality.value;
        changed.push('personality');
      }
      for (const [field, current] of [
        ['commentsPerWeek', existing.commentsPerWeek],
        ['asksPerWeek', existing.asksPerWeek],
        ['postsPerWeek', existing.postsPerWeek],
      ] as const) {
        if (body[field] === undefined) continue;
        const value = readTarget(body[field], current as number);
        if (typeof value === 'string') {
          throw Object.assign(new Error(value), { status: 400 });
        }
        data[field] = value;
        changed.push(field);
      }
      if (body.enabled !== undefined) {
        data.enabled = body.enabled === true;
        changed.push('enabled');
      }
      if (body.siteModelId !== undefined) {
        if (body.siteModelId === null || body.siteModelId === '') {
          data.siteModelId = null;
          changed.push('siteModelId');
        } else if (typeof body.siteModelId === 'string') {
          const model = await tx.siteModel.findUnique({ where: { id: body.siteModelId }, select: { id: true } });
          if (!model) {
            throw Object.assign(new Error('That model endpoint no longer exists'), { status: 400 });
          }
          data.siteModelId = model.id;
          changed.push('siteModelId');
        } else {
          // Silently ignoring a malformed id would leave the form and the row
          // disagreeing with no message explaining either.
          throw Object.assign(new Error('siteModelId must be an endpoint id or null'), { status: 400 });
        }
      }
      if (Object.keys(data).length > 0) {
        await tx.persona.update({ where: { id: existing.id }, data });
      }

      // ── The sites, as a diff ──
      if (body.sites !== undefined) {
        const sites = readSites(body.sites);
        if ('error' in sites) {
          throw Object.assign(new Error(sites.error), { status: 400 });
        }
        const current = await tx.feedSubscription.findMany({
          where: { userId: existing.user.id }, select: { id: true, url: true },
        });
        const currentKeys = new Set(current.map(s => canonicalFeedKey(s.url)));
        const nextKeys = new Set(sites.entries.map(s => canonicalFeedKey(s.url)));
        const removed = current.filter(s => !nextKeys.has(canonicalFeedKey(s.url)));
        const added = sites.entries.filter(s => !currentKeys.has(canonicalFeedKey(s.url)));
        if (removed.length > 0) {
          await tx.feedSubscription.deleteMany({
            where: { userId: existing.user.id, url: { in: removed.map(s => s.url) } },
          });
        }
        if (removed.length > 0 || added.length > 0) {
          // Positions are reassigned across the final set, not appended after
          // a guessed count: kept rows carry the positions they held, and the
          // new ones would otherwise collide with them and leave holes. A
          // persona's profile lists its sites by position, and a list with
          // duplicates and gaps is a list that looks broken even while nothing
          // enforces uniqueness.
          const kept = current.filter(s => !removed.includes(s));
          for (let i = 0; i < kept.length; i++) {
            await tx.feedSubscription.update({ where: { id: kept[i].id }, data: { position: i } });
          }
          await tx.feedSubscription.createMany({
            data: added.map((s, i) => ({
              userId: existing.user.id, url: s.url, name: s.name,
              siteDomain: s.site, position: kept.length + i,
            })),
          });
        }
        if (removed.length > 0 || added.length > 0) changed.push('sites');
      }

      await recordAdminAction(tx, {
        actorId: req.userId!,
        actorUsername: req.username ?? 'unknown',
        action: ADMIN_ACTIONS.personaUpdate,
        targetType: 'persona',
        targetId: existing.id,
        targetLabel: personaDisplayName(existing.user),
        metadata: changed.length > 0 ? { changed } : undefined,
      });
      return existing.id;
    });
    res.json({ id: personaId, changed });
  } catch (err) {
    if (err instanceof Error && 'status' in err && typeof (err as { status?: unknown }).status === 'number') {
      res.status((err as { status: number }).status).json({ error: err.message });
      return;
    }
    logger.error(err, 'Admin persona update error');
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id', writeLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  const existing = await loadPersona(req.params.id);
  if (!existing) { res.status(404).json({ error: 'Not found' }); return; }
  try {
    await prisma.$transaction(async tx => {
      await recordAdminAction(tx, {
        actorId: req.userId!,
        actorUsername: req.username ?? 'unknown',
        action: ADMIN_ACTIONS.personaDelete,
        targetType: 'persona',
        targetId: existing.id,
        targetLabel: personaDisplayName(existing.user),
      });
      // Deleting the account takes everything with it — the configuration
      // (cascade), and every comment, post and thread the account wrote,
      // because all of those cascade on their user. That is what delete means
      // for a persona: the name stops being, not merely stops writing.
      await tx.user.delete({ where: { id: existing.user.id } });
    });
    res.json({ ok: true });
  } catch (err) {
    logger.error(err, 'Admin persona delete error');
    res.status(500).json({ error: 'Server error' });
  }
});

/** The kinds a manual generate may name, and their wire names. */
const GENERATE_KINDS = ['comment', 'ask', 'post'] as const;

function unitsFromKinds(raw: unknown): PersonaTargets | string {
  if (!Array.isArray(raw)) return 'kinds must be a list of comment, ask and post';
  const seen = new Set<string>();
  for (const k of raw) {
    if (typeof k !== 'string' || !(GENERATE_KINDS as readonly string[]).includes(k)) {
      return 'kinds must be comment, ask and post';
    }
    seen.add(k);
  }
  if (seen.size === 0) return 'name at least one kind: comment, ask or post';
  return {
    comment: seen.has('comment') ? 1 : 0,
    ask: seen.has('ask') ? 1 : 0,
    post: seen.has('post') ? 1 : 0,
  };
}

/**
 * The shared body of the two manual routes: generate, answer with what landed,
 * and land the admin-action row either way.
 *
 * Both audit writes are best-effort, including the one beside a success: the
 * content is already written by the time the audit runs, and a bookkeeping
 * failure must not turn a generation that happened into an error the admin
 * reads. The same bargain recordUsage and recordRun make.
 */
async function runManualGeneration(
  req: AuthRequest,
  res: Response,
  persona: { id: string; user: { username: string; firstName: string | null; lastName: string | null } },
  units: PersonaTargets,
  extraMeta?: Record<string, unknown>,
  opts?: { articleUrl?: string },
): Promise<void> {
  const label = personaDisplayName(persona.user);
  try {
    const result = await generateForPersona(persona.id, units, 'manual', opts);
    await recordAdminAction(prisma, {
      actorId: req.userId!,
      actorUsername: req.username ?? 'unknown',
      action: ADMIN_ACTIONS.personaGenerate,
      targetType: 'persona',
      targetId: persona.id,
      targetLabel: label,
      metadata: { comments: result.comments, asks: result.asks, posts: result.posts, ...(extraMeta ?? {}) },
    }).catch(auditErr => logger.warn(auditErr, 'Persona generate audit failed'));
    res.json(result);
  } catch (err) {
    // The router's claim is that every manual use lands in the audit log, and
    // a failure is a use: the button was pressed, the instance tried, and the
    // outcome is worth the row. The run itself is recorded by the engine
    // (PersonaRun, failed); this is the admin-action half of the same fact.
    await recordAdminAction(prisma, {
      actorId: req.userId!,
      actorUsername: req.username ?? 'unknown',
      action: ADMIN_ACTIONS.personaGenerate,
      targetType: 'persona',
      targetId: persona.id,
      targetLabel: label,
      metadata: {
        failed: true,
        error: (err instanceof Error ? err.message : String(err)).slice(0, 500),
        ...(extraMeta ?? {}),
      },
    }).catch(auditErr => logger.warn(auditErr, 'Persona generate audit failed'));
    if (err instanceof LlmError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    logger.error(err, 'Admin persona generate error');
    res.status(500).json({ error: 'Server error' });
  }
}

/**
 * POST /:id/generate — one of each named kind, now.
 *
 * The manual path around the nightly roll: an admin who just configured a
 * persona wants to see it write, not wait for the interval. With `kinds` the
 * body names what to write — one unit of each — and the targets do not bind:
 * they govern the scheduled pace, while an explicit press is intent. Without
 * `kinds`, the original behavior: one of each positive target, refused when
 * there are none. Awaited rather than queued — up to three short calls, and
 * the button's whole value is the answer coming back.
 */
router.post('/:id/generate', generateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  const existing = await loadPersona(req.params.id);
  if (!existing) { res.status(404).json({ error: 'Not found' }); return; }

  const body = (req.body ?? {}) as Record<string, unknown>;
  let units: PersonaTargets;
  if (body.kinds !== undefined) {
    const parsed = unitsFromKinds(body.kinds);
    if (typeof parsed === 'string') { res.status(400).json({ error: parsed }); return; }
    units = parsed;
  } else {
    units = {
      comment: existing.commentsPerWeek > 0 ? 1 : 0,
      ask: existing.asksPerWeek > 0 ? 1 : 0,
      post: existing.postsPerWeek > 0 ? 1 : 0,
    };
    if (units.comment + units.ask + units.post === 0) {
      res.status(400).json({ error: 'This persona has no targets — give it at least one comment, ask or post per week first.' });
      return;
    }
  }
  await runManualGeneration(req, res, existing, units);
});

/**
 * POST /:id/comment — write one comment on a named article, as this persona.
 *
 * The thread-side control: an admin reading a discussion picks a persona and
 * presses Comment, and the instance writes on *that* article — feed copy, post
 * written here, or a fresh read of the open web, in that order. The named
 * article is never swapped for one from the persona's feeds: being pointed at
 * a piece is the whole request.
 */
router.post('/:id/comment', generateLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  const existing = await loadPersona(req.params.id);
  if (!existing) { res.status(404).json({ error: 'Not found' }); return; }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const url = typeof body.url === 'string' ? body.url.trim() : '';
  if (!url || !isHttpUrl(url)) {
    res.status(400).json({ error: 'An http(s) URL to comment on is required' });
    return;
  }
  await runManualGeneration(
    req, res, existing, { comment: 1, ask: 0, post: 0 }, { url }, { articleUrl: url },
  );
});

export default router;