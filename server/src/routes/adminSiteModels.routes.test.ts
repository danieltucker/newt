import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';

vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});

// The endpoint check does a real DNS lookup of the base URL's host. The
// site-model tests below are about the columns the sealed key lands in, not
// about the gate, so the gate is stubbed to "this address is reachable" and
// stays hermetic. The private-hosts suites never reach the check, and are
// untouched by it.
vi.mock('../lib/isSafeUrl', () => ({
  resolveSafeAgent: vi.fn(async () => ({ agent: {}, reason: '' })),
}));

import app from '../app';
import { prismaMock, resetPrismaMock, uniqueViolation } from '../test/prismaMock';
import { signAccess } from '../lib/jwt';
import { clearTrustCache } from '../lib/trust';
import { invalidatePrivateHostsCache } from '../lib/llm/privateHosts';

// The site-model endpoints: the private-host allowlist (what an admin can add
// and remove, what is refused, and that every change is audited), and the
// endpoint CRUD's sealed-key columns. The gate-side behaviour (exact match,
// merging, failure direction) is lib/llm/privateHosts.test.ts.
//
// The column tests are a regression pin: keyColumns once spread
// sealSecret's cipher/iv/tag straight into the create data, Prisma refused the
// unknown `cipher` argument, and every keyed endpoint add answered a bare 500.
// The keyless path always looked right, which is how it survived on instances
// whose only endpoint is a local box.
const ADMIN = 'admin-id';
const auth = { Authorization: `Bearer ${signAccess(ADMIN)}` };

const ENV_KEYS = ['OPERATOR_LLM_PRIVATE_HOSTS', 'OPERATOR_LLM_BASE_URL'] as const;
const saved: Record<string, string | undefined> = {};

function dbRow(host: string, note = '') {
  return { host, note, addedAt: new Date('2026-12-08T00:00:00Z') };
}

/** A stored site-model row as the route's SELECT returns it. */
function modelRow(over: Record<string, unknown> = {}) {
  return {
    id: 'm1', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1',
    model: 'qwen/qwen4-35b-a3b', keyLast4: 'test', isDefault: false, enabled: true,
    createdAt: new Date('2026-12-17T00:00:00Z'), createdBy: { username: 'root' },
    ...over,
  };
}

function signedIn(isAdmin = true) {
  prismaMock.user.findUnique.mockResolvedValue({
    id: ADMIN, bannedAt: null, isAdmin, createdAt: new Date('2020-01-01'), totpEnabled: false, username: 'root',
  });
}

/** The audit rows written through the transaction. */
function audits(): Record<string, unknown>[] {
  return prismaMock.adminAction.create.mock.calls.map(c => c[0].data);
}

beforeEach(() => {
  resetPrismaMock();
  clearTrustCache();
  invalidatePrivateHostsCache();
  signedIn();
  prismaMock.llmPrivateHost.findMany.mockResolvedValue([]);
  prismaMock.llmPrivateHost.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    host: data.host, note: data.note ?? '', addedAt: new Date('2026-12-08T00:00:00Z'),
  }));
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
    expect((await request(app).post('/api/v1/admin/site-models/private-hosts').send({ host: 'ollama' })).status).toBe(401);
    signedIn(false);
    expect((await request(app).post('/api/v1/admin/site-models/private-hosts').set(auth).send({ host: 'ollama' })).status).toBe(403);
    expect((await request(app).delete('/api/v1/admin/site-models/private-hosts/ollama')).status).toBe(401);
  });

  it('refuses a signed-out caller and a non-admin on the endpoint CRUD', async () => {
    expect((await request(app).get('/api/v1/admin/site-models')).status).toBe(401);
    signedIn(false);
    expect((await request(app).get('/api/v1/admin/site-models').set(auth)).status).toBe(403);
    expect((await request(app).post('/api/v1/admin/site-models').set(auth).send({})).status).toBe(403);
  });
});

describe('GET /', () => {
  it('lists the allowlist with where each entry came from', async () => {
    process.env.OPERATOR_LLM_PRIVATE_HOSTS = 'ollama';
    prismaMock.llmPrivateHost.findMany.mockResolvedValue([dbRow('studio.local', 'Studio Ollama')]);
    const res = await request(app).get('/api/v1/admin/site-models').set(auth);
    expect(res.status).toBe(200);
    expect(res.body.privateHosts).toEqual([
      { host: 'ollama', source: 'env', note: '', addedAt: null },
      { host: 'studio.local', source: 'panel', note: 'Studio Ollama', addedAt: '2026-12-08T00:00:00.000Z' },
    ]);
  });
});

