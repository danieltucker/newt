---
name: security-audit
description: Security audit for Newt - dependency advisories (Dependabot/npm audit) plus a code review against this app's security model (auth guards, ownership, SSRF gate, visibility/blocks, XSS, rate limits, secrets, CSP). Use when asked for a security check, audit, Dependabot check, or before a release.
argument-hint: "[diff | <area> | full | deps]"
---

# Security audit

Scope: $ARGUMENTS.

- `diff` (the default) means `git diff master...HEAD`.
- `deps` means part A only.
- `full` means the whole server plus the client's HTML sinks.

The audit doesn't change code. It produces a report. Dependency fixes are the
exception: they're mechanical and may be applied in part A, but on a branch and
only after showing the plan.

Run `node scripts/check-security.mjs` before starting. The mechanically
decidable invariants - the SSRF gate, router auth guards, unsafe raw-SQL forms,
HTML-sink counts, migration destructiveness, env-var wiring - are enforced by
that script in CI now, so a pass there means part B can spend its attention on
judgment. If the script's allowlists grew on this diff (a new public router, a
new sink, a fetch that skips the gate), review that growth as a finding.

## A. Dependencies

1. `npm audit` (and `npm audit --json` for paths). Dependabot reads the same
   GitHub Advisory Database. `gh` isn't installed, so alerts can't be pulled
   directly.
2. For each advisory, check whether the vulnerable code is reachable. Is it a
   runtime dependency of `server`, a runtime dependency of the `client` bundle,
   or dev/test only? Severity in the report is advisory severity adjusted for
   reachability.
3. Fix in this order:
   - in-range update (`npm audit fix`)
   - bump the direct dependency
   - a root `overrides` entry
   
   Never use `npm audit fix --force`, which downgrades major versions. When
   Prisma or another `allowScripts` package changes version, update the
   allowlist.
4. Verify with `/check`, then `npm audit` reporting 0, and `npm ls --all` clean.

## B. Code review against the security model

Read `CLAUDE.md` → *Security model* first. For each changed or in-scope route
and lib function, go through:

**Access**
- [ ] The router has `requireAuth`, `optionalAuth` or `requireAdmin`. A public
      route is intentional and says why in a comment.
- [ ] Every read, update and delete by id scopes to the owner (`userId` in the
      `where`) or checks ownership before acting. Look for IDOR via a
      nested id (a folder id belonging to someone else, used to file your own item).
- [ ] Admin-only data isn't reachable through a non-admin route, a search
      corpus or a server-rendered page.

**Visibility**
- [ ] Search, counts, site pages, hubs, sitemaps, feeds (`.xml`) and
      notifications apply the visibility tiers and mutual blocks. Check drafts,
      private explores and banned users.
- [ ] Unauthenticated endpoints (public feed, events, shared explores) can't be
      used to enumerate users or tell what a specific user subscribes to. On a
      small instance, aggregates leak individuals too.

**Input and output**
- [ ] Request bodies are validated for type, length and enum membership. Size
      limits are in place (see `settingsBodyLimit.routes.test.ts`).
- [ ] User HTML goes through `sanitize-html` on the server. Server-rendered
      pages use `escapeHtml` / `escapeXml` / `jsonLdScript`. Client: no
      `dangerouslySetInnerHTML` on unsanitized data, and `href` values from
      users are restricted to `http(s):`.
- [ ] No raw SQL built from strings. Check `$queryRawUnsafe` and template
      `$queryRaw` with interpolated identifiers.

**Outbound requests (SSRF)**
- [ ] Every fetch of a user-influenced URL uses `safeFetch` / `makeSafeAgent`.
      This includes feeds, favicons, article text, discovery, OPML import, AI
      endpoints and image proxying. A bare `fetch(` or `http.get(` on such a
      URL is a finding.

**Abuse**
- [ ] Writes have `perUserLimiter`, and unauthenticated endpoints have per-IP limits.
      Anything that triggers outbound fetches or model calls is limited more
      tightly.
- [ ] Analytics or event ingestion can't be used to fill the database: check
      batch size, rate and retention.

**Secrets and sessions**
- [ ] No secrets, tokens, API keys or TOTP secrets in logs, error messages,
      `ErrorLog` rows, API responses or the admin audit metadata.
- [ ] Cookies are `httpOnly` and `secure` behind `COOKIE_SECURE`. Refresh
      rotation is still intact. JWT secrets come from the environment only.
- [ ] Shared-explore (`/e/<id>`) still has no path to a model.

**Client and headers**
- [ ] CSP in `client/security-headers.conf`: any new inline script has a hash
      (`npm run csp:hash`). Don't add third-party origins without a reason in
      the report.
- [ ] `target="_blank"` external links use `rel="noopener noreferrer"`.

**Config**
- [ ] New env vars default to the safe value and are in both compose files.

## Report

Group findings as **Critical / High / Medium / Low / Info**. For each:

- `file:line`
- what an attacker does, as a concrete request or input
- the impact
- the fix

Then list **Checked and OK** (the checklist items that passed, briefly), and
**Dependencies** (before → after counts). If asked to fix, do it through
`/feature` on its own branch, highest severity first, with a regression test for each.
