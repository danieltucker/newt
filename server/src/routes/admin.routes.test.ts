import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';

vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});

import app from '../app';
import { prismaMock, resetPrismaMock } from '../test/prismaMock';
import { signAccess } from '../lib/jwt';
import { clearTrustCache } from '../lib/trust';

// The admin routes this file covers are the ones the console's live views read:
// the paged detail tables, the audit filter the Users tab's history uses, and
// the AI-failure count the attention strip shows. Access rules are the router's
// own (requireAuth + requireAdmin at the top), tested once here.
const ADMIN = 'admin-id';
const auth = { Authorization: `Bearer ${signAccess(ADMIN)}` };

function signedIn(isAdmin = true) {
  prismaMock.user.findUnique.mockResolvedValue({
    id: ADMIN, bannedAt: null, isAdmin, createdAt: new Date('2020-01-01'), totpEnabled: false, username: 'root',
  });
}

const AT = new Date('2026-12-08T00:00:00Z');

function commentRow(id: string, over: Record<string, unknown> = {}) {
  return {
    id, articleTitle: 'A story', articleUrl: 'https://x.example/a', title: null,
    body: '<p>Body text</p>', visibility: 'public', parentId: null,
    deletedAt: null, hiddenAt: null, hiddenReason: '', createdAt: AT, updatedAt: AT,
    user: { username: 'maren' }, _count: { replies: 1, revisions: 2 },
    ...over,
  };
}

function postRow(id: string) {
  return {
    id, title: 'A post', slug: id, excerpt: '', body: 'Body', visibility: 'public',
    commentsEnabled: true, url: `/blog/${id}`, articleKey: `key-${id}`,
    publishedAt: AT, createdAt: AT, updatedAt: AT, user: { username: 'maren' },
  };
}

beforeEach(() => {
  resetPrismaMock();
  clearTrustCache();
  signedIn();
  // The comments list reads two enrichment tables per page (latest screening,
  // open reports). groupBy's mock default is {} rather than [], so the ones
  // these routes call are stubbed here rather than in every test.
  prismaMock.aiJob.findMany.mockResolvedValue([]);
  prismaMock.report.groupBy.mockResolvedValue([]);
});

describe('access', () => {
  it('refuses a signed-out caller and a non-admin', async () => {
    expect((await request(app).get('/api/v1/admin/comments')).status).toBe(401);
    signedIn(false);
    expect((await request(app).get('/api/v1/admin/comments').set(auth)).status).toBe(403);
  });

  it('covers the moderation writes with the same guard', async () => {
    expect((await request(app).post('/api/v1/admin/comments/c1/hide').send({})).status).toBe(401);
    expect((await request(app).post('/api/v1/admin/comments/c1/unhide').send({})).status).toBe(401);
    expect((await request(app).post('/api/v1/admin/comments/c1/reply').send({ body: '<p>hi</p>' })).status).toBe(401);
    signedIn(false);
    expect((await request(app).post('/api/v1/admin/comments/c1/hide').set(auth).send({})).status).toBe(403);
  });
});

describe('GET /api/v1/admin/comments enrichment', () => {
  it('carries hidden state, the latest screening and open-report counts', async () => {
    prismaMock.comment.findMany.mockResolvedValue([
      commentRow('c1', { hiddenAt: AT, hiddenReason: 'spam: buy followers' }),
      commentRow('c2'),
    ]);
    prismaMock.aiJob.findMany.mockResolvedValue([
      {
        subjectId: 'c1', status: 'done', verdict: 'hide', category: 'spam',
        confidence: 0.9, note: 'buy followers', finishedAt: AT, createdAt: AT,
      },
    ]);
    prismaMock.report.groupBy.mockResolvedValue([{ targetId: 'c2', _count: { _all: 2 } }]);
    const { body } = await request(app).get('/api/v1/admin/comments').set(auth);
    expect(body.comments[0]).toMatchObject({
      id: 'c1', hidden: true, hiddenReason: 'spam: buy followers',
    });
    expect(body.comments[0].screening).toMatchObject({
      status: 'done', verdict: 'hide', category: 'spam', reason: 'buy followers',
    });
    expect(body.comments[0].openReports).toBe(0);
    // The row with no screening and no reports reads as null and zero, not
    // undefined — the chips key off both.
    expect(body.comments[1]).toMatchObject({ id: 'c2', hidden: false, screening: null, openReports: 2 });
  });
});

