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
import { invalidateBlockCache } from '../lib/feedBlocklist';
import { clearFrontPageCache } from '../lib/frontPage';
import { SUGGESTED_FEEDS } from '../lib/suggestedFeeds';
import { canonicalFeedKey } from '../lib/feedUtils';

const ADMIN = 'admin-id';
const auth = { Authorization: `Bearer ${signAccess(ADMIN)}` };
const [A, B] = SUGGESTED_FEEDS;

function signedIn(isAdmin = true) {
  prismaMock.user.findUnique.mockResolvedValue({
    id: ADMIN, bannedAt: null, isAdmin,
    createdAt: new Date('2020-01-01'), totpEnabled: false, username: 'root',
  });
}

beforeEach(() => {
  resetPrismaMock();
  clearTrustCache();
  invalidateBlockCache();
  clearFrontPageCache();
  prismaMock.blockedDomain.findMany.mockResolvedValue([]);
  signedIn();
});

describe('access', () => {
  it('refuses a signed-out caller', async () => {
    expect((await request(app).get('/api/v1/admin/front-page')).status).toBe(401);
    expect((await request(app).put('/api/v1/admin/front-page').send({ url: A.url, frontPage: true })).status).toBe(401);
  });

  it('refuses an account that is not an admin', async () => {
    signedIn(false);
    expect((await request(app).get('/api/v1/admin/front-page').set(auth)).status).toBe(403);
    const put = await request(app).put('/api/v1/admin/front-page').set(auth).send({ url: A.url, frontPage: true });
    expect(put.status).toBe(403);
    expect(prismaMock.frontPageFeed.create).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/admin/front-page', () => {
  it('lists the whole directory with each entry’s flag', async () => {
    prismaMock.frontPageFeed.findMany.mockResolvedValue([{ feedKey: canonicalFeedKey(B.url) }]);
    const res = await request(app).get('/api/v1/admin/front-page').set(auth);
    expect(res.status).toBe(200);
    expect(res.body.feeds).toHaveLength(SUGGESTED_FEEDS.length);
    expect(res.body.feeds.find((f: { url: string }) => f.url === B.url).frontPage).toBe(true);
    expect(res.body.feeds.find((f: { url: string }) => f.url === A.url).frontPage).toBe(false);
    expect(res.body.curated).toBe(true);
  });

  it('says when the front page is falling back to everything', async () => {
    const res = await request(app).get('/api/v1/admin/front-page').set(auth);
    expect(res.body.curated).toBe(false);
  });

  it('marks a flagged feed on a blocked host, and does not count it as a choice', async () => {
    const host = new URL(A.url).hostname.replace(/^www\./, '');
    prismaMock.blockedDomain.findMany.mockResolvedValue([{ id: 'r1', pattern: host, kind: 'domain', note: '' }]);
    prismaMock.frontPageFeed.findMany.mockResolvedValue([{ feedKey: canonicalFeedKey(A.url) }]);
    const res = await request(app).get('/api/v1/admin/front-page').set(auth);
    const a = res.body.feeds.find((f: { url: string }) => f.url === A.url);
    expect(a).toMatchObject({ frontPage: true, blocked: true });
    expect(res.body.curated).toBe(false);
  });
});

describe('PUT /api/v1/admin/front-page', () => {
  it('needs a true or false', async () => {
    const res = await request(app).put('/api/v1/admin/front-page').set(auth).send({ url: A.url, frontPage: 'yes' });
    expect(res.status).toBe(400);
  });

  it('refuses an address that is not in the directory', async () => {
    const res = await request(app).put('/api/v1/admin/front-page').set(auth)
      .send({ url: 'https://spam.example/feed', frontPage: true });
    expect(res.status).toBe(400);
    expect(prismaMock.frontPageFeed.create).not.toHaveBeenCalled();
  });

  it('accepts another spelling of a directory address', async () => {
    // canonicalFeedKey ignores a leading www., so toggle it.
    const u = new URL(A.url);
    u.hostname = u.hostname.startsWith('www.') ? u.hostname.slice(4) : `www.${u.hostname}`;
    const respelled = u.toString();
    expect(respelled).not.toBe(A.url);
    const res = await request(app).put('/api/v1/admin/front-page').set(auth).send({ url: respelled, frontPage: true });
    expect(res.status).toBe(200);
    expect(res.body.url).toBe(A.url);
  });

  it('flags a feed and records who did it', async () => {
    const res = await request(app).put('/api/v1/admin/front-page').set(auth).send({ url: A.url, frontPage: true });
    expect(res.status).toBe(200);
    expect(prismaMock.frontPageFeed.create).toHaveBeenCalledWith({
      data: { feedKey: canonicalFeedKey(A.url), createdById: ADMIN, createdByUsername: 'root' },
    });
    expect(prismaMock.adminAction.create.mock.calls[0][0].data).toMatchObject({
      action: 'frontpage.add', targetType: 'frontPageFeed', targetLabel: A.name,
    });
  });

  it('unflags a feed and records it', async () => {
    prismaMock.frontPageFeed.findUnique.mockResolvedValue({ feedKey: canonicalFeedKey(A.url) });
    const res = await request(app).put('/api/v1/admin/front-page').set(auth).send({ url: A.url, frontPage: false });
    expect(res.status).toBe(200);
    expect(prismaMock.frontPageFeed.delete).toHaveBeenCalledWith({ where: { feedKey: canonicalFeedKey(A.url) } });
    expect(prismaMock.adminAction.create.mock.calls[0][0].data.action).toBe('frontpage.remove');
  });

  it('writes nothing for a change that changes nothing', async () => {
    prismaMock.frontPageFeed.findUnique.mockResolvedValue({ feedKey: canonicalFeedKey(A.url) });
    await request(app).put('/api/v1/admin/front-page').set(auth).send({ url: A.url, frontPage: true });
    expect(prismaMock.frontPageFeed.create).not.toHaveBeenCalled();
    expect(prismaMock.adminAction.create).not.toHaveBeenCalled();
  });

  it('takes effect on the front page straight away', async () => {
    // The public page is cached for a minute; a change an admin just made must
    // not wait that minute out.
    prismaMock.feed.findMany.mockResolvedValue([]);
    await request(app).get('/api/v1/public/feed');
    await request(app).put('/api/v1/admin/front-page').set(auth).send({ url: A.url, frontPage: true });
    await request(app).get('/api/v1/public/feed');
    expect(prismaMock.frontPageFeed.findMany).toHaveBeenCalledTimes(2);
  });
});
