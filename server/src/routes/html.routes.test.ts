import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';

vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});

// The shell is fetched from the nginx container over the network. Stubbed to a
// minimal template carrying both markers, so these tests exercise what gets
// injected rather than how it is fetched.
vi.mock('../lib/htmlShell', () => ({
  renderShell: vi.fn(async (head: string, body = '') =>
    `<!DOCTYPE html><html><head>${head}</head><body><div id="root"></div>${body}</body></html>`),
  renderFrontShell: vi.fn(async (head: string, body: string) =>
    `<!DOCTYPE html><html><head>${head}</head><body><div id="root"></div>${body}</body></html>`),
  clearShellCache: vi.fn(),
}));
vi.mock('../lib/frontPage', async importOriginal => ({
  ...await importOriginal<typeof import('../lib/frontPage')>(),
  publicFeedPage: vi.fn(),
}));

import app from '../app';
import { renderFrontShell } from '../lib/htmlShell';
import { publicFeedPage } from '../lib/frontPage';
import { prismaMock, resetPrismaMock } from '../test/prismaMock';

const AUTHOR = {
  id: 'u1', username: 'dan', firstName: 'Dan', lastName: 'Tucker',
  avatar: null, coverImage: null, createdAt: new Date('2026-01-01'),
};

const POST = {
  title: 'On rewriting my editor',
  slug: 'on-rewriting-my-editor',
  body: '<p>The editor was fine. I rewrote it anyway.</p>',
  excerpt: 'The editor was fine.',
  heroImage: '',
  tags: ['editors'],
  visibility: 'public',
  commentsEnabled: true,
  articleKey: 'key-1',
  publishedAt: new Date('2026-08-01T10:00:00Z'),
  updatedAt: new Date('2026-08-02T10:00:00Z'),
};

beforeEach(() => {
  resetPrismaMock();
  prismaMock.user.findFirst.mockResolvedValue(AUTHOR);
});

describe('GET /', () => {
  const page = (title: string) => ({
    edition: null, sites: [], hasMore: false,
    articles: [{
      id: '1', feedUrl: 'https://a.example/feed', title, link: 'https://a.example/story?a=1&b=2',
      source: 'A Site', pubDate: new Date('2026-12-21T10:00:00Z'), fetchedAt: new Date(),
      readTime: 3, snippet: 'The publisher’s own words', imageUrl: null, categories: [],
    }],
  });

  it('describes itself and carries today’s headlines, without the publishers’ text', async () => {
    vi.mocked(publicFeedPage).mockResolvedValue(page('A story'));
    const res = await request(app).get('/').expect(200);
    expect(res.text).toMatch(/<link rel="canonical" href="https?:\/\/[^/"]+\/">/);
    expect(res.text).toContain('name="description"');
    expect(res.text).not.toContain('name="robots"');
    expect(res.text).toContain('<a href="https://a.example/story?a=1&amp;b=2">A story</a>');
    expect(res.text).not.toContain('own words');
    expect(res.text).toContain('href="/features/feeds"');
  });

  it('escapes a headline that tries to be markup', async () => {
    vi.mocked(publicFeedPage).mockResolvedValue(page('</noscript><script>alert(1)</script>'));
    const res = await request(app).get('/').expect(200);
    expect(res.text).not.toContain('<script>alert(1)');
  });

  it('still describes itself when the feed fails', async () => {
    vi.mocked(publicFeedPage).mockRejectedValue(new Error('no database'));
    const res = await request(app).get('/').expect(200);
    expect(res.text).toContain('<h1>The Newt Edition</h1>');
  });

  it('answers 503 with no template, so nginx serves the app itself', async () => {
    vi.mocked(publicFeedPage).mockResolvedValue(page('A story'));
    vi.mocked(renderFrontShell).mockResolvedValueOnce(null);
    await request(app).get('/').expect(503);
  });
});

