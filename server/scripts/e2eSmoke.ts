// A smoke test against a real PostgreSQL, through the real app.
//
// ── Why this exists ──
// The route suite mocks Prisma (test/prismaMock.ts), which is right for unit
// speed but means no test ever runs the hand-written raw SQL - the tsvector
// searches, the aggregate counts, the front-page story query - against a real
// schema. The CI migrations job applies the migration SQL to an empty database,
// which proves the migrations run but not that the queries the app issues still
// match the schema they produced. A column renamed in a migration, a tsvector
// expression that drifted, a JOIN that stopped matching: all of it is invisible
// to mocked tests and visible here.
//
// It creates its own minimal fixtures (one user, one feed, one subscription, a
// few items - deliberately not the showcase cast, which needs fetched articles
// this database would not have), boots the wired app on an ephemeral port, logs
// in, and calls the endpoints whose handlers execute raw SQL, asserting status
// and response shape. Everything it creates is deleted at the end, so the
// script is re-runnable against any disposable database.
//
//   npm run db:deploy --workspace=server     # migrations first
//   npm run e2e-smoke --workspace=server     # this
//
// In CI this is the `e2e` job, which runs both against a fresh Postgres 17
// service. Locally it needs a DATABASE_URL pointing somewhere disposable.

import 'dotenv/config';
import type { AddressInfo } from 'net';
import bcrypt from 'bcryptjs';
import app from '../src/app';
import prisma from '../src/lib/prisma';
import { canonicalArticleKey } from '../src/lib/comments';

const USERNAME = 'e2e_smoke';
const PASSWORD = 'E2ESmoke!2026'; // disposable account on a disposable database
const FEED_URL = 'https://e2e-smoke.example.com/rss';

interface Check { name: string; ok: boolean; detail: string }
const checks: Check[] = [];

async function check(name: string, fn: () => Promise<string>): Promise<void> {
  try {
    checks.push({ name, ok: true, detail: await fn() });
  } catch (e) {
    checks.push({ name, ok: false, detail: e instanceof Error ? e.message : String(e) });
  }
}

function fail(msg: string): never { throw new Error(msg); }

const authHeader = (token: string) => ({ Authorization: `Bearer ${token}` });

// ── Fixtures ────────────────────────────────────────────────────────────────
//
// Deleted before and after, keyed on the fixed username/feed key, so a failed
// run doesn't poison the next one and the database is left as it was found.

async function clearFixtures(): Promise<void> {
  await prisma.user.deleteMany({ where: { username: USERNAME } });
  await prisma.feed.deleteMany({ where: { canonicalKey: FEED_URL } });
}

async function seedFixtures(): Promise<string> {
  const user = await prisma.user.create({
    data: { username: USERNAME, passwordHash: await bcrypt.hash(PASSWORD, 10) },
  });
  const feed = await prisma.feed.create({
    data: { canonicalKey: FEED_URL, fetchUrl: FEED_URL, title: 'E2E smoke feed' },
  });
  await prisma.feedSubscription.create({
    data: { userId: user.id, url: FEED_URL, name: 'E2E smoke feed' },
  });
  for (let i = 1; i <= 3; i++) {
    const link = `https://e2e-smoke.example.com/posts/${i}`;
    await prisma.feedItem.create({
      data: {
        feedId: feed.id,
        link,
        linkKey: canonicalArticleKey(link),
        title: `Smoke article number ${i} about testing something`,
      },
    });
  }
  return user.id;
}

