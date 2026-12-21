import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';

// GET /feeds/suggested lists the whole directory now, flagged with what the
// reader already follows. The rules these cover: nothing is filtered out here
// any more (the surfaces that only make sense for adding filter themselves),
// and the flag is canonical, so "npr.org" spellings can't dodge it.

vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});

import app from '../app';
import { prismaMock, resetPrismaMock } from '../test/prismaMock';
import { signAccess } from '../lib/jwt';
import { SUGGESTED_FEEDS } from '../lib/suggestedFeeds';

const ME = 'me-id';
const auth = { Authorization: `Bearer ${signAccess(ME)}` };
const FOLLOWED = SUGGESTED_FEEDS[0]; // whatever the directory currently leads with
const UNFOLLOWED = SUGGESTED_FEEDS.find(f => f.url !== FOLLOWED.url)!;

beforeEach(() => {
  resetPrismaMock();
  prismaMock.user.findUnique.mockResolvedValue({
    id: ME, bannedAt: null, isAdmin: false, createdAt: new Date('2020-01-01'), totpEnabled: false,
  });
});

describe('GET /feeds/suggested', () => {
  it('lists the whole directory', async () => {
    prismaMock.feedSubscription.findMany.mockResolvedValue([]);
    const res = await request(app).get('/api/v1/feeds/suggested').set(auth);
    expect(res.status).toBe(200);
    expect(res.body.feeds).toHaveLength(SUGGESTED_FEEDS.length);
    // Nothing followed: no feed carries the flag at all, so consumers filtering
    // on it see exactly what the old server-side filter used to send.
    expect(res.body.feeds.some((f: { subscribed?: boolean }) => f.subscribed)).toBe(false);
  });

  it('flags what the reader follows instead of hiding it', async () => {
    prismaMock.feedSubscription.findMany.mockResolvedValue([{ url: FOLLOWED.url }]);
    const res = await request(app).get('/api/v1/feeds/suggested').set(auth);
    const byUrl = new Map(res.body.feeds.map((f: { url: string; subscribed?: boolean }) => [f.url, f]));
    expect(byUrl.get(FOLLOWED.url).subscribed).toBe(true);
    expect(byUrl.get(UNFOLLOWED.url).subscribed).toBeUndefined();
  });

  it('recognises a followed feed spelled differently', async () => {
    // The subscription store holds one spelling of an address; the directory
    // may carry another. A misspelling dodge would show a followed site as
    // brand-new, which is the exact confusion this endpoint stopped causing.
    const alt = FOLLOWED.url.replace('https://www.', 'https://');
    prismaMock.feedSubscription.findMany.mockResolvedValue([{ url: alt }]);
    const res = await request(app).get('/api/v1/feeds/suggested').set(auth);
    const entry = res.body.feeds.find((f: { url: string }) => f.url === FOLLOWED.url);
    expect(entry.subscribed).toBe(true);
  });

  it('recognises a site followed through another of its feeds', async () => {
    // Following "arstechnica.com" by hand resolves to arstechnica.com/feed; the
    // directory's entry is feeds.arstechnica.com. Same site.
    const ars = SUGGESTED_FEEDS.find(f => f.name === 'Ars Technica')!;
    prismaMock.feedSubscription.findMany.mockResolvedValue([
      { url: 'https://arstechnica.com/feed', siteDomain: 'arstechnica.com' },
    ]);
    const res = await request(app).get('/api/v1/feeds/suggested').set(auth);
    expect(res.body.feeds.find((f: { url: string }) => f.url === ars.url).subscribed).toBe(true);
  });

  it('does not let one feed on a shared host stand for the others there', async () => {
    const news = SUGGESTED_FEEDS.find(f => f.name === 'BBC News')!;
    const sport = SUGGESTED_FEEDS.find(f => f.name === 'BBC Sport')!;
    prismaMock.feedSubscription.findMany.mockResolvedValue([{ url: news.url, siteDomain: 'bbc.co.uk' }]);
    const res = await request(app).get('/api/v1/feeds/suggested').set(auth);
    const byUrl = new Map(res.body.feeds.map((f: { url: string; subscribed?: boolean }) => [f.url, f]));
    expect(byUrl.get(news.url).subscribed).toBe(true);
    expect(byUrl.get(sport.url).subscribed).toBeUndefined();
  });

  it('needs an account like the rest of the router', async () => {
    const res = await request(app).get('/api/v1/feeds/suggested');
    expect(res.status).toBe(401);
  });
});