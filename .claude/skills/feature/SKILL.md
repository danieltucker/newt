---
name: feature
description: Build a feature or plan item in Newt end to end - branch, design check, implement with tests, run the checks, update docs and the v2 plan. Use when asked to add, build, implement, change or remove product behavior.
argument-hint: <plan item, e.g. "Phase 2 favorites band", or a description>
---

# Adding a feature to Newt

The task: $ARGUMENTS

## 1. Locate it

1. Read `docs/v2-plan.md` and find the matching checkbox(es). If nothing
   matches, say so and ask whether it belongs in the plan before building it.
   Unplanned work is fine, but it should be a deliberate choice.
2. Check the plan's **Open questions**. If this item depends on one that has no
   answer yet, stop and ask the user. Don't pick an answer quietly.
3. Read the code it touches. The Prisma model comments and the long comments at
   the top of routes and components explain constraints that aren't obvious
   from the code. Find the existing pattern for this kind of change (a similar
   route, modal or filter) and follow it.

## 2. Branch

- Start from the release branch (`v2`), not `master`: `git switch v2 && git switch -c feat/<short-name>`.
- Check `git status` first. Don't carry someone else's uncommitted changes onto the new branch.

## 3. Say the design before writing it

In a few lines, state:

- the data change (columns, migration name)
- the API change (method, path, auth guard, rate limit)
- the UI change (which component, where it appears)
- what gets deleted

Then check it against the security model in `CLAUDE.md`. For anything
non-trivial, or anything that removes user data, show this to the user before
going further.

## 4. Implement

- **Schema:** edit `server/prisma/schema.prisma` with a comment explaining why.
  Hand-write `server/prisma/migrations/<YYYYMMDDHHMMSS>_<name>/migration.sql`.
  Never use `prisma migrate dev`. Migrations must not destroy data in v2.0:
  stop reading old columns and tables instead of dropping them.
- **Server:**
  - Put logic in `server/src/lib/` and keep routes thin.
  - Every route gets an auth guard and, for writes, a `perUserLimiter`.
  - Server-side fetches of user URLs go through `safeFetch`.
- **Client:**
  - Put pure logic in `client/src/utils/` with a test.
  - Use the CSS Modules and tokens in `styles/tokens.css`, never hard-coded
    colors.
  - New routes need a `parse*Path` helper in `utils/*Url.ts` plus a test, and
    wiring in `App.tsx`.
- **Removal:** grep for every reference, including tests, `Console.tsx` commands,
  `searchUrl.ts`, `railPlaces.ts`, settings sections, marketing copy and
  `seedShowcase.ts`. Delete dead code instead of commenting it out.

## 5. Test

- Add or update `*.test.ts` / `*.routes.test.ts` next to the code. Route tests
  cover the unauthenticated case, another user's resource, and validation errors.
- Run `/check`. Don't call the work done while any part of it fails. If a
  failure predates your change, prove that (for example on `git stash` or a
  worktree at the base) and say so.

## 6. Document

- Tick the checkbox(es) in `docs/v2-plan.md`. Add a row to the **Decision log**
  for any choice a future reader would ask about.
- Update `README.md` if a user-visible feature, env var, command or the project
  structure changed.
- Leave CHANGELOG alone. It's written once per release by `/release`, from the
  plan and the decision log.
- New env var: add it to both compose files, `.env.example` and the README table.

## 7. Hand back

Summarize what changed, the files, how it was verified (paste the check
results), and anything left undone or deferred. Offer to commit. The commit
message is a summary line plus a why paragraph, ending with the attribution
line. Don't push unless asked.
