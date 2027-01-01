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
import { canonicalArticleKey } from '../lib/comments';

const ME = 'me-id';
const auth = { Authorization: `Bearer ${signAccess(ME)}` };
const URL_A = 'https://example.com/a-piece';

beforeEach(() => {
  resetPrismaMock();
  clearTrustCache();
  prismaMock.user.findUnique.mockResolvedValue({
    id: ME, bannedAt: null, isAdmin: false,
    createdAt: new Date('2020-01-01'), totpEnabled: false,
  });
});

function saved(over: Record<string, unknown> = {}) {
  return {
    id: 'existing', userId: ME, url: URL_A, title: 'A piece', source: 'example.com',
    readTime: '', tag: '', notes: '', imageUrl: '', inLibrary: false, folderId: null,
    savedAt: new Date('2026-01-01'),
    ...over,
  };
}

// An article belongs in a place once. Saving it again is not an error - it is
// how the feed behaves when a publisher touches an article you already kept -
// so the copy that exists comes back rather than a second one being made.
describe('one copy per destination', () => {
  it('hands back the copy already in the reading list', async () => {
    prismaMock.readingListItem.findMany.mockResolvedValue([{ id: 'existing', url: URL_A }]);
    prismaMock.readingListItem.findFirst.mockResolvedValue(saved());

    const res = await request(app).post('/api/v1/reading-list')
      .set(auth).send({ url: URL_A, title: 'A piece' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: 'existing', duplicate: true });
    expect(prismaMock.readingListItem.create).not.toHaveBeenCalled();
  });

  // Same article, tracking junk on the end. The canonical key is what decides
  // which comment thread these two share, so it decides this too.
  it('recognises the same article under a tracking parameter', async () => {
    prismaMock.readingListItem.findMany.mockResolvedValue([{ id: 'existing', url: URL_A }]);
    prismaMock.readingListItem.findFirst.mockResolvedValue(saved());

    const res = await request(app).post('/api/v1/reading-list')
      .set(auth).send({ url: `${URL_A}?utm_source=newsletter`, title: 'A piece' });

    expect(res.status).toBe(200);
    expect(res.body.duplicate).toBe(true);
  });

  // A shelf is a different place, so filing an article you have queued is a
  // real save rather than a duplicate.
  it('still saves when the copy is somewhere else', async () => {
    prismaMock.readingFolder.findFirst.mockResolvedValue({ id: 'shelf-1' });
    prismaMock.readingListItem.findMany.mockResolvedValue([]);   // nothing on that shelf
    prismaMock.readingListItem.create.mockResolvedValue(saved({ id: 'new', folderId: 'shelf-1' }));

    const res = await request(app).post('/api/v1/reading-list')
      .set(auth).send({ url: URL_A, title: 'A piece', folderId: 'shelf-1' });

    expect(res.status).toBe(201);
    // The destination is checked against the shelf, and applied in the create -
    // it used to take a second request to move it there.
    expect(prismaMock.readingListItem.findMany.mock.calls[0][0].where)
      .toMatchObject({ userId: ME, folderId: 'shelf-1' });
    expect(prismaMock.readingListItem.create.mock.calls[0][0].data)
      .toMatchObject({ folderId: 'shelf-1', inLibrary: true });
  });

  it('refuses to file onto a shelf that is not yours', async () => {
    prismaMock.readingFolder.findFirst.mockResolvedValue(null);

    const res = await request(app).post('/api/v1/reading-list')
      .set(auth).send({ url: URL_A, title: 'A piece', folderId: 'someone-elses' });

    expect(res.status).toBe(404);
    expect(prismaMock.readingListItem.create).not.toHaveBeenCalled();
  });

  // The other way an article reaches a shelf. Only reachable for pairs saved
  // twice before the rule existed, but those pairs exist.
  it('refuses a move into a shelf that already holds the article', async () => {
    prismaMock.readingFolder.findFirst.mockResolvedValue({ id: 'shelf-1' });
    prismaMock.readingListItem.findFirst
      .mockResolvedValueOnce(saved({ id: 'moving' }))          // the row being moved
      .mockResolvedValueOnce(saved({ id: 'already-there' }));  // what is on the shelf
    prismaMock.readingListItem.findMany.mockResolvedValue([{ id: 'already-there', url: URL_A }]);

    const res = await request(app).patch('/api/v1/reading-list/moving')
      .set(auth).send({ folderId: 'shelf-1' });

    expect(res.status).toBe(409);
    expect(prismaMock.readingListItem.update).not.toHaveBeenCalled();
  });
});

