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

function commentRow(id: string) {
  return {
    id, articleTitle: 'A story', articleUrl: 'https://x.example/a', title: null,
    body: '<p>Body text</p>', visibility: 'public', parentId: null,
    deletedAt: null, createdAt: AT, updatedAt: AT,
    user: { username: 'maren' }, _count: { replies: 1, revisions: 2 },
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
});

describe('access', () => {
  it('refuses a signed-out caller and a non-admin', async () => {
    expect((await request(app).get('/api/v1/admin/comments')).status).toBe(401);
    signedIn(false);
    expect((await request(app).get('/api/v1/admin/comments').set(auth)).status).toBe(403);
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
