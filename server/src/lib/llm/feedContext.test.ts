import { describe, it, expect, beforeEach, vi } from 'vitest';

// The retrieval half of "Ask is your context": digests fetch by recency instead
// of keyword, and the reading list travels along as suggestions. These guard
// the selection rules - windows, fallbacks, exclusions - which are the parts a
// reader would notice broken and a ranker cannot explain.

vi.mock('../prisma', async () => {
  const { prismaMock } = await import('../../test/prismaMock');
  return { default: prismaMock };
});

import { prismaMock, resetPrismaMock } from '../../test/prismaMock';
import { latestFeed, readingListHits, renderReadingListContext } from './feedContext';

const ME = 'me-id';
const SUBBED_URL = 'https://www.theverge.com/rss/index.xml';

function subRows() {
  // subscribedFeeds(): the subscription, then the shared Feed row it resolves to.
  prismaMock.feedSubscription.findMany.mockResolvedValue([
    { url: SUBBED_URL, name: 'The Verge' },
  ] as never);
  prismaMock.feed.findMany.mockResolvedValue([
    { id: 'feed-1', fetchUrl: SUBBED_URL, title: 'The Verge' },
  ] as never);
}

function archiveRow(over: Partial<{ title: string; link: string; pubDate: Date | null }> = {}) {
  return {
    id: 'k1', linkKey: 'k1',
    title: 'A story', link: 'https://www.theverge.com/story',
    pubDate: new Date('2026-12-15T09:00:00Z'),
    snippet: 'Something worth reading.', content: null,
    rank: 0, feedId: 'feed-1',
    ...over,
  };
}

beforeEach(() => {
  resetPrismaMock();
  subRows();
});

describe('latestFeed', () => {
  it('answers a digest from the newest articles, mapped like any other hit', async () => {
    prismaMock.$queryRaw.mockResolvedValue([archiveRow()]);
    const hits = await latestFeed(ME);
    expect(hits).toEqual([{
      title: 'A story',
      url: 'https://www.theverge.com/story',
      source: 'The Verge',
      pubDate: '2026-12-15T09:00:00.000Z',
      snippet: 'Something worth reading.',
    }]);
  });

  it('widens the window once when the short one holds nothing', async () => {
    // Three days empty, a fortnight not: "what did I miss" still deserves the
    // newest things that exist rather than an empty slate.
    prismaMock.$queryRaw
      .mockResolvedValueOnce([])          // 3 days, unfocused
      .mockResolvedValueOnce([archiveRow({ pubDate: new Date('2026-12-05T09:00:00Z') })]); // 14 days
    const hits = await latestFeed(ME);
    expect(hits).toHaveLength(1);
    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('narrows a subject-bearing digest, and falls back to the wide slate in-window', async () => {
    // Focused finds nothing in three days -> the same window unfocused wins.
    // Yesterday's broad truth beats a fortnight ago's narrow one.
    prismaMock.$queryRaw
      .mockResolvedValueOnce([])   // 3 days, focused
      .mockResolvedValueOnce([archiveRow({ title: 'Unfocused but recent' })]); // 3 days, wide
    const hits = await latestFeed(ME, 'ai');
    expect(hits.map(h => h.title)).toEqual(['Unfocused but recent']);
    // Two queries, both inside the first window - the second one only ran
    // because the first came up empty.
    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('returns nothing for an account that follows nothing', async () => {
    prismaMock.feedSubscription.findMany.mockResolvedValue([] as never);
    expect(await latestFeed(ME)).toEqual([]);
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });
});

describe('readingListHits', () => {
  const saved = (over: Record<string, unknown> = {}) => ({
    title: 'Saved piece', url: 'https://example.com/saved', source: 'Example',
    snippet: 'Its lead.', savedAt: new Date('2026-12-10T12:00:00Z'),
    ...over,
  });

  it('asks for the live list, newest saves first', async () => {
    prismaMock.readingListItem.findMany.mockResolvedValue([saved()] as never);
    const hits = await readingListHits(ME, []);
    const arg = prismaMock.readingListItem.findMany.mock.calls[0][0] as Record<string, unknown>;
    expect(arg.where).toMatchObject({ userId: ME, inLibrary: false });
    expect(arg.orderBy).toEqual({ savedAt: 'desc' });
    expect(hits[0]).toMatchObject({ title: 'Saved piece', savedAt: '2026-12-10T12:00:00.000Z' });
  });

  it('drops anything already among the feed hits', async () => {
    // An article introduced twice under two names reads as two sources agreeing.
    prismaMock.readingListItem.findMany.mockResolvedValue([
      saved({ url: 'https://example.com/in-feed' }),
      saved({ url: 'https://example.com/not-in-feed' }),
    ] as never);
    const hits = await readingListHits(ME, ['https://example.com/in-feed']);
    expect(hits.map(h => h.url)).toEqual(['https://example.com/not-in-feed']);
  });

  it('drops untitled rows and caps the slate', async () => {
    prismaMock.readingListItem.findMany.mockResolvedValue([
      saved({ title: '   ' }),
      ...Array.from({ length: 8 }, (_, i) => saved({ url: `https://example.com/${i}` })),
    ] as never);
    const hits = await readingListHits(ME, []);
    expect(hits).toHaveLength(6);
    expect(hits.every(h => h.title.trim())).toBe(true);
  });
});

describe('renderReadingListContext', () => {
  it('frames them as suggestions with their save date, never as read history', () => {
    const out = renderReadingListContext([
      { title: 'Saved piece', url: 'https://e.com/a', source: 'Example', snippet: '', savedAt: '2026-12-10T12:00:00.000Z' },
      { title: 'No source', url: 'https://e.com/b', source: '', snippet: 'Lead text', savedAt: '2026-11-01T00:00:00.000Z' },
    ]);
    expect(out.startsWith('<from_your_reading_list>')).toBe(true);
    expect(out).toContain('[Saved piece](https://e.com/a) — Example, saved 2026-12-10');
    expect(out).toContain('— saved item, saved 2026-11-01');
    expect(out).toContain('Lead text');
    expect(out.endsWith('</from_your_reading_list>')).toBe(true);
    // The one rule that matters: nobody knows whether these were read.
    expect(out.toLowerCase()).toContain('not necessarily been read');
  });
});