import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';

// The directory sample on /s/<domain>: an undecided reader lands here from an
// Explore tile and gets the site's newest stories from rows this instance
// already holds - without following anything and without this route fetching
// anything. These cover when the sample shows, what it never does (fetch), and
// how one story published through two of a publisher's feeds is dealt once.

vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});
// ensureFeeds/refreshStaleFeeds stubbed so no test resolves real DNS; what the
// tests actually watch is that refresh is never *called* on this path.
vi.mock('../lib/feedRefresh', () => ({
  ensureFeeds: vi.fn().mockResolvedValue([]),
  refreshStaleFeeds: vi.fn().mockResolvedValue(undefined),
}));

import app from '../app';
import { prismaMock, resetPrismaMock } from '../test/prismaMock';
import { signAccess } from '../lib/jwt';
import { clearTrustCache } from '../lib/trust';
import { invalidateBlockCache } from '../lib/feedBlocklist';
import { ensureFeeds as ensureImport, refreshStaleFeeds as refreshImport } from '../lib/feedRefresh';
import { SUGGESTED_FEEDS } from '../lib/suggestedFeeds';

const ensureFeeds = vi.mocked(ensureImport);
const refreshStaleFeeds = vi.mocked(refreshImport);
const ME = 'me-id';
const auth = { Authorization: `Bearer ${signAccess(ME)}` };
const VERGE = SUGGESTED_FEEDS[0]; // The Verge, whatever the catalogue currently leads with

function item(over: Partial<{ id: string; link: string; feedId: string }> = {}) {
  return {
    id: 'item-1',
    feedId: 'feed-verge',
    title: 'A story',
    link: 'https://www.theverge.com/story',
    pubDate: new Date('2026-12-15T09:00:00Z'),
    fetchedAt: new Date('2026-12-15T09:05:00Z'),
    readTime: 4,
    snippet: 'Something worth reading.',
    imageUrl: null,
    categories: [],
    ...over,
  };
}

beforeEach(() => {
  resetPrismaMock();
  // Route mocks, unlike the prisma one, outlive a test unless told otherwise -
  // and these assertions are about what was and wasn't called.
  ensureFeeds.mockClear();
  refreshStaleFeeds.mockClear();
  clearTrustCache();
  invalidateBlockCache();
  prismaMock.user.findUnique.mockResolvedValue({
    id: ME, bannedAt: null, isAdmin: false, createdAt: new Date('2020-01-01'), totpEnabled: false,
  });
  // An account with nothing at all: no subscriptions, no folders, no saves.
  prismaMock.feedSubscription.findMany.mockResolvedValue([]);
  prismaMock.feedFolder.findMany.mockResolvedValue([]);
  prismaMock.readingListItem.findMany.mockResolvedValue([]);
  prismaMock.feedItem.findMany.mockResolvedValue([item()]);
  prismaMock.feedItem.count.mockResolvedValue(1);
  ensureFeeds.mockResolvedValue([
    { id: 'feed-verge', canonicalKey: 'theverge.test', fetchUrl: VERGE.url, lastCheckedAt: new Date() },
  ] as never);
});

describe('GET /sites/:domain — the directory sample', () => {
  it('shows a followed-by-nobody directory site its newest stored stories', async () => {
    const res = await request(app).get('/api/v1/sites/theverge.com').set(auth);
    expect(res.status).toBe(200);
    // Named the way the publisher writes it, pitched in the directory's words,
    // with paywall honesty carried through when the entry has one.
    expect(res.body.name).toBe(VERGE.name);
    expect(res.body.directory).toMatchObject({ blurb: VERGE.blurb, category: VERGE.category });
    if (VERGE.access) expect(res.body.directory.access).toBe(VERGE.access);
    expect(res.body.articles).toHaveLength(1);
    expect(res.body.articles[0]).toMatchObject({ source: VERGE.name, read: false });
    expect(res.body.subscriptions).toEqual([]);
    // Rows created and demand stamped, exactly like every other entrance...
    expect(ensureFeeds).toHaveBeenCalledWith([VERGE.url]);
    // ...and nothing fetched: a page anyone can reach is not a fetch trigger.
    expect(refreshStaleFeeds).not.toHaveBeenCalled();
  });

  it('deals one story once even when two of the publisher\'s feeds carry it', async () => {
    // The BBC keeps news and sport feeds under one host; the same headline in
    // both would read as two sources agreeing.
    ensureFeeds.mockResolvedValue([
      { id: 'feed-a', canonicalKey: 'a.test', fetchUrl: 'https://feeds.bbci.co.uk/news/world/rss.xml', lastCheckedAt: new Date() },
      { id: 'feed-b', canonicalKey: 'b.test', fetchUrl: 'https://feeds.bbci.co.uk/sport/rss.xml', lastCheckedAt: new Date() },
    ] as never);
    prismaMock.feedItem.findMany.mockResolvedValue([
      item({ id: 'i1' }),
      item({ id: 'i2' }), // the same link
      item({ id: 'i3', link: 'https://www.bbc.co.uk/other' }),
    ]);
    const res = await request(app).get('/api/v1/sites/bbc.co.uk').set(auth);
    expect(res.status).toBe(200);
    expect(res.body.articles.map((a: { id: string }) => a.id)).toEqual(['i1', 'i3']);
  });

  it('leaves a domain the directory does not know exactly as empty as it was', async () => {
    const res = await request(app).get('/api/v1/sites/nothing-here.example').set(auth);
    expect(res.status).toBe(200);
    expect(res.body.articles).toEqual([]);
    expect(res.body.directory).toBeUndefined();
    expect(res.body.name).toBe('nothing-here.example');
    expect(ensureFeeds).not.toHaveBeenCalled();
  });

  it('stays out of the way when the account already has stories from the site', async () => {
    // One subscription whose feed deals nothing from the host, but saved
    // articles exist: the account's own view outranks any sample. The main path
    // answers with total > 0 here, so the sample must not run alongside it.
    prismaMock.feedSubscription.findMany.mockResolvedValue([
      { id: 'sub-1', url: 'https://elsewhere.test/rss.xml', name: 'Elsewhere', feedFolderId: null, favorite: false, siteDomain: null },
    ]);
    prismaMock.feedItem.findMany.mockResolvedValue([item({ link: 'https://theverge.com/via-aggregator' })]);
    prismaMock.feedItem.count.mockResolvedValue(1);
    ensureFeeds.mockResolvedValue([
      { id: 'feed-elsewhere', canonicalKey: 'elsewhere.test', fetchUrl: 'https://elsewhere.test/rss.xml', lastCheckedAt: new Date(), title: 'Elsewhere' },
    ] as never);
    prismaMock.readFeedItem.findMany.mockResolvedValue([]);
    prismaMock.dismissedFeedItem.findMany.mockResolvedValue([]);
    prismaMock.feed.findMany.mockResolvedValue([
      { canonicalKey: 'elsewhere.test', fetchUrl: 'https://elsewhere.test/rss.xml', title: 'Elsewhere', lastCheckedAt: new Date(), lastSuccessAt: new Date(), consecutiveFailures: 0 },
    ] as never);

    const res = await request(app).get('/api/v1/sites/theverge.com').set(auth);
    expect(res.status).toBe(200);
    // Aggregator-dealt story present, sample absent, no directory meta.
    expect(res.body.articles).toHaveLength(1);
    expect(res.body.directory).toBeUndefined();
    // And the sample's directory feeds were never touched for it.
    expect(ensureFeeds.mock.calls.every(([urls]) => !(urls as string[]).includes(VERGE.url))).toBe(true);
  });
});