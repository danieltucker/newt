---
name: check
description: Run Newt's full verification suite - typecheck/build, client and server tests, the security-policy and version-sync scripts, HTML and CSS checks, the security-lib coverage floor, dependency audit, and optional browser checks - and report pass/fail per step. Use before calling any change done, before a commit, or when asked to "check", "verify" or "run the tests".
argument-hint: "[quick | full]"
---

# Newt checks

Mode: $ARGUMENTS. `quick` runs steps 1-4. The default runs steps 1-7. `full`
runs everything, including the browser checks.

Run from the repo root **with an uppercase drive letter** (PowerShell:
`Set-Location 'C:\Users\danie\dev\newt'`). With `c:\`, every client test fails
on `reading 'config'`. That's an environment problem, not a code problem.

Run each step even if an earlier one fails, so the report is complete. Don't
fix anything during a check run. Report first.

| # | Step | Command | Passes when |
|---|---|---|---|
| 1 | Build + typecheck | `npm run build` | exit 0. Includes `tsc` for both workspaces, `check-html` and `check-css` |
| 2 | Tests | `npm test` | all client and server files pass. Record the counts |
| 3 | Security policy | `node scripts/check-security.mjs` and `node scripts/check-versions.mjs` | all checks pass. The same scripts run in CI's `policy` job - a local pass here means CI won't surprise you |
| 4 | Stray references | `git diff --name-only master...HEAD` and read the diff for `console.log`, `debugger`, `.only(`, `TODO` added in this branch | none added without a reason |
| 5 | Dependency audit | `npm audit` | 0 high/critical. Moderate and low are listed with a reason if left |
| 6 | Lockfile health | `npm ls --all >/dev/null` | no `invalid`, `missing` or `extraneous` |
| 7 | Security coverage floor | `npm run test:sec-coverage --workspace=server` | thresholds met. Same run as CI's `coverage-sec` job |
| 8 | Filter bar (full) | dev server running, then `node scripts/measure-filter-bar.mjs` and `--filtered` | no wrap or overflow at any width |
| 9 | Marketing (full) | `npm run marketing:check` | every page renders its shots |
| 10 | Migrations (full, needs DB) | `npx prisma migrate status` in `server/` | up to date, no drift |

For step 8, start the dev server with `npm run dev` in the background and stop
it afterwards. If Postgres isn't available, mark steps 8-10 **skipped (no
database)**. Don't mark them passed. Step 7 needs no database - it runs the
normal suite with coverage over the security libs.

## Report format

```
/check (mode) on <branch> @ <short sha>
✓ build            12.3s
✓ tests            client 46 files / 683 · server 59 files / 881
✓ policy           security 6/6 · versions agree on v2.0.0
✗ audit            1 high: <package> <advisory> (via <path>)
✓ coverage-sec     lines 93.2% (floor 88)
– filter bar       skipped (no dev server)
```

Then, for each failure: the relevant error lines (not the whole log), whether
the failure is new on this branch (compare against `master` if unsure), and a
suggested fix. Finish with one line: **ready** or **not ready**.
