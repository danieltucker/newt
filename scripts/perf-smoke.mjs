#!/usr/bin/env node
// A performance budget for the surfaces people type on.
//
// ── Why this exists ──
// In December 2026 typing on iOS could dead-stop for a moment and then deliver
// every queued keystroke at once. Two mechanisms saturated the main thread:
// keyboard-inset publishes on every caret-reveal viewport nudge, and notes
// autosave replies re-rendering the whole river because nothing was memoized.
// Both were found with a throwaway Playwright harness and fixed - and nothing
// in the test suite could have caught either, because unit tests do not see
// main-thread stalls. The fixes are comments and memo() calls; a future
// refactor can undo them silently, and the symptom (a phone feeling wrong) is
// exactly the kind of thing that ships because no test says no.
//
// This script is that test. It serves the built client, mocks the API with a
// feed-sized dataset, throttles the CPU to phone-class speeds, and types on the
// two surfaces that stalled - the blog composer and the notes console over the
// live feed - while an autosave reply lands mid-keystroke. It also drives the
// visual viewport the way iOS does while typing and counts what the page does
// with it. Budgets are set well under the pre-fix measurements and well over
// the post-fix ones, so ordinary machine variation passes and the regression
// class fails - and because every budget is a single sample of a worst case on
// hardware this script does not control, a blown budget gets one retry before
// it is allowed to fail the build (see withRetry below).
//
//   npm run build --workspace=client   # needs the built client in client/dist
//   node scripts/perf-smoke.mjs        # exits non-zero when a budget is blown
//
// Env: THROTTLE (CPU throttle rate, default 4), CHROME_PATH (browser binary),
// BASE (run against an already-serving URL instead of the built-in static
// server), N_ARTICLES (feed size, default 120).
//
// In CI this is the `perf` job. It is deliberately dependency-light: the API is
// mocked at the network layer, so no database and no server process are
// involved - only the bundle a phone would actually download and run.

import { createServer } from 'http';
import { readFileSync, existsSync, statSync } from 'fs';
import { join, extname } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'client', 'dist');

const THROTTLE = Number(process.env.THROTTLE || 4);
const N_ARTICLES = Number(process.env.N_ARTICLES || 120);
const NET_LATENCY = 350; // ms added to mutating responses, like a real round trip

if (!existsSync(dist)) {
  console.error(`No client build at ${dist}. Run: npm run build --workspace=client`);
  process.exit(2);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── Static server for the built client ──────────────────────────────────────
// The SPA is served with a fallback to index.html so client-side routes
// (/blog/post-1) resolve; every /api call is intercepted in the browser before
// it ever reaches this server, so the mock is the only backend there is.

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain',
  '.xml': 'application/xml', '.map': 'application/json',
};

function startStaticServer() {
  const server = createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    let file = join(dist, urlPath);
    if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) {
      file = join(dist, 'index.html'); // SPA fallback
    }
    try {
      const body = readFileSync(file);
      res.setHeader('Content-Type', MIME[extname(file)] || 'application/octet-stream');
      res.end(body);
    } catch {
      res.statusCode = 404;
      res.end('not found');
    }
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// ── Fixtures ────────────────────────────────────────────────────────────────
// Shaped like the real API replies (the mocks below stand in for the server),
// at the size that reproduced the stall: a screenful-plus of feed cards under
// the surface being typed on.

function articles(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({
      id: `art-${i}`,
      feedUrl: `https://example${i % 5}.com/feed`,
      title: `Article headline number ${i} about something or another`,
      link: `https://example${i % 5}.com/posts/${i}`,
      source: `Source ${i % 5}`,
      subscriptionId: `sub-${i % 5}`,
      feedFolderId: null,
      pubDate: new Date(Date.now() - i * 3600_000).toISOString(),
      fetchedAt: new Date().toISOString(),
      readTime: 3 + (i % 7),
      snippet: 'Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod. '.repeat(4),
      imageUrl: null,
      categories: ['Tech', 'Science'],
      read: i % 3 === 0,
    });
  }
  return out;
}

const ARTS = articles(N_ARTICLES);