describe('GET /u/:username/:slug', () => {
  it('gives the post its own title, description and canonical', async () => {
    prismaMock.blogPost.findFirst.mockResolvedValue(POST);

    const res = await request(app).get('/u/dan/on-rewriting-my-editor').expect(200);

    expect(res.text).toContain('<title>On rewriting my editor · Newt</title>');
    expect(res.text).toContain('<meta name="description" content="The editor was fine.">');
    expect(res.text).toMatch(/<link rel="canonical" href="[^"]*\/u\/dan\/on-rewriting-my-editor">/);
    expect(res.text).toContain('property="og:type" content="article"');
  });

  it('falls back to the first image in the body when there is no cover', async () => {
    prismaMock.blogPost.findFirst.mockResolvedValue({
      ...POST,
      heroImage: '',
      body: '<p>Words.</p><img src="/api/v1/images/img1"><img src="/api/v1/images/img2">',
    });

    const res = await request(app).get('/u/dan/on-rewriting-my-editor').expect(200);

    expect(res.text).toMatch(/property="og:image" content="[^"]*\/api\/v1\/images\/img1"/);
    // The second one is still in the crawlable body — it is only not the cover.
    expect(res.text).not.toContain('og:image" content="http://localhost:5173/api/v1/images/img2"');
  });

  it('prefers the cover the author chose over the first image in the body', async () => {
    prismaMock.blogPost.findFirst.mockResolvedValue({
      ...POST,
      heroImage: '/api/v1/images/cover',
      body: '<img src="/api/v1/images/inline">',
    });

    const res = await request(app).get('/u/dan/on-rewriting-my-editor').expect(200);

    expect(res.text).toMatch(/property="og:image" content="[^"]*\/api\/v1\/images\/cover"/);
  });

  it('ignores a body image an unfurler could not fetch', async () => {
    prismaMock.blogPost.findFirst.mockResolvedValue({
      ...POST, heroImage: '', body: '<img src="data:image/png;base64,AAAA">',
    });

    const res = await request(app).get('/u/dan/on-rewriting-my-editor').expect(200);

    expect(res.text).not.toContain('og:image');
  });

  it('is indexable — there is no per-user opt-out, so public means public', async () => {
    prismaMock.blogPost.findFirst.mockResolvedValue(POST);

    const res = await request(app).get('/u/dan/on-rewriting-my-editor').expect(200);

    expect(res.text).not.toContain('name="robots"');
  });

  it('escapes a title that tries to break out of the tag it lands in', async () => {
    prismaMock.blogPost.findFirst.mockResolvedValue({
      ...POST, title: '</title><script>alert(1)</script>',
    });

    const res = await request(app).get('/u/dan/x').expect(200);

    expect(res.text).not.toContain('<script>alert(1)</script>');
    expect(res.text).toContain('&lt;script&gt;');
  });

  it('escapes a title that tries to break out of the JSON-LD block', async () => {
    prismaMock.blogPost.findFirst.mockResolvedValue({
      ...POST, title: '</script><script>alert(1)</script>',
    });

    const res = await request(app).get('/u/dan/x').expect(200);

    // The only closing script tags are the ones the renderer wrote itself.
    expect(res.text).not.toMatch(/<script>alert/);
    expect(res.text).toContain('\\u003c');
  });

  it('404s a friends-only post, because it renders the anonymous view', async () => {
    prismaMock.blogPost.findFirst.mockResolvedValue({ ...POST, visibility: 'friends' });

    await request(app).get('/u/dan/on-rewriting-my-editor').expect(404);
  });

  it('404s a draft', async () => {
    prismaMock.blogPost.findFirst.mockResolvedValue({ ...POST, visibility: 'private' });

    await request(app).get('/u/dan/on-rewriting-my-editor').expect(404);
  });

  it('404s rather than soft-404ing, so un-publishing actually leaves the index', async () => {
    prismaMock.blogPost.findFirst.mockResolvedValue(null);

    const res = await request(app).get('/u/dan/gone');

    expect(res.status).toBe(404);
    expect(res.text).toContain('noindex');
  });

  it('404s an unknown author without looking for a post', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);

    await request(app).get('/u/nobody/whatever').expect(404);
    expect(prismaMock.blogPost.findFirst).not.toHaveBeenCalled();
  });
});

