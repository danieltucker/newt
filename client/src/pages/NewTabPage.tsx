import { useState, useRef, useCallback, useEffect, useMemo, lazy, Suspense } from 'react';
import styles from './NewTabPage.module.css';
import ShellBar, { RAIL_NARROW } from '../components/ShellBar';
import BackToTop from '../components/BackToTop';
import { toggleFavorite } from '../utils/favoriteTags';
import SearchBar from '../components/SearchBar';
import SiteSidebar, { FavoritesGrid, SiteActions } from '../components/SiteSidebar';
import ShellRail from '../components/ShellRail';
import AddSiteModal from '../components/AddSiteModal';
import NewFolderModal from '../components/NewFolderModal';
import EditSiteModal from '../components/EditSiteModal';
import EditFolderModal from '../components/EditFolderModal';
import type { UserProfile } from './SettingsPage';
import type { ExploreTab } from '../utils/exploreUrl';
import { SETTINGS_PATH, settingsPathFor, type SettingsSection } from '../utils/settingsUrl';
import { searchPathFor, type SearchFilter } from '../utils/searchUrl';
import { ADMIN_PATH, adminPathFor, type AdminTab } from '../utils/adminUrl';
import ImportOpmlModal from '../components/ImportOpmlModal';
import Console from '../components/Console';
import FeedPanel, { type FeedAppearance } from '../components/FeedPanel';
import { resolveFeedStyle } from '../utils/feedStyle';
import { SOURCES_PATH } from '../utils/sourcePath';
import { totalMinutes, formatDuration } from '../utils/readingTime';
import { buildQueue, parseMinutes, staleCandidates } from '../utils/readingQueue';
import { loadReadLater, laterFirst } from '../utils/readLater';
import { loadReadingOrder, newOrder, orderPile, storeReadingOrder, type ReadingOrderKey } from '../utils/readingOrder';
import TodayPileRail from '../components/TodayPileRail';
import { WordCard, WordLine, WordNotesContext, type WordNotes } from '../components/WordOfDay';
import { isTypingTarget } from '../utils/isTypingTarget';
import FeedManagerModal from '../components/FeedManagerModal';
import FeedOnboarding from '../components/FeedOnboarding';
import SaveArticleModal from '../components/SaveArticleModal';
import NotificationsModal from '../components/NotificationsModal';
import ArticleDetailModal, { isReaderEntry } from '../components/ArticleDetailModal';
import ViewBoundary from '../components/ViewBoundary';
import NewtButton from '../components/NewtButton';
import PondTabBar, { type PondTabId } from '../components/PondTabBar';
import { READING_PATH } from '../utils/readingUrl';
import ProfilePage from './ProfilePage';
import BlogPostPage from './BlogPostPage';
import MyBlogPage from './MyBlogPage';
import SourcesPage from './SourcesPage';
import SitePage from './SitePage';
// Eager, unlike the lazy four below. This is where a plain query in the search
// box now lands, which makes it one of the most-reached pages in the shell -
// putting a network round trip between pressing Enter and seeing results would
// undo the point of searching here rather than at a search engine.
import SearchPage, { type SaveFields } from './SearchPage';
// ── Split out of the main bundle ──────────────────────────────────────────
// Three of the heaviest things this shell can show, none of which an ordinary
// new tab ever opens: the admin panel is ~3,400 lines that only an admin sees,
// and the composer and Ask are both deliberate destinations you arrive at
// by pressing something. Static imports put all three in the first chunk every
// visitor downloads and parses before the page could paint.
//
// Each is already rendered behind a condition, so the boundary was free. They
// are *not* wrapped in a spinner - see FEATURE_FALLBACK below for why.
//
// Research was renamed Explore in v1.17.0 and Ask in v2.0. Only what a reader
// sees changed — the file, the API routes and the tables kept the old name, so
// neither rename carried a migration. This is the seam between the two.
const AdminPage = lazy(() => import('./AdminPage'));
const BlogEditorPage = lazy(() => import('./BlogEditorPage'));
const AskPage = lazy(() => import('./ResearchPage'));
const ReadingPage = lazy(() => import('./ReadingPage'));
// Discovery, which took the Explore name in v2.0. Everyone gets it, but it is
// still somewhere you go rather than something every new tab shows.
const ExplorePage = lazy(() => import('./ExplorePage'));
// Settings became a route rather than a modal, which is what lets it come out
// of the main bundle: it used to be part of the shell whether or not anyone
// opened it, and it brings AiSettingsPanel with it. Nobody lands on a new tab
// by way of their own preferences, so paying for both on first paint bought
// nothing.
const SettingsPage = lazy(() => import('./SettingsPage'));
// The notes console, for the same reason - it opens on a keypress, over a page
// that is already there. It does *not* take RichEditor out of the main bundle
// with it: CommentsPanel imports the editor too, and the feed and reading list
// import `CommentBar` from CommentsPanel, so the whole module (editor included)
// is on the first-paint path regardless. Getting the editor out means giving
// CommentBar its own file first.
const NotesConsole = lazy(() => import('../components/NotesConsole'));

// Nothing for the first moment: the chunk usually arrives in a few tens of
// milliseconds, and a spinner that flashes and leaves reads as a glitch. On a
// phone with a weak signal it can take seconds, and seconds of nothing is a
// blank page, so after a beat it says it is loading (the delay is in the CSS).
const FEATURE_FALLBACK = <div className={styles.viewLoading} role="status">Loading…</div>;
import { parseArticlePath } from '../utils/articleUrl';
import { blogPathFor, blogRefOfUrl } from '../utils/blogUrl';
import { profilePathFor } from '../utils/profileUrl';
import { sitePathFor, siteDomainOf } from '../utils/siteUrl';
import { askArticlePath, askQuestionPath, askReferencePath } from '../utils/askUrl';
import { canonicalArticleKey } from '../utils/articleKey';
import { articleEmbed } from '../utils/noteEmbed';
import { postReferences } from '../utils/postReferences';
import { stashSeed } from '../utils/composerSeed';
import { fetchPageMeta, hostOf } from '../utils/pageMeta';
import { useFeeds, useSuggestedFeeds } from '../hooks/useFeeds';
import { useNotifications } from '../hooks/useNotifications';
import { useReadingList } from '../hooks/useReadingList';
import { useMyPosts } from '../hooks/useBlog';
import { useReadingFolders, nextShelfColor } from '../hooks/useReadingFolders';
import { useSettings, NoteDoc, NoteFolder } from '../hooks/useSettings';
import { applyAppearance, cacheAppearance, prefersReducedMotion, resolveAppearance } from '../utils/appearance';
import { markdownToHtml } from '../utils/markdown';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useLlm } from '../hooks/useLlm';
import { apiGet } from '../services/api';
import { siteAddress, siteName } from '../utils/site';
import { isJustSignedUp, clearJustSignedUp, followIntents, clearFollowIntents, rememberSaveIntent, takeSaveIntents } from '../utils/welcome';
import { track, Surface } from '../utils/analytics';
import { FeedFolder, FeedSubscription, CommentPrefs, ArticleMeta } from '../types';
import { ThemeSetting, ResolvedTheme } from '../App';

// Background depth - max px each blob leans as the cursor crosses the viewport.
// The far layer leans opposite the near ones, which is what sells the depth.
// The glow layer spans the whole page and scrolls with it (see .bgRoot), so the
// only motion applied here is the pointer lean - there is no scroll parallax.
const BLOB_LEAN = [-18, 32, 56] as const;

// A page that renders *inside* this shell instead of the new-tab body. Profiles
// and blog posts are read while signed in, so they keep the header, the search
// bar, the command console and the notes console rather than dropping the reader
// onto a bare page that has none of them. Logged-out visitors still get those
// same pages standalone - see App.tsx - since none of that chrome applies.
//
// The composer is in this list too. It is a writing surface, so the instinct is
// to strip the chrome away from it - but notes are the thing you write *from*,
// and sending an author back to the new tab to reread one is worse than a bar
// across the top. The bare-letter shortcuts below already stand down inside a
// text field, so nothing here steals a keystroke from the editor.
export type ShellView =
  | { kind: 'profile'; username: string; tab?: string | null; tag?: string | null }
  | { kind: 'post'; username: string; slug: string }
  | { kind: 'site'; domain: string }
  // The search page. In the shell rather than standalone because half of what
  // it searches - your notes, your bookmarks, your saves - is held by the shell
  // and filtered in the page, and because a search is a step in the middle of
  // something rather than somewhere you go.
  | { kind: 'search'; query: string; filter: SearchFilter }
  | { kind: 'myblog' }
  // Sources (§4.5): the follow list at its own address - where the phone tab
  // bar's second door lands, and a place worth an URL rather than a dialog.
  | { kind: 'sources' }
  // The reading list as a place: its own address, not a sheet over whatever
  // you were reading.
  | { kind: 'reading' }
  | { kind: 'editor'; postId: string | null }
  // Settings, which used to be a modal over whatever you were reading. As a
  // page every section is an address, so Back walks them, a link to one lands
  // on it, and the settings search can point at a single switch rather than
  // scrolling to it and hoping. `section` is null for the bare /settings.
  | { kind: 'settings'; section: SettingsSection | null; anchor?: string | null }
  // The moderation console, which used to be a modal over whatever you were
  // reading. As a page every tab is an address, so Back walks them and a report
  // alert in the bell can link straight to the report it is about.
  | { kind: 'admin'; tab: AdminTab | null; reportId?: string | null }
  // Ask is in the shell for the same reason the composer is: the notes
  // console and the reading list are what you dig into an article *against*,
  // and having to leave the conversation to check one would be the worse trade.
  | {
      kind: 'ask';
      threadId: string | null;
      seedUrl?: string | null;
      seedTitle?: string | null;
      seedQuestion?: string | null;
      /** Articles to attach to the next question without asking anything yet. */
      seedRefs?: string[];
    }
  // Discovery: a search over the instance, or the directory by category.
  | { kind: 'explore'; query: string; category: string | null; tab: ExploreTab };