function longPostHtml() {
  // ~30k characters of prose - a realistic long draft.
  const paras = [];
  for (let i = 0; i < 90; i++) {
    paras.push(`<p>${`Sentence number ${i} in a long blog post runs on for a while. `.repeat(6)}</p>`);
  }
  return paras.join('');
}
const POST_BODY = longPostHtml();

const SETTINGS = {
  searchEngine: 'google', searchNewTab: true, theme: 'dark', consoleEnabled: true,
  notes: '',
  noteDocs: [{ id: 'note-1', title: 'A note', body: '<p>Existing note body text.</p>', updatedAt: Date.now() }],
  noteFolders: [], noteTreeOrder: ['note-1'], noteSidebarWidth: 210, notesRev: 1,
  articleOpenMode: 'same-tab', bookmarkOpenMode: 'same-tab', backgroundGradient: 'default',
  rssLayout: 'list', readingListLayout: 'list', siteLayout: 'list', searchLayout: 'list',
  rssEnabled: true, saveArticleMode: 'instant', markReadOnScroll: true,
  commentsShowPublic: true, commentsDefaultPublic: false, commentsDefaultVisibility: 'private',
  commentsSort: 'newest', commentsAutoExpand: false, favoriteTags: [], rssFeedUrls: [], rssFeedPageSize: 50,
};

const POST = {
  id: 'post-1', title: 'A long post', slug: 'a-long-post', excerpt: '', heroImage: '',
  tags: ['tag1'], visibility: 'private', commentsEnabled: true,
  url: 'https://newt.page/u/perftest/a-long-post',
  publishedAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  body: POST_BODY,
};

const SUBS = [0, 1, 2, 3, 4].map(i => ({
  id: `sub-${i}`, url: `https://example${i}.com/feed`, name: `Source ${i}`,
  domain: `example${i}.com`, favorite: i === 0, position: i, feedFolderId: null,
  unreadCount: 2, createdAt: new Date().toISOString(),
}));

// ── Instrumentation injected before any app code runs ───────────────────────

const INIT = `
  window.__metrics = { longtasks: [], inputs: [] };
  new PerformanceObserver(list => {
    for (const e of list.getEntries()) {
      window.__metrics.longtasks.push({ start: Math.round(e.startTime), dur: Math.round(e.duration) });
    }
  }).observe({ entryTypes: ['longtask'] });
  document.addEventListener('input', () => {
    window.__metrics.inputs.push(Math.round(performance.now()));
  }, true);
  window.__clearMetrics = () => { window.__metrics.longtasks = []; window.__metrics.inputs = []; };

  // A stand-in visual viewport so the keyboard-inset hook can be driven the way
  // iOS drives it during typing: height/offsetTop move, events fire, and we can
  // count exactly how many --kb-inset writes the page makes in response.
  // Defaults to "keyboard closed" (occluded 0) so it changes nothing elsewhere.
  (() => {
    const listeners = { resize: [], scroll: [] };
    const fake = {
      _height: window.innerHeight, _offsetTop: 0,
      get height() { return this._height; },
      get offsetTop() { return this._offsetTop; },
      get width() { return window.innerWidth; },
      get scale() { return 1; },
      get pageTop() { return 0; },
      get pageLeft() { return 0; },
      addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
      removeEventListener(t, fn) {
        if (listeners[t]) listeners[t] = listeners[t].filter(f => f !== fn);
      },
      fire(t) { for (const fn of (listeners[t] || []).slice()) fn(new Event(t)); },
      _set(h, o) { this._height = h; this._offsetTop = o; },
    };
    try {
      Object.defineProperty(window, 'visualViewport', { value: fake, configurable: true });
      window.__fakeVV = fake;
    } catch { /* real visualViewport stays; the scenario reports it */ }
  })();
`;

async function analyze(page) {
  return page.evaluate(() => {
    const m = window.__metrics;
    const inputs = m.inputs;
    let maxGap = 0;
    for (let i = 1; i < inputs.length; i++) maxGap = Math.max(maxGap, inputs[i] - inputs[i - 1]);
    const lts = m.longtasks;
    return {
      inputEvents: inputs.length,
      maxInputGapMs: maxGap,
      longtasks: lts.length,
      longtaskTotalMs: lts.reduce((s, e) => s + e.dur, 0),
      longtaskMaxMs: lts.reduce((s, e) => Math.max(s, e.dur), 0),
      domNodes: document.querySelectorAll('*').length,
    };
  });
}