// The number on an article's Save pill. It is an aggregate over other people's
// Libraries, which are otherwise self-only, so what it must never do is grow
// into a list.
describe('save counts', () => {
  const URL_B = 'https://example.com/another';

  it('counts people rather than rows, by canonical key', async () => {
    prismaMock.$queryRaw.mockResolvedValue([
      { articleKey: canonicalArticleKey(URL_A), n: 3 },
    ]);

    const res = await request(app).post('/api/v1/reading-list/counts')
      .set(auth).send({ urls: [URL_A, `${URL_A}?utm_source=newsletter`, URL_B] });

    expect(res.status).toBe(200);
    // Both spellings of the same article report the one count; the article
    // nobody has saved reports 0 rather than going missing from the response.
    expect(res.body.counts).toEqual({
      [URL_A]: 3,
      [`${URL_A}?utm_source=newsletter`]: 3,
      [URL_B]: 0,
    });

    const sql = prismaMock.$queryRaw.mock.calls[0][0].join('?');
    expect(sql).toContain('COUNT(DISTINCT "userId")');
  });

  it('answers with numbers and nothing else', async () => {
    prismaMock.$queryRaw.mockResolvedValue([
      { articleKey: canonicalArticleKey(URL_A), n: 2 },
    ]);

    const res = await request(app).post('/api/v1/reading-list/counts')
      .set(auth).send({ urls: [URL_A] });

    expect(Object.keys(res.body)).toEqual(['counts']);
    // No userId, no folder, no date - a count is the whole answer.
    expect(JSON.stringify(res.body)).not.toContain(ME);
  });

  it('rejects anything that is not a list of URLs', async () => {
    const res = await request(app).post('/api/v1/reading-list/counts')
      .set(auth).send({ urls: 'https://example.com/a-piece' });

    expect(res.status).toBe(400);
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });

  // Junk in the list is dropped rather than failing the request: a screenful of
  // cards is counted in one call, and one odd link must not cost the rest their
  // numbers.
  it('drops non-http entries and counts the rest', async () => {
    prismaMock.$queryRaw.mockResolvedValue([]);

    const res = await request(app).post('/api/v1/reading-list/counts')
      .set(auth).send({ urls: ['javascript:alert(1)', 42, null, URL_A] });

    expect(res.status).toBe(200);
    expect(res.body.counts).toEqual({ [URL_A]: 0 });
  });

  it('needs no query when every URL was junk', async () => {
    const res = await request(app).post('/api/v1/reading-list/counts')
      .set(auth).send({ urls: ['not-a-url'] });

    expect(res.status).toBe(200);
    expect(res.body.counts).toEqual({});
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });

  it('is not public', async () => {
    const res = await request(app).post('/api/v1/reading-list/counts')
      .send({ urls: [URL_A] });

    expect(res.status).toBe(401);
  });
});