interface Props {
  accessToken: string;
  username: string;
  isAdmin?: boolean;
  themeSetting: ThemeSetting;
  resolvedTheme: ResolvedTheme;
  onSetTheme: (t: ThemeSetting) => void;
  onLogout: () => void;
  onViewProfile?: (username: string) => void;
  navigate: (to: string, replace?: boolean) => void;
  view?: ShellView | null;
  /**
   * The current pathname, for the navigation rail's active row.
   *
   * Passed rather than derived from `view`, because the rail's matching rules
   * are written and tested against paths (see utils/railPlaces) and rebuilding
   * them out of view kinds would be a second copy of the same answer.
   */
  path: string;
}

export default function NewTabPage({ accessToken, username, isAdmin, themeSetting, resolvedTheme, onSetTheme, onLogout, onViewProfile, navigate, view, path: railPath }: Props) {
  const { settings, update: updateSetting, refresh: refreshSettings, loaded: settingsLoaded } = useSettings(accessToken);
  // Loaded once for the whole shell rather than per surface: the Explore
  // button on an article, the proofreader in the composer and the search bar's
  // ask shortcut all gate on the same "is a model connected" answer, and three
  // copies of that request would be three chances to disagree.
  const llm = useLlm(accessToken);

  // Sync theme setting from server on first load. The other way round for an
  // account made a moment ago in this tab: its stored theme is a default nobody
  // chose, and taking it turned the lights off on a visitor who had signed up
  // from a light page.
  useEffect(() => {
    if (!settingsLoaded) return;
    if (isJustSignedUp()) {
      if (settings.theme !== themeSetting) void updateSetting({ theme: themeSetting }).catch(() => {});
      return;
    }
    if (settings.theme !== themeSetting) onSetTheme(settings.theme);
  }, [settingsLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Accent, Today's text size and reduce motion, applied to the document once
  // the account's settings land, and cached for the next first paint.
  useEffect(() => {
    if (!settingsLoaded) return;
    const a = resolveAppearance(settings);
    applyAppearance(document.documentElement, a);
    cacheAppearance(localStorage, a);
  }, [settingsLoaded, settings.accent, settings.textSize, settings.reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleSetTheme(t: ThemeSetting) {
    onSetTheme(t);
    updateSetting({ theme: t });
  }

  // The tag list below is keyed on content, not identity, and both it and the
  // toggle read it rather than `settings.favoriteTags` directly. Every settings
  // write - and a notes autosave is one, repeatedly while someone writes -
  // replaces the whole settings object from a fresh JSON reply, so the array
  // inside it is new every time even when the tags have not changed. A callback
  // or a memoized child depending on that array's identity therefore saw every
  // save as a change and re-rendered the river for nothing. Keyed on the joined
  // contents, the identity only moves when the tags actually do.
  const favoriteTagsKey = (settings.favoriteTags ?? []).join('\u0000');
  const favoriteTags = useMemo(
    () => settings.favoriteTags ?? [],
    // Keyed on content on purpose - see above. `settings.favoriteTags` itself is
    // only read to build the fresh array when the key says it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [favoriteTagsKey],
  );

  // Star or unstar a tag from wherever it's shown. The toggle rules - including
  // what unstarring a tag covered by a broader favorite does - live in
  // utils/favoriteTags, so every surface behaves the same.
  const handleToggleFavoriteTag = useCallback((tag: string) => {
    updateSetting({ favoriteTags: toggleFavorite(favoriteTags, tag) });
  }, [favoriteTags, updateSetting]);

  const handleSetFavoriteTags = useCallback((favoriteTags: string[]) => {
    updateSetting({ favoriteTags });
  }, [updateSetting]);

  // ── Sites ──────────────────────────────────────────────────────────────
  // The sites you follow and their folders. In v2 this is what the sidebar is
  // (sites replaced bookmarks) as well as what the river reads from.
  const {
    subscriptions, folders: feedFolders, loaded: feedsLoaded, failed: feedsFailed,
    addFeed, addFeeds, updateFeed, removeFeed,
    setFavorite, reorderSites, applyUnreadCounts, markFolderRead,
    createFolder: createFeedFolder, updateFolder: updateFeedFolder, removeFolder: removeFeedFolder,
    reorderFolders: reorderFeedFolders, reload: reloadFeeds,
  } = useFeeds(accessToken);
  // The favorite sites' domains, for the reading list's magazine view: a saved
  // article from a favorite site gets the same feature spacing the feed gives
  // it. Matched on the host because a saved row carries the article's URL, not
  // the subscription it arrived through - the feed knows the subscription by
  // id; the list only knows where the piece lives.
  const favoriteDomains = useMemo(() => {
    const set = new Set<string>();
    for (const s of subscriptions) {
      if (!s.favorite) continue;
      const d = siteDomainOf(s.url);
      if (d) set.add(d);
    }
    return set;
  }, [subscriptions]);
  const [showFeedManager, setShowFeedManager] = useState(false);
  // Stable identities for the river's props. FeedPanel is memoized, and these
  // two were inline closures - a new function on every shell re-render, which
  // includes every notes autosave landing (see the note on favoriteTags above).
  // A memoized child only skips when every prop is referentially equal.
  const handleManageFeeds = useCallback(() => setShowFeedManager(true), []);
  // Today's view, resolved once: the v2 key when a reader has picked, the
  // legacy rssLayout translated until then, every retired name mapped onto one
  // of the four (see utils/feedStyle). One bundle so the top bar's switcher
  // and the panel can't disagree about what is on.
  const feedAppearance = useMemo<FeedAppearance>(() => ({
    style: resolveFeedStyle({ feedStyle: settings.feedStyle, rssLayout: settings.rssLayout }),
    density: settings.feedDensity ?? 'comfortable',
    showImages: settings.feedShowImages !== false,
    dimRead: settings.feedDimRead !== false,
    onChange: patch => { void updateSetting(patch); },
  }), [settings.feedStyle, settings.rssLayout, settings.feedDensity, settings.feedShowImages, settings.feedDimRead, updateSetting]);
  const handleReadingLayoutChange = useCallback(
    (l: 'list' | 'cards' | 'magazine') => { void updateSetting({ readingListLayout: l }); },
    [updateSetting],
  );
  const handleOpenLibrary = useCallback(
    () => navigate(`${profilePathFor(username)}?tab=library`),
    [navigate, username],
  );
  const rssOn = settings.rssEnabled !== false;

  // The picker is a first-run thing, so it only asks the server for suggestions
  // when it's actually going to appear; the manager asks whenever it's open.
  const needsOnboarding = rssOn && settingsLoaded && feedsLoaded
    && settings.feedOnboarded !== true && subscriptions.length === 0;
  // Read once, on mount: whether this tab has just created the account, and
  // which sites were behind the front page's edition when they did.
  // Both are a hand-off from the signed-out side (utils/welcome), and held in
  // state so the picker sees one stable answer for its whole life.
  const [signupHandoff] = useState(() => ({ afterSignup: isJustSignedUp(), preselect: followIntents() }));
  const { suggested } = useSuggestedFeeds(accessToken, showFeedManager || needsOnboarding);

  // Held whole as well as destructured: the embedded ProfilePage takes the
  // binding so its Library tab shares this exact list instead of loading a
  // second copy that would drift from it.
  const readingListBinding = useReadingList(accessToken);
  const { items: readingList, saveItem, updateItem, setInLibrary, removeItem, restoreItem, moveToFolder, archiveItem, reloadReadingList } = readingListBinding;

  // What was saved on the front page before there was anywhere to save it. The
  // reload at the end is for the list's own first load, which can be answered
  // before these land and arrive after them.
  useEffect(() => {
    const waiting = takeSaveIntents();
    if (waiting.length === 0) return;
    void Promise.all(waiting.map(a => saveItem(a).catch(() => rememberSaveIntent(a))))
      .then(reloadReadingList)
      .catch(() => { /* the list's own load reports its failures */ });
  }, [saveItem, reloadReadingList]);

  // ── The phone tab bar ───────────────────────────────────────────────────
  // On a phone the shell's way around lives at the bottom of the screen, where
  // the thumb already is: one pill bar - Today, Sources, Ask, Reading, Posts -
  // that is simply *there*, the way furniture is. It replaced the dock (see
  // PondTabBar for why), and it stays put while you scroll; what changes as you
  // move is which label wears fern.
  const isPhone = useMediaQuery('(max-width: 620px)');
  // Bumped by the bar's reading-list door; ReadingList opens on the change.
  // The reading list room is up: the bar lives UNDER its sheet the way a tab
  // bar does - the room's backdrop stops at --dock-h, the bar's zone - carrying
  // the room's way out instead of the feed's.
  // Bumped by the bar's Today door while the room is up: closes it,
  // the mirror of openRequest.

  // The bar's badge and the right rail's numbers: one pile, counted once. The
  // rail (§4.1) reads it the way the triage room does - total time, the short
  // ones, the head of a 15-minute window, what cleanup would name - all through
  // the same pure utils, so neither surface can quote a different list.
  const pileItems = useMemo(() => readingList.filter(i => !i.inLibrary), [readingList]);
  const pileCount = pileItems.length;
  const [readingOrder, setReadingOrder] = useState(loadReadingOrder);
  const pickReadingOrder = useCallback((key: ReadingOrderKey) => {
    const next = newOrder(key);
    storeReadingOrder(key);
    setReadingOrder(next);
    return next;
  }, []);
  // What was put off is written by the reading page, so it is read again on the
  // way out of there.
  const onReadingPage = view?.kind === 'reading';
  const pileRail = useMemo(() => {
    const later = onReadingPage ? [] : loadReadLater();
    const q = buildQueue(laterFirst(orderPile(pileItems, readingOrder), later), '15');
    const head = q.items[0] ?? null;
    const headMins = head ? parseMinutes(head.readTime) : null;
    return {
      minutesLabel: formatDuration(totalMinutes(pileItems)),
      underFive: pileItems.filter(i => (parseMinutes(i.readTime) ?? Number.POSITIVE_INFINITY) <= 5).length,
      upNext: head ? {
        title: head.title,
        meta: [
          headMins != null ? `${headMins} min` : null,
          q.items.length > 1 ? `plus ${q.items.length - 1} more` : null,
        ].filter(Boolean).join(' · '),
      } : null,
      cleanupCount: staleCandidates(pileItems).length,
    };
  }, [pileItems, readingOrder, onReadingPage]);
  // Shelves, so an article filed from the reading list can be dropped straight
  // onto one without a detour through the Library.
  const { folders: readingFolders, createFolder: createReadingFolder, upsertFolder: upsertReadingFolder, reloadFolders } = useReadingFolders(accessToken);

  /**
   * Both halves of the reading list, re-read from the server. The list opens
   * onto this rather than onto whatever was true when the tab was - a new tab
   * can sit untouched all day while the same account reads and files elsewhere.
   *
   * The shelves come with it: an article archived on another device created the
   * Archived shelf there, and a rail that knows about the articles but not the
   * folder they are on has nowhere to show them.
   */
  const refreshReadingList = useCallback(() => {
    void reloadReadingList();
    void reloadFolders();
  }, [reloadReadingList, reloadFolders]);

  /**
   * Clearing an article off the reading list. Archives rather than deletes, so
   * the row - and with it the article's save count - survives.
   *
   * The shelf comes back because this may be the call that created it: the
   * Archived shelf is made on first use, and without folding it in here the
   * Library sidebar would not show it until the next reload.
   */
  const handleArchiveReadingItem = useCallback(async (id: string) => {
    const folder = await archiveItem(id);
    if (folder) upsertReadingFolder(folder);
    return folder;
  }, [archiveItem, upsertReadingFolder]);

  // Naming a shelf from a card's Save menu. The colour isn't asked for there -
  // that menu is one field wide and the point is not to break the save you were
  // already making; the first unused hue is what the Library would have
  // suggested anyway, and it can be recoloured there.
  const handleCreateReadingFolder = useCallback(async (name: string) => {
    const created = await createReadingFolder(name, nextShelfColor(readingFolders));
    return created.id;
  }, [createReadingFolder, readingFolders]);

  // Feed articles used to be accumulated here to give the search box something
  // to filter. They aren't any more: SearchBar queries /feeds/search directly,
  // which reaches the whole archive instead of whatever had been loaded.

  // Pending feed article save (shows SaveArticleModal)
  // The article the save dialog is open on. Exactly SaveFields plus the button
  // to fill in once it commits — the article's own id used to be in here too
  // and was never read, which mattered once the search results started sending
  // articles that have no feed-item id to send.
  type PendingSave = SaveFields & { markSaved: () => void };
  const [savingArticle, setSavingArticle] = useState<PendingSave | null>(null);

  // Bookmarklet mode - true when this window was opened by a bookmarklet
  const bookmarkletModeRef = useRef(false);

  // Modal state. `addSiteUrl` pre-fills Follow a site: the bookmarklet's page,
  // or the console's `add <domain>`.
  const [showAddSite, setShowAddSite] = useState(false);
  const [addSiteUrl, setAddSiteUrl] = useState('');
  // Where the open Follow a site dialog was opened from, for analytics.
  const [addSiteSurface, setAddSiteSurface] = useState<Surface>('sidebar');
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [showImportOpml, setShowImportOpml] = useState(false);
  // A folder the console asked the sidebar to open. `at` makes asking twice
  // for the same folder still count as a new request.
  const [revealFolder, setRevealFolder] = useState<{ id: string; at: number } | null>(null);
  const [showNotifications, setShowNotifications] = useState(false);
  const { unread: notifUnread, notifications, loading: notifLoading, loadList: loadNotifications, markAllRead: markNotificationsRead, clearAll: clearNotifications, clearOne: clearNotification } = useNotifications(accessToken);
  // The thread reader: opened on a shared article link the app was
  // loaded at, or from a comment card on a profile, which also names the comment
  // to land on. It is an overlay rather than a shell view, so it carries its own
  // state instead of routing - ArticleDetailModal owns the reader history entry
  // while it is up, and putting it in the router as well would leave two things
  // pushing the same URL.
  const [thread, setThread] = useState<{ url: string; commentId?: string; meta?: ArticleMeta } | null>(() => {
    const url = parseArticlePath(window.location.pathname);
    if (!url) return null;
    const c = new URLSearchParams(window.location.search).get('c');
    return { url, commentId: c ?? undefined };
  });
  // The address moved, and not because a reader opened over the page (that one
  // writes its own history entry and the router never hears of it). An article's
  // address means the article: Back onto one used to draw Today underneath it and
  // nothing else. Anywhere else means the reader is not what was asked for, so it
  // goes - left up, it sat on top of the page the press had just opened.
  const routedPath = useRef(railPath);
  useEffect(() => {
    if (routedPath.current === railPath) return;
    routedPath.current = railPath;
    const url = parseArticlePath(railPath);
    setThread(url ? { url, commentId: new URLSearchParams(window.location.search).get('c') ?? undefined } : null);
  }, [railPath]);
  // Closing an article the browser was sent straight to leaves Today, which is
  // what is underneath, so the address says so.
  const closeThread = useCallback(() => {
    setThread(null);
    if (parseArticlePath(railPath)) navigate('/', true);
  }, [railPath, navigate]);
  const openThread = useCallback((url: string, commentId?: string) => setThread({ url, commentId }), []);
  // The same reader, opened from a row that already knows the article - the
  // Library's. The reader still resolves by URL; the row's own headline, source
  // and lead are what it falls back on when the archive has nothing for it.
  const openSaved = useCallback((url: string, meta?: ArticleMeta) => setThread({ url, meta }), []);

  // Where a search result for an article or a post actually goes.
  //
  // A post written on this instance has a real page of its own, so it gets that
  // page rather than the reader - the reader would be Newt showing a syndicated
  // copy of something it hosts, with the author's own layout, tags and comments
  // sitting one redundant level away. Everything else opens the reader, which is
  // the Newt page for an article from anywhere else.
  //
  // blogRefOfUrl is origin-checked, and that is the load-bearing part: a feed can
  // carry any link at all, and a lookalike /u/<name>/<slug> on someone else's
  // host must open as the foreign article it is, not as a local author's post.
  const openSearchResult = useCallback((url: string) => {
    const ref = blogRefOfUrl(url);
    if (ref) navigate(blogPathFor(ref.username, ref.slug));
    else openThread(url);
  }, [navigate, openThread]);

  // A publisher's page is a real route, unlike the reader above: it is a page
  // you scroll and can link to, not an overlay over the one you were on.
  const goSite = useCallback((domain: string) => navigate(sitePathFor(domain)), [navigate]);

  // Where a plain query in the search box goes. A route rather than an overlay,
  // for the reason the site page is one: results are a page you read, scroll and
  // can send to somebody, and the tab you picked is part of the address.
  /**
   * Saving an article, from wherever the reader found it.
   *
   * Named rather than inline on the feed, because the search results offer
   * the same Save button and must make the same write - including the parts
   * that are policy rather than plumbing: whether a save stops for the dialog,
   * and that a shelf skips the reading list. Two copies of that would be two
   * answers to what Save means, decided by which list you found the article in.
   */
  const handleSaveArticle = useCallback(async (
    a: SaveFields,
    card: { markSaved: () => void; restore: () => void },
    dest?: { folderId: string | null },
  ) => {
              const fields = {
                url: a.url,
                title: a.title,
                source: a.source,
                readTime: a.readTime != null ? `${a.readTime} min` : '',
                tag: a.categories.map(c => c.trim().toLowerCase()).filter(Boolean).join(','),
                imageUrl: a.imageUrl ?? '',
                // The lead rides along so the saved row's magazine view has
                // something to show. The card sent the longest form it had;
                // a surface without feed text sends nothing and the row
                // keeps the column's empty default until the backfill or a
                // later save fills it.
                snippet: a.snippet ?? '',
              };
              // Both committed paths fill the card's Save button in first
              // and talk to the server after. They used to wait for the
              // round trip - two of them, for a shelf - which left the card
              // looking untouched for as long as the network took, so the
              // press read as having missed. Every other write in the
              // reading list already commits locally and reconciles behind
              // the scenes (see useReadingList); this is the one that
              // didn't.
              //
              // Picking a shelf is already a decision about this article, so
              // it never stops for the dialog - and it skips the reading
              // list, since filing it there first would only mean fishing it
              // back out again.
              if (dest) {
                card.markSaved();
                try {
                  // One request, filed where it was sent: the create used to
                  // be followed by a move, which is two round trips and a
                  // window where the article sat in the reading list.
                  await saveItem(fields, dest);
                } catch {
                  card.restore();
                }
                return;
              }
              if ((settings.saveArticleMode ?? 'instant') === 'instant') {
                // Save with the article's own metadata - no dialog
                card.markSaved();
                try {
                  await saveItem(fields);
                } catch {
                  card.restore();
                }
              } else {
                // The dialog is its own feedback: it holds the screen while
                // it saves and stays open if that fails. So this one waits
                // for the real answer - by the time the dialog is out of the
                // way the card behind it already reads as saved.
                setSavingArticle({ ...a, markSaved: card.markSaved });
              }
  }, [saveItem, settings.saveArticleMode]);

  const openSearchPage = useCallback((q: string) => navigate(searchPathFor(q)), [navigate]);

  // The Ask button on an article. Undefined when no model is connected, so
  // every surface that takes it (the reader, the feed, the reading list) hides
  // the button rather than offering one that opens a settings screen.
  //
  // The article travels in the URL rather than in state, so the thread that
  // comes back is a page you can reload, share with yourself, or reach with the
  // back button — the same treatment the reader path gets.
  //
  // It takes the reader's place in the history when the reader put itself there.
  // Pressing Ask closes the reader, so leaving its entry behind made Back stop at
  // an article nobody had open; this way Back goes to the list it came from, and
  // the article is pinned at the top of the conversation.
  const goAsk = useCallback(
    (url: string, title: string) => {
      const overPage = isReaderEntry();
      setThread(null);
      navigate(askArticlePath(url, title), overPage);
    },
    [navigate],
  );
  const openAsk = llm.hasModel ? goAsk : undefined;

  // Following from a site page goes through the shell's subscription list, so
  // the feed panel, the manager and the category filter all see the new feed
  // without a reload. The URL handed over is the site's front page - the server
  // does its own feed discovery, and rejects with a message if there's nothing
  // to find. Uncategorised on purpose: filing it is a separate decision.
  const handleFollowSite = useCallback(async (siteUrl: string) => {
    await addFeed(siteUrl, { surface: 'site' });
  }, [addFeed]);

  // Profile (avatar) for the top bar; kept in sync by the settings Account tab
  const [profile, setProfile] = useState<UserProfile | null>(null);
  useEffect(() => {
    if (!accessToken) return;
    apiGet<UserProfile>('/api/v1/account').then(setProfile).catch(() => {});
  }, [accessToken]);

  /**
   * What "this page" means to a question asked from here.
   *
   * Whatever is open to be read, in the order it sits in front of the reader:
   * the comment thread over everything, then the article reader, then a post
   * being read in the shell. The label is what the newt button's Ask field
   * shows, so the reader can see what the model is about to be handed before
   * they type - "about this article" and a silent "about nothing in
   * particular" should not look the same.
   *
   * A post travels as its absolute URL rather than the route: the server keys
   * every piece of context on a canonical article URL, and a post written here
   * is one it can look up without leaving the building (see articleContextFor).
   */
  const page = useMemo<{ url?: string; label: string | null }>(() => {
    if (thread?.url) return { url: thread.url, label: 'this article' };
    if (view?.kind === 'post') {
      return {
        url: `${window.location.origin}${blogPathFor(view.username, view.slug)}`,
        label: 'this post',
      };
    }
    return { url: undefined, label: null };
  }, [thread, view]);

  /**
   * The search bar's /ask, which goes straight to Ask.
   *
   * It used to open its own overlay with a "continue in Explore" button
   * underneath, which was one surface too many: the overlay could not take a
   * follow-up, could not be returned to, and its only real affordance was
   * handing the question to the page that could do both. So it goes there in
   * the first place. Whichever reader is open rides along as context: the
   * comment thread if there is one, otherwise the iframe reader.
   *
   * `refs` are articles a /reference pinned to the question before it was sent,
   * which the newt button's Ask field collects and the search bar does not -
   * there, /reference is a command of its own and lands in referenceInAsk
   * below.
   */
  const askQuestion = useCallback((question: string, refs: string[] = []) => {
    navigate(askQuestionPath(question, page.url, refs));
  }, [navigate, page]);

  /**
   * The newt button's Save: put whatever is open into the reading list.
   *
   * The title is fetched rather than passed in, because none of the three
   * things `page` can be actually carries one - the comment thread and the
   * reader both travel as a bare URL, and a post travels as an address built
   * from a username and a slug. Resolving it here costs one request, and only
   * when Save is pressed.
   *
   * The host is the fallback, on the same principle the reader settled on in
   * 1.20.4: a link whose metadata cannot be read is still a good link, and a
   * reading list row named after its domain is worth more than a blank one.
   * fetchPageMeta never throws, so this only fails if the save itself does -
   * which the button reports.
   */
  const savePage = useCallback(async () => {
    if (!page.url) return;
    const meta = await fetchPageMeta(page.url);
    const host = hostOf(page.url);
    await saveItem({
      url: page.url,
      title: meta.title || host,
      source: host,
      readTime: '',
      tag: '',
      imageUrl: meta.image || '',
      // No lead to capture: the page metadata fetch returns a title and an
      // image, not the article's text. Empty is the column's default, and
      // the archive backfill is what fills rows like this one later.
      snippet: '',
    });
  }, [page, saveItem]);

  /**
   * The search bar's /reference: carry an article to Ask and attach it to
   * whatever gets asked next.
   *
   * Nothing is sent — that is the difference from /ask, and the reason both
   * exist. /ask is a question that happens to have an article behind it;
   * /reference is an article in search of a question, and the question is typed
   * on the other side.
   */
  const referenceInAsk = useCallback((url: string) => {
    navigate(askReferencePath(url));
  }, [navigate]);
  const [showConsole, setShowConsole] = useState(false);
  const [consoleFading, setConsoleFading] = useState(false);
  const showConsoleRef = useRef(false);
  showConsoleRef.current = showConsole;
  const consoleFadingRef = useRef(false);
  consoleFadingRef.current = consoleFading;

  function closeConsole() {
    if (consoleFadingRef.current) return;
    setConsoleFading(true);
    setTimeout(() => { setShowConsole(false); setConsoleFading(false); }, 320);
  }
  const closeConsoleRef = useRef(closeConsole);
  closeConsoleRef.current = closeConsole;

  // Notes console - slides up from the bottom, opened via the launcher button
  const [showNotes, setShowNotes] = useState(false);
  const showNotesRef = useRef(false);
  showNotesRef.current = showNotes;
  const [notesFading, setNotesFading] = useState(false);
  const notesFadingRef = useRef(false);
  notesFadingRef.current = notesFading;
  // Set when notes are opened from a hit in the main search bar: which note to
  // land on, and the term that found it (seeded into the console's own filter).
  const [notesTarget, setNotesTarget] = useState<{ id: string; query: string } | null>(null);
  // Set when the newt button's New note was what opened the console, so it
  // starts on a blank note rather than on whatever was last being written.
  const [notesNew, setNotesNew] = useState(false);

  function closeNotes() {
    if (notesFadingRef.current) return;
    setNotesFading(true);
    setTimeout(() => {
      setShowNotes(false); setNotesFading(false); setNotesTarget(null); setNotesNew(false);
    }, 320);
  }

  // The two ways the newt button opens the console. Both clear the other's
  // instruction: opening Notes after New note must not make a second blank one.
  const openNotes = useCallback(() => {
    setNotesNew(false);
    setNotesTarget(null);
    setShowNotes(true);
  }, []);
  const openNewNote = useCallback(() => {
    setNotesTarget(null);
    setNotesNew(true);
    setShowNotes(true);
  }, []);

  // ── Where the shell's own doors go ──
  const goFeed = useCallback(() => navigate('/'), [navigate]);
  const goAskPage = useCallback(() => navigate('/ask'), [navigate]);

  // ── The phone tab bar's state ──
  // Which door is lit. The room counts as Reading wherever it is up - the bar
  // stays under its sheet and the lit door says where you actually are - and
  // the blog manager's whole subtree (the manager and the editor) counts as
  // Posts. Everywhere else the bar names nothing: a profile or a site page is
  // somewhere you arrived from, and lighting a door for it would lie.
  const pondActive: PondTabId | null = useMemo(() => {
    if (view?.kind === 'reading') return 'reading';
    if (view == null) return 'today';
    if (view.kind === 'myblog' || view.kind === 'editor') return 'posts';
    if (view.kind === 'sources') return 'sources';
    return null;
  }, [view]);
  // Today while the room is up closes the room rather than navigating: the
  // feed is already underneath the sheet, and a navigate to '/' there is a
  // no-op that leaves the room standing.
  const pondToday = useCallback(() => goFeed(), [goFeed]);
  const pondReading = useCallback(() => navigate(READING_PATH), [navigate]);
  const pondPosts = useCallback(() => navigate('/blog'), [navigate]);
  // Focus surfaces stand the bar down: a conversation in Ask has its composer
  // at the foot of the screen, a post detail carries its own comment dock per
  // the board, and the editor wants every pixel for writing.
  //
  // Ask's home is not one of them. The board draws the bar under it, with the
  // composer parked above - it is a place you arrive at, like Today, and
  // standing the bar down there left a phone with no way off the page but the
  // hamburger. A conversation is anything with a thread or a seed in the URL;
  // the seed becomes a thread the moment it is asked.
  const askHome = view?.kind === 'ask' && !view.threadId && !view.seedQuestion && !view.seedUrl;
  const pondBarStandsDown = view != null && !askHome && ['ask', 'post', 'editor'].includes(view.kind);

  // Go and read the notes again whenever the console opens. Settings are
  // fetched once, at sign-in, so a tab that has been open since this morning is
  // holding this morning's notes - and writing in it used to post that whole
  // stale set back over everything written since. The server no longer lets
  // that destroy anything (see the notes revision in routes/settings), but the
  // console should still be showing what is actually there.
  useEffect(() => {
    if (!showNotes) return;
    refreshSettings().catch(() => {});
  }, [showNotes]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sends the revision the console is editing, and reports back what the server
  // actually stored - which is not always what was sent, when two devices have
  // both been writing.
  const saveNotes = useCallback(async (
    noteDocs: NoteDoc[], noteFolders: NoteFolder[], noteTreeOrder: string[], notesRev: number,
  ) => {
    const s = await updateSetting({ noteDocs, noteFolders, noteTreeOrder, notesRev });
    return {
      docs: s.noteDocs ?? [],
      folders: s.noteFolders ?? [],
      order: s.noteTreeOrder ?? [],
      rev: s.notesRev ?? notesRev,
      merged: !!s.notesMerged,
    };
  }, [updateSetting]);

  // An Ask answer, kept as a note: the shell's notes pipeline is the one place
  // notes are written, so Ask hands the answer here rather than growing a
  // second writer. Markdown becomes the HTML the notes editor stores, and the
  // note lands on top the way every new note does.
  const handleSaveNote = useCallback(async (markdown: string, title: string) => {
    const id = crypto.randomUUID?.() ?? `n_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const doc: NoteDoc = {
      id,
      title: title.trim() || 'Ask answer',
      body: markdownToHtml(markdown),
      updatedAt: Date.now(),
    };
    await saveNotes(
      [doc, ...(settings.noteDocs ?? [])],
      settings.noteFolders ?? [],
      [id, ...(settings.noteTreeOrder ?? [])],
      settings.notesRev ?? 0,
    );
  }, [settings, saveNotes]);

  // Stable identity: the search bar memoises its suggestions on this
  const openNoteFromSearch = useCallback((id: string, query: string) => {
    setNotesTarget({ id, query });
    setShowNotes(true);
  }, []);

  // ── The word of the day ──
  // Saving one makes a note named after it, and a note with that name is how a
  // word is known to be saved, so deleting the note un-saves it.
  const savedWords = useMemo(
    () => new Map((settings.noteDocs ?? []).filter(n => !n.deletedAt).map(n => [n.title.trim().toLowerCase(), n.id])),
    [settings.noteDocs],
  );
  const wordNotes = useMemo<WordNotes>(() => ({
    saved: savedWords,
    // Not before the notes are here: a save sends the whole list.
    onSave: (w, seen) => !settingsLoaded ? Promise.reject(new Error('notes not loaded')) : handleSaveNote([
      `*${w.say} · ${w.part}*`,
      w.meaning,
      seen && `> ${seen.before}${seen.match}${seen.after}\n>\n> ${[seen.title, seen.source].filter(Boolean).join(' · ')}`,
      w.origin,
    ].filter(Boolean).join('\n\n'), w.word),
    onOpen: id => openNoteFromSearch(id, ''),
  }), [savedWords, settingsLoaded, handleSaveNote, openNoteFromSearch]);
  const showWord = settings.wordOfDay !== false;
  // Where Today has a rail; the same width TodayViews gives it one.
  const hasRail = useMediaQuery('(min-width: 1000px)');

  // The rail beside Today's welcome, built once per change of what is in it: the
  // panel is memoized, and a fresh element every shell render would defeat it.
  // Undefined when there is nothing to put there, so the page isn't narrowed for
  // an empty column.
  const todayRail = useMemo(() => (pileCount > 0 || showWord) && hasRail ? (
    <TodayPileRail
      count={pileCount}
      minutesLabel={pileRail.minutesLabel}
      underFive={pileRail.underFive}
      upNext={pileRail.upNext}
      cleanupCount={pileRail.cleanupCount}
      word={showWord ? <WordCard /> : undefined}
      onOpenRoom={() => navigate(READING_PATH)}
    />
  ) : undefined, [pileCount, pileRail, navigate, showWord, hasRail]);
  const todayWord = useMemo(
    () => (showWord && !hasRail ? <WordLine /> : undefined),
    [showWord, hasRail],
  );

  // Publishing a note: hand the composer a copy and go there. The console owns
  // no routing of its own, so the trip is made from here - and since the
  // composer now lives in this shell, it is an ordinary navigation rather than
  // the document load startRepost still has to make from a standalone page.
  //
  // The console is dismissed on the way out: it slides over the bottom of the
  // page, and it would otherwise be sitting on top of the post it just seeded.
  const handleTurnNoteIntoPost = useCallback((title: string, body: string) => {
    stashSeed({ title, body });
    closeNotes();
    navigate('/blog/new');
  }, [navigate]); // eslint-disable-line react-hooks/exhaustive-deps

  // Your own posts, for the same picker. Fetched only once the notes console is
  // actually open - passing a null token is how the other gated hooks here
  // decline to fetch - because a new tab that never writes a note should not be
  // paying for a list of blog posts on every load.
  //
  // Ask joins the gate for the same reason the console is on it: /reference
  // works in its composer too, and a picker that silently omits your own posts
  // on one screen and lists them on another is worse than either answer.
  const { posts: myPosts } = useMyPosts(
    showNotes || view?.kind === 'ask' ? accessToken : null,
  );

  // What a note's /reference command can point at: everything saved, and
  // everything you have written. Archived items stay on the list - having
  // finished an article is a reason to write about it, not a reason to lose the
  // ability to cite it - and so do drafts, since a note is private too.
  //
  // Saved articles lead because that is what the command was for and what the
  // longer of the two lists is; posts are few and are found by typing.
  //
  // Split in two because the newt button's Ask field gets only the first half.
  // Your own posts are fetched on demand (the gate above), so a picker that
  // offered them here would list them on a tab that had opened notes and omit
  // them on one that hadn't - and the newt button is a shortcut in the same
  // sense the search bar's /reference is, where saved articles and the feed
  // archive have always been the whole corpus. The fuller pickers are in the
  // note editor and Explore's composer, which is where the choosing is meant to
  // happen.
  const articleReferences = useMemo(() => readingList.map(articleEmbed), [readingList]);
  const noteReferences = useMemo(
    () => [...articleReferences, ...postReferences(myPosts)],
    [articleReferences, myPosts],
  );

  // What the feed's Save buttons read their state off. Keyed the way the server
  // matches a duplicate save (see canonicalArticleKey), so an article saved from
  // the bookmarklet with a "?utm_source=" on it still shows as saved on the card
  // the river dealt.
  const savedArticleKeys = useMemo(
    () => new Set(readingList.map(i => canonicalArticleKey(i.url))),
    [readingList],
  );

  // Pressing a filled Save button. Every copy goes - one article can be filed on
  // more than one shelf, and leaving a copy behind would leave the button still
  // showing as saved, which reads as a press that did nothing.
  const handleUnsaveArticle = useCallback((url: string) => {
    const key = canonicalArticleKey(url);
    for (const item of readingList) {
      if (canonicalArticleKey(item.url) === key) removeItem(item.id);
    }
  }, [readingList, removeItem]);

  const [editingSite, setEditingSite] = useState<FeedSubscription | null>(null);
  const [editingFolder, setEditingFolder] = useState<FeedFolder | null>(null);

  // Only one overlay at a time. Opening the notes console, the command console,
  // or the follow-a-site dialog tears down every other dialog on screen -
  // otherwise a console typed over a half-filled dialog leaves two surfaces
  // fighting for Escape and for focus.
  //
  // Settings is not in this list any more. It is a page rather than an overlay,
  // so a console opened over it has nothing to fight with, and tearing it down
  // would mean a keypress silently navigating away from what you were editing.
  type Overlay = 'notes' | 'console' | 'addSite';
  const dismissOtherOverlays = useCallback((keep: Overlay) => {
    if (keep !== 'console') { setShowConsole(false); setConsoleFading(false); }
    if (keep !== 'notes') { setShowNotes(false); setNotesFading(false); setNotesTarget(null); setNotesNew(false); }
    if (keep !== 'addSite') { setShowAddSite(false); setAddSiteUrl(''); }
    setShowNewFolder(false);
    setShowImportOpml(false);
    setEditingSite(null);
    setEditingFolder(null);
    setSavingArticle(null);
  }, []);

  useEffect(() => { if (showNotes) dismissOtherOverlays('notes'); }, [showNotes, dismissOtherOverlays]);
  useEffect(() => { if (showConsole) dismissOtherOverlays('console'); }, [showConsole, dismissOtherOverlays]);
  useEffect(() => { if (showAddSite) dismissOtherOverlays('addSite'); }, [showAddSite, dismissOtherOverlays]);

  const openAddSite = useCallback((url = '', surface: Surface = 'sidebar') => {
    setAddSiteUrl(url);
    setAddSiteSurface(surface);
    setShowAddSite(true);
  }, []);

  const [feedRefreshKey, setFeedRefreshKey] = useState(0);

  // Detect bookmarklet intent from URL params (set before React renders)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const intent = params.get('intent');
    if (!intent) return;
    bookmarkletModeRef.current = true;
    const url = decodeURIComponent(params.get('url') ?? '');
    const title = decodeURIComponent(params.get('title') ?? '');
    window.history.replaceState({}, '', window.location.pathname);
    if (intent === 'save-article') {
      let source = '';
      try { source = new URL(url).hostname.replace(/^www\./, ''); } catch {}
      setSavingArticle({ url, title, source, categories: [], readTime: null, imageUrl: null, markSaved: () => { if (window.opener) window.close(); } });
    } else if (intent === 'add-bookmark' || intent === 'add-site') {
      // 'add-bookmark' is what bookmarklets dragged out before v2 still send.
      openAddSite(url);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Backtick opens the console (when consoleEnabled in settings)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.code !== 'Backquote') return;
      if (!settings.consoleEnabled) return;
      if (isTypingTarget(e.target)) return;
      e.preventDefault();
      if (showConsoleRef.current) { closeConsoleRef.current(); } else { setShowConsole(true); }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [settings.consoleEnabled]);

  // "n" opens notes - the same letter the launcher button shows. Escape closes,
  // handled inside the console itself.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'n' && e.key !== 'N') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      if (showNotesRef.current) return;
      e.preventDefault();
      // The plain console, on whatever was last being written - the letter is
      // the newt button's Notes row, not its New note one.
      setNotesNew(false);
      setShowNotes(true);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // ── Site and folder actions, from the sidebar, the dialogs and the console ──

  const handleCreateFolder = useCallback(async (name: string, color: string) => {
    await createFeedFolder(name, color);
  }, [createFeedFolder]);

  const handleSaveFolder = useCallback(async (id: string, updates: { name: string; color: string }) => {
    await updateFeedFolder(id, updates);
  }, [updateFeedFolder]);

  // Deleting a folder never unfollows what's in it: those sites become unfiled.
  const handleDeleteFolder = useCallback(async (id: string) => {
    await removeFeedFolder(id);
    setFeedRefreshKey(k => k + 1);
  }, [removeFeedFolder]);

  const handleMarkFolderRead = useCallback((id: string) => {
    markFolderRead(id).then(() => setFeedRefreshKey(k => k + 1)).catch(() => {});
  }, [markFolderRead]);

  const handleUnfollow = useCallback(async (id: string) => {
    await removeFeed(id);
    setFeedRefreshKey(k => k + 1);
  }, [removeFeed]);

  // Anything that changes what's in the river (the feed address, the folder)
  // reloads it. A rename or a favorite doesn't need to.
  const handleSaveSite = useCallback(async (id: string, updates: Parameters<typeof updateFeed>[1]) => {
    await updateFeed(id, updates);
    if ('url' in updates || 'feedFolderId' in updates) setFeedRefreshKey(k => k + 1);
  }, [updateFeed]);

  const handleAddSite = useCallback(async (
    url: string, opts: { name?: string; feedFolderId: string | null; favorite: boolean },
  ) => {
    await addFeed(url, { ...opts, surface: addSiteSurface });
    setFeedRefreshKey(k => k + 1);
  }, [addFeed, addSiteSurface]);

  // The console's `add site` still speaks the bookmark-shaped payload it was
  // written for; only the address, name and folder mean anything to a site.
  const handleConsoleAddSite = useCallback(async (p: { domain: string; name: string; folderId: string }) => {
    await handleAddSite(p.domain, { name: p.name, feedFolderId: p.folderId || null, favorite: false });
  }, [handleAddSite]);

  const siteActions = useMemo<Omit<SiteActions, 'onOpened'>>(() => ({
    openMode: settings.bookmarkOpenMode ?? 'same-tab',
    onEditSite: setEditingSite,
    onUnfollowSite: site => setEditingSite(site),
    onToggleFavorite: site => { setFavorite(site.id, !site.favorite).catch(() => {}); },
    onOpenSitePage: domain => goSite(domain),
  }), [settings.bookmarkOpenMode, setFavorite, goSite]);

  // Comment display prefs, shared by the feed and reading-list threads
  const commentPrefs = useMemo<CommentPrefs>(() => ({
    showPublic: settings.commentsShowPublic !== false,
    // Fall back to the legacy boolean for accounts saved before the 3-way setting
    defaultVisibility: settings.commentsDefaultVisibility
      ?? (settings.commentsDefaultPublic ? 'public' : 'private'),
    sort: settings.commentsSort ?? 'newest',
    autoExpand: settings.commentsAutoExpand === true,
  }), [settings.commentsShowPublic, settings.commentsDefaultVisibility, settings.commentsDefaultPublic, settings.commentsSort, settings.commentsAutoExpand]);

  // null when background is disabled, otherwise the resolved theme key
  const bgKey = settings.backgroundGradient !== 'none' ? resolvedTheme : null;

  const blobWrapRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Wide enough for two columns, or is the rail riding in the hamburger?
  const railNarrow = useMediaQuery(RAIL_NARROW);

  // The navigation rail. Built here - it needs every folder and bookmark handler
  // on this page - but rendered either in the sticky left column or inside the
  // shell bar's menu, never both. `close` is a no-op in the column and dismisses
  // the menu in the hamburger, so anything that puts a dialog on screen (or, in
  // panel layout, swaps the grid behind the menu) gets out of its own way.
  //
  // The folder tree and the pinned tiles are passed in as nodes rather than the
  // rail taking twenty bookmark handlers of its own. The rail's business is
  // which zones exist and which place you are on; what a folder row does when
  // you drag it is this page's.
  // The rail's foot: who you are. The account record carries no single display
  // name of its own - first and last joined, falling back to the handle until
  // the profile is filled in - because that is what every other surface
  // settles on when /account answers without one.
  const meForRail = profile ? {
    // First name only, the way the board's sidebar foot draws it - the handle
    // and the rest of the name are one press away on the profile itself.
    name: profile.firstName || profile.username,
    avatarUrl: profile.avatar,
    isAdmin,
  } : null;

  const renderRail = (close: () => void) => {
    // Anything that puts a dialog or a page on screen closes the hamburger
    // first, so it isn't left open over what was asked for.
    const actions: SiteActions = {
      ...siteActions,
      onOpened: close,
      onEditSite: site => { close(); setEditingSite(site); },
      onUnfollowSite: site => { close(); setEditingSite(site); },
      onOpenSitePage: domain => { close(); goSite(domain); },
    };
    return (
      <ShellRail
        hasModel={llm.hasModel}
        path={railPath}
        navigate={navigate}
        onOpenReading={() => navigate(READING_PATH)}
        readingCount={pileCount}
        me={meForRail}
        onOpenProfile={() => onViewProfile?.(username)}
        onOpenSettings={() => navigate(SETTINGS_PATH)}
        onOpenAdmin={() => navigate(ADMIN_PATH)}
        handle={username}
        onSignOut={onLogout}
        onNavigated={close}
        treeLabel="Favorites"
        pinned={<FavoritesGrid sites={subscriptions} actions={actions} />}
        tree={(
          <SiteSidebar
            folders={feedFolders}
            sites={subscriptions}
            username={username}
            reveal={revealFolder}
            {...actions}
            onAddSite={() => { close(); openAddSite(); }}
            onImportOpml={() => { close(); setShowImportOpml(true); }}
            onEditFolder={f => { close(); setEditingFolder(f); }}
            onDeleteFolder={id => { void handleDeleteFolder(id); }}
            onMarkFolderRead={handleMarkFolderRead}
            onReorderFolders={reorderFeedFolders}
            onReorderSites={rows => { void reorderSites(rows); }}
          />
        )}
      />
    );
  };

  // The app's one search box, handed to the bar that hosts it.
  const searchEl = (
    <SearchBar
      searchEngine={settings.searchEngine}
      searchNewTab={settings.searchNewTab}
      sites={subscriptions.map(s => ({ id: s.id, name: siteName(s), domain: siteAddress(s) }))}
      readingItems={readingList}
      notes={(settings.noteDocs ?? []).filter(n => !n.deletedAt)}
      onOpenNote={openNoteFromSearch}
      onOpenArticle={openSearchResult}
      onAsk={llm.hasModel ? askQuestion : undefined}
      onReference={llm.hasModel ? referenceInAsk : undefined}
      onSearch={openSearchPage}
    />
  );

  // Background motion - the blobs lean gently toward the cursor. The pointer is
  // lerped in a single rAF loop so the motion glides instead of tracking 1:1
  // (transforms are compositor-only, so the per-frame cost is negligible).
  useEffect(() => {
    if (!bgKey) return;
    if (prefersReducedMotion()) return;

    let rafId = -1;
    let px = 0, py = 0;       // pointer target, -0.5..0.5 of viewport
    let cpx = 0, cpy = 0;     // current (lerped) values

    function frame() {
      cpx += (px - cpx) * 0.04;
      cpy += (py - cpy) * 0.04;
      BLOB_LEAN.forEach((lean, i) => {
        const el = blobWrapRefs.current[i];
        if (el) {
          const x = cpx * lean;
          const y = cpy * lean;
          el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
        }
      });
      rafId = requestAnimationFrame(frame);
    }

    function onMove(e: MouseEvent) {
      px = e.clientX / window.innerWidth - 0.5;
      py = e.clientY / window.innerHeight - 0.5;
    }

    window.addEventListener('mousemove', onMove, { passive: true });
    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', onMove);
    };
  }, [bgKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // The newt button, built once, floated in the bottom corner on wide screens -
  // on a phone the tab bar takes the bottom edge and the strip's tail carries
  // the notes door instead (see FeedPanel's onOpenNotes). Hidden while the
  // notes console is up, which covers the corner it sits in.
  const newtButton = !showNotes ? (
    <NewtButton
      onOpenNotes={openNotes}
      onNewNote={openNewNote}
      onAsk={llm.hasModel ? askQuestion : undefined}
      onOpenSettings={() => navigate(settingsPathFor('ai'))}
      contextLabel={page.label}
      references={articleReferences}
      // Share and Save appear only with something open to share or save,
      // which is the same condition `page.label` reports to the Ask field.
      shareUrl={page.url}
      onSave={page.url ? savePage : undefined}
    />
  ) : null;

  return (
    <>
      <div className={styles.root}>
      {/* Background - spans the whole page, beneath all content (z-index 0) */}
      {bgKey && (
        <div className={styles.bgRoot}>
          <div className={styles.bgBase} />
          <div className={`${styles.blobWrap} ${styles.blobWrap1}`} ref={el => { blobWrapRefs.current[0] = el; }}>
            <div className={`${styles.blob} ${styles.blob1}`} />
          </div>
          <div className={`${styles.blobWrap} ${styles.blobWrap2}`} ref={el => { blobWrapRefs.current[1] = el; }}>
            <div className={`${styles.blob} ${styles.blob2}`} />
          </div>
          <div className={`${styles.blobWrap} ${styles.blobWrap3}`} ref={el => { blobWrapRefs.current[2] = el; }}>
            <div className={`${styles.blob} ${styles.blob3}`} />
          </div>
          <div className={styles.bgGrain} />
        </div>
      )}
    <div className={styles.page}>
      {/* The rail is the page's left column at desktop widths: flush to the
          viewport's edge, the full height of it, the page's own gradient
          showing through it - not a card floating in the content. Below
          RAIL_NARROW it isn't here at all; the shell bar's menu has it. */}
      {!railNarrow && (
        <div className={styles.leftCol}>
          {renderRail(() => {})}
        </div>
      )}

      {/* Everything to the right of the rail: the bar, then the body. One
          column so the bar spans the content's width and no wider - the
          board's top bar begins where the sidebar ends. */}
      <div className={styles.mainCol}>
      {/* One chrome for every page the shell hosts - the new tab, a profile, a
          post, the blog manager. The bar carries the only search box in the
          app, so it is never conditional. */}
      <ShellBar
        notifUnread={notifUnread}
        navigate={navigate}
        onOpenNotifications={() => setShowNotifications(true)}
        search={searchEl}
        rail={renderRail}
      />

      {/* Ask runs edge to edge under the bar: its columns are the board's,
          ruled off from one another, and the shell's gutter around them read
          as a panel floating in the page. */}
      <div className={`${styles.content} ${view?.kind === 'ask' ? styles.contentFlush : ''}`}>
        {/* One body shape for every page the shell hosts: the rail on the left,
            whatever you came for on the right. The rail is chrome, not part of
            the new tab - where you can go and what you have kept are just as
            worth reaching from a profile or a post as from the feed. Only the
            right-hand column changes. */}
        <div className={styles.bodyGrid}>
        {view ? (
          <div className={styles.viewBody}>
            <ViewBoundary resetKey={railPath}>
            {view.kind === 'profile' && (
              <ProfilePage
                embedded
                username={view.username}
                accessToken={accessToken}
                currentUsername={username}
                navigate={navigate}
                library={readingListBinding}
                // The Library's rows open in Newt's reader, the same door the
                // feed and the reading list use. They used to go through an
                // iframe reader that asked the server whether the publisher
                // allowed framing - most do not - and fell back to a popup
                // the browser was free to block.
                onOpenArticle={openSaved}
                onOpenThread={openThread}
                initialTab={view.tab}
                initialTag={view.tag}
                // Clicking your own avatar lands on Account, where the photo,
                // the cover and the links all live.
                onEditProfile={() => navigate(settingsPathFor('account'))}
              />
            )}
            {view.kind === 'post' && (
              <BlogPostPage
                embedded
                username={view.username}
                slug={view.slug}
                accessToken={accessToken}
                navigate={navigate}
              />
            )}
            {view.kind === 'site' && (
              // Keyed on the domain: following a byline from one site page to
              // another changes the prop, and every piece of state in there
              // (the loaded pages, a subscribe error) belongs to the old site.
              <SitePage
                key={view.domain}
                domain={view.domain}
                navigate={navigate}
                onOpenThread={openThread}
                onFollowSite={handleFollowSite}
                onToggleFavorite={setFavorite}
                layout={settings.siteLayout ?? 'list'}
                onLayoutChange={l => updateSetting({ siteLayout: l })}
              />
            )}
            {view.kind === 'search' && (
              // The three corpora the shell already holds are handed over
              // rather than fetched again: these are the same arrays the search
              // box's dropdown filters, and a second copy would be a second
              // answer to "what have I saved".
              <SearchPage
                query={view.query}
                filter={view.filter}
                navigate={navigate}
                sites={subscriptions.map(s => ({ id: s.id, name: siteName(s), domain: siteAddress(s) }))}
                readingItems={readingList}
                notes={(settings.noteDocs ?? []).filter(n => !n.deletedAt)}
                onOpenArticle={openSearchResult}
                onOpenNote={openNoteFromSearch}
                // Its own layout setting, like the site page's. Results are a
                // mix of kinds rather than one publisher's river, so the shape
                // that suits them is not necessarily the one that suits either.
                layout={settings.searchLayout ?? 'list'}
                onLayoutChange={l => updateSetting({ searchLayout: l })}
                // The source under a result headline goes where every other
                // byline in the app goes.
                onOpenSite={goSite}
                // Save and Discuss, on the same handlers the feed is given: an
                // article kept from a result and one kept from the river are
                // the same write, including whether it stops for the dialog.
                savedKeys={savedArticleKeys}
                readingFolders={readingFolders}
                onSaveArticle={handleSaveArticle}
                onUnsaveArticle={handleUnsaveArticle}
                onCreateFolder={handleCreateReadingFolder}
                onAsk={openAsk}
                // The Topic filter stars the same words the feed's does, into
                // the same list - a favourite is one thing, not one per page.
                favoriteTags={favoriteTags}
                onToggleFavoriteTag={handleToggleFavoriteTag}
              />
            )}
            {view.kind === 'myblog' && (
              <MyBlogPage
                embedded
                accessToken={accessToken}
                username={username}
                navigate={navigate}
              />
            )}
            {view.kind === 'sources' && (
              <SourcesPage
                subscriptions={subscriptions}
                folders={feedFolders}
                loaded={feedsLoaded}
                failed={feedsFailed}
                onRetryFeeds={reloadFeeds}
                onOpenSite={goSite}
                onToggleFavorite={setFavorite}
                onAddSource={handleManageFeeds}
                onImportOpml={() => setShowImportOpml(true)}
              />
            )}
            {view.kind === 'reading' && (
              <Suspense fallback={FEATURE_FALLBACK}>
                <ReadingPage
                  binding={readingListBinding}
                  folders={readingFolders}
                  onArchive={handleArchiveReadingItem}
                  order={readingOrder}
                  onOrder={pickReadingOrder}
                  prefs={commentPrefs}
                  onViewProfile={onViewProfile}
                  onAsk={openAsk}
                  onBackToToday={goFeed}
                />
              </Suspense>
            )}
            {view.kind === 'settings' && (
              <Suspense fallback={FEATURE_FALLBACK}>
                <SettingsPage
                  section={view.section}
                  anchor={view.anchor}
                  navigate={navigate}
                  // Theme is the one setting the shell owns rather than the
                  // server: it is applied before this page exists, so the
                  // switch reads the live value and writes to both.
                  settings={{ ...settings, theme: themeSetting }}
                  onUpdate={async (patch) => { if (patch.theme) handleSetTheme(patch.theme); await updateSetting(patch); }}
                  onImport={() => setShowImportOpml(true)}
                  onProfileChange={setProfile}
                  llm={llm}
                />
              </Suspense>
            )}
            {view.kind === 'admin' && (
              <Suspense fallback={FEATURE_FALLBACK}>
                <AdminPage
                  currentUsername={username}
                  tab={view.tab}
                  reportId={view.reportId}
                  navigate={navigate}
                  // Every @handle in the admin tables routes to that person's
                  // profile - a navigation now rather than a panel closing.
                  onViewProfile={name => onViewProfile?.(name)}
                />
              </Suspense>
            )}
            {view.kind === 'editor' && (
              <Suspense fallback={FEATURE_FALLBACK}>
                {/* Keyed on the post so switching between two of them remounts
                    the composer: RichEditor reads its HTML on mount only, and
                    the autosave timers belong to the draft that started them. */}
                <BlogEditorPage
                  key={view.postId ?? 'new'}
                  postId={view.postId}
                  accessToken={accessToken}
                  username={username}
                  navigate={navigate}
                  hasModel={llm.hasModel}
                />
              </Suspense>
            )}
            {view.kind === 'explore' && (
              <Suspense fallback={FEATURE_FALLBACK}>
                <ExplorePage
                  query={view.query}
                  category={view.category}
                  tab={view.tab}
                  navigate={navigate}
                  subscriptions={subscriptions}
                  // The same dialog as everywhere else, filled in, so filing
                  // and favoriting a site found here work the way they do
                  // for one typed in.
                  onFollowSite={url => openAddSite(url, 'explore')}
                  onFollowMany={feeds => addFeeds(feeds, 'explore')}
                  onSitesChanged={reloadFeeds}
                  onOpenArticle={openSearchResult}
                />
              </Suspense>
            )}
            {view.kind === 'ask' && (
              <Suspense fallback={FEATURE_FALLBACK}>
                <AskPage
                  navigate={navigate}
                  threadId={view.threadId}
                  // Built here rather than in App so the phrasing of the opening
                  // question lives next to the page that sends it. A question the
                  // reader actually typed (?q=, from the search bar's /ask) always
                  // wins over the generated one — it is what they meant to ask.
                  seed={view.seedQuestion || view.seedUrl ? {
                    question: view.seedQuestion || (view.seedTitle
                      ? `Go deeper on “${view.seedTitle}”. What is the wider context, what is contested, and what should I read next?`
                      : 'Go deeper on this article: what is the wider context, what is contested, and what should I read next?'),
                    url: view.seedUrl ?? undefined,
                    // Nobody typed this one: it is an article's Ask button.
                    generated: !view.seedQuestion,
                  } : null}
                  seedRefs={view.seedRefs}
                  // The same corpus a note's /reference points at, so the
                  // command means one thing in both places. Ask searches
                  // the feed archive alongside it, on the server.
                  references={noteReferences}
                  hasModel={llm.hasModel}
                  modelKnown={llm.loaded}
                  onOpenSettings={() => navigate(settingsPathFor('ai'))}
                  // The source card at the top of a thread opens the same reader
                  // the feed does — the article's text and its comment thread,
                  // over the conversation rather than away from it.
                  onOpenArticle={openThread}
                  // Saving a citation goes through the one save pipeline in the
                  // shell, so a cited article lands in the reading list exactly
                  // the way every other Save button here lands one.
                  onSaveSource={handleSaveArticle}
                  onSaveNote={handleSaveNote}
                  folders={(readingFolders ?? []).map(f => ({ id: f.id, name: f.name }))}
                  dockBelow={isPhone && !showNotes && askHome}
                />
              </Suspense>
            )}
            </ViewBoundary>
          </div>
        ) : (
          <div>
            {/* No longer gated on the active folder having feeds: the feed is
                the whole account's, and the panel handles its own empty state
                (which is the one that offers to fix it). */}
            {rssOn && (
                // The welcome (greeting, favorite chips, highlights and the
                // reading list's rail beside them) is the panel's own top: its
                // chips filter the river the panel owns.
                <WordNotesContext.Provider value={wordNotes}>
                <FeedPanel
                onAsk={openAsk}
                subscriptions={subscriptions}
                onManageFeeds={handleManageFeeds}
                savedKeys={savedArticleKeys}
                onUnsaveArticle={handleUnsaveArticle}
                onSaveArticle={handleSaveArticle}
                readingFolders={readingFolders}
                onCreateFolder={handleCreateReadingFolder}
                refreshKey={feedRefreshKey}
                pageSize={settings.rssFeedPageSize ?? 10}
                feedsFailed={feedsFailed}
                onRetryFeeds={reloadFeeds}
                appearance={feedAppearance}
                markReadOnScroll={settings.markReadOnScroll !== false}
                onUnreadCountsChange={applyUnreadCounts}
                commentPrefs={commentPrefs}
                onViewProfile={onViewProfile}
                favoriteTags={favoriteTags}
                onOpenReadingList={() => navigate(READING_PATH)}
                readingCount={pileCount}
                greetingName={profile?.firstName ?? null}
                welcomeAside={todayRail}
                welcomeWord={todayWord}
              />
                </WordNotesContext.Provider>
            )}
          </div>
        )}
        </div>

      </div>

      </div>
      </div>


      {/* Fixed to the viewport, so it belongs outside .page's flow. Stacks above
          the notes launcher below. Not while the reading list room is up: the
          room covers the page, and a scroll-to-top floating over an overlay
          that locks the scroll is a control for a gesture the page cannot do. */}
      <BackToTop />

      {/* The newt button - the round "n" in a bottom corner on wide screens;
          on a phone the tab bar takes that job and this stays home. Ask is
          gated on a connected model in the same breath as every other AI
          affordance: without one the field is replaced by the way to connect
          one, rather than a box with nowhere to send. */}
      {isPhone ? (
        // Two reasons the bar stands down: the notes console is a full-screen
        // overlay that covers the strip (and brings its own keyboard), and the
        // focus views - ask, post detail, the editor - each carry their own
        // chrome for the screen. Everything else keeps the five doors, the
        // reading-list room included: the bar lives under that sheet like tab
        // bars do, and Today in it closes the room.
        showNotes || pondBarStandsDown ? null : (
          <PondTabBar
            active={pondActive}
            onToday={pondToday}
            onSources={openNotes}
            onReading={pondReading}
            onPosts={pondPosts}
            onAsk={llm.hasModel ? goAskPage : undefined}
            readingCount={pileCount}
          />
        )
      ) : newtButton}

      {showAddSite && (
        <AddSiteModal
          folders={feedFolders}
          defaultUrl={addSiteUrl || undefined}
          onAdd={handleAddSite}
          onCreateFolder={createFeedFolder}
          onClose={() => {
            setShowAddSite(false);
            setAddSiteUrl('');
            if (bookmarkletModeRef.current && window.opener) window.close();
          }}
        />
      )}

      {showNewFolder && (
        <NewFolderModal
          onCreate={handleCreateFolder}
          onClose={() => setShowNewFolder(false)}
        />
      )}

      {editingSite && (
        <EditSiteModal
          site={editingSite}
          folders={feedFolders}
          onSave={handleSaveSite}
          onUnfollow={handleUnfollow}
          onClose={() => setEditingSite(null)}
        />
      )}

      {editingFolder && (
        <EditFolderModal
          folder={editingFolder}
          onSave={handleSaveFolder}
          onDelete={handleDeleteFolder}
          onClose={() => setEditingFolder(null)}
        />
      )}

      {showImportOpml && (
        <ImportOpmlModal
          sites={subscriptions}
          folders={feedFolders}
          onImport={async feeds => {
            const res = await addFeeds(feeds, 'opml');
            setFeedRefreshKey(k => k + 1);
            return res;
          }}
          onClose={() => setShowImportOpml(false)}
        />
      )}

      {showFeedManager && (
        <FeedManagerModal
          subscriptions={subscriptions}
          folders={feedFolders}
          suggested={suggested}
          onAddFeed={addFeed}
          onAddFeeds={addFeeds}
          onUpdateFeed={updateFeed}
          onRemoveFeed={removeFeed}
          onCreateFolder={createFeedFolder}
          onUpdateFolder={updateFeedFolder}
          onRemoveFolder={removeFeedFolder}
          onClose={() => {
            setShowFeedManager(false);
            // Whatever changed, the river changed with it.
            setFeedRefreshKey(k => k + 1);
          }}
        />
      )}

      {/* First run only. Marked seen whichever way it's dismissed, so it can
          never come back and ask twice. */}
      {needsOnboarding && (
        <FeedOnboarding
          suggested={suggested}
          afterSignup={signupHandoff.afterSignup}
          preselect={signupHandoff.preselect}
          onFollow={feeds => addFeeds(feeds, 'onboarding')}
          onDone={() => {
            clearJustSignedUp();
            clearFollowIntents();
            updateSetting({ feedOnboarded: true });
            setFeedRefreshKey(k => k + 1);
          }}
        />
      )}

      {savingArticle && (
        <SaveArticleModal
          url={savingArticle.url}
          title={savingArticle.title}
          source={savingArticle.source}
          imageUrl={savingArticle.imageUrl ?? ''}
          initialTag={savingArticle.categories.join(',')}
          initialReadTime={savingArticle.readTime != null ? `${savingArticle.readTime} min` : ''}
          onSave={async data => {
            // The dialog edits the title, source, tags and read time; the
            // lead is not one of them, so it rides along from the article
            // the dialog was opened on rather than through the form.
            await saveItem({ ...data, snippet: savingArticle.snippet ?? '' });
            savingArticle.markSaved();
            setSavingArticle(null);
            if (bookmarkletModeRef.current && window.opener) window.close();
          }}
          onClose={() => {
            setSavingArticle(null);
            if (bookmarkletModeRef.current && window.opener) window.close();
          }}
        />
      )}

      {showNotifications && (
        <NotificationsModal
          accessToken={accessToken}
          notifications={notifications}
          notifLoading={notifLoading}
          onLoadNotifications={loadNotifications}
          onMarkAllRead={markNotificationsRead}
          onClearAll={clearNotifications}
          onClearOne={clearNotification}
          onClose={() => setShowNotifications(false)}
          onViewProfile={onViewProfile}
          // Report alerts link straight to the report. Offered only to admins -
          // nobody else is ever sent one. The bell closes on the way, since the
          // console renders in the shell underneath it.
          onOpenReport={isAdmin ? (id => {
            setShowNotifications(false);
            navigate(adminPathFor(null, id));
          }) : undefined}
        />
      )}

      {/* Reader opened from a shared article link, or from a comment card on a
          profile - resolves content by URL either way. */}
      {thread && (
        <ArticleDetailModal
          url={thread.url}
          title={thread.meta?.title ?? ''}
          source={thread.meta?.source}
          imageUrl={thread.meta?.imageUrl || null}
          readTime={thread.meta?.readTime}
          snippet={thread.meta?.snippet}
          prefs={commentPrefs}
          focusCommentId={thread.commentId}
          onClose={closeThread}
          onViewProfile={onViewProfile}
          onAsk={openAsk}
        />
      )}

      {showConsole && (
        <Console
          folders={feedFolders}
          theme={resolvedTheme}
          isAdmin={!!isAdmin}
          onSelectFolder={id => setRevealFolder({ id, at: Date.now() })}
          onCreateFolder={handleCreateFolder}
          onSetTheme={handleSetTheme}
          onRefreshFeeds={() => setFeedRefreshKey(k => k + 1)}
          onAddSite={handleConsoleAddSite}
          closing={consoleFading}
          onClose={closeConsole}
        />
      )}

      {/* Not until the settings are in. The console seeds its working set from
          these props once, at mount, so opening it against the defaults would
          seed it with no notes and a blank one made to fill the gap - and then
          fold that blank note into the real tree when the settings arrived. */}
      {showNotes && settingsLoaded && (
        <Suspense fallback={null}>
          <NotesConsole
            docs={settings.noteDocs ?? []}
            folders={settings.noteFolders ?? []}
            order={settings.noteTreeOrder ?? []}
            rev={settings.notesRev ?? 0}
            sidebarWidth={settings.noteSidebarWidth ?? 210}
            onSidebarWidth={noteSidebarWidth => updateSetting({ noteSidebarWidth })}
            legacyNotes={settings.notes}
            onSave={saveNotes}
            initialNoteId={notesTarget?.id}
            initialQuery={notesTarget?.query}
            newNote={notesNew}
            references={noteReferences}
            onTurnIntoPost={handleTurnNoteIntoPost}
            closing={notesFading}
            onClose={closeNotes}
          />
        </Suspense>
      )}
    </div>
    </>
  );
}
