#!/usr/bin/env node
// The mechanical half of the security model in CLAUDE.md.
//
// ── Why this exists ──
// CLAUDE.md and the /security-audit skill describe invariants - every outbound
// fetch goes through the SSRF gate, every router has an auth guard, no raw SQL
// is built from strings, user HTML only lands in a fixed set of sinks, v2.0
// migrations never destroy data, every env var is wired into both compose files
// and .env.example. All of those were enforced by nobody-but-memory: an audit
// runs when someone remembers to run it, and the changes that quietly weaken an
// invariant are usually the ones nobody thinks to audit.
//
// Most of those invariants are decidable by a script. This is that script. It
// runs in CI on every pull request (the `policy` job) so the prose stops being
// the only enforcement, and it is step 3 of /check so a local run sees the same
// things CI sees.
//
//   node scripts/check-security.mjs            # everything
//   node scripts/check-security.mjs ssrf guards rawsql xss migrations env
//
// What this deliberately does NOT cover: everything in /security-audit that
// needs judgment - whether a public route is public on purpose, whether a
// nested id is an IDOR, whether an advisory is reachable. The scripts below
// catch the mechanical regressions; the audit catches the rest. Where a check
// has an allowlist, growing the allowlist is the moment of judgment - the
// script forces that moment into the open instead of letting it happen by
// accident.

import { readdirSync, readFileSync, statSync, existsSync } from 'fs';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join, relative, sep } from 'path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// ── Helpers ──────────────────────────────────────────────────────────────────

function walk(dir, exts, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, exts, out);
    else if (exts.some(e => name.endsWith(e))) out.push(p);
  }
  return out;
}