describe('comments on a post document', () => {
  const COMMENT = {
    id: 'c1', parentId: null, title: null,
    body: '<p>Good post.</p>', createdAt: new Date('2026-08-03T10:00:00Z'),
    user: { id: 'u2', username: 'sam', firstName: 'Sam', lastName: null, avatar: null },
  };

  it('renders public comments into the post, and counts them in the structured data', async () => {
    prismaMock.blogPost.findFirst.mockResolvedValue(POST);
    prismaMock.comment.findMany.mockResolvedValue([COMMENT]);

    const res = await request(app).get('/u/dan/on-rewriting-my-editor').expect(200);

    expect(res.text).toContain('Good post.');
    expect(res.text).toContain('Sam');
    expect(res.text).toContain('"commentCount":1');
  });

  it('asks only for public, undeleted comments', async () => {
    prismaMock.blogPost.findFirst.mockResolvedValue(POST);

    await request(app).get('/u/dan/on-rewriting-my-editor').expect(200);

    expect(prismaMock.comment.findMany.mock.calls[0][0].where).toMatchObject({
      articleKey: 'key-1', visibility: 'public', deletedAt: null,
    });
  });

  it('does not fetch comments at all when the author turned them off', async () => {
    prismaMock.blogPost.findFirst.mockResolvedValue({ ...POST, commentsEnabled: false });

    await request(app).get('/u/dan/on-rewriting-my-editor').expect(200);

    expect(prismaMock.comment.findMany).not.toHaveBeenCalled();
  });

  it('cannot be escaped by a comment carrying a closing noscript tag', async () => {
    prismaMock.blogPost.findFirst.mockResolvedValue(POST);
    prismaMock.comment.findMany.mockResolvedValue([
      { ...COMMENT, body: '<p>x</p></noscript><img src=x onerror=alert(1)>' },
    ]);

    const res = await request(app).get('/u/dan/on-rewriting-my-editor').expect(200);

    // Exactly one </noscript>: the one that closes the block we opened.
    expect(res.text.match(/<\/noscript>/g)).toHaveLength(1);
  });
});

describe('GET /u/:username — the crawlable archive', () => {
  const SUMMARY = {
    title: 'A post', slug: 'a-post', excerpt: 'Some words.',
    publishedAt: new Date('2026-08-01T10:00:00Z'),
  };

  it('links every post with a real anchor, which infinite scroll never did', async () => {
    prismaMock.blogPost.findMany.mockResolvedValue([SUMMARY]);
    prismaMock.blogPost.count.mockResolvedValue(1);

    const res = await request(app).get('/u/dan').expect(200);

    expect(res.text).toContain('href="/u/dan/a-post"');
    expect(res.text).toContain('property="og:type" content="profile"');
  });

  it('lists only public posts', async () => {
    prismaMock.blogPost.findMany.mockResolvedValue([]);
    prismaMock.blogPost.count.mockResolvedValue(0);

    await request(app).get('/u/dan').expect(200);

    expect(prismaMock.blogPost.findMany.mock.calls[0][0].where)
      .toMatchObject({ userId: 'u1', visibility: 'public' });
  });

  it('offers a next link while there are more pages', async () => {
    prismaMock.blogPost.findMany.mockResolvedValue([SUMMARY]);
    prismaMock.blogPost.count.mockResolvedValue(120);

    const res = await request(app).get('/u/dan').expect(200);

    expect(res.text).toContain('rel="next"');
    expect(res.text).not.toContain('rel="prev"');
  });

  it('404s a page past the end, so a crawler cannot walk ?page= forever', async () => {
    prismaMock.blogPost.findMany.mockResolvedValue([]);
    prismaMock.blogPost.count.mockResolvedValue(3);

    await request(app).get('/u/dan?page=99').expect(404);
  });

  it('declines the index entry for a profile with nothing on it', async () => {
    prismaMock.blogPost.findMany.mockResolvedValue([]);
    prismaMock.blogPost.count.mockResolvedValue(0);

    const res = await request(app).get('/u/dan').expect(200);

    expect(res.text).toContain('content="noindex, follow"');
  });
});

