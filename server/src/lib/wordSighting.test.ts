import { describe, it, expect, beforeEach, vi } from 'vitest';
import { prismaMock, resetPrismaMock } from '../test/prismaMock';

vi.mock('./prisma', () => ({ default: prismaMock }));

const { cleanWord, sentenceUsing, findWordSighting } = await import('./wordSighting');

describe('sentenceUsing', () => {
  it('gives back the sentence the word is in, in three parts', () => {
    const text = 'Drive slowly. Deer are crepuscular, which is why dusk is the riskiest hour. Slow down.';
    expect(sentenceUsing(text, 'crepuscular')).toEqual({
      before: 'Deer are ', match: 'crepuscular', after: ', which is why dusk is the riskiest hour.',
    });
  });

  it('knows the word by its ordinary endings, and no others', () => {
    expect(sentenceUsing('A burgeoning trade.', 'burgeon')?.match).toBe('burgeoning');
    expect(sentenceUsing('It was imbued with hope.', 'imbue')?.match).toBe('imbued');
    expect(sentenceUsing('Imbuing it with hope.', 'imbue')?.match).toBe('Imbuing');
    expect(sentenceUsing('She left the repos alone.', 'eft')).toBeNull();
    expect(sentenceUsing('She left the repos alone.', 'repose')).toBeNull();
  });

  it('does not run a heading into the paragraph under it', () => {
    expect(sentenceUsing('At the zenith\nThe sun was high.', 'zenith')?.before).toBe('At the ');
    expect(sentenceUsing('At the zenith\nThe sun was high.', 'zenith')?.after).toBe('');
  });

  it('trims a very long sentence around the word, between words', () => {
    const hit = sentenceUsing(`${'lorem ipsum '.repeat(40)}limpid ${'dolor sit '.repeat(40)}end.`, 'limpid')!;
    expect((hit.before + hit.match + hit.after).length).toBeLessThan(260);
    expect(hit.before).toMatch(/^…(lorem|ipsum) /);
    expect(hit.after).toMatch(/ (dolor|sit)…$/);
  });
});

describe('findWordSighting', () => {
  beforeEach(resetPrismaMock);

  it('takes one plain word, so nothing reaches LIKE as a wildcard', () => {
    expect(cleanWord(' Limpid ')).toBe('limpid');
    for (const bad of ['a%b', 'two words', '', undefined, ['x'], 'x'.repeat(31)]) expect(cleanWord(bad)).toBeNull();
  });

  it('looks only in feeds this reader follows, and passes over markup', async () => {
    prismaMock.feedSubscription.findMany.mockResolvedValue([{ url: 'https://a.example/rss', name: 'A' }]);
    prismaMock.feed.findMany.mockResolvedValue([{ id: 'f1', fetchUrl: 'https://a.example/rss', title: 'Feed A' }]);
    const row = { feedId: 'f1', pubDate: new Date(), snippet: null };
    prismaMock.$queryRaw.mockResolvedValue([
      { ...row, title: 'One', link: 'https://a.example/1', content: '<p><img src="/zephyr.jpg"> Nothing here.</p>' },
      { ...row, title: 'Two', link: 'https://a.example/2', content: '<p>A warm <em>zephyr</em> blew.</p>' },
    ]);
    expect(await findWordSighting('u1', 'zephyr')).toMatchObject({ title: 'Two', source: 'A', match: 'zephyr' });
    expect(prismaMock.feedSubscription.findMany.mock.calls[0]![0].where).toEqual({ userId: 'u1' });
    expect(prismaMock.$queryRaw.mock.calls[0]).toContainEqual(['f1']);
  });

  it('asks nothing of the database for a reader who follows nothing', async () => {
    expect(await findWordSighting('u1', 'zephyr')).toBeNull();
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });
});
