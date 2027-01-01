# Newt v2.0 plan

**Status:** release candidate · **Target version:** 2.0.0 · **Branch:** `v2` (feature branches off it)

## The idea

Newt stops being a bookmark manager with a feed attached and becomes a **solid,
visual RSS reader**. Everything in this release serves one of two things:

1. **Onboarding.** A visitor who isn't signed in should see what Newt *is* (a
   feed of good writing) before being asked to sign up, and signing up should
   be the obvious next step.
2. **Everyday use.** Signed in, the unit of the app is a **site** you follow,
   not a bookmark you keep. You file sites into folders and favorite the ones
   that matter, and favorites get more of the page.

Notes, the reading list, posts, profiles and the AI features all stay as full
features. They move further down the marketing pages, and none of them are
removed or hidden.

## How to use this file

Each phase below is a group of checkboxes. Work goes through the `/feature`
workflow (`.claude/skills/feature/SKILL.md`), which reads this file, works one
checkbox or a small group, and ticks it off in the same PR. Decisions made
along the way go in **Decision log** at the bottom, so the reasoning is in one
place when the CHANGELOG entry gets written.

Phases are ordered by dependency, not by size. Phase 1 changes the data model
the rest of the app reads, so it goes first.

---

## Phase 0 · Groundwork

- [x] Commit the dependency audit fixes on `deps/audit-fixes` and merge them to
      `master` (shipped as v1.28.1, PR #22)
- [x] Create a `v2` branch from `master`
- [x] `.github/workflows/ci.yml` runs on every PR and on pushes to `master`/`v2`,
      with four jobs:
  - build + test
  - every migration applied to an empty Postgres 17 (verified locally: all 62
    apply cleanly)
  - both Docker images built without pushing
  - `npm audit --audit-level=high`
- [x] Dependabot version updates (`.github/dependabot.yml`): npm with minor/patch
      grouped weekly, GitHub Actions, and the Docker base images
- [x] Replace `ts-node-dev` with `tsx` (server `dev` script and the scripts that
      use `ts-node`). `ts-node-dev → rimraf → glob ≤14.0.5` carries a moderate
      advisory (GHSA-c6wh-w8c3-cv3g, 2026-12-04) with no fix upstream. It's
      dev-only and CI audits at high, so it doesn't block anything.
- [x] Docker images and CI moved from `node:20` (end of life April 2026) to `node:26` (LTS)
- [x] Claude workflow files: `CLAUDE.md`, plus the `/feature`, `/check`, `/bug-hunt`,
      `/security-audit` and `/release` skills
- [x] Answer the open questions (all settled; see Decision log)

## Phase 1 · Sites replace bookmarks

The groundwork is already there. `FeedSubscription` is a followed site, and
`FeedFolder` is a folder of them (the UI calls them "categories"). Bookmarks
(`Bookmark` + `Folder`) are a separate system that sits next to it. v2 makes
the feed side the only side.

Three PRs, each leaving the app working: 1a only adds, 1b switches the UI over,
1c deletes.

### 1a · Server groundwork (additive)

- [x] Migration `20261204120000_site_favorites`. It adds to `FeedSubscription`:
  - `favorite Boolean @default(false)` and `favoritedAt DateTime?`, with an
    index on `(userId, favorite)`
  - `color String?`. Null means "derive from the domain", the way bookmark
    tints are derived today. A color someone picked for a bookmark carries
    over to the site.
  - `siteDomain String?`: the site a subscription is shown as (favicon, tint,
    `/s/<domain>`). Feeds are often hosted elsewhere, so the feed URL's host
    is only the fallback.

  It also adds `Notification.body` and a `system_notice` type, for the
  migration's notice.
- [x] `PATCH /api/v1/feeds/:id` accepts:
  - `favorite`, which stamps `favoritedAt` only when it actually changes
  - `color` (`#RRGGBB` or null)
  - `siteDomain`
- [x] `resolveFeedUrl` returns a machine-readable `reason` beside its message:
      `invalid`, `private-address`, `no-host`, `unreachable`, `no-feed` or
      `empty`. `resolveSafeAgent` gained a matching `kind`, so a missing
      domain (permanent) and a failing resolver (temporary) are no longer the
      same failure.
- [x] **Sites must have a feed, on every way in** (`lib/siteAddress.ts`):
  - `POST /feeds`, `POST /feeds/batch` (OPML import, first-run picker) and the
    URL change in `PATCH /feeds/:id` all resolve the address to a real feed.
    The exception is an address the server vouches for: one in the suggested
    directory, or a feed this instance already polls successfully. Those skip
    the fetch, but never the address check or the blocklist.
  - `skipValidation` from the client is no longer read
  - Batch resolves six at a time and reports failures per URL
  - Fixed along the way: re-pointing a site skipped the blocklist and the
    canonical duplicate check. Both now apply.
- [x] `GET /feeds` returns each subscription's unread count, so the sidebar
      doesn't need the bookmark badge cache (`syncBookmarkBadges`)
- [x] Migration script `server/src/scripts/migrateBookmarksToSites.ts`, with
      its decisions in `lib/bookmarkMigration.ts`, unit-tested. It lives under
      `src/` because the production image only contains what the build
      compiled; `server/scripts/` isn't part of that.
  - Local: `npm run migrate-bookmarks --workspace=server -- --dry-run`
  - Production: `docker compose exec server node dist/scripts/migrateBookmarksToSites.js --dry-run`
  - `--dry-run` writes nothing, `--user <name>` limits it to one account, and
    it prints a per-user report
  - It's idempotent: converted and removed bookmarks are deleted, so a re-run
    only sees what's left
  - Bookmark with a feed → site:
    - filed into the site folder with the same name (case-insensitive), or a
      new one using the bookmark folder's color
    - `pinned` → `favorite`
    - a chosen tint carries over to `color`
    - if the site is already followed, it's merged into that site, which is
      never un-favorited or recolored
  - Bookmark with no feed: **deleted**. That covers `no-feed`, `empty`,
    `no-host`, `private-address` (NAS, router, `localhost`) and blocked domains.
  - Bookmark that couldn't be reached: **kept** and retried on the next run.
    `--final` deletes whatever is still unreachable, and it's the run made
    before v2.0.1. A bookmark with no recorded outcome is never deleted.
  - One `system_notice` per affected user per run, listing what became a site
    and what was removed (name, domain, reason)
  - Discovery runs one site at a time with a pause between sites, and repeated
    addresses are looked up once
  - **Tried on a copy of the dev database:**
    - 95 bookmarks became 33 sites, 54 were removed and 8 were kept, in about
      3 minutes
    - The real run, the re-run (which saw only the 8 kept) and the notices all
      checked out
    - Take a `pg_dump` before the production run anyway
- [ ] Drop `Bookmark` and `Folder` in **v2.0.1, not v2.0**. `server/Dockerfile`
      runs `prisma migrate deploy` at container start, so a drop migration in
      v2.0 would run before the script could read the tables. Deploy order:
      v2.0 → `pg_dump` → dry run → real run → re-run → `--final` → v2.0.1.

### 1b · Client switches to sites

- [x] **Sidebar** (`SiteSidebar`, formerly `FolderSidebar`, plus `ShellRail`)
      shows folders of sites, using the same favicon tiles with their tints
      and a quiet unread count. The group is labelled "Sites".
  - Favorites fill the tile grid at the top, in the order they were favorited
  - **A folder row shows only its dot and name.** The **+** button and the
    expand chevron are gone. The **···** menu floats over the end of the row
    on hover (always visible on touch).
  - **Clicking a folder expands it in place.** Clicking a site opens the
    website. The site's **···** menu holds Favorite/Unfavorite, Edit…, Site
    page and Unfollow, and moving a site is done in Edit.
  - An **Unfiled** group appears when sites have no folder
  - Drag reorders folders, and sites within a folder (new `PUT /feeds/reorder`)
  - Empty state (nothing followed): Add a site and Import OPML
- [ ] Drag a site *between* folders. Deferred: moving is in the Edit dialog
      for now. Nested dnd-kit contexts across folders is its own piece of work.
- [x] **"Folder" replaces "Category"** in the UI: the filter bar, the feed
      manager and "Uncategorised" (now "Unfiled"). Code and API names
      (`feedFolderId`) are unchanged.
- [x] **"Follow a site" replaces "Add a link"** (`AddSiteModal`): paste an
      address, choose a folder, optionally favorite it. If there's no feed,
      it shows the server's reason and saves nothing. *There's no separate
      preview step: pressing Follow is the check.*
- [x] **Edit site** (`EditSiteModal`): name, where it opens, feed address,
      color, folder, favorite, unfollow
- [x] The follow button (`FollowBlogButton`, `routes/blogs.ts` follow)
      subscribes to the person's blog, optionally in a folder, with the site
      pointing at their profile. It no longer creates a bookmark tile.
- [x] **OPML import and export** (`ImportOpmlModal`, `utils/opml.ts`).
      *Correction: the plan said this already existed in Settings. It didn't,
      so it was built here.*
  - Reached from the sidebar footer, its empty state, and Settings → Advanced
  - Outlines become folders, `htmlUrl` sets where a site opens
  - Imports 50 at a time with progress, and reports each skipped feed with
    its reason
- [x] Console: `add site` follows a site (and shows the server's reason when
      there's no feed). `folder <name>` opens that folder in the sidebar.
- [x] The notification bell renders `system_notice` as "Newt" plus its body,
      as plain text
- [x] Empty favorites say how to favorite a site
- [x] Search: the Bookmarks tab is now **Sites**, the sites you follow,
      searched locally. Old `?kind=bookmarks` links land on it.
- [x] Settings:
  - the bookmark layout picker is gone
  - "Bookmarks" open-mode is now "Sites" (still stored as `bookmarkOpenMode`)
  - the bookmarklet reads "Follow This Site" and still sends `add-bookmark`,
    so ones already dragged out keep working
- [x] Dead client code deleted:
  - components: `BookmarksGrid`, `SiteTile`, `AddLinkTile`, `FeedOfferPrompt`,
    `ImportBookmarksModal`
  - hooks: `useBookmarks`, `useFolders`
  - utils: `parseBookmarks`

  This happened here rather than in 1c because nothing referenced them once
  the sidebar switched.
- [x] **Checked in the running app** (scratch copy of the dev database, after
      the migration, signed in as `maren`). These all worked:
  - the sidebar, expanding folders, the row hover
  - the menu and favoriting
  - the folder-row `···`
  - the "No RSS or Atom feed found" error in Follow a site

### 1c · Remove bookmarks (server side and leftovers)

- [x] Server:
  - deleted `routes/bookmarks.ts`, `routes/folders.ts` (and their tests and
    `app.ts` lines), `GET /feeds/importable`, `syncBookmarkBadges` and the
    unused `feedUnreadCount`
  - read-state responses carry `sites` only
  - unfollowing a person no longer touches bookmarks
  - `bookmarkLayout` is gone from settings
- [x] Feed manager: the "From your bookmarks" tab and its props are gone
- [x] Server search: no bookmark corpus existed there; the Sites tab is local (1b)
- [x] `routes/sites.ts`:
  - the bookmark block is gone; each subscription reports `favorite`, and the
    page shows a Favorite badge
  - a site now also belongs to a domain through `siteDomain`, so a FeedBurner
    feed filed as The Atlantic shows on The Atlantic's page
- [x] Admin: stats, the 90-day chart, the user table and the deletion audit
      count sites and site folders (`sites`, `siteFolders`)
- [x] `seedShowcase.ts`: four folders of sites that all publish feeds (URLs
      from the migration dry run), five of them favorites. The Daily folder
      of app launchers is gone, as it is for everyone after migration.
- [x] A followed person's site shows their avatar (`iconUrl` from `GET /feeds`,
      origin-checked with `parseBlogFeedUrl`, banned users excluded)
- [x] Client types: `Bookmark`, `Folder`, `ImportableFeed`, `SiteBookmark` gone;
      `feedLabel` no longer takes a bookmark list
- [x] `grep -ri bookmark` now finds only:
  - the migration and its script, and the schema models waiting for v2.0.1
  - `bookmarkOpenMode` and the bookmarklet
  - history comments that explain v2
  - the save button's "bookmark" glyph
  - browser-bookmark wording
  - marketing copy, which Phase 4 rewrites
- [x] **Found by the first CI run, fixed here: IPv6 literals and the SSRF guard.**
  - `isSafeUrl` passed `[::1]`-style hostnames to `dns.lookup` brackets and
    all. Linux's resolver refuses those, so production rejected every IPv6
    literal (failing closed); Windows resolves them, so it never showed in
    development.
  - Stripping the brackets exposed a second problem: the URL parser writes
    `[::ffff:127.0.0.1]` as `::ffff:7f00:1`, and `isPrivateIp` only
    recognised the dotted form.
  - It now judges the address bits, unwrapping mapped, translated, compatible
    and NAT64 forms.
  - `isSafeUrl.linux.test.ts` stands in for glibc so this fails on Windows too.
- [ ] Not reproduced, worth a look: one run logged a React duplicate-key
      warning in `FeedPanel`, right after the migration had fetched five new
      feeds

## Phase 2 · Favorites get more of the page

- [x] **Star controls:**
  - site rows (the ··· menu, 1b)
  - site pages (the Favorite badge is a toggle)
  - article cards: the byline star is gold on a favorite's cards and appears
    on hover on others; one click favorites the source site

  The cards read favorite status from the shared site list, so favoriting
  anywhere updates every card from that site at once.
- [x] **Today: "New from your favorites"** (`FavoritesBand`): up to six of the
      newest unread articles from favorite sites, as cover cards between the
      reading list and the river.
  - Opening one marks it read and takes it out of the band
  - It renders nothing when there are no favorites or nothing unread
  - The river still lists the same articles: the band is a shortlist, not a
    separate feed
- [x] In the river, a favorite site's articles get a gold star and byline. In
      magazine layout an article with artwork always qualifies for the wide
      feature card, at half the usual spacing.
- [x] **One ★ Favorites group** leads the filter bar (decision log): sites then
      tags, each with an "All" row.
  - "All favorite sites" scopes the query on the server (`favorites=1`, also
    on mark-all-read and the new-arrivals count), so Unread and "Load more"
    count against favorites
  - Single sites and tags drive the existing Site and Topic filters
  - The tag toggle moved here from Topic; starring tags stays in Topic
  - Logic in `utils/favoritesFilter.ts`, tested
- [x] The filter bar fits four groups:
  - `EXPAND_MAX_GROUPS` is 4, and a fourth group needs 100px more before the
    row spreads out
  - `measure-filter-bar.mjs` (plain and `--filtered`): one line at every
    width, nothing overflowing
  - The four chips spread out from a 1200px window; narrower windows fold into
    Filters as before
  - The script's selector had gone stale when the bar moved into
    `FeedFilterBar` (`_filterBox_` → `_frame_`); fixed here
- [x] **Checked in the running app** (scratch copy, `maren` with four favorites):
  - the band, the menu with its sections, and favorites-only
  - **Bug caught there:** picking "All favorite sites" changed the chip but
    not the list. The reload effect listed its filters by hand and
    `favoritesScope` wasn't among them.
  - starring a site from a card

## Phase 3 · Explore becomes discovery

Today "Explore" is the AI research feature, and it's hidden until a model is
connected. v2 gives the name to discovery, which everyone gets.

- [x] **Rename the AI feature to Ask.** That covers copy, the rail label,
      `/explore` → `/ask`, `researchUrl.ts`, the avatar menu, the article-card
      button, the `/e/<id>` share page title, the marketing pages and the README.
      Add a permanent redirect from `/explore/<id>` to `/ask/<id>`, as was done
      for `/research`. Shared links (`/e/<id>`) don't change. The `/ask`
      search-bar command already matches the new name.
- [x] New **Explore** rail place for every signed-in user (`railPlaces.ts`), at
      `/explore` once Ask has moved off it:
  - A search box over **all content on the instance**, built on the existing
    `/search` page and its cards
  - Browse the suggested directory (`lib/suggestedFeeds.ts`) by category
  - Feed-article results carry **Follow site**, which opens `AddSiteModal`
    already filled in. Post results carry the author's follow button.
- [x] **Ranking in tiers**, applied in this order, and by text relevance then
      recency inside each tier:
  1. **Site content:** feed articles (`FeedItem` / `ArticleArchive`) from any
     feed on the instance
  2. **Posts by people you follow:** authors whose blog feed you subscribe to,
     plus accepted friends
  3. **Posts by people you don't follow**

  Results show in one list with a small heading where each tier starts, so the
  order is visible rather than looking arbitrary. A followed author's posts can
  also arrive as feed items through their blog feed. Those are de-duplicated
  and kept in tier 2.
- [x] Visibility still applies in every tier: posts respect their tier
      (public / friends / private), drafts are never shown, and blocks are a
      wall both ways. This uses the same single filter `/search` already applies
      after ranking.
- [x] Rate limit and test the new search scope, following `feedSearch.routes.test.ts`.
      The tests cover tier order, a friends-only post from a non-friend (hidden),
      and a blocked author (hidden).

## Phase 4 · Signed-out home

- [x] Remove the "Live at newt.page · free to start" eyebrow (`LandingPage.tsx:104-107`)
- [x] `/` for a signed-out visitor becomes a **public feed**: read-only cards
      from a curated set of feeds, using the same card components and layouts as
      the signed-in river
  - Server: `GET /api/v1/public/feed`. It needs no auth, is rate-limited, sends
    cache headers, and reads only from suggested-directory feeds flagged
    `frontPage`. When none are flagged it falls back to the whole directory, so
    a fresh self-hosted instance still has a front page.
  - Admin: a `frontPage` toggle on each suggested-directory entry
  - Card actions that need an account (Save, Follow, Comment) open a small
    "Create an account to…" prompt instead of failing
- [x] **"What is Newt?" popup**: the current landing content, rewritten (next
      item), in a modal. It opens automatically on a visitor's first visit (stored
      in `localStorage`, no cookie) and can be reopened from the header. The
      full-page landing stays at `/about` so links and SEO keep working.