describe('POST /private-hosts', () => {
  it('refuses anything that is not a bare host', async () => {
    for (const bad of ['http://ollama:11434', 'ollama/path', '192.168.1', '', 'ollama now']) {
      const res = await request(app).post('/api/v1/admin/site-models/private-hosts').set(auth).send({ host: bad });
      expect(res.status, bad).toBe(400);
      expect(res.body.error).toMatch(/not a host/i);
    }
    expect(prismaMock.llmPrivateHost.create).not.toHaveBeenCalled();
  });

  it('adds a host, audited, and returns the merged list', async () => {
    // The route lists twice: once to check for a duplicate, once after the
    // write to answer with. The second read is where the new host appears.
    prismaMock.llmPrivateHost.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValue([dbRow('studio.local', 'Studio Ollama')]);
    const res = await request(app).post('/api/v1/admin/site-models/private-hosts').set(auth)
      .send({ host: ' Studio.Local ', note: ' Studio Ollama ' });
    expect(res.status).toBe(201);
    expect(res.body.host).toBe('studio.local');
    expect(prismaMock.llmPrivateHost.create).toHaveBeenCalledWith({
      data: { host: 'studio.local', note: 'Studio Ollama', addedById: ADMIN },
      select: { host: true, note: true, addedAt: true },
    });
    const [audit] = audits();
    expect(audit).toMatchObject({ action: 'host.add', targetType: 'privateHost', targetId: 'studio.local', actorUsername: 'root' });
    expect((audit.metadata as { note?: string }).note).toBe('Studio Ollama');
    expect(res.body.privateHosts).toContainEqual(expect.objectContaining({ host: 'studio.local', source: 'panel' }));
  });

  it('refuses a host the panel already allows, and one the environment already allows', async () => {
    prismaMock.llmPrivateHost.findMany.mockResolvedValue([dbRow('studio.local')]);
    process.env.OPERATOR_LLM_PRIVATE_HOSTS = 'ollama';
    const dup = await request(app).post('/api/v1/admin/site-models/private-hosts').set(auth).send({ host: 'studio.local' });
    expect(dup.status).toBe(409);
    const fromEnv = await request(app).post('/api/v1/admin/site-models/private-hosts').set(auth).send({ host: 'OLLAMA' });
    expect(fromEnv.status).toBe(409);
    expect(fromEnv.body.error).toMatch(/environment/);
    expect(prismaMock.llmPrivateHost.create).not.toHaveBeenCalled();
  });

  it('answers the same refusal when two admins add the same host at once', async () => {
    prismaMock.llmPrivateHost.create.mockRejectedValue(uniqueViolation(['host']));
    const res = await request(app).post('/api/v1/admin/site-models/private-hosts').set(auth).send({ host: 'studio.local' });
    expect(res.status).toBe(409);
  });
});

describe('DELETE /private-hosts/:host', () => {
  it('refuses a host that is not on the list', async () => {
    const res = await request(app).delete('/api/v1/admin/site-models/private-hosts/ghost').set(auth);
    expect(res.status).toBe(404);
  });

  it('refuses an environment entry, and says where the fix lives', async () => {
    process.env.OPERATOR_LLM_PRIVATE_HOSTS = 'ollama';
    const res = await request(app).delete('/api/v1/admin/site-models/private-hosts/ollama').set(auth);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/OPERATOR_LLM_PRIVATE_HOSTS/);
    expect(prismaMock.llmPrivateHost.delete).not.toHaveBeenCalled();
  });

  it('removes a panel entry, audited', async () => {
    // First read finds the entry, the post-delete read answers with an empty list.
    prismaMock.llmPrivateHost.findMany
      .mockResolvedValueOnce([dbRow('studio.local', 'Studio Ollama')])
      .mockResolvedValue([]);
    const res = await request(app).delete('/api/v1/admin/site-models/private-hosts/studio.local').set(auth);
    expect(res.status).toBe(200);
    expect(prismaMock.llmPrivateHost.delete).toHaveBeenCalledWith({ where: { host: 'studio.local' } });
    const [audit] = audits();
    expect(audit).toMatchObject({ action: 'host.remove', targetType: 'privateHost', targetId: 'studio.local' });
    expect((audit.metadata as { note?: string }).note).toBe('Studio Ollama');
    expect(res.body).toMatchObject({ ok: true });
    expect(res.body.privateHosts).toEqual([]);
  });
});