async function main(): Promise<void> {
  await clearFixtures();
  await seedFixtures();

  const server = app.listen(0);
  await new Promise<void>(r => server.once('listening', () => r()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    // ── Public, unauthenticated ──────────────────────────────────────────────
    await check('GET /api/health', async () => {
      const res = await fetch(base + '/api/health');
      const body = await res.json() as { ok?: boolean };
      if (res.status !== 200 || body.ok !== true) fail(`status ${res.status}, body ${JSON.stringify(body)}`);
      return 'ok:true';
    });

    await check('GET /robots.txt', async () => {
      const res = await fetch(base + '/robots.txt');
      const text = await res.text();
      if (res.status !== 200 || !text.includes('User-agent')) fail(`status ${res.status}`);
      return 'robots served';
    });

    await check('GET /sitemap.xml (raw SQL: site queries)', async () => {
      const res = await fetch(base + '/sitemap.xml');
      const text = await res.text();
      if (res.status !== 200 || !text.startsWith('<?xml')) fail(`status ${res.status}`);
      return 'sitemap served';
    });

    await check('GET /api/v1/public/feed (raw SQL: front-page stories)', async () => {
      const res = await fetch(base + '/api/v1/public/feed?topics=Tech,AI');
      if (res.status !== 200) fail(`status ${res.status}`);
      const body = await res.json() as { edition: { today: number } | null };
      if (typeof body.edition?.today !== 'number') fail('no edition on the first page');
      return 'front page served';
    });

    // ── Authenticated ────────────────────────────────────────────────────────
    let token = '';
    await check('POST /api/v1/auth/login', async () => {
      const res = await fetch(base + '/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: USERNAME, password: PASSWORD }),
      });
      if (res.status !== 200) fail(`status ${res.status} - fixtures did not seed`);
      const body = await res.json() as { accessToken?: string };
      if (!body.accessToken) fail('no accessToken in response');
      token = body.accessToken!;
      return 'logged in';
    });

    await check('GET /api/v1/settings', async () => {
      const res = await fetch(base + '/api/v1/settings', { headers: authHeader(token) });
      if (res.status !== 200) fail(`status ${res.status}`);
      await res.json();
      return 'settings served';
    });

    await check('GET /api/v1/feeds', async () => {
      const res = await fetch(base + '/api/v1/feeds', { headers: authHeader(token) });
      if (res.status !== 200) fail(`status ${res.status}`);
      const body = await res.json() as { subscriptions?: unknown[] };
      if (!Array.isArray(body.subscriptions)) fail('no subscriptions array');
      return `${body.subscriptions.length} subscriptions`;
    });

    await check('GET /api/v1/feeds/articles (raw SQL: unread counts)', async () => {
      const res = await fetch(base + '/api/v1/feeds/articles?limit=5', { headers: authHeader(token) });
      if (res.status !== 200) fail(`status ${res.status}`);
      const body = await res.json() as { articles?: unknown[]; total?: number };
      if (!Array.isArray(body.articles)) fail('no articles array');
      return `${body.articles.length} articles, total ${body.total}`;
    });

    await check('GET /api/v1/search (raw SQL: tsvector ranking)', async () => {
      const res = await fetch(base + '/api/v1/search?q=smoke&limit=5', { headers: authHeader(token) });
      if (res.status !== 200) fail(`status ${res.status}`);
      await res.json();
      return 'search served';
    });

    await check('GET /api/v1/feeds/word (raw SQL: article bodies)', async () => {
      const res = await fetch(base + '/api/v1/feeds/word?w=smoke', { headers: authHeader(token) });
      if (res.status !== 200) fail(`status ${res.status}`);
      await res.json();
      return 'word looked up';
    });

    await check('reading activity counts an opened article once', async () => {
      const url = base + '/api/v1/account/reading-activity';
      for (let i = 0; i < 2; i++) {
        const res = await fetch(url, {
          method: 'POST', headers: { ...authHeader(token), 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: 'https://e2e-smoke.example.com/opened' }),
        });
        if (res.status !== 200) fail(`status ${res.status}`);
      }
      const { total } = await (await fetch(url, { headers: authHeader(token) })).json() as { total: number };
      if (total !== 1) fail(`expected 1, got ${total}`);
      return 'counted once';
    });

    await check('GET /api/v1/reading-list (raw SQL: article-key aggregation)', async () => {
      const res = await fetch(base + '/api/v1/reading-list', { headers: authHeader(token) });
      if (res.status !== 200) fail(`status ${res.status}`);
      await res.json();
      return 'reading list served';
    });

    await check('GET /u/' + USERNAME + ' (server-rendered document)', async () => {
      const res = await fetch(base + `/u/${USERNAME}`);
      const text = await res.text();
      if (res.status !== 200 || !text.includes(USERNAME)) fail(`status ${res.status}`);
      return 'profile document served';
    });
  } finally {
    server.close();
    await clearFixtures();
    await prisma.$disconnect();
  }

  // ── Report ────────────────────────────────────────────────────────────────
  let failed = 0;
  for (const c of checks) {
    console.log(`${c.ok ? '✓' : '✗'} ${c.name} - ${c.detail}`);
    if (!c.ok) failed++;
  }
  console.log('');
  if (failed) {
    console.log(`e2eSmoke: ${failed} of ${checks.length} checks FAILED`);
    process.exitCode = 1;
  } else {
    console.log(`e2eSmoke: all ${checks.length} checks passed against real Postgres`);
  }
}

main().catch(e => { console.error(e); process.exitCode = 1; });