async function focusEditorEnd(page, selector) {
  const ok = await page.evaluate(s => {
    const el = document.querySelector(s);
    if (!el) return false;
    el.focus();
    const selection = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    selection.removeAllRanges();
    selection.addRange(r);
    return true;
  }, selector);
  if (!ok) throw new Error(`editor not found: ${selector}`);
}

// ── Budgets ─────────────────────────────────────────────────────────────────
//
// Calibrated against the December 2026 measurements at 4x CPU throttle on a
// feed-sized DOM:
//
//   pre-fix  notes-over-feed burst with an autosave landing: 12 long tasks,
//            ~1030ms total main-thread blocking, 130ms worst input gap;
//            keyboard-jitter phase: 20 --kb-inset writes per 2.4s.
//   post-fix the same bursts: 0 long tasks, 0ms, ~53ms worst gap (the typing
//            cadence itself); 0 writes during jitter, 1 per real transition.
//
// The budgets sit between: loose enough that a slower CI runner, a GC pause or
// a cold cache passes, tight enough that re-introducing either mechanism - a
// second of blocking per save, a publish per viewport nudge - fails loudly.

const BUDGET = {
  maxInputGapMs: 500,
  longtaskTotalMs: 600,
};
const KB_WRITE_BUDGET = 2; // writes per keyboard phase; post-fix is 0-1

const violations = [];
function budget(name, actual, limit) {
  if (actual > limit) violations.push(`${name}: ${actual}ms > ${limit}ms budget`);
}

/**
 * A budget blown once is not a verdict. Every metric here is a single sample of
 * a worst case - one input gap, one long-task total - taken under a 4x CPU
 * throttle on hardware this script does not control, and a shared runner owes
 * everyone a GC pause or a scheduler hiccup now and then. That showed: the same
 * tree passed perf on a pull request and failed it ten minutes later on the
 * merge push, and a scheduled run blew it on code from before either release
 * existed. Meanwhile the regression this guards against is structural - a
 * second of blocking per save, a publish per viewport nudge - and stalls every
 * burst it is shown, so it blows the budget again on a second sample.
 *
 * So a violation gets one retry with fresh metrics. Transient passes; the
 * December 2026 class does not, and still exits non-zero when it does.
 */
async function withRetry(name, fn) {
  const mark = violations.length;
  let result = await fn();
  if (violations.length > mark) {
    console.log(`perf-smoke: ${name} blew a budget (${violations.slice(mark).join('; ')}); re-running it once - a single hiccup on a shared runner is not a verdict`);
    violations.length = mark;
    result = await fn();
  }
  return result;
}

// ── Scenarios ───────────────────────────────────────────────────────────────

async function scenarioBlogComposer(page) {
  await page.goto(`${BASE}/blog/post-1`);
  await page.waitForSelector('[contenteditable="true"]', { timeout: 20000 });
  await sleep(800);
  await focusEditorEnd(page, '[contenteditable="true"]');

  // Burst A: steady typing on the long document.
  await page.evaluate(() => window.__clearMetrics());
  await page.keyboard.type('word '.repeat(20), { delay: 45 });
  const a = await analyze(page);

  // Pause past the 2s autosave debounce, then type while the latency-delayed
  // save response lands - the "resume typing right as the reply arrives" case.
  await sleep(2100);
  await page.evaluate(() => window.__clearMetrics());
  await page.keyboard.type('word '.repeat(20), { delay: 45 });
  const b = await analyze(page);

  for (const [label, m] of [['burstA', a], ['burstAfterAutosave', b]]) {
    budget(`blogComposer.${label}.maxInputGap`, m.maxInputGapMs, BUDGET.maxInputGapMs);
    budget(`blogComposer.${label}.longtaskTotal`, m.longtaskTotalMs, BUDGET.longtaskTotalMs);
  }
  return { burstA: a, burstAfterAutosave: b };
}