describe('GET /a/:id — a thread on somebody else\'s article', () => {
  const ID = Buffer.from('https://example.com/article').toString('base64url');

  it('is noindex, and carries no canonical pointing off-site', async () => {
    prismaMock.comment.findFirst.mockResolvedValue({ articleTitle: 'Someone else\'s article' });
    prismaMock.comment.count.mockResolvedValue(2);

    const res = await request(app).get(`/a/${ID}`).expect(200);

    expect(res.text).toContain('content="noindex, follow"');
    // Pairing noindex with a canonical aimed at a publisher we do not control
    // is a way to ask Google to drop *their* article. The canonical must stay
    // pointed at us.
    expect(res.text).not.toContain('canonical" href="https://example.com/article"');
    // On us, and specifically at the readable spelling of this page: the two
    // routes are one document, and the canonical is where that gets settled.
    expect(res.text).toContain('<link rel="canonical" href="http://localhost:5173/s/example.com/article">');
  });

  it('still renders unfurl meta, since a link preview ignores robots', async () => {
    prismaMock.comment.findFirst.mockResolvedValue({ articleTitle: 'A headline' });
    prismaMock.comment.count.mockResolvedValue(1);

    const res = await request(app).get(`/a/${ID}`).expect(200);

    expect(res.text).toContain('<title>A headline · Newt</title>');
    expect(res.text).toContain('og:description');
  });

  it('describes the article, not Newt: its own standfirst and image', async () => {
    prismaMock.comment.findFirst.mockResolvedValue({ articleTitle: 'A headline' });
    prismaMock.comment.count.mockResolvedValue(1);
    prismaMock.feedItem.findFirst.mockResolvedValue({
      title: 'A headline',
      snippet: 'What the piece is actually about.',
      imageUrl: 'https://cdn.example.com/lede.jpg',
    });

    const res = await request(app).get(`/a/${ID}`).expect(200);

    expect(res.text).toContain('content="What the piece is actually about."');
    expect(res.text).toContain('property="og:image" content="https://cdn.example.com/lede.jpg"');
    expect(res.text).toContain('content="summary_large_image"');
    // The comment count is what Newt adds; it must not displace the article.
    expect(res.text).not.toContain('public comment');
  });

  it('names the article even when nobody has commented on it', async () => {
    prismaMock.comment.findFirst.mockResolvedValue(null);
    prismaMock.comment.count.mockResolvedValue(0);
    prismaMock.feedItem.findFirst.mockResolvedValue({
      title: 'A headline', snippet: null, imageUrl: null,
    });

    const res = await request(app).get(`/a/${ID}`).expect(200);

    // Without this the card said "example.com" where the headline belongs.
    expect(res.text).toContain('<title>A headline · Newt</title>');
  });

  it('refuses an image the unfurler could not fetch', async () => {
    prismaMock.comment.findFirst.mockResolvedValue(null);
    prismaMock.comment.count.mockResolvedValue(0);
    prismaMock.feedItem.findFirst.mockResolvedValue({
      title: 'A headline', snippet: null, imageUrl: 'data:image/png;base64,AAAA',
    });

    const res = await request(app).get(`/a/${ID}`).expect(200);

    expect(res.text).not.toContain('og:image');
    expect(res.text).toContain('content="summary"');
  });

  it('404s an id that is not an http URL', async () => {
    const bad = Buffer.from('javascript:alert(1)').toString('base64url');
    await request(app).get(`/a/${bad}`).expect(404);
  });
});

describe('GET /e/:id — a shared explore', () => {
  const THREAD = {
    id: 'thr1',
    title: 'Why looms mattered',
    sourceTitle: '',
    visibility: 'public',
    sharedAt: new Date('2026-08-03T10:00:00Z'),
    createdAt: new Date('2026-08-01T10:00:00Z'),
    updatedAt: new Date('2026-08-04T10:00:00Z'),
    user: { ...AUTHOR, bannedAt: null },
  };

  it('describes the thread with the question its author asked', async () => {
    prismaMock.researchThread.findUnique.mockResolvedValue(THREAD);
    prismaMock.researchMessage.findFirst.mockResolvedValue({
      body: 'What did mechanised weaving actually change about a working day?',
    });

    const res = await request(app).get('/e/thr1').expect(200);

    expect(res.text).toContain('<title>Why looms mattered · Newt</title>');
    expect(res.text).toContain('content="What did mechanised weaving actually change about a working day?"');
    expect(res.text).toMatch(/<link rel="canonical" href="[^"]*\/e\/thr1">/);
    expect(res.text).toContain('property="article:author" content="Dan Tucker"');
  });

  // Model output at scale is the thin-page problem the profile rule already
  // declines; the card still has to render, which is why this is not a 404.
  it('renders the card but declines the index entry', async () => {
    prismaMock.researchThread.findUnique.mockResolvedValue(THREAD);
    prismaMock.researchMessage.findFirst.mockResolvedValue({ body: 'A question.' });

    const res = await request(app).get('/e/thr1').expect(200);

    expect(res.text).toContain('name="robots" content="noindex, follow"');
    expect(res.text).toContain('property="og:title"');
  });

  it('falls back to the source when the thread has no messages', async () => {
    prismaMock.researchThread.findUnique.mockResolvedValue({ ...THREAD, sourceTitle: 'A piece on looms' });
    prismaMock.researchMessage.findFirst.mockResolvedValue(null);

    const res = await request(app).get('/e/thr1').expect(200);

    expect(res.text).toContain('content="A conversation about A piece on looms, on Newt."');
  });

  // The sharpest edge in the file: an explore can quote its author's private
  // notes, and this response is cached and served to everyone.
  it.each(['private', 'friends'])('404s a %s thread', async (visibility) => {
    prismaMock.researchThread.findUnique.mockResolvedValue({ ...THREAD, visibility });

    const res = await request(app).get('/e/thr1').expect(404);

    expect(res.text).not.toContain('Why looms mattered');
  });

  it('404s a thread whose author is banned', async () => {
    prismaMock.researchThread.findUnique.mockResolvedValue({
      ...THREAD, user: { ...AUTHOR, bannedAt: new Date() },
    });

    await request(app).get('/e/thr1').expect(404);
  });

  it('404s an id that is not a thread id, without asking the database', async () => {
    await request(app).get('/e/not%2Fan%2Fid').expect(404);
    expect(prismaMock.researchThread.findUnique).not.toHaveBeenCalled();
  });
});