describe('GET /api/v1/admin/comments/thread', () => {
  it('marks hidden comments and counts open reports per node', async () => {
    prismaMock.comment.findUnique.mockResolvedValue({ articleKey: 'k1' });
    prismaMock.comment.findMany.mockResolvedValue([
      commentRow('c1', { hiddenAt: AT, hiddenReason: 'spam: buy followers' }),
    ]);
    prismaMock.report.groupBy.mockResolvedValue([{ targetId: 'c1', _count: { _all: 1 } }]);
    const { body } = await request(app).get('/api/v1/admin/comments/thread?commentId=c1').set(auth);
    expect(body.comments[0]).toMatchObject({
      id: 'c1', hidden: true, hiddenReason: 'spam: buy followers', openReports: 1,
    });
  });
});

describe('POST /api/v1/admin/comments/:id/hide', () => {
  function audits(): Record<string, unknown>[] {
    return prismaMock.adminAction.create.mock.calls.map(c => c[0].data);
  }

  it('hides a live comment, reversibly, and records it', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(commentRow('c1'));
    const res = await request(app).post('/api/v1/admin/comments/c1/hide').set(auth).send({});
    expect(res.status).toBe(200);
    const [arg] = prismaMock.comment.update.mock.calls[0];
    expect(arg.where).toEqual({ id: 'c1' });
    expect(arg.data.hiddenAt).toBeInstanceOf(Date);
    expect(arg.data.hiddenReason).toBe('hidden by @root');
    // The same column an enforcing task writes, and never deletedAt — the
    // tombstone stays the author's mark.
    expect(arg.data.deletedAt).toBeUndefined();
    expect(audits()[0]).toMatchObject({ action: 'comment.hide', targetType: 'comment', targetId: 'c1' });
  });

  it('carries the moderator’s reason, trimmed', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(commentRow('c1'));
    await request(app).post('/api/v1/admin/comments/c1/hide').set(auth).send({ reason: '  out of line  ' });
    expect(prismaMock.comment.update.mock.calls[0][0].data.hiddenReason).toBe('out of line');
  });

  it('refuses a deleted comment and one that is already hidden', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(commentRow('c1', { deletedAt: AT }));
    expect((await request(app).post('/api/v1/admin/comments/c1/hide').set(auth).send({})).status).toBe(409);
    prismaMock.comment.findUnique.mockResolvedValue(commentRow('c1', { hiddenAt: AT }));
    expect((await request(app).post('/api/v1/admin/comments/c1/hide').set(auth).send({})).status).toBe(409);
    expect(prismaMock.comment.update).not.toHaveBeenCalled();
  });

  it('404s when the comment is gone and rejects a non-string reason', async () => {
    expect((await request(app).post('/api/v1/admin/comments/nope/hide').set(auth).send({})).status).toBe(404);
    prismaMock.comment.findUnique.mockResolvedValue(commentRow('c1'));
    expect((await request(app).post('/api/v1/admin/comments/c1/hide').set(auth).send({ reason: 42 })).status).toBe(400);
  });
});