async function scenarioNotesOverFeed(page) {
  await page.goto(BASE);
  await page.waitForSelector('text=Article headline number', { timeout: 20000 });
  await sleep(1200);

  // Open the notes console with the "n" shortcut (focus must not be in a field).
  await page.evaluate(() => { (document.activeElement instanceof HTMLElement) && document.activeElement.blur(); });
  await page.keyboard.press('n');
  await sleep(1200);

  const editorSel = '[contenteditable="true"]';
  let editor = await page.$(editorSel);
  if (!editor) {
    const row = await page.$('text=A note');
    if (row) { await row.click(); await sleep(600); }
  }
  await focusEditorEnd(page, editorSel);

  await page.evaluate(() => window.__clearMetrics());
  await page.keyboard.type('word '.repeat(15), { delay: 45 });
  const a = await analyze(page);

  // Pause past the 700ms notes-save debounce, then type again while the
  // settings PATCH response - which re-renders the shell and the feed
  // underneath - lands.
  await sleep(850);
  await page.evaluate(() => window.__clearMetrics());
  await page.keyboard.type('word '.repeat(15), { delay: 45 });
  const b = await analyze(page);

  for (const [label, m] of [['burstA', a], ['burstAfterNoteSave', b]]) {
    budget(`notesOverFeed.${label}.maxInputGap`, m.maxInputGapMs, BUDGET.maxInputGapMs);
    budget(`notesOverFeed.${label}.longtaskTotal`, m.longtaskTotalMs, BUDGET.longtaskTotalMs);
  }
  return { burstA: a, burstAfterNoteSave: b };
}

// Drives the fake visualViewport the way iOS does while someone types: the
// keyboard opens, caret-reveal scrolling nudges offsetTop for as long as the
// typing lasts, then a real line-height jump, then the keyboard closes. Every
// --kb-inset write is a document-wide style invalidation, so the budget counts
// them per phase.
async function scenarioKbJitter(page) {
  await page.goto(BASE);
  await page.waitForSelector('text=Article headline number', { timeout: 20000 });
  await sleep(1000);
  const r = await page.evaluate(async () => {
    const vv = window.__fakeVV;
    const nap = ms => new Promise(res => setTimeout(res, ms));
    if (!vv) return { error: 'fake visualViewport not installed' };

    window.__kbWrites = [];
    new MutationObserver(muts => {
      for (const m of muts) {
        if (m.attributeName !== 'style') continue;
        const v = document.documentElement.style.getPropertyValue('--kb-inset');
        if (v && window.__kbWrites[window.__kbWrites.length - 1] !== v) window.__kbWrites.push(v);
      }
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });

    const H = window.innerHeight;
    vv._set(H - 336, 0); vv.fire('resize');           // keyboard opens
    await nap(450);
    const afterOpen = window.__kbWrites.slice();

    window.__kbWrites = [];                           // typing: caret-reveal nudges
    for (let i = 0; i < 20; i++) {
      vv._set(H - 336, i % 2 === 0 ? 6 : 2);
      vv.fire('scroll');
      await nap(120);
    }
    const jitterWrites = window.__kbWrites.slice();
    await nap(450);
    const jitterSettled = window.__kbWrites.slice();

    vv._set(H - 336, 40); vv.fire('scroll');          // a real change
    await nap(450);
    const afterBigJump = window.__kbWrites.slice();

    vv._set(H, 0); vv.fire('resize');                 // keyboard closes
    await nap(450);
    const afterClose = window.__kbWrites.slice();

    return { afterOpen, jitterWrites, jitterSettled, afterBigJump, afterClose };
  });
  if (r.error) throw new Error(r.error);
  const phases = {
    open: r.afterOpen.length,
    jitter: Math.max(r.jitterSettled.length - r.afterOpen.length, r.jitterWrites.length),
    bigJump: r.afterBigJump.length - r.jitterSettled.length,
    close: r.afterClose.length - r.afterBigJump.length,
  };
  for (const [name, n] of Object.entries(phases)) {
    if (n > KB_WRITE_BUDGET) violations.push(`kbJitter.${name}: ${n} --kb-inset writes > ${KB_WRITE_BUDGET} budget (pre-fix regression publishes per viewport nudge)`);
  }
  return { phases, writes: r };
}