describe('GET /s/:domain/* — the readable form of the same thread', () => {
  const PATH = '/s/example.com/2026/09/05/a-slug';

  it('renders the same document as the /a/ link it replaces', async () => {
    prismaMock.comment.findFirst.mockResolvedValue({ articleTitle: 'A headline' });
    prismaMock.comment.count.mockResolvedValue(1);

    const res = await request(app).get(PATH).expect(200);

    expect(res.text).toContain('<title>A headline · Newt</title>');
    expect(res.text).toContain('content="noindex, follow"');
    expect(res.text).toContain(`<link rel="canonical" href="http://localhost:5173${PATH}">`);
  });

  it('keys the thread on the article the path names, not on the path', async () => {
    prismaMock.comment.findFirst.mockResolvedValue(null);
    prismaMock.comment.count.mockResolvedValue(0);
    prismaMock.feedItem.findFirst.mockResolvedValue(null);

    await request(app).get(PATH).expect(200);

    // https:// plus the two halves, which is the whole contract of the format.
    expect(prismaMock.comment.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ articleKey: 'example.com/2026/09/05/a-slug' }),
      }),
    );
  });

  it('keeps ?c= out of the canonical - it aims at a comment, not a page', async () => {
    prismaMock.comment.findFirst.mockResolvedValue({ articleTitle: 'A headline' });
    prismaMock.comment.count.mockResolvedValue(1);

    const res = await request(app).get(`${PATH}?c=abc123`).expect(200);

    expect(res.text).toContain(`<link rel="canonical" href="http://localhost:5173${PATH}">`);
    expect(res.text).not.toContain('c=abc123');
  });

  it('404s on a first segment that is not a hostname', async () => {
    await request(app).get('/s/localhost/x').expect(404);
    await request(app).get('/s/not%20a%20host/x').expect(404);
  });

  it('does not shadow the publisher page one segment up', async () => {
    const res = await request(app).get('/s/arstechnica.com').expect(200);
    expect(res.text).toContain('<title>arstechnica.com · Newt</title>');
  });
});

describe('GET /s/:domain — a publisher', () => {
  it('names the publisher instead of the app', async () => {
    const res = await request(app).get('/s/arstechnica.com').expect(200);

    expect(res.text).toContain('<title>arstechnica.com · Newt</title>');
    expect(res.text).toContain('content="Articles from arstechnica.com, gathered on Newt."');
    expect(res.text).toMatch(/<link rel="canonical" href="[^"]*\/s\/arstechnica\.com">/);
  });

  it('is the same page whether or not the link carried www.', async () => {
    const res = await request(app).get('/s/www.arstechnica.com').expect(200);

    expect(res.text).toContain('<title>arstechnica.com · Newt</title>');
  });

  // Nothing here is readable without an account, so there is nothing to index.
  it('declines the index entry', async () => {
    const res = await request(app).get('/s/arstechnica.com').expect(200);

    expect(res.text).toContain('name="robots" content="noindex, follow"');
  });

  it('404s something that is not a hostname', async () => {
    await request(app).get('/s/localhost').expect(404);
    await request(app).get('/s/not%20a%20host').expect(404);
  });
});