describe('POST /api/v1/admin/comments/:id/unhide', () => {
  it('restores a hidden comment and records what it had said', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(
      commentRow('c1', { hiddenAt: AT, hiddenReason: 'spam: buy followers' }),
    );
    const res = await request(app).post('/api/v1/admin/comments/c1/unhide').set(auth);
    expect(res.status).toBe(200);
    expect(prismaMock.comment.update.mock.calls[0][0].data).toEqual({ hiddenAt: null, hiddenReason: '' });
    const audit = prismaMock.adminAction.create.mock.calls[0][0].data;
    expect(audit).toMatchObject({ action: 'comment.unhide', targetType: 'comment', targetId: 'c1' });
    // The override is the number the shadow-mode experiment is measured by,
    // so the audit row keeps what the screen had said.
    expect((audit.metadata as Record<string, unknown>).previousReason).toBe('spam: buy followers');
  });

  it('refuses a comment that is not hidden, and a deleted one', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(commentRow('c1'));
    expect((await request(app).post('/api/v1/admin/comments/c1/unhide').set(auth)).status).toBe(409);
    prismaMock.comment.findUnique.mockResolvedValue(commentRow('c1', { deletedAt: AT, hiddenAt: AT }));
    expect((await request(app).post('/api/v1/admin/comments/c1/unhide').set(auth)).status).toBe(409);
    expect(prismaMock.comment.update).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/admin/comments/:id/reply', () => {
  function parent(over: Record<string, unknown> = {}) {
    return {
      id: 'c1', articleKey: 'k1', articleUrl: 'https://x.example/a', articleTitle: 'A story',
      visibility: 'friends', deletedAt: null, hiddenAt: null, userId: 'u-other', ...over,
    };
  }

  it('posts as the admin, in the thread’s own tier, and notifies the author', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(parent());
    prismaMock.comment.create.mockResolvedValue({ id: 'r1' });
    const res = await request(app).post('/api/v1/admin/comments/c1/reply').set(auth)
      .send({ body: '<p>Handled — thanks for flagging it.</p>' });
    expect(res.status).toBe(201);
    const [arg] = prismaMock.comment.create.mock.calls[0];
    expect(arg.data).toMatchObject({
      userId: ADMIN, parentId: 'c1', articleKey: 'k1',
      articleUrl: 'https://x.example/a', articleTitle: 'A story',
      // The thread's tier, not a choice: a friends thread stays friends.
      visibility: 'friends',
    });
    expect(arg.data.body).toContain('Handled');
    expect(prismaMock.notification.create.mock.calls[0][0].data).toMatchObject({
      userId: 'u-other', type: 'comment_reply', actorId: ADMIN, commentId: 'r1',
    });
  });

  it('sanitizes like any comment body', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(parent());
    prismaMock.comment.create.mockResolvedValue({ id: 'r1' });
    await request(app).post('/api/v1/admin/comments/c1/reply').set(auth)
      .send({ body: '<p>ok</p><script>steal()</script>' });
    const body = prismaMock.comment.create.mock.calls[0][0].data.body as string;
    expect(body).toContain('ok');
    expect(body).not.toContain('script');
  });

  it('refuses deleted and hidden parents — a reply under a hidden comment is an orphan', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(parent({ deletedAt: AT }));
    expect((await request(app).post('/api/v1/admin/comments/c1/reply').set(auth).send({ body: '<p>hi</p>' })).status).toBe(409);
    prismaMock.comment.findUnique.mockResolvedValue(parent({ hiddenAt: AT }));
    expect((await request(app).post('/api/v1/admin/comments/c1/reply').set(auth).send({ body: '<p>hi</p>' })).status).toBe(409);
    expect(prismaMock.comment.create).not.toHaveBeenCalled();
  });

  it('validates the body like the public comment route does', async () => {
    prismaMock.comment.findUnique.mockResolvedValue(parent());
    expect((await request(app).post('/api/v1/admin/comments/c1/reply').set(auth).send({ body: 42 })).status).toBe(400);
    expect((await request(app).post('/api/v1/admin/comments/c1/reply').set(auth).send({ body: '<p><br></p>' })).status).toBe(400);
    expect(prismaMock.comment.create).not.toHaveBeenCalled();
  });

  it('404s when the parent is gone', async () => {
    expect((await request(app).post('/api/v1/admin/comments/nope/reply').set(auth).send({ body: '<p>hi</p>' })).status).toBe(404);
  });
});