- [x] Rewrite the marketing copy for the reader idea: `LandingPage.tsx`,
      `marketing/sections.ts`, `FeaturePage`. Replace the Bookmarks section
      with Sites & favorites and lead with it, Feeds and Explore. Notes, the
      reading list, posts and Ask keep their own sections and feature pages,
      further down. Update the "small things" cards that mention bookmarks.
- [x] **Get started = create an account.** The header CTA reads "Create account"
      and goes straight to `/signup`. The signup page says in two lines what you
      get. After signup, `FeedOnboarding` is step two of the same flow, not a
      surprise on first load.
- [x] Regenerate screenshots: update `seedShowcase.ts` (sites and favorites, no
      bookmarks), then `npm run shots`, `npm run shots -- --light`,
      `npm run marketing:check`
- [x] Server-rendered meta for `/` (title, description, og:image) to match the new
      positioning. Check with `npm run check:html`.

## Phase 5 · Analytics

First-party and privacy-respecting. The production CSP
(`client/security-headers.conf`) already allows Cloudflare Web Analytics. That
gives raw page views at the edge, but it can't see anything that happens inside
the app: which card was clicked, what was followed, where the signup funnel
leaks. Those come from first-party events stored in Postgres. No new
third-party scripts are added. Decide whether Cloudflare Insights stays once
first-party page views exist.

