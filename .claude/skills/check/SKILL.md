---
name: check
description: Run Newt's full verification suite - typecheck/build, client and server tests, HTML and CSS checks, dependency audit, and optional browser checks - and report pass/fail per step. Use before calling any change done, before a commit, or when asked to "check", "verify" or "run the tests".
argument-hint: "[quick | full]"
---

# Newt checks

Mode: $ARGUMENTS. `quick` runs steps 1-3. The default runs steps 1-5. `full`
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
| 3 | Stray references | `git diff --name-only master...HEAD` and read the diff for `console.log`, `debugger`, `.only(`, `TODO` added in this branch | none added without a reason |
| 4 | Dependency audit | `npm audit` | 0 high/critical. Moderate and low are listed with a reason if left |
| 5 | Lockfile health | `npm ls --all >/dev/null` | no `invalid`, `missing` or `extraneous` |
| 6 | Filter bar (full) | dev server running, then `node scripts/measure-filter-bar.mjs` and `--filtered` | no wrap or overflow at any width |
| 7 | Marketing (full) | `npm run marketing:check` | every page renders its shots |
| 8 | Migrations (full, needs DB) | `npx prisma migrate status` in `server/` | up to date, no drift |

For step 6, start the dev server with `npm run dev` in the background and stop
it afterwards. If Postgres isn't available, mark steps 6-8 **skipped (no
database)**. Don't mark them passed.

## Report format

```
/check (mode) on <branch> @ <short sha>
✓ build            12.3s
✓ tests            client 46 files / 683 · server 59 files / 881
✗ audit            1 high: <package> <advisory> (via <path>)
– filter bar       skipped (no dev server)
```

Then, for each failure: the relevant error lines (not the whole log), whether
the failure is new on this branch (compare against `master` if unsure), and a
suggested fix. Finish with one line: **ready** or **not ready**.