// ── Boot ────────────────────────────────────────────────────────────────────

let BASE = process.env.BASE;
let staticServer = null;
if (!BASE) {
  staticServer = await startStaticServer();
  BASE = `http://127.0.0.1:${staticServer.address().port}`;
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
try {
  const context = await browser.newContext({
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  await page.addInitScript(INIT);

  let settingsState = { ...SETTINGS };
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();
    const json = (obj, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(obj) });

    if (path === '/api/v1/auth/refresh') return json({ accessToken: 'tok', username: 'perftest', isAdmin: false });
    if (path === '/api/v1/settings') {
      if (method === 'PATCH') {
        const body = route.request().postDataJSON() || {};
        await sleep(NET_LATENCY);
        settingsState = { ...settingsState, ...body };
        return json({ ...settingsState, notesMerged: false, notesRev: (settingsState.notesRev || 0) + 1 });
      }
      return json(settingsState);
    }
    if (path === '/api/v1/feeds') return json({ folders: [], subscriptions: SUBS });
    if (path === '/api/v1/feeds/articles') {
      if (url.searchParams.get('favorites') === '1') return json({ articles: [] });
      return json({ articles: ARTS, total: ARTS.length, unread: 5, loadedAt: new Date().toISOString() });
    }
    if (path === '/api/v1/feeds/articles/new-count') return json({ count: 0 });
    if (path.startsWith('/api/v1/feeds/articles/read')) return json({ ok: true, itemIds: [] });
    if (path === '/api/v1/comments/counts') return json({ counts: {}, paths: {} });
    if (path === '/api/v1/reading-list') return json([]);
    if (path === '/api/v1/reading-folders') return json([]);
    if (path === '/api/v1/blogs/mine') return json({ posts: [] });
    if (/^\/api\/v1\/blogs\/post\//.test(path)) {
      if (method === 'PATCH' || method === 'PUT') {
        await sleep(NET_LATENCY);
        const body = route.request().postDataJSON() || {};
        return json({ ...POST, ...body });
      }
      return json(POST);
    }
    if (path === '/api/v1/blogs') {
      await sleep(NET_LATENCY);
      return json(POST);
    }
    if (path === '/api/v1/notifications/count') return json({ unread: 0 });
    if (path === '/api/v1/account') return json({ username: 'perftest' });
    if (path === '/api/v1/events') return json({ ok: true });
    if (path.startsWith('/api/v1/llm/')) return json({ providers: [], credentials: [], threads: [] });
    if (path === '/api/v1/blogs/recent') return json({ posts: [] });
    if (path === '/api/v1/blocks') return json({ blocks: [] });
    if (path === '/api/v1/friends/requests') return json({ requests: [] });
    return json({});
  });
  // No catch-all beyond /api/v1: Playwright resolves routes last-registered
  // first, so a generic '**/api/**' pattern would swallow the v1 mocks above
  // (it did - the app never got its auth token and stayed signed out). Every
  // call the app makes is under /api/v1; anything else falls through to the
  // static server, which 404s it harmlessly.

  const results = { throttle: THROTTLE, nArticles: N_ARTICLES, scenarios: {} };
  results.scenarios.blogComposer = await withRetry('blogComposer', () => scenarioBlogComposer(page));
  results.scenarios.notesOverFeed = await withRetry('notesOverFeed', () => scenarioNotesOverFeed(page));
  results.scenarios.kbJitter = await withRetry('kbJitter', () => scenarioKbJitter(page));

  console.log(JSON.stringify(results, null, 1));
  console.log('');
  if (violations.length) {
    for (const v of violations) console.log(`✗ ${v}`);
    console.log(`perf-smoke: ${violations.length} budget violation(s) - this is the typing-stall regression class`);
    process.exitCode = 1;
  } else {
    console.log('perf-smoke: all budgets met');
  }
} finally {
  await browser.close();
  if (staticServer) staticServer.close();
}
