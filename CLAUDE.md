# Newt

A visual RSS reader (formerly a new-tab / bookmark dashboard). npm-workspaces
monorepo: `client/` (React 18 + Vite + CSS Modules) and `server/` (Express 4 +
Prisma 7 + PostgreSQL 17). Hosted at newt.page, self-hostable via Docker Compose.

**v2.8.1 shipped**: the word of the day is a rail card or a line under the
greeting, both opening one sheet (`components/WordOfDay.tsx`); reading activity
counts `ArticleOpen` (`services/articleOpens.ts`, `lib/articleOpens.ts`), never
the feed's read marks; a Mosaic card keeps its column (`placeMosaic`) and a
picture's frame never changes height. Before that, **v2.8.0**: dark mode is Night (navy, indigo, starlight gold - the
accent id is still `fern`, see `accentLabel`) under the cosmic newt
(`components/NewtMark.tsx`; `npm run brand:assets` derives every icon). The
words of the day are `utils/wordOfDay.ts`, a shipped list. YouTube links
play where they are read (`utils/youtube.ts`), never in stored markup. Ask's
Share is a link and a Public switch; a pending ask never moves a reader who has
left (`visitRef` in ResearchPage), an article address always opens the article
(NewTabPage), and `components/ViewBoundary.tsx` keeps one page's failure, or a
chunk a deploy removed, from blanking the app. The signed-out `/` is a sample
edition rendered by Express. Before that, **v2.7.0**: Explore is a front page for following - starter packs
(`lib/exploreHome.ts`, named by directory entry), "Suggested for you" with its
reason (`utils/exploreSuggest.ts`), posts-a-day on every card, Popular this week
(directory sites only, two-follower floor) and Writers on Newt (the `/recent`
set) from `GET /discover/home`, and a Sites / Writers / Articles search (`?in=`).
Settings is nav · ruled section · preview; Account edits one draft saved once
(`utils/profileDraft.ts`); Appearance adds accent, text size and reduce motion
as root attributes (`utils/appearance.ts`, cached for first paint); settings
writes are queued and optimistic (`hooks/useSettings.ts`). Before that,
**v2.6.0**: Ask is three ruled columns edge to edge under the bar
(chats, the conversation, its sources - the rail only from 1240px), one
composer box with the scope chip and Quick / Deep inside it, a slash menu that
narrows and walks with the keys (`utils/askSlash.ts`), and schedule times shown
and set in local time (`utils/scheduleTime.ts` - the server stores UTC). The
phone's tab bar stays on Ask's home and stands down in a conversation. The
comment composer is one card that grows with the writing, Aa opens a second row
of tools, and a reply docks above the keyboard on a phone. Before that,
**v2.5.0**: Today has four views - Mosaic, Reader, Headlines, Paper -
the same on every screen, switched under the greeting (`utils/feedStyle.ts` maps
every retired name onto them). The views live in `components/TodayViews.tsx`
and draw from one `TodayKit` FeedPanel hands them; Mosaic's sizing is
`utils/mosaicLayout.ts`, Paper's `utils/edition.ts`. Today opens on a welcome
(greeting, favorite chips that filter the page, one lead and three picks from
`utils/todayHighlights.ts`, held for the page's life, and the reading list's
rail), and one All / Unread / Favorites toolbar replaced the filter bar. The
account menu (sign out included) opens upward from the rail's footer; the top
bar has no avatar any more. Before
that, **v2.4.0**: the reading list is a page at `/reading` and the queue is a
sitting - pick a window, it freezes, counts up ("1 of 4 done") and ends with a
finish; the card opens the publisher in a new tab and the flick is right-done,
left-remove; Comment opens Newt's own reader with reading-list chrome (crumb, Keep reading, a dock
with Done and "mark as done when I send"), never an iframe; and marking done is
its own endpoint that stamps opened and marks the feed copies read, so the
profile's activity counts it. `utils/readingSession.ts` is the arithmetic. Before
that, **v2.3.1**: Explore's directory tiles open the site's own `/s/` page -
which now shows a directory site's newest stories even before you follow, from
rows already stored and never fetched on demand - and v2.3.0's preview dialog
went with them. Before that, **v2.3.0**: Settings found its shape (Search and
Appearance are pills of their own, Reading gave up two settings nobody steered
by), Explore gained clickable directory tiles plus shelves (Books, Film & TV,
Music, Food, Travel, AI) with every feed swept first, and Ask became your
context: recency questions get your newest articles, your reading list rides
along as suggestions, and citation cards expand, save and fork. v2.2.1: the
phone's magazine pager is gone - one column of natural-height cards, nothing
clipped - the dock became an island in the shell bar's paper, and it hides while
the reading list room is up. v2.2.0: the phone got a bottom dock, and the
magazine pager's cards scroll their words instead of clipping them. Before that,
v2.1.0 (PR #44): the feed's three views were synced, the app's footer moved to
Settings, and the version check reads the tag's own tree, not just the working
tree's.
[docs/v2-plan.md](docs/v2-plan.md)
is the v2.0 milestone's completed plan - its **Decision log** is still the
record of why things are the way they are, so read it before changing anything
it covers. Keep this paragraph honest when cutting a release: `/release`
checks it.

## Workflows

| Skill | Use it for |
|---|---|
| `/feature <plan item or description>` | Building anything: branch, design, implement, test, document |
| `/check` | The full verification suite. Run it before every commit you'd call done. |
| `/bug-hunt <area>` | Looking for defects in one area, read-only, with a report |
| `/security-audit [diff\|area\|full]` | Dependencies plus a code review against this app's security model |
| `/release <version>` | Version bump, CHANGELOG, README, tag |

## Commands

```bash
npm install                     # root: installs both workspaces
npm run dev                     # server :3001 + client :5173
npm run build                   # server (prisma generate + tsc), then client (tsc + vite + check-html + check-css)
npm test                        # client then server (vitest)
npm run test --workspace=client # or --workspace=server
npm run check:html              # server-rendered pages parse and keep their shape
node scripts/check-css.mjs      # orphaned custom properties, contrast
node scripts/measure-filter-bar.mjs [--filtered]  # the search page's filter bar across widths (needs dev server)
node scripts/check-security.mjs    # mechanical security-model invariants (the CI `policy` job)
node scripts/check-versions.mjs    # the release version agrees in all five places
node scripts/perf-smoke.mjs        # typing budgets on a built client (needs `npm run build --workspace=client`)
npm run test:sec-coverage --workspace=server # coverage floor for the security libs
npm run e2e-smoke --workspace=server         # real app vs real Postgres (needs a disposable DATABASE_URL)
npm run marketing:check         # marketing pages render their screenshots
npm audit                       # same advisory DB as Dependabot (gh CLI isn't installed)
```

### CI (`.github/workflows/ci.yml`)

Every PR and every push to `master` runs: **policy** (the two check scripts
above), **build-test** (the same `npm run build` + `npm test` as `/check`),
**migrations** applied to a real Postgres 17, **e2e** (`server/scripts/e2eSmoke.ts` -
the wired app against real Postgres, exercising every hand-written raw-SQL path),
**coverage-sec** (the floor in `server/vitest.coverage.config.ts`), **docker**
(both images built, not pushed), **perf** (`scripts/perf-smoke.mjs` typing
budgets), and **secrets** (gitleaks over full history). `npm audit` runs daily
on a schedule and reports without blocking PRs. `/check` is this suite run
locally; when the two disagree, trust CI and find out why.

### Gotchas that cost time before

- **Tests on Windows must run from an uppercase drive letter.** If every client
  test fails with `Cannot read properties of undefined (reading 'config')`,
  the shell's cwd is `c:\...` rather than `C:\...`. vite/vitest compare paths
  case-sensitively. In PowerShell: `Set-Location 'C:\Users\danie\dev\newt'; npm test`.
- **Never run `prisma migrate dev` (`db:migrate`).** An early migration was
  edited after it ran, so `migrate dev` offers to reset the database. Write
  migration SQL by hand in `server/prisma/migrations/<YYYYMMDDHHMMSS>_<name>/migration.sql`
  and apply it with `npm run db:deploy --workspace=server`.
- **Root `package.json` has an `allowScripts` allowlist pinned to exact versions.**
  When Prisma, sharp or esbuild change version, update the allowlist too, or
  their install scripts are silently skipped. `overrides` there pins `effect`
  for an advisory, so check it's still needed when Prisma upgrades.
- **npm and the lockfile:** an override isn't applied to a version already in
  `package-lock.json`. A failing `postinstall` (`prisma generate`) rolls back the
  whole install, so use `npm install --ignore-scripts` and then a plain
  `npm install`. Don't hand-edit lockfile entries away, because npm won't backfill them.
- **Commits are SSH-signed with a passphrase-protected key.** If signing fails
  in a non-interactive session, stop and ask the user. Never pass
  `--no-gpg-sign` or `-c commit.gpgsign=false`.
- **New env vars** must be added to `server.environment` in *both*
  `docker-compose.yml` and `docker-compose.truenas.yml`, and to `.env.example`.
  Otherwise they're silently ignored.

## Layout

- `client/src/pages/`: one file per route. Routing is hand-rolled in `App.tsx`
  with `parse*Path` helpers in `client/src/utils/*Url.ts` (no router library).
- `client/src/components/`, `hooks/`, `services/` (API layer), `utils/` (pure helpers, unit-tested).
- `client/src/marketing/`: landing and feature page copy (`sections.ts`) and chrome.
- `server/src/routes/`: one router per resource, mounted in `server/src/app.ts`.
  Route tests are `*.routes.test.ts` beside them.
- `server/src/lib/`: domain logic (feeds, search, SSRF gate, trust, blocks, AI queue).
- `server/prisma/schema.prisma`: the schema. Models carry long comments explaining *why*, so read them.
- `scripts/`: repo-level checks and the screenshot generator (`shots.mjs`).

## Conventions

- **Comments explain why, at length.** The codebase records its reasoning in
  comments: why a column is nullable, why a check lives where it does. Match
  that. Don't write comments that repeat what the code does.
- **Pure logic goes in `utils/` or `lib/` with a co-located `*.test.ts`.**
  Components stay thin. New server behavior gets a route test.
- **UI copy:** labels use US spelling ("Color", "Favorite"). README and marketing
  prose drifted to British ("colour", "favourite"), so write new copy in US
  spelling and fix the British spellings in passages you're already rewriting.
  Use sentence case and the ` · ` separator.
- **CHANGELOG.md** is where the reasoning for each release lives. Entries start
  with `## vX.Y.Z - <a sentence about what changed for the reader>`, then the
  date in bold, then paragraphs that open with a bold sentence saying what
  changed and go on to explain why. Read the last two entries before writing one.
- **Version numbers** are in `client/package.json`, `server/package.json`, the two
  workspace entries in `package-lock.json`, and "Current release" in `README.md`.
  The client shows it via `__APP_VERSION__` (from `client/vite.config.ts`). `/release` does all of this,
  and CI's policy job fails if they ever disagree (`scripts/check-versions.mjs`).
- **Screenshots** are generated (`npm run seed-showcase --workspace=server`, then
  `npm run shots`), not captured by hand.
- Branch per feature off `master` (the trunk - release branches are cut from it
  and merged back). Never commit directly to `master`.
- **Git history is the operator's.** The agent prepares the branch and the
  working tree, makes the change and runs the checks, then hands back the exact
  commands to run - the commit with its message, the push, the PR - instead of
  executing them. Branch creation and `switch` stay with the agent, because the
  work needs somewhere to live; `commit`, `push`, `tag` and pull requests are
  the operator's to run, unless they name that one command in the moment.
  `/feature` and `/release` hand back the same way: a list of commands, not a
  push.
- **Changes that touch the security model get a review pass, not just tests.**
  If a diff touches `server/src/middleware/auth.ts`, `lib/safeFetch.ts`,
  `lib/isSafeUrl.ts`, `lib/blocks.ts`, `lib/commentVisibility.ts`,
  `lib/rateLimit.ts`, `lib/trust.ts`, `lib/htmlEscape.ts` or
  `client/security-headers.conf`, run `/security-audit diff` before opening the
  PR and put its report in the PR description. The mechanical invariants are
  enforced by `scripts/check-security.mjs`; the audit is the judgment half, and
  the two are complementary - neither replaces the other.

## Security model (don't weaken it without saying so)

- **Every server-side fetch of a user-supplied URL goes through `lib/safeFetch.ts`**
  (`isSafeUrl` / `makeSafeAgent` in `lib/isSafeUrl.ts`). Redirects are re-checked
  at each hop. The private-network exceptions are allowlisted hosts:
  `OPERATOR_LLM_PRIVATE_HOSTS` in the environment, plus the panel-managed
  `LlmPrivateHost` table (Admin → AI → Models → Private hosts — exact-host
  match, audited writes; see `lib/llm/privateHosts.ts` and the v2-plan Decision
  log for the decision that put the second one there).
- Routes use `requireAuth` / `optionalAuth` / `requireAdmin` from `middleware/auth.ts`.
  A new router without one is public, so make sure that's intended.
- Writes are rate-limited per account (`lib/rateLimit.ts` `perUserLimiter`) and auth per IP.
  Throughput scales with trust level (`lib/trust.ts`).
- Visibility tiers and mutual blocks (`lib/blocks.ts`, `lib/commentVisibility.ts`)
  are applied after ranking, in one place. Search must not leak private rows.
- User HTML is sanitized with `sanitize-html` server-side. Server-rendered pages
  escape through `lib/htmlEscape.ts`.
- Secrets: refresh tokens are stored hashed. TOTP secrets and AI keys are
  sealed with AES-256-GCM under `LLM_KEY_SECRET`. Never log any of them.
- The CSP is in `client/security-headers.conf`. An inline script needs its hash
  regenerated (`npm run csp:hash`).
- The public shared-explore route (`/e/<id>`) has no code path to a model. Keep it that way.
- The mechanically decidable ones above are **enforced, not just written down**:
  `scripts/check-security.mjs` runs in CI on every PR - the SSRF gate, router
  auth guards, unsafe raw-SQL forms, HTML-sink counts, migration destructiveness
  and env-var wiring. Growing an allowlist inside that script is a security
  decision; say why in the PR. The judgment half (IDORs, enumeration,
  reachability) stays with `/security-audit`.
