import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';

vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});

import app from '../app';
import { prismaMock, resetPrismaMock, uniqueViolation } from '../test/prismaMock';
import { signAccess } from '../lib/jwt';
import { clearTrustCache } from '../lib/trust';

// Admin → AI → Personas: the CRUD around accounts the instance runs, the
// directory allowlist on their sites, and the manual generate. The generator
// itself (lib/personas.ts) is exercised through its pure pace function and its
// own tests; what is checked here is the route's side of the bargain — access,
// validation, the writes that land, and the audit rows.
const ADMIN = 'admin-id';
const auth = { Authorization: `Bearer ${signAccess(ADMIN)}` };

const VERGE = 'https://www.theverge.com/rss/index.xml';
const NPR = 'https://feeds.npr.org/1001/rss.xml';

// The env fallback would make "is a site model configured" pass on a machine
// that has one set, so both keys are cleared for the duration and restored
// after — the same discipline the adminAi tests use.
const ENV_KEYS = ['OPERATOR_LLM_BASE_URL', 'OPERATOR_LLM_MODEL'] as const;
const saved: Record<string, string | undefined> = {};

function signedIn(isAdmin = true) {
  prismaMock.user.findUnique.mockResolvedValue({
    id: ADMIN, bannedAt: null, isAdmin, createdAt: new Date('2020-01-01'), totpEnabled: false, username: 'root',
  });
}

/** A persona row as the route's selects return it. */
function personaRow(over: Record<string, unknown> = {}) {
  return {
    id: 'p1', personality: 'wry', commentsPerWeek: 3, asksPerWeek: 1, postsPerWeek: 0,
    siteModelId: null, enabled: true, createdAt: new Date('2026-12-01'),
    user: {
      id: 'u1', username: 'mayalin', firstName: 'Maya', lastName: 'Lin',
      _count: { comments: 2, blogPosts: 0, researchThreads: 1 },
      feedSubscriptions: [{ url: VERGE, name: 'The Verge' }],
    },
    ...over,
  };
}

function audits(): Record<string, unknown>[] {
  return prismaMock.adminAction.create.mock.calls.map(c => c[0].data);
}

