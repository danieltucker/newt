# Newt v2.0 plan

**Status:** planning · **Target version:** 2.0.0 · **Branch:** `v2` (feature branches off it)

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

- [ ] Commit the dependency audit fixes on `deps/audit-fixes` and merge them to `master`
- [ ] Create a `v2` branch from `master`
- [ ] Add `.github/workflows/ci.yml` to run on pull requests: `npm ci`, `npm run build`,
      `npm test`, `npm audit --audit-level=high`. Today the only workflow is
      `publish.yml`, so nothing checks a PR before it's merged.
- [ ] Enable Dependabot version updates (`.github/dependabot.yml`, weekly, grouped
      minor/patch) so audits stop being a one-off clean-up
- [x] Claude workflow files: `CLAUDE.md`, plus the `/feature`, `/check`, `/bug-hunt`,
      `/security-audit` and `/release` skills
- [ ] Answer the open questions. 1, 2, 3 and 5 are settled (see Decision log).
      4 (favorites) is needed before Phase 2. 6 is settled: analytics is admin-only.

## Phase 1 · Sites replace bookmarks

The groundwork is already there. `FeedSubscription` is a followed site, and
`FeedFolder` is a folder of them. Bookmarks (`Bookmark` + `Folder`) are a
separate system that sits next to it. v2 makes the feed side the only side.

**Data model**

- [ ] Migration: add `favorite Boolean @default(false)` and `favoritedAt DateTime?` to
      `FeedSubscription`, plus an index on `(userId, favorite)`
- [ ] Migration script `server/scripts/migrateBookmarksToSites.ts`. It must be
      idempotent, take a `--dry-run` flag, and print a per-user report:
  - Bookmark with `feedUrl` → `FeedSubscription`, filed into a `FeedFolder` with
    the bookmark folder's name and color (created if missing). Skip it if the
    URL is already subscribed.
  - Bookmark without a stored feed → run discovery through `safeFetch` /
    `feedDiscovery`. If a feed is found, subscribe. If not, **delete the
    bookmark**.
  - `pinned` → `favorite`
  - **Tell each affected user.** Create one `Notification` per user saying how
    many bookmarks became sites and listing the ones removed for having no feed,
    by name and domain, so they can still re-find a site somewhere else.
  - Discovery is rate-limited per host, and the report records failures that
    look temporary (timeouts, 5xx) separately from "no feed found". Delete only
    on "no feed found". A temporary failure is kept and retried on the next
    run, so a site that was down during the deploy isn't lost.
- [ ] Drop `Bookmark` and `Folder` in **v2.0.1, not v2.0**. `server/Dockerfile`
      runs `prisma migrate deploy` at container start, so a drop migration in
      v2.0 would run before the script could read the tables. Deploy order:
      v2.0 → dry run → real run → check report → v2.0.1.

**Server**

- [ ] `PATCH /api/v1/feeds/subscriptions/:id` accepts `favorite`
- [ ] Remove `routes/bookmarks.ts`, `routes/folders.ts` and their registration in `app.ts`
- [ ] **Sites must have a feed.** Adding a site (API, console `add`, OPML import)
      fails with a clear message ("No RSS or Atom feed found at example.com")
      when discovery finds nothing. Nothing gets saved half-converted.
- [ ] Following a person (`FollowBlogButton`, `routes/blogs.ts` follow): subscribe
      to their blog feed and file it in a folder. Stop creating a bookmark tile.
- [ ] `lib/unread.ts` counts per subscription, not per bookmark
- [ ] `routes/sites.ts`: drop the bookmark section. The site page shows the
      subscription, its folder and the favorite state.
- [ ] Search: drop the bookmarks corpus (`lib/search.ts`, `routes/search.ts`,
      `utils/searchUrl.ts`). Sites you follow become a corpus in their place.
- [ ] `feedDiscovery` / `feedRefresh`: remove the bookmark feed-offer path
      (`bookmarkFeedOffer.routes.test.ts` goes with it)
- [ ] Admin stats: replace bookmark counts with subscription counts

**Client**

- [ ] Sidebar (`FolderSidebar`, `ShellRail`): folders of sites, each with a favicon,
      name and unread count. Drag to reorder and drag between folders, reusing
      the existing dnd-kit setup.
- [ ] "Add site" replaces "Add link" (`AddLinkModal` → `AddSiteModal`): paste an
      address, preview the discovered feed, choose a folder, optionally favorite it
- [ ] Delete `BookmarksGrid`, `EditBookmarkModal`, `ImportBookmarksModal`,
      `FeedOfferPrompt`, `useBookmarks`, `parseBookmarks`, `SiteTile` (if
      nothing else uses it)
- [ ] OPML import/export already exists in Settings. Move it to the front: it's
      the RSS reader's version of "bring your bookmarks"