// Strip comments before matching, so a doc comment that mentions `fetch(` or
// an example payload containing `dangerouslySetInnerHTML` doesn't read as a
// violation. Line comments are stripped naively: `//` only counts when it is
// not part of a `scheme://` URL inside a string, which covers every literal in
// this codebase. Block comments are tracked across lines.
function codeLines(absPath) {
  const text = readFileSync(absPath, 'utf8');
  const lines = text.split('\n');
  const out = new Array(lines.length).fill('');
  let inBlock = false;
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i];
    if (inBlock) {
      const end = l.indexOf('*/');
      if (end === -1) { out[i] = ''; continue; }
      l = l.slice(end + 2);
      inBlock = false;
    }
    l = l.replace(/\/\*[\s\S]*?\*\//g, '');
    const start = l.indexOf('/*');
    if (start !== -1) { l = l.slice(0, start); inBlock = true; }
    l = l.replace(/(^|[^:'"`])\/\/.*$/, '$1');
    out[i] = l;
  }
  return out;
}

const results = []; // { name, ok, lines: string[] }

function report(name, ok, lines) {
  results.push({ name, ok, lines });
  const mark = ok ? '✓' : '✗';
  console.log(`${mark} ${name}`);
  for (const l of lines) console.log(`    ${l}`);
}

// ── 1. SSRF gate ─────────────────────────────────────────────────────────────
//
// Every server-side fetch of a user-supplied URL goes through lib/safeFetch.ts
// (CLAUDE.md, Security model). A bare fetch/get/request or a direct node-fetch
// import outside that file is the finding the audit skill describes - here it
// is a build failure instead of a checklist item.
//
// Escape hatches, in order of preference:
//   1. route the call through safeFetch / resolveSafeAgent;
//   2. if the URL is provably not user-influenced, add the line a
//      `security-check: allow-fetch <reason>` comment - the reason is the point;
//   3. a whole file may be listed in ALLOW_FETCH_FILES below, for the gate's
//      own implementation and anything that genuinely cannot use it.

// What counts as "using the gate": a reference to any of these means the file
// participates in the SSRF machinery - it calls safeFetch, or it builds its own
// request on a gated agent (which is what the AI queue and the manual redirect
// follower do, because they need per-hop control the wrapper doesn't offer).
const GATE_RE = /safeFetch|makeSafeAgent|resolveSafeAgent|isSafeUrl/;

const ALLOW_FETCH_FILES = new Map([
  // The gate itself: safeFetch.ts is where the one permitted fetch lives.
  ['lib/safeFetch.ts', 'the gate implementation'],
  // Fetches the operator-configured SHELL_ORIGIN - its own client container by
  // service name - to wrap server-rendered pages. Not user-influenced, so the
  // gate has nothing to gate.
  ['lib/htmlShell.ts', 'fetches the operator-configured SHELL_ORIGIN, not user input'],
]);

function checkSsrF() {
  const srcDir = join(root, 'server', 'src');
  const files = walk(srcDir, ['.ts']).filter(f => {
    const rel = relative(srcDir, f).split(sep).join('/');
    if (rel.endsWith('.test.ts') || rel.startsWith('test/')) return false;
    return true;
  });
  // Calls that must never appear outside the gate. nodeFetch( (capital F) and
  // safeFetch( deliberately don't match \bfetch\( - the gate's own calls are
  // its business.
  const CALLS = [
    { re: /\bfetch\s*\(/, what: 'bare fetch(' },
    { re: /https?\.(get|request)\s*\(/, what: 'http(s).get/request(' },
  ];
  // Imports that are only a problem in a file that never touches the gate.
  const IMPORTS = [
    { re: /from\s+['"]node-fetch['"]/, what: "import of node-fetch" },
    { re: /require\(\s*['"]node-fetch['"]\s*\)/, what: "require of node-fetch" },
    { re: /from\s+['"]axios['"]/, what: "import of axios" },
  ];
  const hits = [];
  let gated = 0;
  for (const f of files) {
    const rel = relative(srcDir, f).split(sep).join('/');
    const allowed = ALLOW_FETCH_FILES.get(rel);
    const lines = codeLines(f);
    const usesGate = lines.some(l => GATE_RE.test(l));
    if (usesGate) gated++;
    lines.forEach((l, i) => {
      if (/security-check:\s*allow-fetch/.test(l)) return;
      if (allowed) return;
      for (const { re, what } of CALLS) {
        if (re.test(l)) hits.push(`${rel}:${i + 1}: ${what} - route it through lib/safeFetch.ts, build it on makeSafeAgent/resolveSafeAgent, or mark the line security-check: allow-fetch <reason>`);
      }
      if (!usesGate) {
        for (const { re, what } of IMPORTS) {
          if (re.test(l)) hits.push(`${rel}:${i + 1}: ${what} in a file that never references the gate - route it through lib/safeFetch.ts, or list the file in ALLOW_FETCH_FILES with the reason it needs no gate`);
        }
      }
    });
  }
  report('ssrf gate', hits.length === 0, hits.length ? hits : [`${files.length} files scanned: ${gated} use the gate, ${files.length - gated - ALLOW_FETCH_FILES.size} have no outbound HTTP at all`]);
}

// ── 2. Auth guards on every router ───────────────────────────────────────────
//
// "A new router without one is public, so make sure that's intended" (CLAUDE.md)
// is exactly the sentence that fails silently: the router mounts, works, and
// nobody notices until an IDOR does. Every routes/*.ts must reference one of
// the guards, or be listed here as public on purpose. Adding a name to this
// list is a decision; the comment next to it is where the reasoning goes.

const PUBLIC_ROUTES = new Map([
  // Login, registration, refresh, logout, TOTP challenge - the routes that
  // create and verify sessions cannot themselves require one.
  ['auth.ts', 'issues and verifies sessions; the limiter in app.ts is the guard'],
  // Server-rendered public documents (/u/, /a/, /t/, /e/, /s/, robots,
  // sitemap). Public by definition; nginx supplies their headers.
  ['html.ts', 'server-rendered public documents, public by definition'],
  ['seo.ts', 'robots.txt and sitemaps for crawlers'],
  // The signed-out front page. See the comment at its mount in app.ts.
  ['publicFeed.ts', 'the signed-out front page; see app.ts'],
]);

function checkGuards() {
  const routesDir = join(root, 'server', 'src', 'routes');
  const files = readdirSync(routesDir).filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts'));
  const bad = [];
  const orphans = [];
  const appSrc = readFileSync(join(root, 'server', 'src', 'app.ts'), 'utf8');
  for (const f of files) {
    const src = readFileSync(join(routesDir, f), 'utf8');
    const guarded = /requireAuth|optionalAuth|requireAdmin/.test(src);
    const publicOnPurpose = PUBLIC_ROUTES.has(f);
    if (!guarded && !publicOnPurpose) {
      bad.push(`${f}: no requireAuth/optionalAuth/requireAdmin - it is public. If that is intended, add it to PUBLIC_ROUTES in this script with the reason; otherwise add the guard.`);
    }
    // A route file that app.ts never imports is dead weight or a wiring bug.
    if (!appSrc.includes(`./routes/${f.replace(/\.ts$/, '')}'`)) {
      orphans.push(`${f}: not mounted in app.ts`);
    }
  }
  const lines = bad;
  if (orphans.length) lines.push(`note: ${orphans.length} route file(s) not mounted in app.ts: ${orphans.join(', ')}`);
  report('router auth guards', bad.length === 0, lines.length ? lines : [`${files.length} routers, all guarded or allowlisted public (${PUBLIC_ROUTES.size})`]);
}

// ── 3. Raw SQL ───────────────────────────────────────────────────────────────
//
// Prisma's tagged templates parameterize every interpolated value, so
// $queryRaw`... ${id} ...` is safe by construction and the codebase uses them
// for the tsvector and aggregate queries. The unsafe forms are the *function*
// calls - $queryRawUnsafe / $executeRawUnsafe, and the parenthesized
// $queryRaw(string) - because a string argument is assembled by hand and can
// carry an identifier or a whole clause from user input. None exist today;
// this keeps it that way.

function checkRawSql() {
  const srcDir = join(root, 'server', 'src');
  const files = walk(srcDir, ['.ts']).filter(f => !f.endsWith('.test.ts') && !relative(srcDir, f).startsWith('test'));
  const PATTERNS = [
    { re: /\$queryRawUnsafe/, what: '$queryRawUnsafe' },
    { re: /\$executeRawUnsafe/, what: '$executeRawUnsafe' },
    { re: /\$queryRaw\s*\(/, what: '$queryRaw(string) - use the tagged template' },
    { re: /\$executeRaw\s*\(/, what: '$executeRaw(string) - use the tagged template' },
  ];
  const hits = [];
  let tagged = 0;
  for (const f of files) {
    const rel = relative(srcDir, f).split(sep).join('/');
    const lines = codeLines(f);
    lines.forEach((l, i) => {
      if (/\$queryRaw\s*<|\$executeRaw\s*<|\$queryRaw`|\$executeRaw`/.test(l)) tagged++;
      for (const { re, what } of PATTERNS) {
        if (re.test(l)) hits.push(`${rel}:${i + 1}: ${what}`);
      }
    });
  }
  report('raw SQL', hits.length === 0, hits.length ? hits : [`${tagged} tagged-template raw queries (parameterized by Prisma), no string-built SQL`]);
}

// ── 4. dangerouslySetInnerHTML sinks ─────────────────────────────────────────
//
// The client renders server-sanitized HTML in exactly six places (PostBody,
// ArticleDetailModal, CommentsPanel x2, AdminPage, ProfilePage). A seventh is
// a new XSS surface unless it can prove the HTML passed through the server's
// sanitize-html - which the audit skill checks by reading, but the count here
// makes an addition impossible to miss. If you legitimately add one: verify
// the sanitization path, then update the count and say why in the PR.

const ALLOWED_SINKS = new Map([
  ['components/PostBody.tsx', 1],       // blog post body, sanitized server-side
  ['components/ArticleDetailModal.tsx', 1], // fetched article content, sanitized server-side
  ['components/CommentsPanel.tsx', 2],  // comment body + edit-history body
  ['pages/AdminPage.tsx', 1],           // moderation view of comment bodies
  ['pages/ProfilePage.tsx', 1],         // comment bodies on a profile
  // Today's Reader view, its reading pane. Same endpoint the modal above
  // fetches - GET /api/v1/articles - whose content was sanitized at INGESTION
  // by sanitizeFeedHtml (feedUtils: allowed-tag list, https-only images,
  // size-capped) before it ever reached the database. The pane adds no second
  // path into that markup; it renders what the modal already trusts. (It moved
  // here from FeedPanel.tsx in v2.5.0 with the rest of the views - the same
  // one sink, not a new one.)
  ['components/TodayViews.tsx', 1],     // reader-pane article content, sanitized at ingestion
]);

function checkXssSinks() {
  const srcDir = join(root, 'client', 'src');
  const files = walk(srcDir, ['.ts', '.tsx']);
  const counts = new Map();
  for (const f of files) {
    const rel = relative(srcDir, f).split(sep).join('/');
    if (rel.endsWith('.test.ts') || rel.endsWith('.test.tsx')) continue;
    const lines = codeLines(f);
    let n = 0;
    lines.forEach(l => { if (l.includes('dangerouslySetInnerHTML')) n++; });
    if (n) counts.set(rel, n);
  }
  const bad = [];
  for (const [rel, n] of counts) {
    const allowed = ALLOWED_SINKS.get(rel) ?? 0;
    if (n > allowed) bad.push(`${rel}: ${n} sink(s), allowlist says ${allowed}. New sinks must render only server-sanitized HTML - verify, then update ALLOWED_SINKS in this script.`);
  }
  for (const [rel, allowed] of ALLOWED_SINKS) {
    const now = counts.get(rel) ?? 0;
    if (now < allowed) bad.push(`${rel}: allowlist says ${allowed} sink(s), found ${now}. A sink moved or was removed - update ALLOWED_SINKS.`);
  }
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  report('html sinks', bad.length === 0, bad.length ? bad : [`${total} dangerouslySetInnerHTML sinks across ${counts.size} files, matching the allowlist`]);
}

// ── 5. Migration destructiveness ─────────────────────────────────────────────
//
// "Migrations must not destroy data in v2.0: stop reading old columns and
// tables instead of dropping them" (feature skill). Migrations are
// hand-written, so nothing else reads their SQL before production does except
// the CI migrations job - which applies them but doesn't judge them. This
// judges the ones a branch adds. Data-destroying statements (DROP TABLE /
// COLUMN / DATABASE / SCHEMA) fail; other DROPs (index, constraint) are
// reported but allowed, because they cost performance, not data.

function git(args) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function checkMigrations() {
  // Base: master if it exists locally, else origin/master. On master itself
  // the diff is empty and there is nothing to judge.
  const base = git(['rev-parse', '--verify', 'master']) ? 'master' : 'origin/master';
  const added = git(['diff', '--name-only', '--diff-filter=A', `${base}...HEAD`, '--', 'server/prisma/migrations']);
  const untracked = git(['ls-files', '--others', '--exclude-standard', '--', 'server/prisma/migrations']);
  const sqlFiles = [...new Set([...added.split('\n'), ...untracked.split('\n')].filter(f => f.endsWith('.sql')))];
  const fails = [];
  const warns = [];
  for (const f of sqlFiles) {
    const sql = readFileSync(join(root, f), 'utf8');
    sql.split('\n').forEach((line, i) => {
      const bare = line.replace(/--.*$/, '');
      const m = bare.match(/\bDROP\s+(TABLE|COLUMN|DATABASE|SCHEMA)\b/i);
      if (m) fails.push(`${f}:${i + 1}: DROP ${m[1].toUpperCase()} - v2.0 migrations stop reading old columns and tables instead of dropping them`);
      else if (/\bDROP\b/i.test(bare)) warns.push(`${f}:${i + 1}: DROP (index/constraint) - allowed, but check it doesn't take data with it`);
    });
  }
  const lines = [...fails, ...warns];
  if (!sqlFiles.length) lines.push(`no migrations added against ${base}`);
  report('migration destructiveness', fails.length === 0, lines);
}

// ── 6. Env var wiring ────────────────────────────────────────────────────────
//
// "New env vars must be added to server.environment in both docker-compose.yml
// and docker-compose.truenas.yml, and to .env.example. Otherwise they're
// silently ignored." Silently is the problem: the server reads process.env,
// finds nothing, and runs with a default nobody chose. This compares the three
// files.
//
// Keys that are wiring rather than configuration - derived from other vars or
// fixed by the image - are listed in INTERNAL and are not expected in
// .env.example.

const INTERNAL_ENV = new Set([
  'DATABASE_URL',     // assembled from POSTGRES_PASSWORD in compose
  'NODE_ENV',         // fixed by the image
  'PORT',             // fixed by the image
  'SHELL_ORIGIN',     // the client service by name; changes only with a rename
]);

// Known drift between the two compose files, allowlisted so the check is green
// today and any NEW divergence fails. Each entry should either be fixed (add
// the key to the file missing it) or have its reason written here.
const KNOWN_COMPOSE_DRIFT = new Set([
  'ADMIN_SETUP_TOKEN',
  'AI_QUEUE',
  'FEED_SCHEDULER',
  'PUBLIC_ORIGIN',
]);

// Pull the keys of a service's `environment:` block out of a compose file.
// Map form (`KEY: value`) at six spaces under a four-space `environment:` -
// that is what both files use; if either ever switches to list form
// (`- KEY=value`) the parser below finds nothing and the check fails loudly
// rather than passing vacuously.
function composeServerEnvKeys(file) {
  const text = readFileSync(join(root, file), 'utf8');
  const lines = text.split('\n');
  let inServer = false;
  let inEnv = false;
  const keys = [];
  for (const line of lines) {
    // A new top-level section ends everything.
    if (/^[A-Za-z]/.test(line)) { inServer = false; inEnv = false; continue; }
    // A service key at two spaces: are we in `server:`?
    if (/^  [A-Za-z0-9_-]+:/.test(line)) {
      inServer = /^  server:/.test(line);
      inEnv = false;
      continue;
    }
    if (!inServer) continue;
    // `environment:` sits at four spaces under the service.
    if (/^    environment:/.test(line)) { inEnv = true; continue; }
    if (inEnv) {
      const m = line.match(/^      ([A-Z][A-Z0-9_]*):/);
      if (m) { keys.push(m[1]); continue; }
      if (/^\s*#/.test(line)) continue;              // comments inside the block
      if (/^    \S/.test(line)) { inEnv = false; }   // the service's next key
    }
  }
  return keys;
}

function envExampleKeys() {
  const p = join(root, '.env.example');
  if (!existsSync(p)) return [];
  const keys = [];
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^#?\s*([A-Z][A-Z0-9_]*)\s*=/);
    if (m) keys.push(m[1]);
  }
  return keys;
}

function checkEnv() {
  const a = composeServerEnvKeys('docker-compose.yml');
  const b = composeServerEnvKeys('docker-compose.truenas.yml');
  const example = new Set(envExampleKeys());
  if (!a.length || !b.length) {
    report('env wiring', false, ['could not parse server.environment from the compose files - did the format change?']);
    return;
  }
  const fails = [];
  const infos = [];
  // Every configurable key must be documented in .env.example, or the
  // self-hoster copies the example, deploys, and wonders why a setting does nothing.
  for (const k of new Set([...a, ...b])) {
    if (INTERNAL_ENV.has(k)) continue;
    if (!example.has(k)) fails.push(`${k}: in a compose file's server.environment but not in .env.example`);
  }
  // The two compose files should describe the same server. New drift fails;
  // the allowlisted drift is reported so it stays visible.
  const setA = new Set(a), setB = new Set(b);
  for (const k of setA) {
    if (!setB.has(k)) {
      if (KNOWN_COMPOSE_DRIFT.has(k)) infos.push(`known drift: ${k} is in docker-compose.yml only (allowlisted)`);
      else fails.push(`${k}: in docker-compose.yml but not docker-compose.truenas.yml`);
    }
  }
  for (const k of setB) {
    if (!setA.has(k)) fails.push(`${k}: in docker-compose.truenas.yml but not docker-compose.yml`);
  }
  report('env wiring', fails.length === 0, fails.length ? fails : infos.length ? infos : [`server.environment keys consistent across both compose files and .env.example (${setA.size} keys)`]);
}

// ── Run ──────────────────────────────────────────────────────────────────────

const ALL = ['ssrf', 'guards', 'rawsql', 'xss', 'migrations', 'env'];
const wanted = process.argv.slice(2).filter(a => !a.startsWith('-'));
const invalid = wanted.filter(w => !ALL.includes(w));
if (invalid.length) {
  console.error(`Unknown check(s): ${invalid.join(', ')}. Available: ${ALL.join(', ')}`);
  process.exit(2);
}
const run = wanted.length ? wanted : ALL;

if (run.includes('ssrf')) checkSsrF();
if (run.includes('guards')) checkGuards();
if (run.includes('rawsql')) checkRawSql();
if (run.includes('xss')) checkXssSinks();
if (run.includes('migrations')) checkMigrations();
if (run.includes('env')) checkEnv();

const failed = results.filter(r => !r.ok);
console.log('');
if (failed.length) {
  console.log(`check-security: ${failed.length} of ${results.length} checks FAILED`);
  process.exit(1);
}
console.log(`check-security: all ${results.length} checks passed`);