describe('GET /api/v1/admin/stats', () => {
  it('counts failed model calls in the last 24h for the attention strip', async () => {
    prismaMock.image.aggregate.mockResolvedValue({ _sum: { size: 1234 } });
    prismaMock.comment.groupBy.mockResolvedValue([]);
    prismaMock.blogPost.groupBy.mockResolvedValue([]);
    prismaMock.refreshToken.groupBy.mockResolvedValue([]);
    prismaMock.siteModelUsage.count.mockResolvedValue(4);
    const { body } = await request(app).get('/api/v1/admin/stats').set(auth);
    expect(body.totals.aiFailures24h).toBe(4);
    // The window and the outcome are the whole claim: failed, not every call.
    const [arg] = prismaMock.siteModelUsage.count.mock.calls[0];
    expect(arg.where.outcome).toBe('failed');
    expect(arg.where.createdAt.gte).toBeInstanceOf(Date);
  });

  it('windows the report to the asked range, and clamps an unknown one', async () => {
    prismaMock.image.aggregate.mockResolvedValue({ _sum: { size: 0 } });
    prismaMock.comment.groupBy.mockResolvedValue([]);
    prismaMock.blogPost.groupBy.mockResolvedValue([]);
    prismaMock.refreshToken.groupBy.mockResolvedValue([]);
    const { body } = await request(app).get('/api/v1/admin/stats?days=90').set(auth);
    expect(body.days).toBe(90);
    // The signups series is zero-filled per day, so its length is the window.
    expect(body.signups).toHaveLength(90);
    const { body: clamped } = await request(app).get('/api/v1/admin/stats?days=14').set(auth);
    expect(clamped.days).toBe(30);
    expect(clamped.signups).toHaveLength(30);
  });

  it('counts active users inside the selected window', async () => {
    prismaMock.image.aggregate.mockResolvedValue({ _sum: { size: 0 } });
    prismaMock.comment.groupBy.mockResolvedValue([]);
    prismaMock.blogPost.groupBy.mockResolvedValue([]);
    prismaMock.refreshToken.groupBy.mockResolvedValue([]);
    await request(app).get('/api/v1/admin/stats?days=365').set(auth);
    const [arg] = prismaMock.refreshToken.groupBy.mock.calls[0];
    const spanDays = (Date.now() - arg.where.createdAt.gte.getTime()) / 86_400_000;
    // A year, not the old fixed 7 — the whole point of the picker.
    expect(spanDays).toBeGreaterThan(360);
  });
});

describe('GET /api/v1/admin/comments', () => {
  it('pages, and says when another page exists', async () => {
    prismaMock.comment.findMany.mockResolvedValue(Array.from({ length: 201 }, (_, i) => commentRow(`c${i}`)));
    const { body } = await request(app).get('/api/v1/admin/comments').set(auth);
    expect(body.comments).toHaveLength(200);
    // The cursor is the last row *shown*, not the extra one that proved more exist.
    expect(body.nextCursor).toBe('c199');
    const [arg] = prismaMock.comment.findMany.mock.calls[0];
    expect(arg.take).toBe(201); // one extra row is how "another page" is known
  });

  it('passes the cursor through to Prisma', async () => {
    prismaMock.comment.findMany.mockResolvedValue([commentRow('c9')]);
    const { body } = await request(app).get('/api/v1/admin/comments?cursor=c9').set(auth);
    const [arg] = prismaMock.comment.findMany.mock.calls[0];
    expect(arg.cursor).toEqual({ id: 'c9' });
    expect(arg.skip).toBe(1);
    expect(body.comments).toHaveLength(1);
    expect(body.nextCursor).toBeNull();
    expect(body.comments[0]).toMatchObject({ id: 'c9', author: 'maren', replies: 1, edits: 2, deleted: false });
  });
});

