import { useCallback, useEffect, useState, lazy, Suspense } from 'react';
import { useAuth } from './hooks/useAuth';
import { useKeyboardInset } from './hooks/useKeyboardInset';
import AuthPage from './pages/AuthPage';
import FrontPage from './pages/FrontPage';
import NewTabPage, { ShellView } from './pages/NewTabPage';
import ProfilePage from './pages/ProfilePage';
import PublicArticlePage from './pages/PublicArticlePage';
import BlogPostPage from './pages/BlogPostPage';

// ── Split out of the main bundle ──────────────────────────────────────────
// The marketing pages and the cross-author hubs. Nobody reaches these by using
// the app - they are arrived at from a link or a search result, one at a time -
// so shipping all four to every visitor who opens a new tab was paying for
// pages that particular visitor will almost certainly never see.
//
// FrontPage, AuthPage and NewTabPage stay eager on purpose: between them they
// are the first thing every visitor sees, signed in or out, and putting a
// network round trip in front of a first paint is the opposite of the point.
// LandingPage used to be on that list, and left it in v2.0 when the public feed
// took over `/` and the tour moved to /about.
const FeaturePage = lazy(() => import('./pages/FeaturePage'));
const LandingPage = lazy(() => import('./pages/LandingPage'));
const HubPage = lazy(() => import('./pages/HubPage'));
const SelfHostPage = lazy(() => import('./pages/SelfHostPage'));

// These render as the whole page rather than over one, so unlike the in-shell
// splits there is nothing already on screen to leave alone. Still nothing
// rather than a spinner: the document has a server-rendered shell behind it
// (see lib/htmlShell), and a flash of chrome-less loader over that is worse
// than a beat of the shell the visitor is already reading.
const PAGE_FALLBACK = null;
// A shared explore. Split out for the same reason the hubs are: it is reached
// from a link somebody sent, one at a time, and never by using the app.
const SharedExplorePage = lazy(() => import('./pages/SharedExplorePage'));
import { parseProfilePath, profilePathFor } from './utils/profileUrl';
import { isReadingPath } from './utils/readingUrl';
import { parseArticlePath } from './utils/articleUrl';
import { parseSitePath } from './utils/siteUrl';
import { parseBlogPath, parseBlogEditPath } from './utils/blogUrl';
import { isAboutPath, isSelfHostPath, parseFeaturePath } from './utils/marketingUrl';
import { parseTagPath, isRecentPath } from './utils/hubUrl';
import { isAskPath, parseAskPath, legacyAskPath, parseAskRefs } from './utils/askUrl';
import { isExplorePath, parseExploreQuery, parseExploreCategory, parseExploreTab } from './utils/exploreUrl';
import { parseSharedExplorePath } from './utils/exploreShareUrl';
import { isSettingsPath, parseSettingsSection } from './utils/settingsUrl';
import { isSourcePath } from './utils/sourcePath';
import { isSearchPath, parseSearchQuery, parseSearchFilter } from './utils/searchUrl';
import { isAdminPath, parseAdminTab, parseAdminReportId } from './utils/adminUrl';
import { track } from './utils/analytics';
import { prefersReducedMotion } from './utils/appearance';

// The outside page that sent this visitor, sent with the first page view only.
// Every later view in the tab came from this app, and document.referrer would
// keep naming the original site for all of them.
let referrerSent = false;

// The two routes that render the sign-in form. Everything else a signed-out
// visitor asks for is either a public page or the front page.
const AUTH_PATHS = ['/signin', '/signup'];

export type ThemeSetting = 'dark' | 'light' | 'auto';
export type ResolvedTheme = 'dark' | 'light';

function prefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function resolveTheme(setting: ThemeSetting): ResolvedTheme {
  return setting === 'auto' ? (prefersDark() ? 'dark' : 'light') : setting;
}

// Until somebody chooses, the system's. A first visit used to open dark on every
// machine, which is a setting nobody had set. Keep in step with the
// pre-hydration script in index.html.
function getInitialSetting(): ThemeSetting {
  return (localStorage.getItem('theme') as ThemeSetting) || 'auto';
}

