# Newt

A visual RSS reader (formerly a new-tab / bookmark dashboard). npm-workspaces
monorepo: `client/` (React 18 + Vite + CSS Modules) and `server/` (Express 4 +
Prisma 7 + PostgreSQL 17). Hosted at newt.page, self-hostable via Docker Compose.

**Current work: v2.0. Read [docs/v2-plan.md](docs/v2-plan.md) before starting any
feature.** It has the phases, the checkboxes, the open questions and the decision log.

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
node scripts/measure-filter-bar.mjs [--filtered]  # feed control bar across 18 widths (needs dev server)
npm run marketing:check         # marketing pages render their screenshots
npm audit                       # same advisory DB as Dependabot (gh CLI isn't installed)
```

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
  The client shows it via `__APP_VERSION__` (from `client/vite.config.ts`). `/release` does all of this.
- **Screenshots** are generated (`npm run seed-showcase --workspace=server`, then
  `npm run shots`), not captured by hand.
- Branch per feature off the current release branch (`v2` for now). Never commit
  directly to `master`.

## Security model (don't weaken it without saying so)

- **Every server-side fetch of a user-supplied URL goes through `lib/safeFetch.ts`**
  (`isSafeUrl` / `makeSafeAgent` in `lib/isSafeUrl.ts`). Redirects are re-checked
  at each hop. The only private-network exception is `OPERATOR_LLM_PRIVATE_HOSTS`.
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
