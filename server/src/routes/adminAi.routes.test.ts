import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';

vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});

import app from '../app';
import { prismaMock, resetPrismaMock } from '../test/prismaMock';
import { signAccess } from '../lib/jwt';
import { clearTrustCache } from '../lib/trust';

// The AI queue's admin surface: what the jobs list resolves per row, what the
// options endpoint offers as presets, and the rules around re-running a job.
// Access rules are the router's own (requireAuth + requireAdmin at the top),
// tested once here.
const ADMIN = 'admin-id';
const auth = { Authorization: `Bearer ${signAccess(ADMIN)}` };
const AT = new Date('2026-12-08T00:00:00Z');

// The env fallback for "is a site model configured" would make the configured
// check pass on a machine that has one set, so both keys are cleared for the
// duration and restored after — the same discipline the private-host tests use.
const ENV_KEYS = ['OPERATOR_LLM_BASE_URL', 'OPERATOR_LLM_MODEL'] as const;
const saved: Record<string, string | undefined> = {};

function signedIn(isAdmin = true) {
  prismaMock.user.findUnique.mockResolvedValue({
    id: ADMIN, bannedAt: null, isAdmin, createdAt: new Date('2020-01-01'), totpEnabled: false, username: 'root',
  });
}

/** A job row as the route's select returns it. */
function jobRow(over: Record<string, unknown> = {}) {
  return {
    id: 'j1', status: 'failed', trigger: 'comments', articleUrl: '', subjectId: 'c1',
    threadId: null, note: 'the model did not return a readable verdict',
    verdict: '', category: '', confidence: 0, rawResponse: '{"verdict": "hmm"}',
    attempts: 2, createdAt: AT, finishedAt: AT,
    task: { id: 't1', kind: 'moderate', label: 'Comment Screening', enabled: true },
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
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe('access', () => {
  it('refuses a signed-out caller and a non-admin', async () => {
    expect((await request(app).get('/api/v1/admin/ai/jobs')).status).toBe(401);
    signedIn(false);
    expect((await request(app).get('/api/v1/admin/ai/jobs').set(auth)).status).toBe(403);
    expect((await request(app).post('/api/v1/admin/ai/jobs/j1/rerun').set(auth)).status).toBe(403);
  });
});

describe('GET /options', () => {
  it('offers the preset gallery, with a default prompt per kind', async () => {
    const { body } = await request(app).get('/api/v1/admin/ai/options').set(auth);
    expect(body.presets).toHaveLength(7);
    expect(new Set(body.presets.map((p: { id: string }) => p.id)).size).toBe(7);
    // Every kind has at least one preset, and the per-kind defaults now cover
    // all three kinds — a relate task saved with an empty box stores the
    // default like the other two kinds always did.
    const kinds = new Set(body.presets.map((p: { kind: string }) => p.kind));
    expect([...kinds].sort()).toEqual(['explore', 'moderate', 'relate']);
    expect(Object.keys(body.defaultPrompts).sort()).toEqual(['explore', 'moderate', 'relate']);
    // No moderate preset recommends enforcement: shadow-first is the
    // operator's decision, not the gallery's.
    for (const p of body.presets.filter((p: { kind: string }) => p.kind === 'moderate')) {
      expect(p.trigger.enforce).toBe(false);
    }
  });
});

describe('GET /jobs', () => {
  it('resolves what a moderation job screened, and passes the raw reply through', async () => {
    // The route reads its page first; queueStats' "what is running" query
    // follows and finds nothing.
    prismaMock.aiJob.findMany
      .mockResolvedValueOnce([
        jobRow(),
        jobRow({ id: 'j2', task: { id: 't2', kind: 'explore', label: 'Nightly explores' }, subjectId: '', articleUrl: 'https://x.example/a' }),
      ])
      .mockResolvedValue([]);
    prismaMock.comment.findMany.mockResolvedValue([{
      id: 'c1', articleTitle: 'A story', articleUrl: 'https://x.example/a',
      body: '<p>Body text</p>', deletedAt: null, hiddenAt: null,
      user: { username: 'maren' },
    }]);
    const { body } = await request(app).get('/api/v1/admin/ai/jobs').set(auth);
    expect(body.jobs[0]).toMatchObject({
      id: 'j1',
      rawResponse: '{"verdict": "hmm"}',
      subject: { author: 'maren', snippet: 'Body text', articleTitle: 'A story', deleted: false, hidden: false },
    });
    // Only a moderation job has a subject to resolve.
    expect(body.jobs[1].subject).toBeNull();
  });

  it('says null when the screened comment is gone entirely', async () => {
    prismaMock.aiJob.findMany.mockResolvedValueOnce([jobRow()]).mockResolvedValue([]);
    prismaMock.comment.findMany.mockResolvedValue([]);
    const { body } = await request(app).get('/api/v1/admin/ai/jobs').set(auth);
    expect(body.jobs[0].subject).toBeNull();
  });
});

describe('POST /jobs/:id/rerun', () => {
  it('resets a failed job in place, with a fresh attempt budget, and records it', async () => {
    prismaMock.aiJob.findUnique.mockResolvedValue(jobRow());
    prismaMock.siteModel.count.mockResolvedValue(1);
    const res = await request(app).post('/api/v1/admin/ai/jobs/j1/rerun').set(auth);
    expect(res.status).toBe(202);
    const [arg] = prismaMock.aiJob.update.mock.calls[0];
    expect(arg.where).toEqual({ id: 'j1' });
    expect(arg.data).toEqual({
      status: 'queued', attempts: 0, startedAt: null, finishedAt: null,
      note: '', verdict: '', category: '', confidence: 0, rawResponse: '',
    });
    expect(audits()[0]).toMatchObject({
      action: 'task.rerun', targetType: 'aiJob', targetId: 'j1', targetLabel: 'Comment Screening',
    });
    expect((audits()[0].metadata as Record<string, unknown>).previousStatus).toBe('failed');
  });

  it('re-runs a skipped job too — a fresh prompt should get a fresh look', async () => {
    prismaMock.aiJob.findUnique.mockResolvedValue(jobRow({ status: 'skipped', note: 'article text too thin (120 chars)' }));
    prismaMock.siteModel.count.mockResolvedValue(1);
    expect((await request(app).post('/api/v1/admin/ai/jobs/j1/rerun').set(auth)).status).toBe(202);
  });

  it('refuses jobs that are in flight or finished', async () => {
    prismaMock.siteModel.count.mockResolvedValue(1);
    prismaMock.aiJob.findUnique.mockResolvedValue(jobRow({ status: 'queued' }));
    expect((await request(app).post('/api/v1/admin/ai/jobs/j1/rerun').set(auth)).status).toBe(409);
    prismaMock.aiJob.findUnique.mockResolvedValue(jobRow({ status: 'running' }));
    expect((await request(app).post('/api/v1/admin/ai/jobs/j1/rerun').set(auth)).status).toBe(409);
    prismaMock.aiJob.findUnique.mockResolvedValue(jobRow({ status: 'done', threadId: 'th1' }));
    expect((await request(app).post('/api/v1/admin/ai/jobs/j1/rerun').set(auth)).status).toBe(409);
    expect(prismaMock.aiJob.update).not.toHaveBeenCalled();
  });

  it('refuses a paused task — its jobs would never be claimed', async () => {
    prismaMock.aiJob.findUnique.mockResolvedValue(
      jobRow({ task: { id: 't1', kind: 'moderate', label: 'Comment Screening', enabled: false } }),
    );
    prismaMock.siteModel.count.mockResolvedValue(1);
    const res = await request(app).post('/api/v1/admin/ai/jobs/j1/rerun').set(auth);
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('paused');
  });

  it('404s a missing job and 400s when no site model is configured', async () => {
    expect((await request(app).post('/api/v1/admin/ai/jobs/nope/rerun').set(auth)).status).toBe(404);
    prismaMock.aiJob.findUnique.mockResolvedValue(jobRow());
    prismaMock.siteModel.count.mockResolvedValue(0);
    expect((await request(app).post('/api/v1/admin/ai/jobs/j1/rerun').set(auth)).status).toBe(400);
    expect(prismaMock.aiJob.update).not.toHaveBeenCalled();
  });
});
