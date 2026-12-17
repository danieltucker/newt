import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// The generation path, exercised end to end against the mocked Prisma and a
// mocked model: what the three writers actually store. The pace tests below
// need none of this; the module mocks are hoisted, so they cover the whole file.
vi.mock('./prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});

vi.mock('./llm/chat', () => ({
  completeChat: vi.fn(),
  // The real class, re-declared: the engine's error paths key on it, and the
  // mocked module is what siteModels.ts sees too, so one definition serves all.
  LlmError: class LlmError extends Error {
    readonly status: number;
    constructor(message: string, status = 502) {
      super(message);
      this.name = 'LlmError';
      this.status = status;
    }
  },
}));

vi.mock('./llm/articleContext', () => ({
  // Null keeps the ask's answer on the snippet fallback — the test is about
  // what gets stored, not about fetching a real article.
  publicArticleContext: vi.fn(async () => null),
}));

import { prismaMock, resetPrismaMock } from '../test/prismaMock';
import { completeChat } from './llm/chat';
import { canonicalArticleKey } from './comments';
import { dueCounts, generateForPersona } from './personas';

const VERGE = 'https://www.theverge.com/rss/index.xml';
const ARTICLE = 'https://www.theverge.com/2026/12/15/high-line-park';
const ARTICLE2 = 'https://www.theverge.com/2026/12/14/transit-funding';

function personaRow() {
  return {
    id: 'p1', personality: 'curious about cities', commentsPerWeek: 3, asksPerWeek: 1,
    postsPerWeek: 1, siteModelId: null, enabled: true, createdAt: new Date('2026-12-01'),
    user: { id: 'u1', username: 'mayalin', firstName: 'Maya', lastName: 'Lin' },
  };
}

/** Everything generateForPersona reads before it can write anything. Two
 *  articles, because a unit spends one: the comment and the ask in the first
 *  test each get their own story. */
function stubPersonaAndMaterial(over: { subscriptions?: { url: string }[] } = {}) {
  prismaMock.persona.findUnique.mockResolvedValue(personaRow());
  prismaMock.siteModel.findMany.mockResolvedValue([{
    id: 'm1', label: 'Studio', baseUrl: 'http://localhost:11434/v1', model: 'llama3',
    keyCipher: '', keyIv: '', keyTag: '',
  }]);
  prismaMock.feedSubscription.findMany.mockResolvedValue(
    over.subscriptions ?? [{ url: VERGE }],
  );
  prismaMock.feed.findMany.mockResolvedValue([{ id: 'f1', title: 'The Verge' }]);
  prismaMock.feedItem.findMany.mockResolvedValue([
    {
      id: 'i1', feedId: 'f1', title: 'The high-line park idea, sixty years on',
      link: ARTICLE, snippet: 'A summary of the piece.', categories: ['Parks'],
      pubDate: new Date('2026-12-15T12:00:00Z'), firstSeenAt: new Date('2026-12-15T12:05:00Z'),
    },
    {
      id: 'i2', feedId: 'f1', title: 'The funding formula nobody votes on',
      link: ARTICLE2, snippet: 'Another summary.', categories: ['Transit'],
      pubDate: new Date('2026-12-14T12:00:00Z'), firstSeenAt: new Date('2026-12-14T12:05:00Z'),
    },
  ]);
}

const model = completeChat as unknown as ReturnType<typeof vi.fn>;

// The env fallback would let a machine with OPERATOR_LLM_* set resolve a model
// where these tests want "nothing configured", so the keys are cleared for the
// duration and restored after — the same discipline the route tests use.
const ENV_KEYS = ['OPERATOR_LLM_BASE_URL', 'OPERATOR_LLM_MODEL'] as const;
const savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  resetPrismaMock();
  // The prisma mock is reset by resetPrismaMock; the model mock is not, and a
  // previous test's four calls would otherwise answer this test's "was anything
  // called" assertions.
  model.mockReset();
  for (const k of ENV_KEYS) { savedEnv[k] = process.env[k]; delete process.env[k]; }
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

// The pace is the part of the generator that decides what a week looks like on
// the calendar, and it is the part that can be tested without a model: pure
// arithmetic over a pinned random source. Everything around it (which article,
// which words) is the model's business.
describe('dueCounts', () => {
  it('never owes anything for a target of zero', () => {
    const units = dueCounts({ comment: 0, ask: 0, post: 0 }, 30, () => 0.99);
    expect(units).toEqual({ comment: 0, ask: 0, post: 0 });
  });

  it('owes a full week of targets after a week with no writing', () => {
    // expected = 7 × 7/7 = 7.0 exactly: the fractional roll can never come up,
    // so a week of waiting is the whole week's target whatever the random
    // source says — and it is the same 7 whether a week or a month has passed,
    // which is the cap doing its job.
    const low = dueCounts({ comment: 7, ask: 7, post: 7 }, 7, () => 0);
    const high = dueCounts({ comment: 7, ask: 7, post: 7 }, 7, () => 0.999);
    expect(low).toEqual({ comment: 7, ask: 7, post: 7 });
    expect(high).toEqual({ comment: 7, ask: 7, post: 7 });
  });

  it('rolls a fraction of a week probabilistically', () => {
    // 3 a week over one day is 3/7 of a unit: the roll comes up 1 about three
    // days in seven, which is what "average" should look like on a calendar.
    const targets = { comment: 3, ask: 0, post: 0 };
    expect(dueCounts(targets, 1, () => 0.9).comment).toBe(0);
    expect(dueCounts(targets, 1, () => 0.1).comment).toBe(1);
  });

  it('caps a long absence at one week of backlog', () => {
    // An instance down for a month reseeds a week's worth, not four weeks'.
    const month = dueCounts({ comment: 7, ask: 7, post: 7 }, 30, () => 0.5);
    const week = dueCounts({ comment: 7, ask: 7, post: 7 }, 7, () => 0.5);
    expect(month).toEqual(week);
  });

  it('treats a clock that went backwards as no time at all', () => {
    const units = dueCounts({ comment: 7, ask: 7, post: 7 }, -3, () => 0);
    expect(units).toEqual({ comment: 0, ask: 0, post: 0 });
  });
});

describe('generateForPersona', () => {
  it('writes a comment, an ask and a post as ordinary rows, and logs every call', async () => {
    stubPersonaAndMaterial();
    // The four calls in order: comment, the ask's question, its answer, the post.
    model
      .mockResolvedValueOnce('Two cities, one park. **The point** stands either way.')
      .mockResolvedValueOnce('Was the high line ever really about parks, or about what we build next to them?')
      .mockResolvedValueOnce('Mostly the second. The park was the excuse; the adjacency was the prize.')
      .mockResolvedValueOnce('{"title": "What the high line taught me", "body": "## Cities\\n\\nThe park is a promise about adjacency."}');

    const result = await generateForPersona('p1', { comment: 1, ask: 1, post: 1 });
    expect(result).toEqual({ comments: 1, asks: 1, posts: 1, notes: [] });

    // ── The comment: attached by article key, public, sanitized HTML ──
    const [commentArg] = prismaMock.comment.create.mock.calls[0];
    expect(commentArg.data).toMatchObject({
      userId: 'u1',
      articleKey: canonicalArticleKey(ARTICLE),
      articleUrl: ARTICLE,
      articleTitle: 'The high-line park idea, sixty years on',
      visibility: 'public',
    });
    expect(commentArg.data.body).toContain('<strong>The point</strong>');

    // ── The ask: the persona's thread, shared, with question and answer ──
    const [threadArg] = prismaMock.researchThread.create.mock.calls[0];
    expect(threadArg.data).toMatchObject({
      userId: 'u1',
      origin: 'auto',
      siteModelId: 'm1',
      visibility: 'public',
      sourceUrl: ARTICLE2,
      sourceKey: canonicalArticleKey(ARTICLE2),
    });
    expect(threadArg.data.sharedAt).toBeInstanceOf(Date);
    expect(threadArg.data.title).toBeTruthy();
    const messages = threadArg.data.messages.create as { role: string; body: string; sources?: { url: string }[] }[];
    expect(messages.map(m => m.role)).toEqual(['user', 'assistant']);
    expect(messages[0].body).toBeTruthy();
    expect(messages[1].sources?.[0]?.url).toBe(ARTICLE2);

    // ── The post: published, slugged, keyed like any other ──
    const [postArg] = prismaMock.blogPost.create.mock.calls[0];
    expect(postArg.data).toMatchObject({
      userId: 'u1',
      title: 'What the high line taught me',
      slug: 'what-the-high-line-taught-me',
      visibility: 'public',
      commentsEnabled: true,
    });
    expect(postArg.data.articleKey).toBe(canonicalArticleKey(postArg.data.url));
    expect(postArg.data.publishedAt).toBeInstanceOf(Date);
    expect(postArg.data.body).toContain('adjacency');

    // Every call was logged against the persona, under the 'persona' kind.
    const kinds = prismaMock.siteModelUsage.create.mock.calls.map(c => c[0].data.kind);
    expect(kinds).toEqual(['persona', 'persona', 'persona', 'persona']);
    expect(prismaMock.siteModelUsage.create.mock.calls[0][0].data.taskLabel).toBe('Maya Lin');

    // And the run itself was recorded, with what was due and what landed —
    // the row the Queue section reads.
    const [runArg] = prismaMock.personaRun.create.mock.calls[0];
    expect(runArg.data).toMatchObject({
      personaId: 'p1', label: 'Maya Lin',
      dueComments: 1, dueAsks: 1, duePosts: 1,
      comments: 1, asks: 1, posts: 1,
      notes: '', origin: 'scheduled', failed: false,
    });
  });

  it('records the run even when it fails before reaching a model', async () => {
    // The failure the usage table can never see: no endpoint configured, so
    // no call was ever made and there is no SiteModelUsage row to find.
    stubPersonaAndMaterial();
    prismaMock.siteModel.findMany.mockResolvedValue([]);
    await expect(generateForPersona('p1', { comment: 1, ask: 0, post: 0 }))
      .rejects.toThrow(/site model/i);
    const [runArg] = prismaMock.personaRun.create.mock.calls[0];
    expect(runArg.data).toMatchObject({
      personaId: 'p1', dueComments: 1,
      comments: 0, asks: 0, posts: 0,
      failed: true, origin: 'scheduled',
    });
    expect(runArg.data.error).toMatch(/site model/i);
  });

  it('notes the absence of material instead of writing a comment', async () => {
    stubPersonaAndMaterial({ subscriptions: [] });
    const result = await generateForPersona('p1', { comment: 1, ask: 0, post: 0 });
    expect(result.comments).toBe(0);
    expect(result.notes.join(' ')).toMatch(/no uncovered articles/i);
    expect(prismaMock.comment.create).not.toHaveBeenCalled();
    expect(model).not.toHaveBeenCalled();
  });

  it('keeps going when one unit fails', async () => {
    stubPersonaAndMaterial();
    // The comment's call fails; the ask and the post still happen.
    model
      .mockRejectedValueOnce(new Error('the endpoint is having trouble'))
      .mockResolvedValueOnce('What does a park promise a city?')
      .mockResolvedValueOnce('A promise about adjacency.')
      .mockResolvedValueOnce('{"title": "Promises", "body": "About adjacency."}');
    const result = await generateForPersona('p1', { comment: 1, ask: 1, post: 1 });
    expect(result).toMatchObject({ comments: 0, asks: 1, posts: 1 });
    expect(result.notes.join(' ')).toMatch(/having trouble/);
    expect(prismaMock.comment.create).not.toHaveBeenCalled();
    expect(prismaMock.researchThread.create).toHaveBeenCalled();
    expect(prismaMock.blogPost.create).toHaveBeenCalled();
  });

  it('refuses an unreadable post instead of storing half of one', async () => {
    stubPersonaAndMaterial();
    model
      .mockResolvedValueOnce('')            // comment: blank after sanitize
      .mockResolvedValueOnce('A question?') // ask question
      .mockResolvedValueOnce('An answer.')  // ask answer
      .mockResolvedValueOnce('I think the post should be about cities, honestly.'); // no JSON
    const result = await generateForPersona('p1', { comment: 1, ask: 1, post: 1 });
    expect(result).toMatchObject({ comments: 0, asks: 1, posts: 0 });
    expect(prismaMock.comment.create).not.toHaveBeenCalled();
    expect(prismaMock.blogPost.create).not.toHaveBeenCalled();
    expect(result.notes.join(' ')).toMatch(/readable post/i);
  });
});
// The thread-side control names an article: "write as Maya, on *this* piece."
// That promise is only real if the named article is what gets written about —
// not a substitute from the persona's feeds, because being pointed at a piece
// is the whole request.
describe('generateForPersona with an explicitly named article', () => {
  const FORCED = 'https://example.com/a-piece-nobody-subscribed-to';

  it('writes on the named feed article and never scans the river', async () => {
    prismaMock.persona.findUnique.mockResolvedValue(personaRow());
    prismaMock.siteModel.findMany.mockResolvedValue([{
      id: 'm1', label: 'Studio', baseUrl: 'http://localhost:11434/v1', model: 'llama3',
      keyCipher: '', keyIv: '', keyTag: '',
    }]);
    // A subscription exists, and must be ignored: the admin pointed at one piece.
    prismaMock.feedSubscription.findMany.mockResolvedValue([{ url: VERGE }]);
    prismaMock.feedItem.findFirst.mockResolvedValue({
      id: 'i9', title: 'A piece nobody subscribed to', link: FORCED, snippet: 'Its summary.',
      categories: [], pubDate: null, firstSeenAt: new Date('2026-12-16T00:00:00Z'),
      feed: { title: 'Example Weekly' },
    });
    model.mockResolvedValueOnce('A comment on the named piece.');

    const result = await generateForPersona(
      'p1', { comment: 1, ask: 0, post: 0 }, 'manual', { articleUrl: FORCED },
    );
    expect(result.comments).toBe(1);
    const [arg] = prismaMock.comment.create.mock.calls[0];
    expect(arg.data.articleKey).toBe(canonicalArticleKey(FORCED));
    expect(arg.data.articleTitle).toBe('A piece nobody subscribed to');
    expect(arg.data.visibility).toBe('public');
    // No river scan happened: the named article bypassed loadMaterial entirely.
    expect(prismaMock.feedItem.findMany).not.toHaveBeenCalled();
  });

  it('falls back to a post written here when there is no feed copy', async () => {
    prismaMock.persona.findUnique.mockResolvedValue(personaRow());
    prismaMock.siteModel.findMany.mockResolvedValue([{
      id: 'm1', label: 'Studio', baseUrl: 'http://localhost:11434/v1', model: 'llama3',
      keyCipher: '', keyIv: '', keyTag: '',
    }]);
    prismaMock.feedItem.findFirst.mockResolvedValue(null);
    prismaMock.blogPost.findFirst.mockResolvedValue({
      id: 'bp1', title: 'My post', url: 'https://newt.page/blog/mayalin/my-post',
      excerpt: 'An excerpt.', publishedAt: new Date('2026-12-15T00:00:00Z'),
      createdAt: new Date('2026-12-15T00:00:00Z'),
      user: { username: 'mayalin', firstName: 'Maya', lastName: 'Lin' },
    });
    model.mockResolvedValueOnce('A comment on the post.');

    const result = await generateForPersona(
      'p1', { comment: 1, ask: 0, post: 0 }, 'manual',
      { articleUrl: 'https://newt.page/blog/mayalin/my-post' },
    );
    expect(result.comments).toBe(1);
    const [arg] = prismaMock.comment.create.mock.calls[0];
    expect(arg.data.articleUrl).toBe('https://newt.page/blog/mayalin/my-post');
    expect(arg.data.articleTitle).toBe('My post');
  });

  it('says so and writes nothing when the named article cannot be read', async () => {
    prismaMock.persona.findUnique.mockResolvedValue(personaRow());
    prismaMock.siteModel.findMany.mockResolvedValue([{
      id: 'm1', label: 'Studio', baseUrl: 'http://localhost:11434/v1', model: 'llama3',
      keyCipher: '', keyIv: '', keyTag: '',
    }]);
    prismaMock.feedItem.findFirst.mockResolvedValue(null);
    prismaMock.blogPost.findFirst.mockResolvedValue(null);
    // publicArticleContext is mocked to null above, so nothing readable exists.

    const result = await generateForPersona(
      'p1', { comment: 1, ask: 0, post: 0 }, 'manual',
      { articleUrl: 'https://unresolvable.invalid/a' },
    );
    expect(result.comments).toBe(0);
    expect(result.notes.join(' ')).toMatch(/could not read/);
    expect(prismaMock.comment.create).not.toHaveBeenCalled();
    // The model was never called: there was nothing to write about.
    expect(model).not.toHaveBeenCalled();
  });
});