// Clearing an article off the reading list. It files onto the Archived shelf
// rather than deleting the row, because the row is what holds the article's
// save count up - see the endpoint. What these pin down is that the count
// cannot move as a side effect of tidying up.
describe('archiving instead of deleting', () => {
  const SHELF = {
    id: 'archived-id', userId: ME, name: 'Archived', color: '#8B8D98',
    position: 3, system: 'archived', createdAt: new Date('2026-01-01'),
  };

  it('moves the row onto the Archived shelf and never deletes it', async () => {
    prismaMock.readingListItem.findFirst.mockResolvedValue(saved());
    prismaMock.readingFolder.findFirst.mockResolvedValue(SHELF);
    prismaMock.readingListItem.findMany.mockResolvedValue([]);
    prismaMock.readingListItem.update.mockResolvedValue(
      saved({ folderId: SHELF.id, inLibrary: true }));

    const res = await request(app).post('/api/v1/reading-list/existing/archive').set(auth);

    expect(res.status).toBe(200);
    expect(res.body.item.folderId).toBe(SHELF.id);
    expect(res.body.folder.id).toBe(SHELF.id);
    // The whole point: the save count is a count of rows' owners, so a delete
    // here would take the article's number down for everyone.
    expect(prismaMock.readingListItem.delete).not.toHaveBeenCalled();
    expect(prismaMock.readingListItem.deleteMany).not.toHaveBeenCalled();
    expect(prismaMock.readingListItem.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { folderId: SHELF.id, inLibrary: true } }));
  });

  it('makes the shelf on first use', async () => {
    prismaMock.readingListItem.findFirst.mockResolvedValue(saved());
    prismaMock.readingFolder.findFirst.mockResolvedValue(null);
    prismaMock.readingFolder.count.mockResolvedValue(2);
    prismaMock.readingFolder.create.mockResolvedValue(SHELF);
    prismaMock.readingListItem.findMany.mockResolvedValue([]);
    prismaMock.readingListItem.update.mockResolvedValue(
      saved({ folderId: SHELF.id, inLibrary: true }));

    const res = await request(app).post('/api/v1/reading-list/existing/archive').set(auth);

    expect(res.status).toBe(200);
    expect(prismaMock.readingFolder.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: ME, system: 'archived', name: 'Archived' }),
      }));
    // Comes back with the item, because this is the only moment the client can
    // learn the shelf exists without a reload.
    expect(res.body.folder.id).toBe(SHELF.id);
  });

  // Two copies of one article, saved to two places, both archived. One copy per
  // destination is the rule everywhere else, and dropping the duplicate is safe
  // here in a way a plain delete is not: this user still has a row for the
  // article, and the count is per person.
  it('merges into a copy already on the shelf', async () => {
    prismaMock.readingListItem.findFirst.mockResolvedValue(saved({ id: 'dupe' }));
    prismaMock.readingFolder.findFirst.mockResolvedValue(SHELF);
    prismaMock.readingListItem.findMany.mockResolvedValue([{ id: 'first', url: URL_A }]);
    prismaMock.readingListItem.findFirst
      .mockResolvedValueOnce(saved({ id: 'dupe' }))
      .mockResolvedValueOnce(saved({ id: 'first', folderId: SHELF.id, inLibrary: true }));
    prismaMock.readingListItem.delete.mockResolvedValue(saved({ id: 'dupe' }));

    const res = await request(app).post('/api/v1/reading-list/dupe/archive').set(auth);

    expect(res.status).toBe(200);
    expect(res.body.merged).toBe(true);
    expect(res.body.item.id).toBe('first');
    expect(prismaMock.readingListItem.delete).toHaveBeenCalledWith({ where: { id: 'dupe' } });
  });

  it('is a no-op on something already archived', async () => {
    prismaMock.readingListItem.findFirst.mockResolvedValue(
      saved({ folderId: SHELF.id, inLibrary: true }));
    prismaMock.readingFolder.findFirst.mockResolvedValue(SHELF);

    const res = await request(app).post('/api/v1/reading-list/existing/archive').set(auth);

    expect(res.status).toBe(200);
    expect(prismaMock.readingListItem.update).not.toHaveBeenCalled();
    expect(prismaMock.readingListItem.delete).not.toHaveBeenCalled();
  });

  it('will not archive somebody else’s row', async () => {
    prismaMock.readingListItem.findFirst.mockResolvedValue(null);

    const res = await request(app).post('/api/v1/reading-list/theirs/archive').set(auth);

    expect(res.status).toBe(404);
    expect(prismaMock.readingFolder.create).not.toHaveBeenCalled();
  });

  it('is not public', async () => {
    const res = await request(app).post('/api/v1/reading-list/existing/archive');
    expect(res.status).toBe(401);
  });
});

// The article's lead, captured at save time. The magazine view shows it like
// the feed's, so the row has to carry it - the feed sends the longest form the
// card had, and a saver with no feed text (a URL typed in, the newt button)
// sends nothing and keeps the column's empty default.
describe('the saved article’s lead', () => {
  it('stores the snippet the saving card sent', async () => {
    prismaMock.readingListItem.findMany.mockResolvedValue([]);
    prismaMock.readingListItem.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      expect(data.snippet).toBe('The first two hundred characters of a long piece…');
      return saved({ id: 'new' });
    });

    const res = await request(app).post('/api/v1/reading-list')
      .set(auth).send({ url: URL_A, title: 'A piece', snippet: 'The first two hundred characters of a long piece…' });

    expect(res.status).toBe(201);
  });

  it('leaves the column at its default when the saver had no text to capture', async () => {
    prismaMock.readingListItem.findMany.mockResolvedValue([]);
    prismaMock.readingListItem.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      // Not written at all: the column's default is the empty string, and a
      // row that never had a lead should not carry one it invented.
      expect(data.snippet).toBeUndefined();
      return saved({ id: 'new' });
    });

    const res = await request(app).post('/api/v1/reading-list')
      .set(auth).send({ url: URL_A, title: 'A piece' });

    expect(res.status).toBe(201);
  });

  // A display snippet, never a place to smuggle a copy of the article: the
  // feed can send at most ~600 characters, so anything past 1,000 is not one.
  it('refuses a snippet that is a body, not a lead', async () => {
    const res = await request(app).post('/api/v1/reading-list')
      .set(auth).send({ url: URL_A, title: 'A piece', snippet: 'x'.repeat(1001) });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/snippet/);
    expect(prismaMock.readingListItem.create).not.toHaveBeenCalled();
  });
});