// --bg for each theme, duplicated here because a <meta> can't read a custom
// property. Keep in step with styles/tokens.css (and with the pre-hydration
// copies in index.html).
const THEME_COLOR: Record<ResolvedTheme, string> = {
  dark: '#0B0D17',
  light: '#F6F5EE',
};

/**
 * Paint the browser's own chrome - the iOS status bar strip, Android's toolbar -
 * in the app's background colour. Without this it defaults to black, which is
 * the black bar that sits above the app on a phone whatever theme you're in.
 *
 * index.html ships two of these tags, keyed to prefers-color-scheme, to cover
 * the frame before React mounts. Both get overwritten rather than one: theme is
 * a setting here, so the OS preference the media attributes test is often not
 * the theme on screen, and whichever tag matches has to carry the right colour.
 */
function applyThemeColor(theme: ResolvedTheme) {
  const tags = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  tags.forEach(tag => { tag.content = THEME_COLOR[theme]; });
}

export default function App() {
  const { accessToken, username, isAdmin, loading, login, register, logout, verifyTotp } = useAuth();
  const [themeSetting, setThemeSetting] = useState<ThemeSetting>(getInitialSetting);

  // Publishes --kb-inset for the full-screen surfaces that have to get out of
  // the keyboard's way on a phone. Mounted here so there is exactly one
  // subscription to the visual viewport for the whole app.
  useKeyboardInset();

  // Lightweight client-side routing (no router dep - same pathname approach as
  // the article deep links). `navigate` pushes history and re-renders in place.
  // `path` stays pathname-only so every parse*Path helper can keep matching on
  // it whole; the query string and the hash are tracked beside it for the pages
  // that read one.
  //
  // The hash is state rather than something read off `window` where it's wanted,
  // because it is the whole address for a settings deep link
  // (/settings/reading#comments-sort): a component that read it directly would
  // not re-render when it changed.
  const [path, setPath] = useState(() => window.location.pathname);
  const [search, setSearch] = useState(() => window.location.search);
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onPop = () => {
      setPath(window.location.pathname);
      setSearch(window.location.search);
      setHash(window.location.hash);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  /**
   * `replace` swaps the current history entry instead of adding one.
   *
   * For an address that was an instruction rather than a place. `/ask?q=…`
   * tells the page to start a thread; once it has, the thread has its own URL
   * and the instruction is spent. Leaving it in history means Back re-issues it
   * and starts the same thread a second time, which is a worse answer than Back
   * simply going where the reader came from.
   */
  const navigate = useCallback((to: string, replace = false) => {
    // Split the address into its three parts, hash first: a query string that
    // came after a '#' is part of the fragment, not a query string, and looking
    // for '?' first would tear the wrong piece off.
    const h = to.indexOf('#');
    const toHash = h === -1 ? '' : to.slice(h);
    const beforeHash = h === -1 ? to : to.slice(0, h);
    const q = beforeHash.indexOf('?');
    const toPath = q === -1 ? beforeHash : beforeHash.slice(0, q);
    const toSearch = q === -1 ? '' : beforeHash.slice(q);
    // Home while already home: there is nowhere to go, so the press means the
    // top of the page. Every door to Today comes through here - the wordmark,
    // the rail, the phone's tab bar - which is why it is answered once.
    if (!replace && to === '/' && window.location.pathname === '/' && !window.location.search) {
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }
    if (replace) {
      window.history.replaceState({}, '', to);
    } else if (
      toPath !== window.location.pathname
      || toSearch !== window.location.search
      || toHash !== window.location.hash
    ) {
      window.history.pushState({}, '', to);
    }
    setPath(toPath);
    setSearch(toSearch);
    setHash(toHash);
  }, []);
  const viewProfile = useCallback((name: string) => navigate(profilePathFor(name)), [navigate]);

  // The AI threads were Research until v1.17.0 and Explore until v2.0, and are
  // Ask now. Thread links get pasted into notes and messages, so the old
  // addresses redirect instead of 404ing. legacyAskPath decides which /explore
  // links count, since bare /explore is discovery now. `replaceState` rather
  // than a push: the reader never chose to visit the old address, so it has no
  // business sitting in their back history.
  const legacyTarget = legacyAskPath(path, search);
  useEffect(() => {
    if (!legacyTarget) return;
    window.history.replaceState({}, '', legacyTarget);
    const q = legacyTarget.indexOf('?');
    setPath(q === -1 ? legacyTarget : legacyTarget.slice(0, q));
    setSearch(q === -1 ? '' : legacyTarget.slice(q));
  }, [legacyTarget]);

  useEffect(() => {
    const resolved = resolveTheme(themeSetting);
    document.documentElement.setAttribute('data-theme', resolved);
    applyThemeColor(resolved);
    localStorage.setItem('theme', themeSetting);

    // When in auto mode, track OS preference changes live
    if (themeSetting !== 'auto') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => {
      const next: ResolvedTheme = e.matches ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      applyThemeColor(next);
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [themeSetting]);

  // Signing in leaves the URL on the auth route. Put it back to the app root so
  // a reload (or the back button) doesn't land on a sign-in form the visitor
  // has already been through.
  useEffect(() => {
    if (accessToken && username && AUTH_PATHS.includes(path)) navigate('/');
  }, [accessToken, username, path, navigate]);

  // One page view per address, as a route template (see utils/analytics). After
  // the auth check, so a reload counts the page it lands on rather than the
  // blank frame before it, and never for an old address that is about to be
  // rewritten (legacyTarget), which would count one visit as two pages.
  useEffect(() => {
    if (loading || legacyTarget) return;
    track('page_view', referrerSent ? {} : { referrer: document.referrer });
    referrerSent = true;
  }, [path, loading, legacyTarget]);

  if (loading) return null;
  // One frame of nothing while the effect above rewrites the address, rather
  // than one frame of whatever the old address would otherwise match: Today
  // for /explore/<id>, the discovery page for /explore?url=.
  if (legacyTarget) return null;

  // Blog posts are matched ahead of profiles, since /u/<name>/<slug> sits under
  // /u/<name>. (parseProfilePath only matches a single segment, so the two can't
  // both claim a path, but the ordering makes the relationship obvious.)
  const blogRef = parseBlogPath(path);
  const profileUsername = blogRef ? null : parseProfilePath(path);
  // ?tab=<name> deep-links a profile tab. Validated by ProfilePage, which owns
  // the list of tabs and which of them are self-only.
  const profileTab = new URLSearchParams(search).get('tab');
  // ?tag=<tag> narrows the profile's Posts tab - what a tag on a post links to.
  // Unknown tags are harmless: they simply match nothing.
  const profileTag = new URLSearchParams(search).get('tag');

  // The marketing pages are matched before the auth split, because they're the
  // same page either way: a signed-in visitor following a link to
  // /features/notes should read it, not be bounced to their new tab. All they
  // change is the nav, which offers a way back into the app instead of the two
  // sign-in buttons.
  const signedIn = Boolean(accessToken && username);
  const featureSection = parseFeaturePath(path);
  if (featureSection) {
    return (
      <Suspense fallback={PAGE_FALLBACK}>
        <FeaturePage section={featureSection} navigate={navigate} signedIn={signedIn} />
      </Suspense>
    );
  }
  if (isSelfHostPath(path)) {
    return (
      <Suspense fallback={PAGE_FALLBACK}>
        <SelfHostPage navigate={navigate} signedIn={signedIn} />
      </Suspense>
    );
  }
  if (isAboutPath(path)) {
    return (
      <Suspense fallback={PAGE_FALLBACK}>
        <LandingPage navigate={navigate} signedIn={signedIn} />
      </Suspense>
    );
  }

  // The cross-author hubs, matched here for the same reason the marketing pages
  // are: they read identically signed in or out. A visitor arriving from a
  // search result must land on the page they clicked, and bouncing a signed-in
  // reader to their new tab would break every link the crawlable copy emits.
  const hubTag = parseTagPath(path);
  if (hubTag) {
    return (
      <Suspense fallback={PAGE_FALLBACK}>
        <HubPage hub={{ kind: 'tag', tag: hubTag }} signedIn={signedIn} navigate={navigate} />
      </Suspense>
    );
  }
  if (isRecentPath(path)) {
    return (
      <Suspense fallback={PAGE_FALLBACK}>
        <HubPage hub={{ kind: 'recent' }} signedIn={signedIn} navigate={navigate} />
      </Suspense>
    );
  }

  // A shared explore, matched here rather than in either branch below because
  // it reads the same signed in or out: it is one person's conversation, sent
  // to somebody, and the recipient's own account has nothing to add to it.
  //
  // Note this is /e/<id>, not /ask/<id>. The second is the owner's
  // workspace and stays signed-in only, further down.
  const sharedExploreId = parseSharedExplorePath(path);
  if (sharedExploreId) {
    return (
      <Suspense fallback={PAGE_FALLBACK}>
        <SharedExplorePage threadId={sharedExploreId} navigate={navigate} />
      </Suspense>
    );
  }

  // Everything public, for a visitor who isn't signed in: a shared /u/<name>
  // link, a post, or a thread link all open standalone. There is no app shell to
  // put them in - no settings, no bookmarks, no notes - so these keep the
  // self-contained layout they were built with.
  if (!accessToken || !username) {
    if (blogRef) {
      return (
        <BlogPostPage
          username={blogRef.username}
          slug={blogRef.slug}
          accessToken={accessToken}
          navigate={navigate}
        />
      );
    }
    if (profileUsername) {
      return (
        <ProfilePage
          username={profileUsername}
          accessToken={accessToken}
          currentUsername={username}
          navigate={navigate}
          initialTab={profileTab}
          initialTag={profileTag}
        />
      );
    }
    // ?c=<id> aims the thread at one comment - what a comment card on a shared
    // profile links to. Unknown ids are harmless: the reader just opens at the
    // top, which is where it opened before this existed.
    const articleUrl = parseArticlePath(path);
    if (articleUrl) {
      return (
        <PublicArticlePage
          url={articleUrl}
          focusCommentId={new URLSearchParams(search).get('c')}
          navigate={navigate}
        />
      );
    }

    // The sign-in form is a destination rather than the default: a visitor who
    // has never been here is shown what this is first.
    if (AUTH_PATHS.includes(path)) {
      return (
        <AuthPage
          initialTab={path === '/signup' ? 'register' : 'login'}
          onLogin={login}
          onRegister={register}
          onTotpVerify={verifyTotp}
          navigate={navigate}
        />
      );
    }

    // The public feed (v2.0). Every other address a signed-out visitor can't
    // have (/s/, /ask, /settings, /search, /admin) lands here too, as it landed
    // on the landing page before: the honest answer, rather than a sign-in wall.
    return <FrontPage navigate={navigate} onRegister={register} />;
  }

  // Signed in from here down.
  //
  // Profiles, posts, the blog manager and the composer all render *inside* the
  // shell, so the header, search bar, command console and notes stay available
  // wherever they navigate. Anything else is the new tab itself.
  //
  // '/blog/new' composes a post that doesn't exist yet; '/blog/<id>' edits an
  // existing one. The composer used to stand alone, on the grounds that a
  // writing surface shouldn't share keystrokes - but notes are what you write
  // *from*, and having to leave the post to read one was the worse trade. The
  // bare-letter shortcuts already stand down inside a text field (see
  // isTypingTarget), so they never fire mid-sentence.
  //
  // A site page (/s/<domain>) is signed-in only and has no public counterpart:
  // everything on it - which feed deals this publisher, what you saved from it -
  // is one account's own record. For a signed-out visitor the path falls through
  // to the front page above, which is the honest answer rather than an empty
  // page behind a sign-in wall.
  const editId = parseBlogEditPath(path);
  const siteDomain = parseSitePath(path);
  // Ask is signed-in only and has no public counterpart — a thread is one
  // person's working notes. For a signed-out visitor /ask falls through to
  // the front page above rather than a sign-in wall, the same way /s/ does.
  //
  // ?url= and ?title= are how an article's Ask button hands the article
  // over: the page starts a thread about it once, on mount.
  //
  // ?ref= is the quieter half of that — one or more articles attached to a
  // question the reader has not typed yet (the search bar's /reference). It
  // sends nothing on arrival; it fills the composer's attachment row and waits.
  const askParams = new URLSearchParams(search);
  const view: ShellView | null =
    editId ? { kind: 'editor', postId: editId === 'new' ? null : editId }
    : isAskPath(path) ? {
        kind: 'ask',
        threadId: parseAskPath(path),
        seedUrl: askParams.get('url'),
        seedQuestion: askParams.get('q'),
        seedTitle: askParams.get('title'),
        seedRefs: parseAskRefs(search),
      }
    // Discovery. Signed-in only for now: what it searches beyond the reader's
    // own sites depends on who is asking (whose posts they can see, whose
    // they follow). The signed-out front page is a separate, public feed.
    : isExplorePath(path) ? {
        kind: 'explore',
        query: parseExploreQuery(search),
        category: parseExploreCategory(search),
        tab: parseExploreTab(search),
      }
    // Settings is signed-in only and has no public counterpart - it is one
    // account's own preferences. A signed-out visitor asking for /settings
    // falls through to the front page above rather than a sign-in wall, the
    // same way /s/ and /ask do.
    //
    // The #hash names one setting inside the section. It is passed on rather
    // than acted on here: which anchors exist is the settings page's business,
    // and an unknown one simply lands nowhere.
    // The search page. Signed-in only and with no public counterpart, like
    // /ask and /s/ above it: two of the three corpora it searches are
    // scoped to the reader (their subscriptions, their visibility tiers), so
    // there is no coherent signed-out version of it. A signed-out visitor asking
    // for /search falls through to the front page rather than a sign-in wall.
    //
    // Both the query and the tab live in the query string, so this is one of
    // the few views that reads `search` rather than `path`.
    : isSearchPath(path) ? {
        kind: 'search',
        query: parseSearchQuery(search),
        filter: parseSearchFilter(search),
      }
    // Sources (§4.5): the reader's own follow list at an address of its own -
    // signed-in only like /s/ above it, since everything on it (what you
    // follow, what is unread there) is one account's own record. A signed-out
    // visitor falls through to the front page, as everywhere else here does.
    : isSourcePath(path) ? { kind: 'sources' }
    : isSettingsPath(path) ? {
        kind: 'settings',
        section: parseSettingsSection(path),
        anchor: hash.replace(/^#/, '') || null,
      }
    // The moderation console. Signed-in only like settings, and gated again on
    // the server for every request it makes - the route is a convenience for
    // people who already have the flag, not the thing that grants it. A
    // signed-out visitor falls through to the front page above.
    //
    // /admin/reports/<id> is one report rather than the queue: what a report
    // alert in the bell links to. It used to be a prop handed to a modal, which
    // made the one screen a notification sends a moderator to the one screen
    // they could not link to, bookmark, or reopen after a reload.
    : isAdminPath(path) ? {
        kind: 'admin',
        tab: parseAdminTab(path),
        reportId: parseAdminReportId(path),
      }
    : blogRef ? { kind: 'post', username: blogRef.username, slug: blogRef.slug }
    : profileUsername ? { kind: 'profile', username: profileUsername, tab: profileTab, tag: profileTag }
    : siteDomain ? { kind: 'site', domain: siteDomain }
    : (path === '/blog' || path === '/blog/') ? { kind: 'myblog' }
    : isReadingPath(path) ? { kind: 'reading' }
    : null;

  return (
    <NewTabPage
      accessToken={accessToken}
      username={username}
      isAdmin={isAdmin}
      themeSetting={themeSetting}
      resolvedTheme={resolveTheme(themeSetting)}
      onSetTheme={setThemeSetting}
      onLogout={logout}
      onViewProfile={viewProfile}
      navigate={navigate}
      view={view}
      path={path}
    />
  );
}
