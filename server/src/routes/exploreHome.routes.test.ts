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
import { clearExploreHomeCache } from './discover';
import { SUGGESTED_FEEDS } from '../lib/suggestedFeeds';
import { canonicalFeedKey } from '../lib/feedUtils';
import { PACK_SITE_NAMES, starterPacks } from '../lib/exploreHome';
import { blogFeedUrlFor, personalFeedUrlFor } from '../lib/blogFeed';

const USER = 'viewer';
const auth = { Authorization: `Bearer ${signAccess(USER)}` };
const VERGE = SUGGESTED_FEEDS.find(f => f.name === 'The Verge')!;
const ARS = SUGGESTED_FEEDS.find(f => f.name === 'Ars Technica')!;

beforeEach(() => {
  resetPrismaMock();
  clearTrustCache();
  clearExploreHomeCache();
  prismaMock.user.findUnique.mockResolvedValue({
    id: USER, bannedAt: null, isAdmin: false,
    createdAt: new Date('2020-01-01'), totpEnabled: false, username: 'reader',
  });
  prismaMock.feed.findMany.mockResolvedValue([]);
  prismaMock.feedItem.groupBy.mockResolvedValue([]);
  prismaMock.feedSubscription.findMany.mockResolvedValue([]);
  prismaMock.blogPost.groupBy.mockResolvedValue([]);
  prismaMock.blogPost.findMany.mockResolvedValue([]);
  prismaMock.report.findMany.mockResolvedValue([]);
  prismaMock.block.findMany.mockResolvedValue([]);
  prismaMock.user.findMany.mockResolvedValue([]);
});

describe('starter packs', () => {
  it('names only directory sites, so a pack never follows something unvouched', () => {
    const names = new Set(SUGGESTED_FEEDS.map(f => f.name));
    expect(PACK_SITE_NAMES.filter(n => !names.has(n))).toEqual([]);
    for (const p of starterPacks()) expect(p.feeds.length).toBeGreaterThanOrEqual(3);
  });
});

describe('GET /api/v1/discover/home', () => {
  it('needs a session', async () => {
    const res = await request(app).get('/api/v1/discover/home');
    expect(res.status).toBe(401);
  });

  it('averages posts a day over the window, keyed by the directory URL', async () => {
    prismaMock.feed.findMany.mockResolvedValue([{ id: 'f1', canonicalKey: canonicalFeedKey(VERGE.url) }]);
    prismaMock.feedItem.groupBy.mockResolvedValue([{ feedId: 'f1', _count: { _all: 350 } }]);
    const res = await request(app).get('/api/v1/discover/home').set(auth);
    expect(res.status).toBe(200);
    expect(res.body.rates[VERGE.url]).toBe(25);
    expect(res.body.packs.length).toBeGreaterThan(0);
  });

  const subs = (url: string, users: string[]) => users.map(userId => ({ userId, url }));

  it('ranks directory sites by new followers, and lists none below the floor', async () => {
    prismaMock.feedSubscription.findMany.mockImplementation((args: { where: { createdAt?: unknown } }) =>
      Promise.resolve(args.where.createdAt
        ? [...subs(VERGE.url, ['a', 'b', 'c', 'd', 'e']), ...subs(ARS.url, ['a'])]
        : []));
    const res = await request(app).get('/api/v1/discover/home').set(auth);
    expect(res.body.popular).toEqual([{ feed: VERGE, newFollowers: 5 }]);
    // Banned accounts and personas are not counted.
    const call = prismaMock.feedSubscription.findMany.mock.calls.find(c => c[0].where.createdAt)!;
    expect(call[0].where.user).toEqual({ bannedAt: null, isPersona: false });
  });

  it('counts a follow of another feed on a directory site, once per person', async () => {
    prismaMock.feedSubscription.findMany.mockImplementation((args: { where: { createdAt?: unknown } }) =>
      Promise.resolve(args.where.createdAt
        ? [
          ...subs(ARS.url, ['a']),
          ...subs('https://arstechnica.com/feed', ['a', 'b']),
          // One person on two Verge feeds is still one person: under the floor.
          ...subs(VERGE.url, ['z']), ...subs('https://www.theverge.com/tech/rss', ['z']),
        ]
        : []));
    const res = await request(app).get('/api/v1/discover/home').set(auth);
    expect(res.body.popular).toEqual([{ feed: ARS, newFollowers: 2 }]);
  });

  it('never ranks a URL outside the directory, which may be a private feed', async () => {
    prismaMock.feedSubscription.findMany.mockResolvedValue([
      ...['a', 'b', 'c'].map(userId => ({ userId, url: personalFeedUrlFor('secret-token') })),
      ...['a', 'b', 'c'].map(userId => ({ userId, url: 'https://someones-blog.test/feed' })),
    ]);
    const res = await request(app).get('/api/v1/discover/home').set(auth);
    expect(res.body.popular).toEqual([]);
  });
});

describe('GET /api/v1/discover/writers', () => {
  function eligible(ids: string[]) {
    prismaMock.blogPost.groupBy.mockResolvedValue(ids.map(userId => ({ userId, _count: { _all: 3 } })));
  }
  const user = (id: string, username: string, firstName: string | null = null) =>
    ({ id, username, firstName, lastName: null, avatar: null });

  it('lists eligible authors only, newest post first, with their top tag and follow state', async () => {
    eligible(['a', 'b']);
    prismaMock.user.findMany.mockResolvedValue([user('a', 'june', 'June'), user('b', 'tomas')]);
    prismaMock.blogPost.findMany.mockResolvedValue([
      { userId: 'b', tags: ['homelab'], publishedAt: new Date('2026-12-19') },
      { userId: 'a', tags: ['Design'], publishedAt: new Date('2026-12-10') },
      { userId: 'a', tags: ['design', 'type'], publishedAt: new Date('2026-12-01') },
    ]);
    prismaMock.feedSubscription.findMany.mockResolvedValue([{ url: blogFeedUrlFor('june') }]);
    const res = await request(app).get('/api/v1/discover/writers').set(auth);
    expect(res.status).toBe(200);
    expect(res.body.writers.map((w: { username: string }) => w.username)).toEqual(['tomas', 'june']);
    expect(res.body.writers[1]).toMatchObject({ displayName: 'June', posts: 2, topTag: 'design', following: true });
    // Only the eligible set is ever looked up.
    expect(prismaMock.user.findMany.mock.calls[0][0].where.id).toEqual({ in: ['a', 'b'] });
  });

  it('leaves out the viewer and anyone behind a block wall', async () => {
    eligible([USER, 'a', 'b']);
    prismaMock.block.findMany.mockResolvedValue([{ blockerId: 'b', blockedId: USER }]);
    prismaMock.user.findMany.mockResolvedValue([user('a', 'june')]);
    await request(app).get('/api/v1/discover/writers').set(auth);
    expect(prismaMock.user.findMany.mock.calls[0][0].where.id).toEqual({ in: ['a'] });
  });

  it('matches the query against the name as well as the handle', async () => {
    eligible(['a', 'b']);
    prismaMock.user.findMany.mockResolvedValue([user('a', 'jo', 'Priya'), user('b', 'tomas')]);
    const res = await request(app).get('/api/v1/discover/writers?q=pri').set(auth);
    expect(res.body.writers.map((w: { username: string }) => w.username)).toEqual(['jo']);
  });
});