beforeEach(() => {
  resetPrismaMock();
  clearTrustCache();
  signedIn();
  for (const k of ENV_KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
});

afterEach(async () => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe('access', () => {
  it('refuses a signed-out caller and a non-admin', async () => {
    expect((await request(app).get('/api/v1/admin/personas')).status).toBe(401);
    signedIn(false);
    expect((await request(app).get('/api/v1/admin/personas').set(auth)).status).toBe(403);
    expect((await request(app).post('/api/v1/admin/personas').set(auth).send({ firstName: 'x' })).status).toBe(403);
    expect((await request(app).post('/api/v1/admin/personas/p1/generate').set(auth)).status).toBe(403);
  });
});

describe('GET /', () => {
  it('lists personas with their sites and counts, plus the directory and the model state', async () => {
    prismaMock.persona.findMany.mockResolvedValue([personaRow()]);
    prismaMock.siteModel.count.mockResolvedValue(1);
    const { body } = await request(app).get('/api/v1/admin/personas').set(auth);
    expect(body.personas).toHaveLength(1);
    expect(body.personas[0]).toMatchObject({
      id: 'p1', displayName: 'Maya Lin', username: 'mayalin',
      commentsPerWeek: 3, siteModel: null,
    });
    expect(body.personas[0].sites).toEqual([{ url: VERGE, name: 'The Verge' }]);
    expect(body.personas[0].counts).toEqual({ comments: 2, posts: 0, asks: 1 });
    // The picker's source: the directory, and whether Generate can work at all.
    expect(body.directory.length).toBeGreaterThan(0);
    expect(body.siteModelConfigured).toBe(true);
    // A persona that has never run says so with null, not a zeroed run.
    expect(body.personas[0].lastRun).toBeNull();
  });

  it('attaches the most recent run to each persona', async () => {
    prismaMock.persona.findMany.mockResolvedValue([personaRow()]);
    prismaMock.siteModel.count.mockResolvedValue(1);
    // One indexed findFirst per persona, newest first — a persona whose runs
    // have aged out of any global window still gets its own history.
    prismaMock.personaRun.findFirst.mockResolvedValue({
      id: 'r2', personaId: 'p1', label: 'Maya Lin',
      dueComments: 1, dueAsks: 1, duePosts: 0, comments: 1, asks: 1, posts: 0,
      notes: '', origin: 'manual', failed: false, error: '',
      durationMs: 1200, createdAt: new Date('2026-12-17T02:00:00Z'),
    });
    const { body } = await request(app).get('/api/v1/admin/personas').set(auth);
    expect(body.personas[0].lastRun).toMatchObject({
      origin: 'manual', comments: 1, asks: 1, createdAt: '2026-12-17T02:00:00.000Z',
    });
    const [arg] = prismaMock.personaRun.findFirst.mock.calls[0];
    expect(arg.where).toEqual({ personaId: 'p1' });
    expect(arg.orderBy).toEqual({ createdAt: 'desc' });
  });
});

describe('GET /runs', () => {
  it('returns the recent runs, newest first, for the Queue section', async () => {
    prismaMock.personaRun.findMany.mockResolvedValue([{
      id: 'r1', personaId: 'p1', label: 'Maya Lin',
      dueComments: 1, dueAsks: 1, duePosts: 0, comments: 0, asks: 0, posts: 0,
      notes: 'no uncovered articles from the sites it follows',
      origin: 'scheduled', failed: false, error: '',
      durationMs: 300, createdAt: new Date('2026-12-17T02:00:00Z'),
    }]);
    const { status, body } = await request(app).get('/api/v1/admin/personas/runs').set(auth);
    expect(status).toBe(200);
    expect(body.runs).toHaveLength(1);
    expect(body.runs[0]).toMatchObject({
      id: 'r1', label: 'Maya Lin', origin: 'scheduled',
      notes: 'no uncovered articles from the sites it follows',
      createdAt: '2026-12-17T02:00:00.000Z',
    });
    const [arg] = prismaMock.personaRun.findMany.mock.calls[0];
    expect(arg.orderBy).toEqual({ createdAt: 'desc' });
    expect(arg.take).toBe(20);
  });
});

describe('POST /', () => {
  it('requires a first name', async () => {
    const { body } = await request(app).post('/api/v1/admin/personas').set(auth).send({ lastName: 'Lin' });
    expect((await request(app).post('/api/v1/admin/personas').set(auth).send({})).status).toBe(400);
    expect(body.error).toMatch(/first name/i);
  });

  it('refuses sites outside the suggested directory', async () => {
    const { status, body } = await request(app)
      .post('/api/v1/admin/personas').set(auth)
      .send({ firstName: 'Maya', sites: ['https://evil.example.com/feed.xml'] });
    expect(status).toBe(400);
    expect(body.error).toMatch(/directory/i);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it('refuses a target outside 0..28', async () => {
    expect((await request(app).post('/api/v1/admin/personas').set(auth)
      .send({ firstName: 'Maya', commentsPerWeek: 500 })).status).toBe(400);
    expect((await request(app).post('/api/v1/admin/personas').set(auth)
      .send({ firstName: 'Maya', asksPerWeek: -1 })).status).toBe(400);
  });

  it('refuses a personality that is not text', async () => {
    // The regression: readPersonality signalled errors as strings, and the
    // caller checked typeof !== 'string' — so a number slipped through and
    // the error message itself was stored as the persona's prompt.
    const { status, body } = await request(app).post('/api/v1/admin/personas').set(auth)
      .send({ firstName: 'Maya', personality: 123 });
    expect(status).toBe(400);
    expect(body.error).toMatch(/personality must be text/i);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it('creates the account, its configuration and its subscriptions in one audited transaction', async () => {
    prismaMock.user.create.mockResolvedValue({ id: 'u-new' });
    prismaMock.persona.create.mockResolvedValue({ id: 'p-new' });
    const { status, body } = await request(app).post('/api/v1/admin/personas').set(auth)
      .send({
        firstName: 'Maya', lastName: 'Lin', personality: 'curious about cities',
        commentsPerWeek: 5, sites: [VERGE, NPR],
      });
    expect(status).toBe(201);
    expect(body.id).toBe('p-new');

    // The account: flagged, named, and holding a password nobody chose.
    const [userArg] = prismaMock.user.create.mock.calls[0];
    expect(userArg.data.isPersona).toBe(true);
    expect(userArg.data.firstName).toBe('Maya');
    expect(userArg.data.passwordHash).toBeTruthy();
    expect(userArg.data.passwordHash).not.toBe('');
    // The sites landed as real subscriptions, directory names and all.
    expect(userArg.data.feedSubscriptions.create).toEqual([
      { url: VERGE, name: 'The Verge', siteDomain: 'theverge.com', position: 0 },
      { url: NPR, name: 'NPR News', siteDomain: 'npr.org', position: 1 },
    ]);
    // The configuration rode along on the same user.
    const [personaArg] = prismaMock.persona.create.mock.calls[0];
    expect(personaArg.data).toMatchObject({
      userId: 'u-new', personality: 'curious about cities',
      commentsPerWeek: 5, asksPerWeek: 1, postsPerWeek: 0, enabled: true,
    });
    // And the decision is in the audit log.
    const [audit] = audits();
    expect(audit.action).toBe('persona.create');
    expect(audit.targetLabel).toBe('Maya Lin');
  });

  it('answers 409 when the derived username collides anyway', async () => {
    prismaMock.user.create.mockRejectedValue(uniqueViolation(['username']));
    const { status, body } = await request(app).post('/api/v1/admin/personas').set(auth)
      .send({ firstName: 'Maya', lastName: 'Lin' });
    expect(status).toBe(409);
    expect(body.error).toMatch(/taken/i);
  });
});

describe('PATCH /:id', () => {
  it('404s when the persona is gone', async () => {
    expect((await request(app).patch('/api/v1/admin/personas/nope').set(auth).send({})).status).toBe(404);
  });

  it('diffs the sites instead of replacing them wholesale', async () => {
    prismaMock.persona.findUnique.mockResolvedValue(personaRow());
    prismaMock.feedSubscription.findMany.mockResolvedValue([{ url: VERGE }]);
    const { status } = await request(app).patch('/api/v1/admin/personas/p1').set(auth)
      .send({ sites: [NPR] });
    expect(status).toBe(200);
    // Verge went, NPR came; neither write touched the other's rows.
    const [delArg] = prismaMock.feedSubscription.deleteMany.mock.calls[0];
    expect(delArg.where.userId).toBe('u1');
    expect(delArg.where.url).toEqual({ in: [VERGE] });
    const [createArg] = prismaMock.feedSubscription.createMany.mock.calls[0];
    expect(createArg.data[0].url).toBe(NPR);
    expect(audits()[0].action).toBe('persona.update');
  });

  it('updates the pace and refuses a nonsense one', async () => {
    prismaMock.persona.findUnique.mockResolvedValue(personaRow());
    const { status } = await request(app).patch('/api/v1/admin/personas/p1').set(auth)
      .send({ commentsPerWeek: 10, postsPerWeek: 2 });
    expect(status).toBe(200);
    const [updateArg] = prismaMock.persona.update.mock.calls[0];
    expect(updateArg.data).toMatchObject({ commentsPerWeek: 10, postsPerWeek: 2 });

    prismaMock.persona.update.mockClear();
    expect((await request(app).patch('/api/v1/admin/personas/p1').set(auth)
      .send({ asksPerWeek: 'lots' })).status).toBe(400);
    expect(prismaMock.persona.update).not.toHaveBeenCalled();
  });
});

describe('DELETE /:id', () => {
  it('deletes the account — and audits it as the destructive act it is', async () => {
    prismaMock.persona.findUnique.mockResolvedValue(personaRow());
    const { status } = await request(app).delete('/api/v1/admin/personas/p1').set(auth);
    expect(status).toBe(200);
    expect(prismaMock.user.delete).toHaveBeenCalledWith({ where: { id: 'u1' } });
    const [audit] = audits();
    expect(audit.action).toBe('persona.delete');
    expect(audit.targetLabel).toBe('Maya Lin');
  });
});

describe('POST /:id/generate', () => {
  it('404s and refuses a persona with no targets', async () => {
    expect((await request(app).post('/api/v1/admin/personas/nope/generate').set(auth)).status).toBe(404);
    prismaMock.persona.findUnique.mockResolvedValue(personaRow({
      commentsPerWeek: 0, asksPerWeek: 0, postsPerWeek: 0,
    }));
    const { status, body } = await request(app).post('/api/v1/admin/personas/p1/generate').set(auth);
    expect(status).toBe(400);
    expect(body.error).toMatch(/targets/i);
  });

  it('answers 400 when no site model is configured', async () => {
    prismaMock.persona.findUnique.mockResolvedValue(personaRow());
    // No siteModel rows and no env fallback: resolveSiteModel has nothing to resolve.
    prismaMock.siteModel.findMany.mockResolvedValue([]);
    const { status, body } = await request(app).post('/api/v1/admin/personas/p1/generate').set(auth);
    expect(status).toBe(400);
    expect(body.error).toMatch(/site model/i);
  });

  it('runs the generator and audits what landed', async () => {
    prismaMock.persona.findUnique.mockResolvedValue(personaRow({ asksPerWeek: 0 }));
    prismaMock.siteModel.findMany.mockResolvedValue([{
      id: 'm1', label: 'Studio', baseUrl: 'http://localhost:11434/v1', model: 'llama3',
      keyCipher: '', keyIv: '', keyTag: '',
    }]);
    // No subscriptions on the account, so the generator finds no material and
    // writes nothing — the route's job is still the wiring: it called the
    // generator, and the audit row carries what came back.
    prismaMock.feedSubscription.findMany.mockResolvedValue([]);
    const { status, body } = await request(app).post('/api/v1/admin/personas/p1/generate').set(auth);
    expect(status).toBe(200);
    expect(body).toMatchObject({ comments: 0, asks: 0, posts: 0 });
    expect(body.notes.length).toBeGreaterThan(0);
    const [audit] = audits();
    expect(audit.action).toBe('persona.generate');
    expect(audit.metadata).toMatchObject({ comments: 0 });
    // The run is recorded as manual, with what was asked for and what landed —
    // the Queue section's window onto the button.
    const [runArg] = prismaMock.personaRun.create.mock.calls[0];
    expect(runArg.data).toMatchObject({
      personaId: 'p1', label: 'Maya Lin', origin: 'manual',
      dueComments: 1, comments: 0, failed: false,
    });
  });
});
describe('POST /:id/generate with kinds', () => {
  it('400s on a kind outside the vocabulary and on an empty list', async () => {
    prismaMock.persona.findUnique.mockResolvedValue(personaRow());
    expect((await request(app).post('/api/v1/admin/personas/p1/generate').set(auth)
      .send({ kinds: ['retweet'] })).status).toBe(400);
    expect((await request(app).post('/api/v1/admin/personas/p1/generate').set(auth)
      .send({ kinds: [] })).status).toBe(400);
    expect((await request(app).post('/api/v1/admin/personas/p1/generate').set(auth)
      .send({ kinds: 'comment' })).status).toBe(400);
  });

  it('writes one unit of each named kind, ignoring the targets', async () => {
    // A persona with no targets at all: the press is intent, the pace governs
    // the nightly pass, and an explicit request outranks both.
    prismaMock.persona.findUnique.mockResolvedValue(personaRow({
      commentsPerWeek: 0, asksPerWeek: 0, postsPerWeek: 0,
    }));
    prismaMock.siteModel.findMany.mockResolvedValue([{
      id: 'm1', label: 'Studio', baseUrl: 'http://localhost:11434/v1', model: 'llama3',
      keyCipher: '', keyIv: '', keyTag: '',
    }]);
    // No subscriptions, so nothing lands; the wiring is what is under test.
    prismaMock.feedSubscription.findMany.mockResolvedValue([]);
    const { status, body } = await request(app).post('/api/v1/admin/personas/p1/generate').set(auth)
      .send({ kinds: ['comment', 'ask'] });
    expect(status).toBe(200);
    expect(body).toMatchObject({ comments: 0, asks: 0, posts: 0 });
    const [runArg] = prismaMock.personaRun.create.mock.calls[0];
    expect(runArg.data).toMatchObject({
      origin: 'manual', dueComments: 1, dueAsks: 1, duePosts: 0,
    });
  });
});

describe('POST /:id/comment', () => {
  it('404s an unknown persona and 400s a missing or malformed url', async () => {
    expect((await request(app).post('/api/v1/admin/personas/nope/comment').set(auth)
      .send({ url: 'https://example.com/a' })).status).toBe(404);
    prismaMock.persona.findUnique.mockResolvedValue(personaRow());
    expect((await request(app).post('/api/v1/admin/personas/p1/comment').set(auth)
      .send({})).status).toBe(400);
    expect((await request(app).post('/api/v1/admin/personas/p1/comment').set(auth)
      .send({ url: 'not-a-url' })).status).toBe(400);
  });

  it('runs the generation against the named article and audits the url', async () => {
    prismaMock.persona.findUnique.mockResolvedValue(personaRow());
    prismaMock.siteModel.findMany.mockResolvedValue([{
      id: 'm1', label: 'Studio', baseUrl: 'http://localhost:11434/v1', model: 'llama3',
      keyCipher: '', keyIv: '', keyTag: '',
    }]);
    // Nothing readable at that address (feed copy, post and fetch all miss),
    // so the run stands down with a note — the route's job here is the wiring:
    // validation, the audit row carrying the url, and the failed-read note.
    prismaMock.feedItem.findFirst.mockResolvedValue(null);
    prismaMock.blogPost.findFirst.mockResolvedValue(null);
    const { status, body } = await request(app).post('/api/v1/admin/personas/p1/comment').set(auth)
      .send({ url: 'https://unresolvable.invalid/a' });
    expect(status).toBe(200);
    expect(body).toMatchObject({ comments: 0 });
    expect(body.notes.join(' ')).toMatch(/could not read/);
    const [audit] = audits();
    expect(audit.action).toBe('persona.generate');
    expect((audit.metadata as Record<string, unknown>).url).toBe('https://unresolvable.invalid/a');
    const [runArg] = prismaMock.personaRun.create.mock.calls[0];
    expect(runArg.data.origin).toBe('manual');
  });
});