- [ ] Console: retarget `add` and `folder` to sites
- [ ] Settings: remove bookmark-layout settings
- [ ] Remove every remaining `bookmark` reference. `grep -ri bookmark client/src server/src`
      should match only the migration script and the schema models waiting to
      be dropped in v2.0.1

## Phase 2 · Favorites get more of the page

- [ ] Star control on site rows, site pages and article cards (on the source)
- [ ] **Today** opens with a Favorites band: the latest unread from favorited
      sites, drawn as large cover cards above the main river
- [ ] In the river, articles from a favorited site get the feature (two-column)
      treatment in magazine layout and a gold source chip in list/cards. This
      reuses the existing gold favorite-tag styling.
- [ ] "Favorites" chip in the filter bar narrows to favorited sites (server-side, so
      counts and "Load more" stay correct, the same way Category and Site do)
- [ ] Favorited sites sort first in the sidebar, in their own group above folders
- [ ] Check the filter bar still fits: `node scripts/measure-filter-bar.mjs` and
      `--filtered`

## Phase 3 · Explore becomes discovery

Today "Explore" is the AI research feature, and it's hidden until a model is
connected. v2 gives the name to discovery, which everyone gets.

- [ ] **Rename the AI feature to Ask.** That covers copy, the rail label,
      `/explore` → `/ask`, `researchUrl.ts`, the avatar menu, the article-card
      button, the `/e/<id>` share page title, the marketing pages and the README.
      Add a permanent redirect from `/explore/<id>` to `/ask/<id>`, as was done
      for `/research`. Shared links (`/e/<id>`) don't change. The `/ask`
      search-bar command already matches the new name.
- [ ] New **Explore** rail place for every signed-in user (`railPlaces.ts`), at
      `/explore` once Ask has moved off it:
  - A search box over **all content on the instance**, built on the existing
    `/search` page and its cards
  - Browse the suggested directory (`lib/suggestedFeeds.ts`) by category
  - Feed-article results carry **Follow site**, which opens `AddSiteModal`
    already filled in. Post results carry the author's follow button.
- [ ] **Ranking in tiers**, applied in this order, and by text relevance then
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
- [ ] Visibility still applies in every tier: posts respect their tier
      (public / friends / private), drafts are never shown, and blocks are a
      wall both ways. This uses the same single filter `/search` already applies
      after ranking.
- [ ] Rate limit and test the new search scope, following `feedSearch.routes.test.ts`.
      The tests cover tier order, a friends-only post from a non-friend (hidden),
      and a blocked author (hidden).

## Phase 4 · Signed-out home

- [ ] Remove the "Live at newt.page · free to start" eyebrow (`LandingPage.tsx:104-107`)
- [ ] `/` for a signed-out visitor becomes a **public feed**: read-only cards
      from a curated set of feeds, using the same card components and layouts as
      the signed-in river
  - Server: `GET /api/v1/public/feed`. It needs no auth, is rate-limited, sends
    cache headers, and reads only from suggested-directory feeds flagged
    `frontPage`. When none are flagged it falls back to the whole directory, so
    a fresh self-hosted instance still has a front page.
  - Admin: a `frontPage` toggle on each suggested-directory entry
  - Card actions that need an account (Save, Follow, Comment) open a small
    "Create an account to…" prompt instead of failing
- [ ] **"What is Newt?" popup**: the current landing content, rewritten (next
      item), in a modal. It opens automatically on a visitor's first visit (stored
      in `localStorage`, no cookie) and can be reopened from the header. The
      full-page landing stays at `/about` so links and SEO keep working.
- [ ] Rewrite the marketing copy for the reader idea: `LandingPage.tsx`,
      `marketing/sections.ts`, `FeaturePage`. Replace the Bookmarks section
      with Sites & favorites and lead with it, Feeds and Explore. Notes, the
      reading list, posts and Ask keep their own sections and feature pages,
      further down. Update the "small things" cards that mention bookmarks.
- [ ] **Get started = create an account.** The header CTA reads "Create account"
      and goes straight to `/signup`. The signup page says in two lines what you
      get. After signup, `FeedOnboarding` is step two of the same flow, not a
      surprise on first load.
- [ ] Regenerate screenshots: update `seedShowcase.ts` (sites and favorites, no
      bookmarks), then `npm run shots`, `npm run shots -- --light`,
      `npm run marketing:check`
- [ ] Server-rendered meta for `/` (title, description, og:image) to match the new
      positioning. Check with `npm run check:html`.

## Phase 5 · Analytics