- [x] Schema: `AnalyticsEvent` (raw, 90-day retention) and `AnalyticsDaily` (rollup,
      kept). Each event stores a type, a path *template* (e.g. `/s/:domain`, never
      the raw path or query string), referrer host, surface, optional
      `feedItemId`/`domain`, `userId` when signed in, and a daily-rotating
      visitor hash (salted hash of IP + UA). There's no cookie, so no consent banner.
- [x] Events:
  - `page_view`
  - `article_click` (outbound click-through from a card, with surface and layout)
  - `site_follow` / `site_unfollow` / `site_favorite`
  - `search`: count and result-tab only, never the query text
  - `explore_follow`
  - Signed-out funnel: `about_open` → `signup_start` → `signup_complete` → `onboarding_complete`
- [x] Ingestion: `POST /api/v1/events` via `navigator.sendBeacon`, with schema
      validation, per-IP rate limit, a bot user-agent filter, and Do-Not-Track
      and Global Privacy Control honored. `ANALYTICS=false` switches it off for
      self-hosters (add it to both compose files and `.env.example`).
- [x] Nightly rollup job, run by the existing scheduler
- [x] **Admin → Analytics** section:
  - Views and unique visitors over time
  - Top pages
  - Click-through rate by surface and layout
  - Top outbound sites (the "traffic we sent back" number)
  - The signup funnel
  - Follows and favorites over time
  - Load the `dataviz` skill before building the charts
