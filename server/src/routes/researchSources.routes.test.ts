import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';

// What a cited-source card can do months later depends on what the turn saved
// with the answer: the sources column carries the lead each consulted article
// had at writing time, so "What it saw" expands on an old thread without a
// single request. These tests drive the SSE endpoint end to end with the model
// and the feed search stubbed, and hold the route to what it persists.

vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});

// Everything the turn would otherwise spend on is stubbed: no credentials are
// resolved, no model is called, the planner's slate is canned. What is under
// test is the bookkeeping around them - the SSE frames, and above all the row
// written at the end with its sources intact.
vi.mock('../lib/llm/credentials', () => ({
  resolveCredential: vi.fn(async () => ({
    id: 'cred-1', model: 'test-model', apiKey: 'k', baseUrl: '',
    provider: { id: 'anthropic' },
  })),
}));

const HIT = {
  title: 'The story the answer cites',
  url: 'https://example.test/story',
  source: 'Example',
  pubDate: '2026-12-15T09:00:00.000Z',
  snippet: 'The lead the model was shown, cut where feeds cut.',
};

vi.mock('../lib/llm/feedPlanner', () => ({
  aiPrefs: vi.fn(async () => ({ depth: 'balanced', feedSearch: true, showCost: false })),
  gatherFeedContext: vi.fn(async () => ({ feedHits: [HIT], savedHits: [] })),
}));

vi.mock('../lib/llm/chat', () => ({
  streamChat: vi.fn(async (_opts: unknown, onDelta?: (t: string) => void) => {
    onDelta?.('A grounded answer.');
  }),
  completeChat: vi.fn(),
  LlmError: class LlmError extends Error {},
}));

vi.mock('../lib/llm/cost', () => ({
  estimateCost: vi.fn(() => ({ usd: null })),
}));

vi.mock('../lib/llm/articleContext', () => ({
  articleContextFor: vi.fn(async () => null),
  renderContext: (ctx: { title: string }) => `<article>${ctx.title}</article>`,
}));

import app from '../app';
import { prismaMock, resetPrismaMock } from '../test/prismaMock';
import { signAccess } from '../lib/jwt';
import { clearTrustCache } from '../lib/trust';
import { invalidateBlockCache } from '../lib/feedBlocklist';
import { gatherFeedContext as gatherImport } from '../lib/llm/feedPlanner';

const gatherFeedContext = vi.mocked(gatherImport);
const ME = 'me-id';
const auth = { Authorization: `Bearer ${signAccess(ME)}` };

/** Rows the fake database holds, so buildTurns sees the question it just wrote. */
let store: Array<{ id: string; role: string; body: string; sources: unknown; suggestions?: unknown; createdAt: Date }>;

beforeEach(() => {
  resetPrismaMock();
  clearTrustCache();
  invalidateBlockCache();
  store = [];

  prismaMock.user.findUnique.mockResolvedValue({
    id: ME, bannedAt: null, isAdmin: false, createdAt: new Date('2020-01-01'), totpEnabled: false,
    settings: {},
  });
  prismaMock.researchThread.findFirst.mockResolvedValue({
    id: 't1', userId: ME, title: 'A question', sourceUrl: '', sourceTitle: '',
    visibility: 'private', sharedAt: null, createdAt: new Date(), updatedAt: new Date(),
  } as never);
  prismaMock.researchThread.update.mockResolvedValue({} as never);
  prismaMock.researchMessage.create.mockImplementation((async ({ data }: { data: Record<string, unknown> }) => {
    const row = {
      id: `msg-${store.length + 1}`,
      role: String(data.role ?? ''),
      body: String(data.body ?? ''),
      sources: data.sources ?? [],
      suggestions: data.suggestions ?? [],
      createdAt: new Date(Date.now() + store.length),
      ...data,
    };
    store.push(row as never);
    return row;
  }) as never);
  prismaMock.researchMessage.findMany.mockImplementation((async () =>
    [...store].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) as never);
});

/** The `sources` array written onto the assistant's stored message. */
function storedSources(): { title: string; url: string; snippet?: string | null }[] {
  const call = prismaMock.researchMessage.create.mock.calls
    .map(c => c[0] as { data: { role: string; sources?: { title: string; url: string; snippet?: string | null }[] } })
    .find(c => c.data.role === 'assistant');
  return call?.data.sources ?? [];
}

describe('POST /research/threads/:id/messages — cited sources', () => {
  it('persists the lead each cited article carried, beside its citation', async () => {
    const res = await request(app).post('/api/v1/research/threads/t1/messages')
      .set(auth).send({ question: 'What happened today?' });

    expect(res.status).toBe(200);
    // The whole grounding ran against the question just asked.
    expect(gatherFeedContext).toHaveBeenCalledWith(
      ME, expect.anything(), 'What happened today?', expect.anything(), expect.anything(),
    );
    expect(storedSources()).toEqual([
      expect.objectContaining({ title: HIT.title, url: HIT.url, snippet: HIT.snippet }),
    ]);
  });

  it('sends the sources out as they arrive, not only at the end', async () => {
    const res = await request(app).post('/api/v1/research/threads/t1/messages')
      .set(auth).send({ question: 'Catch me up' });

    // Standard SSE frames — an `event:` line per event, done last. The sources
    // frame is what fills the cards while the answer is still streaming.
    expect(res.text).toContain('event: sources');
    expect(res.text.indexOf('event: sources')).toBeLessThan(res.text.indexOf('event: done'));
    expect(res.text).toContain(HIT.title);
    expect(res.text).toContain('event: done');
  });

  it('an answer with nothing found stores no sources at all', async () => {
    gatherFeedContext.mockResolvedValueOnce({ feedHits: [], savedHits: [] });
    const res = await request(app).post('/api/v1/research/threads/t1/messages')
      .set(auth).send({ question: 'Explain monads' });

    expect(res.status).toBe(200);
    expect(storedSources()).toEqual([]);
    expect(res.text).not.toContain('event: sources');
  });
});