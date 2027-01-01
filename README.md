# newt

A visual RSS reader. Follow the sites you like, star the ones that matter, and
read everything they publish in one feed of cards, newest first, never ranked.
Around the reader: a reading list, notes, a blog of your own, and an AI that
reads what you read, if you bring a model.

**Just want to use it? [newt.page](https://newt.page) is the hosted version.
Sign up and read, nothing to install.** It still makes a good new tab page. The rest of this
README is for running your own instance.

![Tech Stack](https://img.shields.io/badge/React-18-blue) ![Node](https://img.shields.io/badge/Node.js-26-green) ![TypeScript](https://img.shields.io/badge/TypeScript-5-blue) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-blue) ![Prisma](https://img.shields.io/badge/Prisma-7-2D3748) ![Docker](https://img.shields.io/badge/Docker-ready-2496ED)

![Newt signed in: favorite sites as tiles with unread counts and folders in the sidebar, the reading list banner, "New from your favorites", and the feed as cards below its filter bar](client/public/shots/hero.png)

Current release: **v2.8.1**. [CHANGELOG.md](CHANGELOG.md) has the release notes,
newest first, and is where the reasoning behind each change lives.

## Features

### Sites and folders

A site is anything with an RSS or Atom feed. Paste its address into **Add a
site** and Newt finds the feed: a front page, a bare hostname or the feed
itself all work, and so do YouTube channels, Reddit, GitHub (a repository's
releases, or a person's public activity), Bluesky and Mastodon. An address with
no feed is refused with a reason rather than added and left empty.

Sites live in the sidebar, in colored folders you drag them between. Clicking a
site opens the website; clicking a folder expands it in place. Editing lives
behind each row's **···**: Favorite, Edit (name, folder, tint, and the address
clicking it opens), the site's page in Newt, and Unfollow. Every site carries
its unread count.

Coming from another reader, **Import from another reader (OPML)** brings your
subscriptions and their folders across, and Settings exports them as OPML
again whenever you want to leave.

![The sidebar in the light theme: the favorites tile grid at the top and a folder of sites open beneath it](client/public/shots/sites-light.png)

### Favorites

Star the sites that matter and they become tiles across the top of the
sidebar. On **Today** they are the chips under the greeting, each with its
unread count, beside your favorite tags: press one to narrow the whole page to
that site or tag. Star a tag (Settings → Reading) to have matching articles
flagged and given more room. Tags match by whole word, so "Apple" catches
"Apple News" and "apple-tv" but not "Snapple".

### Today

One combined river of everything you follow, newest first, never ranked.

**It opens on a welcome**: the date, a greeting, your favorites as chips, one
story to lead (a favorite with a picture when there is one) and three to follow
it, with your reading list's rail beside them on a wide screen - how much is
saved, what is up next, what cleanup would name. The picks hold still while
you scroll, and the view underneath never repeats them.

Beside it, or under the greeting on a phone, is a **word of the day**: what it
means, where it comes from, how it sounds, and the sentence it turned up in if
something you follow used it this week. It is the same word for everybody on a
date, from a list that ships with the app, so it needs no model. Save it to
Notes, or look back through the last thirty. Settings → Appearance turns it off.

**Four views, the same on every screen**, switched from the control under the
greeting:

- **Mosaic** - cards of different sizes packed into columns. Favorite sites and
  favorite tags get wide cards, two columns or three, so what you are likelier
  to care about takes more of the page; the rest show their picture or their
  lead by what they carry. Two columns on a phone.
- **Reader** - email-style: the list on the left, the story on the right with
  its full text when Newt has it, Open original, Save and Discuss. J and K move
  through the list, E marks read and moves on, S saves, O opens the original.
  On a phone a row opens Newt's reader.
- **Headlines** - a real table: source, headline, topic, length, age, with an
  unread dot and a compact density. On a phone, rows you swipe right to save.
- **Paper** - "The newt evening edition": a lead with art and two stories under
  it, a Latest column, numbered Quick reads, a comic in the corner when your
  feeds carry one, and the rest of the page below the fold.

Above every view: **All**, **Unread** and **Favorites**, and Mark all read,
which marks only what the filter is showing. Every headline opens the
publisher in a new tab; the comment glyph opens Newt's reader, where the
conversation is. Settings → Appearance holds the theme, an accent (the
theme's own - Fern by day, Starlight by night - Ember or Mono), Today's view,
density and text size, Word of the day, Show images, Dim read articles and
Reduce motion, beside a small Today drawn the way you've chosen. Duplicates are folded, so one story that reaches you through two
subscriptions is one card, and nothing is inserted into the page while you are
reading it: new arrivals show up as a pill you can take or ignore.

Newt's reader, behind the comment glyph, has the rest: the **Save** button with
its shelves, how many *people* have kept the article, the conversation, and Ask,
Repost and Share. Share copies this instance's page for the piece,
`newt.page/s/www.example.com/2026/sep/05/the-headline` — which is a link somebody
can read before opening, and which lands where the conversation is rather than at
the bare source.

![Today's Mosaic view: story cards of different sizes under the All, Unread and Favorites filters](client/public/shots/feeds.png)

### Explore

**`/explore`** is for finding things you don't follow yet, and every account
has it. With nothing typed it is a front page for following: **starter packs**
(a handful of directory sites that go together, with one Follow all),
**suggested for you** from the shelves you already read ("Because you follow
The Verge and Daring Fireball"), the whole directory with how often each site
posts, and beside them the directory sites followed most this week and the
**writers on Newt** (the same people `/recent` lists). The shelves are a row of
pills, and **Add by URL** follows anything with a feed.

The search box looks through one of three things. **Sites** is the directory,
by name, address and description; **Writers** is the people writing here; and
**Articles** is the whole instance, in three tiers with a heading where each
starts:

1. **Articles from sites.** Not every feed anyone has added: your own, the
   suggested directory, and feeds at least two accounts follow. A private feed
   with someone's token in its address is nearly always one subscriber, and so
   is a feed added to push spam at everybody.
2. **Posts by people you follow**, meaning authors whose blog feed you
   subscribe to, plus your friends.
3. **Posts by everyone else** you're allowed to see.

Posts keep their visibility in every tier, drafts never appear, and blocks
work in both directions. An article result has **Follow site**, which opens the
usual Follow a site dialog already filled in. A post has its author's follow
button. "This week" counts only directory sites, and only from two new
followers up, so it can't reveal a private feed's address or who just
followed what on a small instance.

![Explore in the light theme: a search for "climate" answered by articles from sites, each with a Follow site button](client/public/shots/explore-light.png)

### The front page

Signed out, **`/`** is a sample edition of Today: a top story and four more,
then the full feed in the same four views as the signed-in one, scrolling for as
long as you like. It starts on Tech and AI, and the topic chips change it. The
stories are the newest from the suggested directory, at most four a day from any
one site so no single publisher fills it. Beside it, the reading list, Ask and
reading activity are shown at work on those stories.

Reading needs no account: headlines open the publisher, and Discuss opens the
article's public discussion. **Save**, and **Save this feed**, open a small
dialog that creates one on the spot. The full tour is at **`/about`**.

The page is rendered on the server for search engines and link previews, with
today's headlines in it, and nginx falls back to the plain app if the server
can't answer.

An admin picks which directory sites lead it under **Admin → System → Front
page**. With none picked it uses the whole directory, so a new instance has a
front page from its first visit.

After signing up, picking sites is step two of the same flow. The sites behind
the visitor's edition are already ticked, and an article they pressed Save on is
on their reading list, whether they made an account or signed in to one.

### Reading list and Library

Save articles with tags, notes and an estimated read time. The reading list is
a page of its own (`/reading`) that asks **how long you have**: pick 5, 15 or
30 minutes and it packs a queue to fit, then holds that queue still while you
work through it - "1 of 4 done", a card for the one in front of you (tap to
read, swipe right for done, left for later, or press E / X / C / S / Enter on a
keyboard) and a finish line when the last one lands. It starts with your
**oldest** saves so nothing goes stale at the bottom; switch it to newest or
random under the time chips. **Read later** takes an
article out of this batch and puts it at the front of the next one. X takes it
off the list unread, and **Share** sends Newt's page for it. The card opens the article
at the publisher in a new tab; Comment opens Newt's own reader, with the
conversation and a Done press at the foot.
Finished pieces go to the Library, which is organized with shelves of your own.
Folders contain, tags describe, and the two are deliberately separate systems.

Clearing an article off the reading list **archives** it onto a shelf called
Archived rather than deleting it: an ordinary shelf in every respect except that
it cannot be deleted, since deleting a shelf tips its contents into Unsorted and
that would empty the archive in a single press. Un-saving outright lives in the
Save menu.

![The reading list in the light theme: how long you have, the article up next, and the queue behind it](client/public/shots/reading-light.png)

### Search

The box in the header searches here first. A plain query opens **`/search`**: six
corpora at once — feed articles, posts, Ask threads, your saved articles, your
sites and your notes — each in its own section with a count, and a tab per
corpus for when you know which one you want. Both the query and the tab are in
the address, so a result set is something you can send to somebody or come back
to.

Results are the feed's own cards, at the feed's own measurements, under the
feed's own control bar, and they carry the feed's Save and Discuss buttons.
Narrowing to one kind of result scrolls, the same way the river does.

The web is one keystroke away rather than gone: `/g`, `/d`, `/b` and `/br` go
straight out to Google, DuckDuckGo, Bing or Brave, the dropdown offers both in
that order, and a typed hostname still goes to the hostname.

Ranking is deliberately blind — it ranks every matching row on the instance — and
the tiers-and-blocks visibility rule the rest of the app runs on is applied
afterwards, in one place. Your own drafts and private Ask threads appear in your
own results, badged as what they are. A post's body and a thread's transcript are
deliberately **not** indexed: the first is sanitized HTML, and the second quotes
your private notes back at you.

### Ask and Proofread (bring your own model)

Newt can use an AI model, and the model is yours. Paste your own API key into
Settings → AI, and the provider bills you. There is no shared key and no
operator account behind it. Until you connect one, none of these features appear
in the interface at all.

- **Ask** at `/ask` is a conversation you keep. Ask a question, keep asking,
  come back to it next week: your chats stand in a column beside it, grouped by
  when you last asked, and the articles the answers read are listed and
  numbered beside it, one press from the citation that leans on them. The
  composer says where the answer looks (all feeds, the reading list, today, a
  folder) and how hard it tries (Quick or Deep), and its slash menu narrows as
  you type. `/schedule` keeps the question you ask next as a morning brief.
  Any article or post has an Ask button that opens a thread with that piece as
  context. It was called Explore until v2.0, and old `/explore/<id>` links
  redirect.
- **The article is actually read.** Most feeds publish a two-sentence teaser, so
  Newt fetches the article's own page when the stored copy is too thin, caches
  the text and shares it between readers. When a paywall or a consent wall
  blocks it, the model is told it only has a summary rather than left to write
  confidently about something it never saw.
- **Your own feed is searchable by the model.** Your model has a training
  cutoff, which makes it weakest exactly where you are most curious. Asking
  about something current searches the articles already in your database, scoped
  to your own subscriptions, and cites them as ordinary links. Nothing is
  fetched for this.
- **Proofread** in the composer reports and does not rewrite. Each finding is a
  quote from your draft, a reason and a suggestion; you make the change.
- **`/ask your question`** from the search bar opens it in Ask instead of
  sending you to a search engine.
- **`/reference`** decides what the model reads. Type it in Ask's composer
  to attach up to four pieces to your next question — from what you have saved,
  what you have written, or the whole archive of your feeds — and they stay with
  the question in the transcript. The search bar takes it too, as the short way
  round: pick an article there and Ask opens with it already attached.
  Nothing is fetched for this either; it points at what you already have.
- **Condense into a post** turns a thread that got somewhere into a private
  draft.
- **A thread can be shared.** Share is its link and one switch, Public: on, and
  `/e/<id>` opens for a reader with no account; off, and it opens for nobody. It is read-only in the strong sense: the route behind it
  cannot call a model at all, so nobody can continue your research on your
  credit. The dialog says, and can show you, that a thread is answered partly
  with your own writing — *including the private tier the interface calls a
  Personal note*.
- **Explored paths.** An article page lists what has been *shared* about the
  piece: Ask threads their authors published, and posts written about it. Your own
  private threads are never listed, not even to you.

![A shared Ask thread at /e/<id>, read signed out: the question, the answer, and the post it started from](client/public/shots/ask.png)

Three providers work: **Claude**, **ChatGPT**, and anything speaking the OpenAI
format at a URL you supply, which covers Ollama, OpenWebUI, LM Studio, vLLM,
OpenRouter and the rest. Answer length (Brief, Balanced, Thorough) sets how hard
the model thinks as well as how much it writes, because thinking is billed as
output.

One constraint people hit: **a self-hosted endpoint has to be reachable from the
internet.** A LAN address like `192.168.1.50:11434` or `localhost` is refused.
Newt accepts sign-ups, and a server that fetches any URL an account gives it is
a server that maps the network it sits in on that account's behalf. Publish the
box through a tunnel or a reverse proxy with TLS and it works. The single
exception is the instance's own model below, which is configured by an admin
rather than by an account, and whose private addresses are an explicit
allowlist.

### The instance's own model (optional, admin only)

Separately from the per-user keys above, an operator can give the instance a
model of its own and point **AI tasks** at it, from **Admin → AI**. None of it is
on by default, and the whole subsystem switches off with `AI_QUEUE=false`.

- **Endpoints** live in Admin → AI → Models: add several, mark one default, test
  one, list what a box is serving, and — for Ollama — pull and delete weights
  from the panel. Every generation is logged with tokens, wall-clock duration and
  any error text, and the Usage panel reports medians and p95s over 30 days.
  Percentiles exclude failures, zero tokens means "not reported" rather than
  "free", and an average over no samples is null rather than zero.
- **Tasks** are a kind, a prompt, an endpoint and a trigger. Three kinds exist:
  `explore` writes a thread about an article, `moderate` scores comments, and
  `relate` finds the same story on two different sites and puts a "Related
  coverage" line on both pages. Creating one starts from a **preset** — a
  prompt plus a recommended configuration for that kind (balanced, zero
  tolerance, coverage chains, …) — and every field stays editable afterwards.
- **The safety floor is appended after the admin's prompt.** An admin can steer a
  model; they cannot remove the floor.
- **Moderation has no delete verdict and no ban.** The strongest automated action
  is hiding a comment — reversible, and deliberately not the author's own
  tombstone. `enforce` defaults to off, so shadow mode scores everything and acts
  on nothing while the verdicts accumulate.
- **The same reversible pair is a human action.** In **Admin → Moderation →
  Comments**: Hide and Restore beside Delete, plus a reply posted as the
  moderator in the thread's own visibility. Restore is how you disagree with a
  screen, and each row carries the latest AI verdict and its open-report count.
- **The queue shows what each job returned** — which comment a screening ruled
  on, the model's raw reply where the verdict is not a plain allow or the reply
  could not be parsed — and failed or skipped jobs carry a Re-run.
- **Generated threads are created private** and need an admin to publish them.
- **One job at a time, globally.** A GPU serialises anyway, and two models on one
  card means an unload and reload on every alternation.

Which private hosts the site model may reach is managed in **Admin → AI →
Models → Private hosts**: add or remove a host in the panel and it takes effect
at once, with every change recorded in the audit log. `OPERATOR_LLM_PRIVATE_HOSTS`
stays as the baseline set from the host's shell — hosts listed there cannot be
removed from the panel, and the baseline holds even when the database is
unreachable. This reverses the original "shell access only" design on purpose;
the reasoning and the guardrails are in the Decision log (docs/v2-plan.md) and
in `server/src/lib/llm/privateHosts.ts`. Matching is exact-host only — no ports,
paths or wildcards — and with both lists empty the panel accepts only public
endpoints.

### Notes

A notes console with folders, rich text, slash commands, colors and highlights,
find and replace, references to your own saved articles and posts, and a recently
deleted shelf. The tree is versioned, so a tab you left open all morning cannot
post its stale copy over a day of writing.

![The notes console over the dimmed page, folders on the left and the slash menu open in a note](client/public/shots/notes-light.png)

### Posting and profiles

Write posts with a rich editor that handles image galleries, tags and drafts.
Your posts go out as their own RSS feed, so other people can follow you the same
way they follow anything else. Profiles have followers, friends, comment threads
with nesting, and a public post list at `/u/<name>`. Your own posts are managed
from a console at `/blog`, with All / Published / Drafts pills carrying the
counts.

![A published post: cover image, byline, an article reference card in the body, and the comment thread below](client/public/shots/blog.png)

A profile is a public page. This one is live at
[newt.page/u/samwichgamgee](https://newt.page/u/samwichgamgee):

![A public profile: avatar, post and comment counts, and the Posts tab listing a post built around a saved article](client/public/shots/profile-light.png)

### Analytics (admin only)

**Admin → Overview → Analytics** shows page views and visitors over time, daily
active users (the signed-in accounts that did something each day), the pages
people land on and where they came from, which sites readers are sent to,
click-through by surface and card layout, follows and favorites, and the signup
funnel from the first "Create a Newt" dialog to a finished site picker. It is first-party (no
third-party script) and records nothing that identifies a visitor; Security
Notes has the details. A nightly job, run by the feed scheduler, rolls each day
up into totals that are kept; the raw events go after 90 days. The console keeps
its numbers current on its own — every minute while visible, and when you come
back to the tab — and [docs/admin-data.md](docs/admin-data.md) covers taking
the same data out to SQL tools, which is the supported integration path.

### The rest

- **Site pages.** Click a site name on any card for `/s/<domain>`: everything
  that publisher has put in your feed, everything you have saved from it, and
  and where it sits in your folders.
- **Hubs.** `/t/<tag>` gathers everything written under a tag across authors, and
  `/recent` is the instance's latest. Both read identically signed in or out.
- **Safety.** Blocking is a mutual wall rather than a mute, plus reporting,
  and an admin review queue behind both.
- **Notifications.** An in-app bell for replies, follows and friend requests,
  cleared one at a time or all at once.
  There is no SMTP anywhere in this server.
- **Admin panel.** Four sections — Overview, Moderation, System, AI. Overview
  answers "what needs me?" before "how big is the database?": open reports,
  failing feeds and errors in the last 24 hours, above the stat cards. Moderation
  holds reports, users, comments and posts; System holds feed health, the refresh
  log, the error log and an audit trail.
- **Themes.** Dark, light and auto. The screenshots above mix the two, which is
  the quickest way to see that neither is an afterthought.
- **2FA.** TOTP with QR enrolment.
- **Console.** Backtick (`` ` ``) toggles a command palette: `ip`, `dns`,
  `speedtest`, `theme`, `folder`, `add`, `version`, and `ping` / `tracert` for
  admins.

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite, CSS Modules |
| Backend | Node.js 26, Express 4, TypeScript |
| Database | PostgreSQL 17 via Prisma 7 |
| Search | Postgres full-text over stored generated `tsvector` columns |
| Auth | JWT (access plus refresh token rotation), bcryptjs, TOTP |
| AI | Per-user API keys, sealed with AES-256-GCM. Anthropic, OpenAI, or any OpenAI-compatible endpoint |
| Deployment | Docker Compose, nginx |

## Getting Started

### Prerequisites

- [Docker](https://www.docker.com/) and Docker Compose (recommended)
- Or: Node.js 26+ and PostgreSQL 17

### 1. Clone and configure

```bash
git clone https://github.com/danieltucker/newt.git
cd newt
cp .env.example .env
```

Edit `.env` and fill in the required values:

```env
# Strong random password for PostgreSQL
POSTGRES_PASSWORD=changeme

# Generate each with:
#   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
JWT_ACCESS_SECRET=replace-with-random-64-char-hex
JWT_REFRESH_SECRET=replace-with-different-random-64-char-hex

# Encrypts the AI keys users connect, and their TOTP secrets. Generate with:
#   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
LLM_KEY_SECRET=replace-with-random-base64-32-bytes

# URL users access the app at. Must match exactly for CORS.
CLIENT_ORIGIN=http://localhost

# Port to expose the web UI on
APP_PORT=80

# Use false for plain HTTP (local), true when behind an HTTPS proxy
COOKIE_SECURE=false

# Set to false once you have created your account(s)
REGISTRATION_ENABLED=true
```

The server refuses to start in production without the three secrets. Back all
three up with your database. `LLM_KEY_SECRET` in particular is worth knowing
about before you touch it: rotating it makes every stored AI key undecryptable
*and* locks every 2FA-enrolled user out until an admin clears their enrolment.

The optional ones, all passed through by both compose files, and all in
`.env.example` bar `SHELL_ORIGIN`, which is commented where it is set:

| Variable | What it does |
|---|---|
| `TRUST_PROXY` | Proxy hops in front of the server, so per-IP rate limiting sees the real client. Leave unset for `npm run dev`, `1` for the local Docker stack, `2` behind your own reverse proxy. |
| `CONSOLE_ENABLED` | `false` turns off the `ping` and `tracert` endpoints entirely. |
| `ADMIN_SETUP_TOKEN` | One-time bootstrap secret. While the instance has zero admins, a signed-in user can claim admin from Settings → Account by entering it. Inert once an admin exists. |
| `AI_CRAWLERS` | `deny` (the default) or `allow`, as `robots.txt` will report it for GPTBot, ClaudeBot, CCBot and the rest. Denying is reversible; allowing is not. |
| `PUBLIC_ORIGIN` | The address strangers type in, when it differs from `CLIENT_ORIGIN`. Used for feed and share URLs. |
| `SHELL_ORIGIN` | Where the server fetches the built `index.html` to wrap its server-rendered pages in. The client service by name; change it only if that service is renamed. |
| `OPERATOR_LLM_PRIVATE_HOSTS` | Comma-separated hosts the instance's own model may reach inside your network. The environment baseline, merged with the panel-managed allowlist (Admin → AI → Models → Private hosts). Empty means only panel-added hosts are allowed. |
| `OPERATOR_LLM_BASE_URL` / `_MODEL` / `_KEY` | How the site model was configured before the admin panel existed. Still honoured as a fallback when no endpoint has been added in Admin → AI → Models. |
| `FEED_SCHEDULER` / `AI_QUEUE` | `false` on either switches off the background feed poller or the AI job worker. The nightly analytics rollup runs with the feed poller. |
| `ANALYTICS` | `false` stops first-party analytics recording anything new. See Security Notes for what it records. |

A variable only reaches the server if it is listed under `server.environment` in
the compose file you are running. Both files carry the full set above, so setting
one in `.env` is enough; if you add a new one to the server, add it there too or
it will be silently ignored.

### 2. Run with Docker

```bash
docker compose up --build
```

This starts three services: PostgreSQL, the Express API, and the nginx-served
React frontend. Open `http://localhost` (or your configured `APP_PORT`).

`docker-compose.truenas.yml` is the production variant: pre-built images from
GHCR, a host path for PGDATA, the full environment, and a commented-out Ollama
service for an instance model with the sizing notes to go with it.

### 3. Create your account

Register on first launch. Once done, set `REGISTRATION_ENABLED=false` in `.env`
and restart to close sign-ups.

```bash
npm run make-admin --workspace=server -- <username>
```

gives that account the admin panel. On a deployment where you would rather not
shell in, set `ADMIN_SETUP_TOKEN` before first boot and claim admin from
Settings → Account instead.

## Development

```bash
npm install
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend: `http://localhost:3001`

### Database scripts

All of these are server-workspace scripts:

```bash
npm run db:deploy   --workspace=server   # apply pending migrations (use this one)
npm run db:generate --workspace=server   # regenerate the Prisma client
npm run db:studio   --workspace=server   # Prisma Studio at localhost:5555
npm run migrate-bookmarks --workspace=server -- --dry-run   # v1 → v2 upgrade; see CHANGELOG
```

`db:migrate` (`prisma migrate dev`) exists but will offer to reset the database
on this schema, because an early migration was edited after it ran and its
checksum no longer matches. Write the migration SQL by hand under
`server/prisma/migrations/<YYYYMMDDHHMMSS>_<name>/` and apply it with
`db:deploy`, which never offers a reset. `prisma migrate status` is safe to run
at any time.

### Tests and checks

```bash
npm test                          # client and server
npm run test --workspace=client
npm run test --workspace=server

npm run check:html                # server-rendered pages parse and stay in shape
node scripts/check-css.mjs        # orphaned custom properties and contrast
node scripts/measure-filter-bar.mjs   # sweeps the search page's filter bar
                                      # across widths, failing on a wrap or an
                                      # overflow; --filtered sweeps with two
                                      # active filter pills showing
```

### Screenshots

The images in this README and on the marketing pages are generated, not
hand-captured, from seeded fictional accounts:

```bash
npm run seed-showcase --workspace=server   # build the accounts and their content
npm run shots                              # capture all of them, dark theme
npm run shots -- --light                   # the same set in light, as <id>-light.png
npm run shots -- feeds notes               # or just the ones you need
npm run marketing:check                    # confirm the pages render them
```

They land in `client/public/shots/`. One of them, `profile`, is taken against
the live site signed out, so it needs neither the dev server nor the database.
See the README in that folder for the per-shot notes.

## Project Structure

```
newt/
├── client/                 # React frontend (Vite)
│   ├── public/shots/       # Generated screenshots
│   └── src/
│       ├── components/     # UI components
│       ├── pages/          # NewTabPage, FrontPage, ExplorePage, SearchPage, SitePage,
│       │                   # HubPage, ResearchPage (Ask), SharedExplorePage, Admin...
│       ├── hooks/          # useAuth, useFeeds, useSettings...
│       ├── marketing/      # Landing and feature page copy (sections.ts)
│       ├── services/       # API service layer
│       ├── styles/         # pageConsole.module.css - shared console chrome
│       └── utils/          # Shared pure helpers, unit tested
│
├── server/                 # Express backend
│   ├── src/
│   │   ├── routes/         # auth, feeds (sites and folders), blogs, search,
│   │   │                   # discover, publicFeed, events, llm, research, admin*...
│   │   ├── middleware/     # Auth guards, error handler
│   │   └── lib/
│   │       ├── ai/         # Tasks, triggers, job queue, explore/moderate/relate
│   │       ├── llm/        # Provider adapters, site models, chat
│   │       └── ...         # Feeds, SSRF gate, search, discovery, front page,
│   │                       # analytics, logger, DB client
│   ├── prisma/
│   │   ├── schema.prisma
│   │   └── migrations/
│   │   └── scripts/        # migrateBookmarksToSites (the v2 upgrade)
│   ├── scripts/            # make-admin, backfills and showcase seeds
│   └── Dockerfile
│
├── scripts/                # shots.mjs, marketing/HTML/CSS checks, filter-bar sweep
├── docs/                   # The v2 plan and decision log, design write-ups
├── docker-compose.yml
├── docker-compose.truenas.yml
├── .env.example
└── package.json            # npm workspaces root
```

## Security Notes

- JWT access tokens are short-lived (15 min). Refresh tokens live in httpOnly
  cookies and are stored **hashed**, so a database dump does not hand over live
  sessions.
- TOTP secrets and AI API keys are stored **encrypted** (AES-256-GCM under
  `LLM_KEY_SECRET`), because both have to be read back. Passwords are bcrypt at
  cost 12.
- **Every user-supplied URL the server fetches goes through one SSRF gate**:
  feed discovery, feed polling, favicons, article text and self-hosted AI
  endpoints. Redirects are followed by hand so each hop is re-checked against
  the address that passed, rather than trusting the fetch library.
- **The one address family that gate lets through is the allowlisted
  operator's** — hosts named in `OPERATOR_LLM_PRIVATE_HOSTS` and in the
  panel-managed allowlist (Admin → AI → Models → Private hosts), a deliberate
  revision of the original environment-only rule: exact-host match only, every
  add and remove audited and rate-limited, and connected to over an agent
  pinned to the address just validated. An account can never grant this; only
  an admin can, and the audit log says which one did.
- **Analytics are first-party, admin-only and hold nothing that identifies a
  visitor.** No cookies and nothing stored in the browser. A page is recorded as
  its route (`/u/:user`, never the name), a referrer as its host, a search as its
  tab and result count, never the words. A visitor is `sha256(daily salt + IP +
  user agent)`: the salt is random, lives one UTC day and is then deleted, so a
  hash can't be traced back to an address and no one is recognizable from one
  day to the next. Raw events are deleted after 90 days; the daily totals that
  remain have no visitors or accounts in them, and deleting an account deletes
  its events. Browsers sending Do Not Track or Global Privacy Control, and known
  bots, are never recorded. One network can add at most 2,000 events a day, so
  the endpoint can't be used to fill the database. `ANALYTICS=false` turns it
  off.
- **A feed can't put a script behind a card.** An article whose link isn't
  http(s) is dropped when the feed is read, and the CSP blocks `javascript:`
  URLs behind that.
- **The signed-out front page reads only the reviewed suggested directory.**
  `GET /api/v1/public/feed` has no auth by design, touches no per-account table,
  is cached for a minute and limited to 60 requests a minute per IP.
- **A shared Ask thread cannot spend your money.** The public `/e/<id>` route has no
  path to a model at all, rather than a check that it is not being asked for one.
- Auth endpoints are rate-limited to 20 requests per 15 minutes per IP. Writes
  are additionally metered per account, so rotating IPs does not buy more.
- Set `COOKIE_SECURE=true` and serve over HTTPS in production, and set
  `TRUST_PROXY` to match your setup or per-IP limiting sees only the proxy.
- Disable registration (`REGISTRATION_ENABLED=false`) after setup on
  public-facing deployments.

## License

MIT