- [x] Privacy note in README "Security Notes" and on `/self-hosting`

## Phase 6 · Release

- [x] `/security-audit` across the whole v2 diff (`git diff master...v2`), with
      particular attention on the new unauthenticated routes (`/public/feed`,
      `/events`)
- [x] `/check` clean: build, tests, `check:html`, `check-css`, `measure-filter-bar`,
      `marketing:check`, `npm audit`
- [x] **README rewrite**:
  - New one-line description ("A visual RSS reader…")
  - Features reordered as Sites & folders, Favorites, Feed, Explore, then the rest
  - Bookmarks section removed and Analytics added
  - New env vars added to the table
  - Project Structure updated
  - Fresh screenshots
- [x] CHANGELOG `v2.0.0` entry in the existing voice. It needs a **self-hoster
      upgrade section** covering:
  - migrations run on their own at container start
  - then run `migrateBookmarksToSites --dry-run`, then the real run
  - **bookmarks with no RSS feed are deleted**, and users get a notification
    listing them
  - new env vars
  - the `/explore` → `/ask` move
  - v2.0.1 drops the old tables, so run the script before upgrading to it
- [x] `/release 2.0.0`: bump `client/package.json`, `server/package.json`, the two
      workspace entries in `package-lock.json`, and README "Current release"
- [ ] Merge `v2` → `master` and tag `v2.0.0`. The tag triggers `publish.yml`,
      which builds the GHCR images.
- [ ] After deploy, on production:
  1. Run `migrateBookmarksToSites --dry-run` and read the report
  2. Do the real run
  3. Re-run to retry any temporary failures
  4. Then cut v2.0.1 with the drop migration

---

## Open questions

All open questions are settled. See the decision log.


## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-04 | Plan drafted | v2 repositioning as a visual RSS reader |
| 2026-12-04 | A site must have an RSS/Atom feed. Adding one without a feed is refused. On upgrade, bookmarks whose feed can't be found are **deleted**, and their owners are notified with a list | A reader has nothing to show for a feedless link. With few users, a clean cut is simpler than keeping a second system alive. The notification is the users' migration path |
| 2026-12-04 | Bookmark tables are dropped in v2.0.1, after the conversion script has run | The server container runs `migrate deploy` at start, so a drop in v2.0 would come before the script |
| 2026-12-04 | The AI feature is renamed **Ask** (`/ask`). **Explore** becomes discovery search | "Explore" fits discovery. "Ask" matches the `/ask` command people already use |
| 2026-12-04 | The signed-out feed comes from suggested-directory feeds flagged `frontPage`, falling back to the whole directory | The admin controls the front page, and a fresh instance isn't empty |
| 2026-12-04 | Notes, reading list, posts/profiles and Ask all stay as full features | They make the reader more useful. Only their marketing prominence changes |
| 2026-12-04 | CI applies migrations to an empty database but does **not** run a schema drift check | `migrate diff` always reports the generated `tsvector` search columns and `LlmCredential.updatedAt`'s default, which `schema.prisma` can't express, so a drift check would fail every run |
| 2026-12-04 | Production runtime moves to Node 26 | Node 20 reached end of life in April 2026. 26 is the LTS line and the version every local build and test already runs on. The new CI image-build job verifies the Dockerfiles before `publish.yml` does |
| 2026-12-04 | Sidebar: clicking a folder expands it in place, clicking a site opens the website, and **···** holds editing. Folder rows lose the **+** and the expand chevron, and **···** sits over the end of the row on hover | Folder names were being cut off by three controls. The tile grid already uses the overlapping menu, so the rows match it |
| 2026-12-04 | Folders expand in place only. The right-side panel layout is removed | Follows from "clicking a folder expands it". Confirmed 2026-12-04 |
| 2026-12-04 | The UI says **Folder**, not Category | There is now only one kind of folder. Code and API names stay as they are |
| 2026-12-04 | Bookmarks that fail the SSRF gate (NAS, router, `localhost`) count as "no feed" and are deleted | The server can never fetch them, so they can never be sites |
| 2026-12-04 | Analytics is **admin-only** | Instance health and onboarding are an operator's questions. No per-user analytics view in v2.0 |
| 2026-12-04 | Discovery searches **all** instance content, ranked site articles → posts by people you follow → other posts. Visibility tiers and blocks still apply | Discovery is more useful wide than filtered. Accepted trade-off: on a small instance, a search can show articles from a feed only one person follows. It doesn't say who follows it |
| 2026-12-04 | Sites behind bot protection count as `unreachable`, are kept for re-runs, and are removed by `--final` | The dry run marked Stack Overflow, npm, Etsy, eBay, Newegg and Autoblog unreachable. Their homepages refuse our fetcher (403/challenge), though some of them do publish feeds. That's the same answer someone adding them by hand would get today. Known limitation, not fixed in v2.0 |
| 2026-12-04 | The migration notice is a `system_notice` notification with a plain-text `body` | There's no SMTP on this server, and the bell is where people already look. One notice per person per run |
| 2026-12-04 | A GitHub profile URL resolves to `github.com/<user>.atom` (public activity) | The dry run would have deleted a GitHub profile bookmark as "no feed": the profile page doesn't advertise its feed. Orgs have no such feed and fall through to discovery as before |
| 2026-12-04 | `siteDomain` stores host plus path, the way `Bookmark.domain` did, not just the host | Clicking a site opens it, and a GitHub profile or a path-based blog is that page, not the host front door. Favicon and tint come from the host part |
| 2026-12-04 | OPML import/export built in 1b | The plan wrongly said it existed. The sidebar empty state needs it, and it is how people bring a reading list from another reader |
| 2026-12-04 | Site menu labels are "Favorite" / "Unfavorite" | "Remove from favorites" wrapped onto two lines in the rail; seen in the running app |
| 2026-12-04 | The SSRF guard judges IPv6 addresses by their bits, not their spelling | The first Linux CI run showed bracketed IPv6 hostnames never resolved in production. Fixing that exposed `::ffff:7f00:1` (loopback in the form the URL parser writes) passing a dotted-form-only check. Both fixed together, so the gap was never open on a deployed build |
| 2026-12-04 | GitHub Actions versions are left to Dependabot | CI warns that `actions/checkout@v4` and `setup-node@v4` target Node 20; the `github-actions` Dependabot group will raise the bump |
| 2026-12-04 | Favorite sites and favorite tags share **one Favorites group** in the filter bar: sites first (narrow to that site), then tags (narrow to matching articles), both gold | One place for everything starred. Keeps favorite tags rather than retiring them |
| 2026-12-05 | Explore searches **vetted feeds** only: your own, the suggested directory, and feeds at least two unbanned accounts follow. Never Newt's own blog feeds or a blocked domain | Feed rows are shared, so "every feed" would expose one account's private-token feed (a paid newsletter, a podcast) to everyone, and let one account push a junk feed into everybody's results. Blog feeds are excluded because posts are searched as posts, with their visibility; a personal feed carries friends-only posts |
| 2026-12-05 | Explore never shows drafts, **including your own**, or your own published posts | Explore is for finding other people's writing. `/search` still finds yours |
| 2026-12-05 | The rename is visible copy and URLs only. Components, API routes (`/api/v1/explores`, `/api/v1/research`), tables and the `kind=explores` search tab value keep their names | Same call as the Research → Explore rename in v1.17.0: renaming a table to match a label is a migration that changes nothing for anyone. Admin AI task kinds still say `explore` |
| 2026-12-05 | Old AI links redirect: `/explore/<id>`, and bare `/explore` only when it carries `?url=` or `?ref=`. `/explore?q=` stays on discovery | A seeded link can only have meant a thread. `?q=` alone is what a search receives, and those links were replaced by the thread's own address as soon as a thread started, so none were kept |
| 2026-12-05 | In an Ask thread the model's turns are labelled "Newt", not "Ask"; the search page's tab is "Ask threads" | "You / Ask" reads as a button, not a speaker |
| 2026-12-07 | The front-page flag is a `FrontPageFeed` table of canonical feed keys, not a column | The suggested directory is code (`lib/suggestedFeeds.ts`), reviewed by hand before each entry ships, and that review is the point. Only directory entries can be flagged, a flag whose entry was later removed is ignored, and a blocked host is left off even when flagged |
| 2026-12-07 | The public feed carries at most **4 stories per feed** and sorts undated items last | Without a cap the front page is whoever publishes most: a car-news wire posting forty times a day filled the first three screens. The page is meant to show the range of what can be followed |
| 2026-12-07 | `GET /api/v1/public/feed` is cached for 60 seconds in-process (the promise, so a burst shares one query) and sends `Cache-Control: public, max-age=60`; 60 requests a minute per IP. An admin change clears the cache | Anonymous traffic has no account to meter. The feeds it reads are kept warm by the same demand stamp the signed-in river uses, so the scheduler polls them while people visit and lets them go quiet when nobody does |
| 2026-12-07 | On the front page every card control works. Save, Repost and Follow open a "Create an account to…" prompt; Discuss opens the read-only reader; Share copies the link | Hiding the controls would show a reader missing half of what it does. Reading a discussion needs no account |
| 2026-12-07 | "What is Newt?" opens by itself once per browser (`localStorage`, marked when shown). Sites a visitor tried to follow, and "just signed up", are handed to the feed picker through `sessionStorage` | No cookie, so no banner. The picker after signup says "Step 2 of 2" and has those sites already ticked, which is what makes it the second step of signing up rather than a pop-up |
| 2026-12-07 | The landing page moved to `/about`. `/features/bookmarks` opens the new Sites page | Links and search results pointing at the tour and at the old section keep working |
| 2026-12-07 | Marketing sections, in order: Sites & favorites, Feeds, Explore, Reading list, Notes, Posts, Together, **Ask** (new, last) | The reader first, then what makes it more useful. Ask is last because it is the one section that needs something the reader brings |
| 2026-12-07 | The Ask screenshot is a seeded, shared thread about one of the showcase account's own posts, taken at `/e/<id>` | The answer is written by the seed, not a model, and a made-up summary of a real publication's article is not something a marketing shot gets to show. `/ask/<id>` says "needs a model" for an account without one |
| 2026-12-07 | `ts-node-dev` replaced by `tsx` on **both** `master` and `v2`, as two PRs | Dependabot flagged the glob advisory on the default branch, and an alert only closes when that branch's lockfile changes. `master` would otherwise carry it until v2.0 ships. The two `server/package.json` files differ (`v2` added `migrate-bookmarks`), so one branch would have merged into the other with a conflict |
| 2026-12-08 | Events are sent with `fetch(..., { keepalive: true })`, not `navigator.sendBeacon` | A beacon can't carry the Authorization header, so a signed-in reader's events would have arrived as a stranger's. `keepalive` survives the page closing the same way. The queue is flushed just before the signed-in identity changes, so the signup form's own events aren't credited to the account it creates |
| 2026-12-08 | The visitor hash's salt is random, one per UTC day, stored in `AnalyticsSalt` and deleted the next day | Stored so a restart mid-day doesn't count everybody twice; deleted so an old hash can never be recomputed from an IP. It also means visitors can't be counted across days, and the panel says "visitor-days" rather than pretend otherwise |
| 2026-12-08 | Pages are route templates from a fixed list held on both sides; the server refuses any other path, and a test fails if the client's list drifts | The privacy promise is enforced where data is stored, not trusted to the page that sent it |
| 2026-12-08 | Added a `cards_shown` event (one per page of cards, with a count) | Click-through rate needs a denominator, and nothing in the planned list recorded how many cards were drawn |
| 2026-12-08 | `explore_follow` is `site_follow` with `surface: explore`; every follow carries where it started (sidebar, explore, onboarding, OPML, site page, manager) | One event, split by source in the chart, rather than an Explore follow counted twice |
| 2026-12-08 | Rollup: `AnalyticsDaily(day, metric, key, events, visitors)`, written by the feed scheduler on the first tick of each UTC day, catching up any finished day still missing one. The report reads it for past days and aggregates today live through the same query | One aggregation for both means today's numbers and tomorrow's rollup can't disagree. `FEED_SCHEDULER=false` stops the rollup too (documented) |
| 2026-12-08 | Analytics is a second tab under Admin → Overview, not a fifth section | The section row is kept four wide so it survives a narrow window |
| 2026-12-08 | Cloudflare Web Analytics stays for now | The plan said to decide once first-party page views exist. They exist from this release; compare the two for a few weeks before removing the CSP allowance |
| 2026-12-08 | The signup site picker now sends each directory entry's site address with the follow | A feed is often served from another host (feeds.arstechnica.com); without it, the follow was recorded against the wrong host and the tile used the feed host's favicon |
| 2026-12-07 | Release audit: analytics ingestion gets a daily allowance of 2,000 events per network (an IPv4 address or an IPv6 /56), in memory | The per-minute limit stopped bursts but not a slow fill: one address could add over three million rows a day, each kept 90 days. A busy reader sends a few hundred a day. In memory because the point is bounding the table, not exact accounting; a restart resets it |
| 2026-12-07 | Release audit: the front page caches at most 100 pages, dropping expired ones on each insert | The cache key is the caller's own offset and limit, so up to ~9,000 pages could sit in memory, and an expired page was only ever replaced, never removed |
| 2026-12-07 | Release audit: feed items whose link has a scheme other than http(s) are dropped at parse time | The CSP already blocked a `javascript:` link from running, but Explore and the front page show articles to people who never chose the feed. Relative links are kept as before (broken, not dangerous). Items already stored age out |
| 2026-12-07 | The two-account threshold for Explore's shared feeds stays as it is for v2.0 | Raised in the audit as a way to put a feed in front of everybody with two accounts. Accepted: on a small instance a higher bar would leave Explore close to empty, and the admin blocklist removes a feed from it immediately |
| 2026-12-08 | On a phone the magazine layout becomes a scroll-snap pager - one card to a screen, edges of the neighbours peeking, one swipe per card - and only the feed gets it | On a phone magazine collapsed into the same single column as Cards, so the layout switch offered the same view twice. The river is the surface that runs out and keeps going; the pager gives it a focused shape and resists doom-scrolling. Search, site pages and the reading list are finite lists, where scrolling is honest, and the public front page keeps its column. Landscape phones fall out of the pager: a few hundred pixels cannot hold a card plus a peek |
| 2026-12-08 | Admin → Analytics gained **daily active users**: distinct signed-in accounts that fired at least one event per day, as a `user` row in the rollup, a tile (the range average, because a daily count can't be summed) and its own chart | Visitor hashes are per-day by design, so "visitors" cannot answer "are my readers coming back?" — an account count can. Counts only: no account id is written to the rollup, which keeps "the rollups never held an account" true. The nightly pass now re-rolls any day whose stored rollup predates the metric, while raw events remain, so old days never read as zero |
| 2026-12-08 | Private hosts for the instance's model are addable from **Admin → AI → Models → Private hosts** (`LlmPrivateHost`, effective at once, audited as `host.add`/`host.remove`, rate limited). `OPERATOR_LLM_PRIVATE_HOSTS` stays as the baseline: hosts listed there are not removable from the panel, and it is the whole allowlist when the database is unreachable | A deliberate revision of the v2.0 "shell access only" rule, which meant editing .env *and* recreating the container every time a box joined the LAN. What replaces the wall: exact-host match only (validator refuses schemes, ports, paths, wildcards, and digit-only labels the resolver would read as a different address), audited and throttled writes, and the pinned agent at call time, unchanged. The accepted cost, stated plainly: an admin session can now widen what the server may reach on the LAN, and the audit log is what makes that reviewable |
| 2026-12-08 | The admin console keeps itself current: stats and feed health refetch every 60s while the page is visible and on focus/visibility, and the open tab's base data refetches with them. A list the reader has paged deeper than its first page is **skipped** by the pulse, and every refresh replaces values in place — no reload, no scroll jump, expanded rows and typed search survive | An admin tab is the thing left open all morning, and a dashboard that is stale by three clicks is a dashboard you reload by hand and stop trusting. The expanded-page guard is the whole of the restraint: a poll must never yank a reader back to page one mid-read. Failure banners stack instead of replacing each other, with one Retry |
| 2026-12-08 | The error log is **grouped by message × source** across the entries loaded so far, with occurrences and traces under the opened group; comments and posts page server-side at 200 like the logs do; a user row carries its own audit history; failed AI calls join the attention strip | The same fault fifty times is one row saying ×50, not fifty rows to scroll past — a log that lists is a log you have to read, and triage wants the shape of the problem first. The grouping window is the loaded entries, said in the note, and loading older widens it — the same bargain the audit tab's chip counts make |
| 2026-12-08 | Admin data leaves the product through **the database**, documented in docs/admin-data.md with a scoped read-only role. CSV export buttons, an OData endpoint and a token-authenticated JSON API were each considered and not built | The operator owns the Postgres, and every reporting tool already speaks SQL to it. A second interface would be a parallel surface — its own auth, bugs and security review — to deliver what `psql --csv` does. OData specifically: a large, mostly-unused, admin-authenticated protocol implementation for a dataset that is already queryable. A token API is the one worth building someday, for hosting where the DB stays internal — and it deserves its own plan and audit when a concrete need exists |
| 2026-12-08 | Retention ("were last week's active users here again?") stays **out** of analytics | The rollup can answer "how many" per day by design — daily salt, counts, no cross-day identity — and retention is exactly the question that identity would answer. Computing it needs a stable cross-day account association, which is a privacy decision, not a metric; it gets made deliberately or not at all |
| 2026-12-08 | The AI queue shows **what each job returned, on what, and can be told to try again**: moderation rows resolve their subject comment (author, snippet, article link, gone/hidden state), `AiJob.rawResponse` keeps a bounded excerpt of the model's raw reply wherever seeing it is the point (an unparseable verdict, or a review/hide worth arguing with), and failed/skipped jobs get a Re-run that resets the row in place with a fresh attempt budget | A queue that said "the model did not return a readable verdict" without the text is a log entry, not a diagnosis, and one that names a comment only by id cannot be acted on. The raw excerpt is stored on the job rather than the log because the job is what the admin reads, and it is bounded (1,200 chars) because every screened comment is a row. Re-run resets rather than copies: the queue's history is one row per unit of work, and the per-call record of what went wrong lives in SiteModelUsage either way |
| 2026-12-08 | Comment moderation is a four-action panel — **Hide, Restore, Delete, Reply** — and the Comments tab's marks are facts about the comment: the latest AI screening (review/hide chips plus the verdict line in the panel), hidden state with its reason, and a counted open-reports chip. The thread view's "reported" mark now reads the server's open-report count instead of which row was highlighted | Enforcement could hide a comment but nothing in the app could bring it back — the schema promised "an admin can clear it" and no route did, so the only un-hide was SQL. Hide and restore write the same `hiddenAt` the screen writes, so a comment hidden by a person and one hidden by the model are one state with one way back, and restore is the approve the shadow-mode experiment's override rate is measured by. The reply posts as the admin in the thread's own tier and deliberately skips the AI screen and the explore triggers: the screen exists to catch abuse from the community, and a moderator's word is neither community nor new discussion. The old "reported" chip keyed off the highlight, which meant every comment opened in the Comments tab claimed to be reported — an operator reasonably read that as the AI filing reports, which no code path can do |
| 2026-12-08 | Task creation offers a **preset gallery** — seven prompt-plus-configuration pairs (3 explore, 2 moderate, 2 relate) served from `lib/ai/presets.ts` — and picking one fills the form; nothing is stored about which preset was used | One default prompt per kind cannot be right for every instance, and shipping more "defaults" is the same trap the persona dials were. A preset is a starting point the admin chose: the stored row is a prompt and a trigger like any other, every field stays editable, and the first preset of each kind reuses the kind's default prompt so the two cannot drift. No preset recommends `enforce: true` — shadow-first is the operator's decision, and a gallery that pre-ticked the box would be making it instead |
| 2026-12-20 | Today has **four views on every screen** - Mosaic, Reader, Headlines, Paper - replacing the six-style setting (phone Cards/Headlines/Mosaic/Timeline + desktop Reader/Paper) and its "How should it read?" sheet. Retired names resolve to their nearest survivor (cards/magazine → mosaic, list/timeline → headlines). The switcher sits under the greeting, not in the shell's top bar. The filter bar left Today for the welcome's favorite chips and All / Unread / Favorites; Show images and Dim read moved to Settings → Appearance; group-by-source was dropped | Six styles in one setting meant each device redrew some as others (Reader was a timeline on a phone, Paper was Cards), so an icon's meaning depended on window width. One set everywhere is the only switcher whose labels can be trusted. Favorites are what Today filters by most; folders and sites are a press away in the rail and on a site's page. Supersedes the 2026-12-08 phone pager entry, already undone in v2.2.0 |
| 2026-12-22 | On the reading list's card, **swiping left is Read later**, not Remove: the article leaves this batch, stays on the list and leads the next batch. The card has Read later and Share as icons and **no Remove**: X does it on a keyboard, and Pond cleanup sweeps what was never opened. The S key does the same as the swipe; it used to send the article to the back of the same batch | A flick is the quick answer to "not now", and it was the one that took the article off the list. Two kinds of "later" would need explaining. The order is kept in the browser (`utils/readLater.ts`), not on the account: it has to outlast a reload, but losing it loses no article |
| 2026-12-20 | Ask runs **edge to edge under the shell bar** as three ruled columns (chats, conversation, sources), the sources rail only from 1240px; schedule times are **shown and set in local time** and converted to the server's UTC at the edge; the phone's tab bar **stays on Ask's home** and stands down only in a conversation; on a phone a comment **reply docks above the keyboard** (portalled to `<body>`, as fixed things in the shell must be) | The board draws Ask's columns on the page's own ground with hairlines between them, and inside the shell's gutter they read as one panel floating in another. Three columns at 900px left the conversation 220px, so the rail yields to each answer's sources chip below 1240. The server's `timeUtc` was displayed and edited as local time, which put "every morning" at 11 PM in California; storing the zone server-side would fix daylight-saving drift too, but converting at the edge fixes the eight-hour error now without a migration. Standing the tab bar down for every Ask URL left the home with only the hamburger to leave by. A nested reply on a phone was a few words wide and under the keyboard |
| 2026-12-21 | Explore's front page ranks **only directory sites** for "Popular this week", and only from **two new followers** (SHARED_FEED_MIN_FOLLOWERS); **Writers on Newt is the `/recent` eligible set**, which lets its search be a substring match; starter packs **name directory entries**, not URLs; Settings → Account **edits one draft saved once**; settings writes are **queued and optimistic** on the client | A subscription URL can carry a private feed's token, so ranking arbitrary URLs would publish it, and on a small instance one new follower identifies a person. The friends search is prefix-only to stop a substring sweep harvesting every account; the /recent set is already public, so matching inside it reveals nothing new. A pack that named URLs could drift off the directory and turn a vouched batch-follow into a fetch. Account saved names on a button but photo, cover and links on touch, so trying a cover on published it. Two PATCHes in flight each wrote the other's key back as read (the server merges into what it read), so quick clicks were lost; queuing in the client fixes one tab without a server-side merge protocol |
| 2026-12-22 | The signed-out front page is a **sample edition of Today** with topic chips (directory categories; Tech and AI to start), three demonstrations beside it, and the full feed below in Today's four views. Nothing opens by itself: the "What is Newt?" box is gone, and its funnel step is now `signup_prompt`. Supersedes the 2026-12-07 entries on the box and on every card control prompting | The page can show what an account is like better than a box can say it, and a dialog over a first visit is the pattern search engines mark down. The follow strip went with it: topics are how a visitor says what they like, and they become the ticked sites after signup |
| 2026-12-22 | The signup dialog asks for a **username, then a password, and creates the account in place**. The board drew an email field | Accounts are a username and a password and there is no mail server, so an address could confirm nothing and recover nothing. If email sign-in arrives, this field is where it goes |
| 2026-12-22 | "Your picks and this article come with you" is **kept, not copy**: the edition's feeds are handed to the site picker and saved articles to the reading list, through `sessionStorage`, on signing up or in. With no topic on, nothing is pre-ticked | A promise in a signup dialog has to be true. Ticking the whole directory for someone who chose no topics would not be keeping their picks |
| 2026-12-22 | The public feed's cap is **4 stories per site per day** (was 4 in total), and it pages to 600 | In total, a two-topic edition ran out after about fifty cards, and the page promises the reader's own endless scroll. Per day still stops a wire service filling the first screens |
| 2026-12-22 | **`/` is rendered by Express**, cached by nginx for a minute and served stale while it refreshes, with nginx's own `index.html` on any error. It is always built on a freshly fetched template and answers 503 without one | It was the one public page with no document of its own. It is also every signed-in reader's new tab, so it may not become slower or less available than the static file, and a stale template can name assets a deploy removed. The crawlable copy carries headlines and links, not publishers' text |
| 2026-12-22 | With no theme chosen, Newt follows **the system** instead of opening dark, and a new account keeps the theme it was made in. Accounts and browsers that already hold a theme are unchanged | Dark was a setting nobody had set. The stored default stays `dark` on the server because changing it would flip existing accounts that never chose |
| 2026-12-31 | Dark mode is **Night**: navy and indigo with a starlight gold primary; light keeps paper and fern. The stored accent id stays `fern` and is *called* Starlight in the dark theme | The cosmic newt is indigo with gold stars and sat badly on green. Renaming the id would rewrite every account's settings to change a label |
| 2026-12-31 | The favicon is the **app-icon tile in both themes**, not a bare mark that follows the browser's theme. The ember and mono favicon alternates are gone | An indigo newt on a dark tab strip nearly disappears. A tile brings its own ground |
| 2026-12-31 | The **word of the day comes from a list shipped with the app** (`utils/wordOfDay.ts`), chosen by the reader's local date. Not a model | Most accounts have no model connected, and a definition is the kind of thing one gets confidently wrong. A list costs nothing and gives everybody the same word |
| 2026-12-31 | YouTube links become players **when a body is read**, client-side (`utils/youtube.ts`). The server's allowlist still refuses iframes. A link inside a sentence stays a link; nothing but a still loads until play is pressed, then youtube-nocookie.com | Stored iframes would open the sanitizer for everybody's posts and reach feed readers that strip them. Done at read time it covers every post already written |
| 2026-12-31 | Ask's Share is **a link and a Public switch**. Supersedes the transcript review and three-tier picker of v1.x. The Friends tier is no longer offered; threads that have it keep it | The review existed because a transcript can quote private notes back, and people could not find the link in it. The warning is one line beside the switch now, with the messages behind a disclosure. Nothing is public until the switch is pressed |
| 2026-12-31 | Pressing Ask in the article reader **replaces the reader's history entry**, and an article address reached by Back **opens the article**. A phone conversation has a back arrow to Ask's home; the drawer of chats is gone | Back from an Ask stopped at an article's address drawing Today. The tab bar stands down in a conversation, so nothing on a phone's screen left it; the home holds the same list the drawer did |
| 2026-12-31 | Clearing notifications **deletes the rows**, up to the newest one the panel was showing. Friend requests are not cleared | A notification points at something that lives elsewhere, so there is nothing to keep. The cutoff is there so one that lands while the panel is open is not deleted unseen |
| 2026-12-31 | The reading-activity day shows **articles and their estimated reading time**, summed from the same estimate the cards carry | Nothing in Newt times a reader, and starting to would be a tracking decision, not a tooltip. The copy says "about" |
| 2026-12-31 | Reading activity counts **`ArticleOpen`**, one row per reader per article, stamped when it is first followed out, read in Newt or marked done. Supersedes counting `ReadFeedItem`. Old rows were not carried over | `ReadFeedItem` means "no longer new": scrolling past writes one and so does Mark all read, which made a day of skimming two thousand articles. Nothing in it says which were opened, so history is rebuilt from click events and the reading list only |
| 2026-12-31 | **A Mosaic card keeps its column** (`placeMosaic`), and a story's picture sits in a frame that stays when the picture fails. `grid-auto-flow: dense` is gone | Dense packing decides again on every size change, so one failed picture moved the story being read by up to 800px, in browsers with scroll anchoring too |
| 2026-12-31 | The word of the day is **a rail card, or a line under the greeting**, and quotes the reader's own feeds when they use it (`lib/wordSighting.ts`). Everybody still gets the same word | The sentence makes it theirs without making the word private. It scans a week of article bodies for one reader, because the archive's search index leaves bodies out |
| 2026-12-31 | The reading list starts with the **oldest** save, with Newest and Random beside it (`utils/readingOrder.ts`). What was put off still leads under all three. The choice is kept in the browser, like Read later's | Newest first meant every save pushed the older ones further from a turn, and people save faster than they read, so articles went stale unread |
