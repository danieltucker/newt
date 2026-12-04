---
name: bug-hunt
description: Hunt for real defects in one area of Newt (a feature, route, component or the current branch diff) and report verified findings with reproduction steps. Read-only - fixes only on request. Use when asked to look for bugs, find problems, or sanity-check an area.
argument-hint: <area, e.g. "feed filters", "server/src/routes/readingList.ts", "branch">
---

# Bug hunt

Area: $ARGUMENTS. If that's `branch` or empty, use the diff `git diff master...HEAD`.

This is read-only. Report findings and don't fix them unless the user asks.

## 1. Map the area

- List the files involved: route → lib → schema model, and component → hook →
  service → route.
- Read the long comments. They often state the invariant a bug would break
  (for example "nothing is inserted while you are reading", "counts are against
  the narrowed query", "a system shelf cannot be deleted").
- Write the invariants down as a short list. They are what you test against.

## 2. Look where this codebase's bugs have been

The CHANGELOG is a record of past bugs. Search it for the area
(`grep -n -i "<keyword>" CHANGELOG.md`) and check that each fix still holds and
hasn't regressed. Patterns that have come up before:

- **Stale state across tabs and devices.** A new tab stays open for hours, so
  data fetched once at mount goes stale. Look for a missing re-fetch on open or
  focus, and versioned writes that overwrite newer data.
- **Counts vs. what's shown.** Unread counts and "N remaining" must be computed
  against the same filters as the list.
- **Scroll containers.** A scroll box with no bounded height swallows wheel
  events (v1.27.2). Check narrow, dropdown and phone layouts.
- **Layout at widths.** The filter bar must never wrap. Overlays and menus
  overlapping.
- **Ownership checks.** Look for update/delete by id without `userId` in the
  `where`, and for `findUnique` followed by an action with no owner check.
- **Visibility leaks.** Search results, counts, site pages or notifications that
  include rows the viewer can't see (private tier, blocked users, drafts).
- **Races.** Look for double submits, concurrent position reorders, and
  check-then-create without a unique constraint.
- **Dates and time zones.** Look for "today" boundaries, relative times and
  server-vs-client clocks.
- **Empty, first-run and error states.** New account, zero feeds, a feed that
  404s, an article with no cover.

## 3. Verify every candidate

A finding only counts if you can show it. For each one, do at least one of:

- Write a failing test (vitest, next to the code). That's the best evidence;
  leave it uncommitted and mention it.
- Trace the exact path through the code with file:line references and concrete
  input values.
- Reproduce it in the running app (the `run` skill).

Drop anything you can't verify, or list it separately under "unverified
suspicions" with what would confirm it.

## 4. Report

Rank findings most severe first:

- data loss / security
- wrong data shown
- broken interaction
- cosmetic

For each finding give:

- **Where:** `file:line`
- **What:** one sentence
- **Repro:** concrete steps or inputs
- **Evidence:** a failing test name or a code trace
- **Suggested fix:** one or two lines

Finish with the invariants you checked that held, so the user knows what was
covered as well as what was found.