First-party and privacy-respecting. The production CSP
(`client/security-headers.conf`) already allows Cloudflare Web Analytics. That
gives raw page views at the edge, but it can't see anything that happens inside
the app: which card was clicked, what was followed, where the signup funnel
leaks. Those come from first-party events stored in Postgres. No new
third-party scripts are added. Decide whether Cloudflare Insights stays once
first-party page views exist.

- [ ] Schema: `AnalyticsEvent` (raw, 90-day retention) and `AnalyticsDaily` (rollup,
      kept). Each event stores a type, a path *template* (e.g. `/s/:domain`, never
      the raw path or query string), referrer host, surface, optional
      `feedItemId`/`domain`, `userId` when signed in, and a daily-rotating
      visitor hash (salted hash of IP + UA). There's no cookie, so no consent banner.
- [ ] Events:
  - `page_view`
  - `article_click` (outbound click-through from a card, with surface and layout)
  - `site_follow` / `site_unfollow` / `site_favorite`
  - `search`: count and result-tab only, never the query text
  - `explore_follow`
  - Signed-out funnel: `about_open` → `signup_start` → `signup_complete` → `onboarding_complete`
- [ ] Ingestion: `POST /api/v1/events` via `navigator.sendBeacon`, with schema
      validation, per-IP rate limit, a bot user-agent filter, and Do-Not-Track
      and Global Privacy Control honored. `ANALYTICS=false` switches it off for
      self-hosters (add it to both compose files and `.env.example`).
- [ ] Nightly rollup job, run by the existing scheduler
- [ ] **Admin → Analytics** section:
  - Views and unique visitors over time
  - Top pages
  - Click-through rate by surface and layout
  - Top outbound sites (the "traffic we sent back" number)
  - The signup funnel
  - Follows and favorites over time
  - Load the `dataviz` skill before building the charts
- [ ] Privacy note in README "Security Notes" and on `/self-hosting`

## Phase 6 · Release

- [ ] `/security-audit` across the whole v2 diff (`git diff master...v2`), with
      particular attention on the new unauthenticated routes (`/public/feed`,
      `/events`)
- [ ] `/check` clean: build, tests, `check:html`, `check-css`, `measure-filter-bar`,
      `marketing:check`, `npm audit`
- [ ] **README rewrite**:
  - New one-line description ("A visual RSS reader…")
  - Features reordered as Sites & folders, Favorites, Feed, Explore, then the rest
  - Bookmarks section removed and Analytics added
  - New env vars added to the table
  - Project Structure updated
  - Fresh screenshots
- [ ] CHANGELOG `v2.0.0` entry in the existing voice. It needs a **self-hoster
      upgrade section** covering:
  - migrations run on their own at container start
  - then run `migrateBookmarksToSites --dry-run`, then the real run
  - **bookmarks with no RSS feed are deleted**, and users get a notification
    listing them
  - new env vars
  - the `/explore` → `/ask` move
  - v2.0.1 drops the old tables, so run the script before upgrading to it
- [ ] `/release 2.0.0`: bump `client/package.json`, `server/package.json`, the two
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

4. **Favorite sites vs favorite tags.** Both are called "favorite" and both are
   gold. *Recommendation:* keep both and group them under one Favorites group
   in the filter bar. Favoriting a site shows its articles; favoriting a tag
   only highlights matches. Needed before Phase 2.
Questions 1, 2, 3, 5 and 6 are settled. See the decision log.

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-04 | Plan drafted | v2 repositioning as a visual RSS reader |
| 2026-12-04 | A site must have an RSS/Atom feed. Adding one without a feed is refused. On upgrade, bookmarks whose feed can't be found are **deleted**, and their owners are notified with a list | A reader has nothing to show for a feedless link. With few users, a clean cut is simpler than keeping a second system alive. The notification is the users' migration path |
| 2026-12-04 | Bookmark tables are dropped in v2.0.1, after the conversion script has run | The server container runs `migrate deploy` at start, so a drop in v2.0 would come before the script |
| 2026-12-04 | The AI feature is renamed **Ask** (`/ask`). **Explore** becomes discovery search | "Explore" fits discovery. "Ask" matches the `/ask` command people already use |
| 2026-12-04 | The signed-out feed comes from suggested-directory feeds flagged `frontPage`, falling back to the whole directory | The admin controls the front page, and a fresh instance isn't empty |
| 2026-12-04 | Notes, reading list, posts/profiles and Ask all stay as full features | They make the reader more useful. Only their marketing prominence changes |
| 2026-12-04 | Analytics is **admin-only** | Instance health and onboarding are an operator's questions. No per-user analytics view in v2.0 |
| 2026-12-04 | Discovery searches **all** instance content, ranked site articles → posts by people you follow → other posts. Visibility tiers and blocks still apply | Discovery is more useful wide than filtered. Accepted trade-off: on a small instance, a search can show articles from a feed only one person follows. It doesn't say who follows it |