// "I opened this one" — the fact the Pond cleanup rule is built on. Idempotent
// by design: the first open stamps, later opens are acknowledged no-ops that
// keep the first stamp, because the question is "ever", not "when last".
describe('POST /:id/opened', () => {
  it('stamps a never-opened item with now', async () => {
    prismaMock.readingListItem.findFirst.mockResolvedValue({ id: 'existing', openedAt: null, url: URL_A, readTime: '6 min read' });
    prismaMock.readingListItem.update.mockResolvedValue(saved({ openedAt: new Date() }));

    const res = await request(app).post('/api/v1/reading-list/existing/opened')
      .set(auth);

    expect(res.status).toBe(200);
    expect(prismaMock.readingListItem.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'existing' } }),
    );
    const data = prismaMock.readingListItem.update.mock.calls[0][0].data;
    expect(data.openedAt).toBeInstanceOf(Date);
    // And it is on the profile's activity, at the row's own length when no feed
    // carries the article.
    expect(prismaMock.articleOpen.createMany.mock.calls[0][0]).toEqual({
      data: [{ userId: ME, articleKey: canonicalArticleKey(URL_A), readTime: 6 }], skipDuplicates: true,
    });
  });

  it('keeps the first stamp when an already-opened item is opened again', async () => {
    const first = new Date('2026-02-01T09:00:00Z');
    prismaMock.readingListItem.findFirst.mockResolvedValue({ id: 'existing', openedAt: first, url: URL_A, readTime: '' });

    const res = await request(app).post('/api/v1/reading-list/existing/opened')
      .set(auth);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, alreadyOpened: true });
    expect(prismaMock.readingListItem.update).not.toHaveBeenCalled();
  });

  it('does not leak another account’s rows', async () => {
    // findFirst is scoped by userId, so another account's id finds nothing.
    prismaMock.readingListItem.findFirst.mockResolvedValue(null);

    const res = await request(app).post('/api/v1/reading-list/someones-else/opened')
      .set(auth);

    expect(res.status).toBe(404);
    expect(prismaMock.readingListItem.update).not.toHaveBeenCalled();
  });
});

// The reading page's Done press. One request has to make three facts true -
// the row leaves the pile, it counts as opened, and the profile's reading
// activity learns about it - because a client that could only flip inLibrary
// would leave the page's "counts toward your reading activity" line a hope.
describe('marking done', () => {
  it('moves the row to the Library, stamps it opened, and marks the feed copies read', async () => {
    prismaMock.readingListItem.findFirst.mockResolvedValue(saved({ openedAt: null }));
    prismaMock.readingListItem.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => saved({ ...data }));
    prismaMock.feedItem.findMany.mockResolvedValue([{ id: 'fi-1' }, { id: 'fi-2' }]);
    prismaMock.readFeedItem.createMany.mockResolvedValue({ count: 2 });

    const res = await request(app).post('/api/v1/reading-list/existing/done').set(auth);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: 'existing', inLibrary: true });
    const data = prismaMock.readingListItem.update.mock.calls[0][0].data;
    expect(data.inLibrary).toBe(true);
    expect(data.openedAt).toBeInstanceOf(Date);
    // Looked up by the canonical key, so a tracking-tagged save still finds
    // the feed's copy.
    expect(prismaMock.feedItem.findMany.mock.calls[0][0].where.OR)
      .toEqual(expect.arrayContaining([{ linkKey: canonicalArticleKey(URL_A) }]));
    expect(prismaMock.readFeedItem.createMany.mock.calls[0][0]).toMatchObject({
      data: [{ userId: ME, itemId: 'fi-1' }, { userId: ME, itemId: 'fi-2' }],
      skipDuplicates: true,
    });
    // One article in the activity, however many copies of it there were.
    expect(prismaMock.articleOpen.createMany.mock.calls[0][0].data).toHaveLength(1);
  });

  it('keeps the first opened stamp and copes with an article no feed holds', async () => {
    const opened = new Date('2026-02-02');
    prismaMock.readingListItem.findFirst.mockResolvedValue(saved({ openedAt: opened }));
    prismaMock.readingListItem.update.mockResolvedValue(saved({ inLibrary: true, openedAt: opened }));
    prismaMock.feedItem.findMany.mockResolvedValue([]);

    const res = await request(app).post('/api/v1/reading-list/existing/done').set(auth);

    expect(res.status).toBe(200);
    expect(prismaMock.readingListItem.update.mock.calls[0][0].data).not.toHaveProperty('openedAt');
    expect(prismaMock.readFeedItem.createMany).not.toHaveBeenCalled();
    expect(prismaMock.articleOpen.createMany).toHaveBeenCalled();
  });

  it('is scoped to the caller', async () => {
    prismaMock.readingListItem.findFirst.mockResolvedValue(null);
    const res = await request(app).post('/api/v1/reading-list/not-mine/done').set(auth);
    expect(res.status).toBe(404);
    expect(prismaMock.readingListItem.findFirst.mock.calls[0][0].where).toMatchObject({ userId: ME });
    expect(prismaMock.readingListItem.update).not.toHaveBeenCalled();
  });
});