describe('POST /', () => {
  it('seals a keyed endpoint into the columns the schema actually has', async () => {
    // One endpoint already exists, so the first-endpoint-becomes-default rule
    // is not in play and the request's own isDefault stands.
    prismaMock.siteModel.count.mockResolvedValue(1);
    prismaMock.siteModel.create.mockResolvedValue(modelRow({ keyLast4: '-key' }));

    const { status, body } = await request(app).post('/api/v1/admin/site-models').set(auth)
      .send({
        label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1/',
        apiKey: 'sk-or-v1-test-key', model: 'qwen/qwen4-35b-a3b',
      });
    expect(status).toBe(201);
    expect(body).toMatchObject({ id: 'm1', model: 'qwen/qwen4-35b-a3b' });

    const [arg] = prismaMock.siteModel.create.mock.calls[0];
    // The regression: these three names are the schema's. The spread bug put
    // cipher/iv/tag here instead, and Prisma answered the unknown argument
    // with a 500.
    expect(arg.data).not.toHaveProperty('cipher');
    expect(arg.data).not.toHaveProperty('iv');
    expect(arg.data).not.toHaveProperty('tag');
    expect(arg.data.keyCipher).toBeTruthy();
    expect(arg.data.keyIv).toBeTruthy();
    expect(arg.data.keyTag).toBeTruthy();
    expect(arg.data.keyLast4).toBe('-key');
    expect(audits()[0].action).toBe('model.create');
  });

  it('stores the cleared trio for a keyless endpoint', async () => {
    prismaMock.siteModel.count.mockResolvedValue(0);
    prismaMock.siteModel.create.mockResolvedValue(modelRow({ keyLast4: '', label: 'Studio' }));
    const { status } = await request(app).post('/api/v1/admin/site-models').set(auth)
      .send({ label: 'Studio', baseUrl: 'http://localhost:11434/v1', model: 'llama3' });
    expect(status).toBe(201);
    const [arg] = prismaMock.siteModel.create.mock.calls[0];
    expect(arg.data.keyCipher).toBe('');
    expect(arg.data.keyIv).toBe('');
    expect(arg.data.keyTag).toBe('');
    // The first endpoint added becomes the default whatever the request says.
    expect(arg.data.isDefault).toBe(true);
    expect(prismaMock.siteModel.updateMany).toHaveBeenCalled();
  });
});

describe('PATCH /:id', () => {
  it('replaces the key through the same three columns', async () => {
    prismaMock.siteModel.findUnique.mockResolvedValue({
      id: 'm1', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1',
    });
    prismaMock.siteModel.update.mockResolvedValue(modelRow());
    const { status } = await request(app).patch('/api/v1/admin/site-models/m1').set(auth)
      .send({ apiKey: 'sk-or-v1-rotated-key' });
    expect(status).toBe(200);
    const [arg] = prismaMock.siteModel.update.mock.calls[0];
    expect(arg.data).not.toHaveProperty('cipher');
    expect(arg.data.keyCipher).toBeTruthy();
    expect(arg.data.keyIv).toBeTruthy();
    expect(arg.data.keyTag).toBeTruthy();
    expect(audits()[0].action).toBe('model.update');
  });

  it('clears the key on an empty string', async () => {
    prismaMock.siteModel.findUnique.mockResolvedValue({
      id: 'm1', label: 'Studio', baseUrl: 'http://localhost:11434/v1',
    });
    prismaMock.siteModel.update.mockResolvedValue(modelRow({ keyLast4: '' }));
    const { status } = await request(app).patch('/api/v1/admin/site-models/m1').set(auth)
      .send({ apiKey: '' });
    expect(status).toBe(200);
    const [arg] = prismaMock.siteModel.update.mock.calls[0];
    expect(arg.data.keyCipher).toBe('');
    expect(arg.data.keyIv).toBe('');
    expect(arg.data.keyTag).toBe('');
  });
});