describe('GET /api/v1/admin/blog-posts', () => {
  it('pages, with the same shape as comments', async () => {
    prismaMock.comment.groupBy.mockResolvedValue([{ articleKey: 'key-p0', _count: { _all: 3 } }]);
    prismaMock.blogPost.findMany.mockResolvedValue([postRow('p0')]);
    const { body } = await request(app).get('/api/v1/admin/blog-posts').set(auth);
    expect(body.posts).toHaveLength(1);
    expect(body.posts[0]).toMatchObject({ id: 'p0', author: 'maren', comments: 3 });
    expect(body.nextCursor).toBeNull();
  });

  it('passes the cursor through to Prisma', async () => {
    prismaMock.blogPost.findMany.mockResolvedValue([]);
    await request(app).get('/api/v1/admin/blog-posts?cursor=p9').set(auth);
    const [arg] = prismaMock.blogPost.findMany.mock.calls[0];
    expect(arg.cursor).toEqual({ id: 'p9' });
    expect(arg.skip).toBe(1);
  });
});

describe('GET /api/v1/admin/audit', () => {
  it('narrows to one account when subjectId is given', async () => {
    prismaMock.adminAction.findMany.mockResolvedValue([]);
    await request(app).get('/api/v1/admin/audit?subjectId=u9').set(auth);
    const [arg] = prismaMock.adminAction.findMany.mock.calls[0];
    expect(arg.where.OR).toEqual([
      { targetType: 'user', targetId: 'u9' },
      { actorId: 'u9' },
    ]);
  });

  it('is unfiltered without it', async () => {
    prismaMock.adminAction.findMany.mockResolvedValue([]);
    await request(app).get('/api/v1/admin/audit').set(auth);
    const [arg] = prismaMock.adminAction.findMany.mock.calls[0];
    expect(arg.where.OR).toBeUndefined();
  });
});

// ── The health table's hand-crank ─────────────────────────────────────────────
// retryFeedNow is mocked out here so the test asserts the ROUTE's contract -
// lookup, crank, read-back - without a single network byte leaving. The fetch
// primitive itself carries its own guarantees (in-flight collapse, DB claim,
// noteSuccess/noteFailure), tested where it lives.
vi.mock('../lib/feedRefresh', async () => {
  const actual = await vi.importActual<typeof import('../lib/feedRefresh')>('../lib/feedRefresh');
  return { ...actual, retryFeedNow: vi.fn(async () => undefined) };
});

import { retryFeedNow } from '../lib/feedRefresh';

describe('POST /admin/feeds/:id/retry', () => {
  beforeEach(() => {
    signedIn();
    vi.mocked(retryFeedNow).mockClear();
  });

  it('cranks the scheduler primitive and reads the row back after', async () => {
    // The route makes exactly three findUnique calls in order: the existence
    // and status read, the columns-to-fetch read, and the post-attempt read.
    // A sequence of Once-responses says all three without guessing shapes.
    prismaMock.feed.findUnique
      .mockResolvedValueOnce({ id: 'f1', title: 'Broken Feed', consecutiveFailures: 7, lastError: 'HTTP 403', lastErrorAt: AT, lastSuccessAt: null })
      .mockResolvedValueOnce({ id: 'f1', fetchUrl: 'https://x.example/feed', lastCheckedAt: AT, etag: null, lastModified: null })
      .mockResolvedValueOnce({ id: 'f1', title: 'Broken Feed', consecutiveFailures: 0, lastError: null, lastErrorAt: null, lastSuccessAt: new Date('2026-12-19T00:00:00Z') });

    const res = await request(app).post('/api/v1/admin/feeds/f1/retry').set(auth);

    expect(res.status).toBe(200);
    expect(retryFeedNow).toHaveBeenCalledTimes(1);
    const cranked = vi.mocked(retryFeedNow).mock.calls[0][0];
    expect(cranked).toMatchObject({ id: 'f1', fetchUrl: 'https://x.example/feed' });
    // The response carries the post-attempt shape the client updates in place.
    expect(res.body.feed).toMatchObject({ id: 'f1', consecutiveFailures: 0, alerting: false });
  });

  it('answers 404 for a feed that isn’t there, without cranking anything', async () => {
    prismaMock.feed.findUnique.mockResolvedValue(null);

    const res = await request(app).post('/api/v1/admin/feeds/nope/retry').set(auth);

    expect(res.status).toBe(404);
    expect(retryFeedNow).not.toHaveBeenCalled();
  });
});
