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

- Start from an up-to-date `master` - the trunk (release branches are cut from
  it and merged back; there is no standing `v2` anymore):
  `git switch master && git pull --ff-only && git switch -c feat/<short-name>`.
- Check `git status` first. Don't carry someone else's uncommitted changes onto
  the new branch.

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

## 6. Review your own diff

Read `git diff master...HEAD` the way a stranger would - you wrote it, so you
know what it means; the reviewer won't. Look for the leftovers: debug output,
half-finished renames, a test that asserts less than it claims, a comment that
explains the change instead of the code.

- **Security blast radius:** if the diff touches `server/src/middleware/auth.ts`,
  `lib/safeFetch.ts`, `lib/isSafeUrl.ts`, `lib/blocks.ts`,
  `lib/commentVisibility.ts`, `lib/rateLimit.ts`, `lib/trust.ts`,
  `lib/htmlEscape.ts` or `client/security-headers.conf`, `/security-audit diff`
  is **required**, and its report goes in the PR description. This is the rule
  in CLAUDE.md; CI enforces only the mechanical half.
- If `scripts/check-security.mjs`'s allowlists grew because of this change
  (a new public router, a new HTML sink, a new fetch that skips the gate), that
  growth is part of the diff to justify - in the report or the PR, not in
  silence.

## 7. Document

- Tick the checkbox(es) in `docs/v2-plan.md`. Add a row to the **Decision log**
  for any choice a future reader would ask about.
- Update `README.md` if a user-visible feature, env var, command or the project
  structure changed.
- Leave CHANGELOG alone. It's written once per release by `/release`, from the
  plan and the decision log.
- New env var: add it to both compose files, `.env.example` and the README table.

## 8. Hand back

Summarize what changed, the files, how it was verified (paste the check
results), and anything left undone or deferred. Offer to commit. The commit
message is a summary line plus a why paragraph, ending with the attribution
line. Don't push unless asked.
