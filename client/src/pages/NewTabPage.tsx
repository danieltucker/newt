import { useState, useRef, useCallback, useEffect, useLayoutEffect, useMemo, lazy, Suspense } from 'react';
import styles from './NewTabPage.module.css';
import ShellBar, { RAIL_NARROW } from '../components/ShellBar';
import SiteFooter from '../components/SiteFooter';
import BackToTop from '../components/BackToTop';
import FeedOfferPrompt from '../components/FeedOfferPrompt';
import { toggleFavorite } from '../utils/favoriteTags';
import SearchBar from '../components/SearchBar';
import FolderSidebar, { PinGrid } from '../components/FolderSidebar';
import ShellRail from '../components/ShellRail';
import BookmarksGrid from '../components/BookmarksGrid';
import ReadingList from '../components/ReadingList';
import AddLinkModal from '../components/AddLinkModal';
import NewFolderModal from '../components/NewFolderModal';
import EditBookmarkModal from '../components/EditBookmarkModal';
import EditFolderModal from '../components/EditFolderModal';
import type { UserProfile } from './SettingsPage';
import { SETTINGS_PATH, settingsPathFor, type SettingsSection } from '../utils/settingsUrl';
import { searchPathFor, type SearchFilter } from '../utils/searchUrl';
import { ADMIN_PATH, adminPathFor, type AdminTab } from '../utils/adminUrl';
import ImportBookmarksModal from '../components/ImportBookmarksModal';
import ArticleModal from '../components/ArticleModal';
import Console from '../components/Console';
import FeedPanel from '../components/FeedPanel';
import FeedManagerModal from '../components/FeedManagerModal';
import FeedOnboarding from '../components/FeedOnboarding';
import SaveArticleModal from '../components/SaveArticleModal';
import NotificationsModal from '../components/NotificationsModal';
import ArticleDetailModal from '../components/ArticleDetailModal';
import NewtButton from '../components/NewtButton';
import ProfilePage from './ProfilePage';
import BlogPostPage from './BlogPostPage';
import MyBlogPage from './MyBlogPage';
import SitePage from './SitePage';
// Eager, unlike the lazy four below. This is where a plain query in the search
// box now lands, which makes it one of the most-reached pages in the shell -
// putting a network round trip between pressing Enter and seeing results would
// undo the point of searching here rather than at a search engine.
import SearchPage, { type SaveFields } from './SearchPage';
// ── Split out of the main bundle ──────────────────────────────────────────
// Three of the heaviest things this shell can show, none of which an ordinary
// new tab ever opens: the admin panel is ~3,400 lines that only an admin sees,
// and the composer and Explore are both deliberate destinations you arrive at
// by pressing something. Static imports put all three in the first chunk every
// visitor downloads and parses before the page could paint.
//
// Each is already rendered behind a condition, so the boundary was free. They
// are *not* wrapped in a spinner - see FEATURE_FALLBACK below for why.
//
// Research was renamed Explore in v1.17.0. Only what a reader sees changed —
// the file, the API routes and the tables kept the old name, so the rename
// carried no migration. This is the seam between the two.
const AdminPage = lazy(() => import('./AdminPage'));
const BlogEditorPage = lazy(() => import('./BlogEditorPage'));
const ExplorePage = lazy(() => import('./ResearchPage'));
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

// Nothing, deliberately. Each of these opens over a page that is already
// drawn, and the chunk arrives in a few tens of milliseconds on any connection
// that just served the app - so a spinner would flash and leave, which reads as
// a glitch. An empty fallback leaves what is on screen alone until the real
// thing is ready to replace it.
const FEATURE_FALLBACK = null;
import { parseArticlePath } from '../utils/articleUrl';
import { blogPathFor, blogRefOfUrl } from '../utils/blogUrl';
import { profilePathFor } from '../utils/profileUrl';
import { sitePathFor } from '../utils/siteUrl';
import { exploreArticlePath, exploreAskPath, exploreReferencePath } from '../utils/researchUrl';
import { canonicalFeedUrl } from '../utils/feedKey';
import { canonicalArticleKey } from '../utils/articleKey';
import { articleEmbed } from '../utils/noteEmbed';
import { postReferences } from '../utils/postReferences';
import { stashSeed } from '../utils/composerSeed';
import { fetchPageMeta, hostOf } from '../utils/pageMeta';
import { useFolders } from '../hooks/useFolders';
import { useFeeds, useImportableFeeds, useSuggestedFeeds } from '../hooks/useFeeds';
import { useNotifications } from '../hooks/useNotifications';
import { useBookmarks } from '../hooks/useBookmarks';
import { useReadingList } from '../hooks/useReadingList';
import { useMyPosts } from '../hooks/useBlog';
import { useReadingFolders, nextShelfColor } from '../hooks/useReadingFolders';
import { useSettings, NoteDoc, NoteFolder } from '../hooks/useSettings';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useLlm } from '../hooks/useLlm';
import { apiGet, apiFetch, apiPost, apiPut } from '../services/api';
import { Bookmark, Folder, CommentPrefs } from '../types';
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
  // Explore is in the shell for the same reason the composer is: the notes
  // console and the reading list are what you dig into an article *against*,
  // and having to leave the conversation to check one would be the worse trade.
  | {
      kind: 'explore';
      threadId: string | null;
      seedUrl?: string | null;
      seedTitle?: string | null;
      seedQuestion?: string | null;
      /** Articles to attach to the next question without asking anything yet. */
      seedRefs?: string[];
    };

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

// Bare-letter shortcuts must not fire while the user is typing - otherwise "n"
// in a note or the search box would fling overlays open mid-sentence.
function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
}

export default function NewTabPage({ accessToken, username, isAdmin, themeSetting, resolvedTheme, onSetTheme, onLogout, onViewProfile, navigate, view, path: railPath }: Props) {
  const { settings, update: updateSetting, refresh: refreshSettings, loaded: settingsLoaded } = useSettings(accessToken);
  // Loaded once for the whole shell rather than per surface: the Explore
  // button on an article, the proofreader in the composer and the search bar's
  // ask shortcut all gate on the same "is a model connected" answer, and three
  // copies of that request would be three chances to disagree.
  const llm = useLlm(accessToken);

  // Sync theme setting from server on first load
  useEffect(() => {
    if (!settingsLoaded) return;
    if (settings.theme !== themeSetting) onSetTheme(settings.theme);
  }, [settingsLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleSetTheme(t: ThemeSetting) {
    onSetTheme(t);
    updateSetting({ theme: t });
  }

  // Star or unstar a tag from wherever it's shown. The toggle rules - including
  // what unstarring a tag covered by a broader favorite does - live in
  // utils/favoriteTags, so every surface behaves the same.
  const handleToggleFavoriteTag = useCallback((tag: string) => {
    updateSetting({ favoriteTags: toggleFavorite(settings.favoriteTags ?? [], tag) });
  }, [settings.favoriteTags, updateSetting]);

  const handleSetFavoriteTags = useCallback((favoriteTags: string[]) => {
    updateSetting({ favoriteTags });
  }, [updateSetting]);

  const {
    folders, createFolder, updateFolder, deleteFolder, reorderFolders,
  } = useFolders(accessToken);
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);

  useEffect(() => {
    if (folders.length > 0 && !activeFolderId) {
      setActiveFolderId(folders[0].id);
    }
  }, [folders, activeFolderId]);

  // ── Feeds ──────────────────────────────────────────────────────────────
  // Independent of bookmark folders since v1.11.0: one river, filed into its
  // own categories, managed from its own modal.
  const {
    subscriptions, folders: feedFolders, loaded: feedsLoaded,
    addFeed, addFeeds, updateFeed, removeFeed,
    createFolder: createFeedFolder, updateFolder: updateFeedFolder, removeFolder: removeFeedFolder,
    reload: reloadFeeds,
  } = useFeeds(accessToken);
  const [showFeedManager, setShowFeedManager] = useState(false);
  const rssOn = settings.rssEnabled !== false;

  // The picker is a first-run thing, so it only asks the server for suggestions
  // when it's actually going to appear; the manager asks whenever it's open.
  const needsOnboarding = rssOn && settingsLoaded && feedsLoaded
    && settings.feedOnboarded !== true && subscriptions.length === 0;
  const { importable, reload: reloadImportable } = useImportableFeeds(accessToken, showFeedManager);
  const { suggested } = useSuggestedFeeds(accessToken, showFeedManager || needsOnboarding);

  const { bookmarks, setBookmarks, addBookmark, updateBookmark, deleteBookmark, reorderBookmarks, persistBookmarkOrder, checkFeed, discoverFeed, followFeed, markVisited } = useBookmarks(accessToken, activeFolderId);

  // The pending "this site has a feed" question, or null. One at a time: adding
  // two bookmarks in a row replaces the question rather than stacking cards, and
  // the second is the one the user is thinking about.
  const [feedOffer, setFeedOffer] = useState<{ bookmarkId: string; title: string } | null>(null);
  // Held whole as well as destructured: the embedded ProfilePage takes the
  // binding so its Library tab shares this exact list instead of loading a
  // second copy that would drift from it.
  const readingListBinding = useReadingList(accessToken);
  const { items: readingList, saveItem, updateItem, setInLibrary, removeItem, restoreItem, moveToFolder, archiveItem, reloadReadingList } = readingListBinding;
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

  const CACHE_KEY = `bfc_${username}`;

  const [bookmarksByFolder, setBookmarksByFolder] = useState<Record<string, Bookmark[]>>(() => {
    // Serve from localStorage instantly - avoids the blank-grid flash on every new tab
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      return raw ? (JSON.parse(raw) as Record<string, Bookmark[]>) : {};
    } catch { return {}; }
  });

  // Folder-less bookmarks - "pinned" to the top of the sidebar. Cached in the
  // same localStorage payload under a reserved key so they survive a reload.
  const PIN_CACHE_KEY = `bpc_${username}`;
  const [pinnedBookmarks, setPinnedBookmarks] = useState<Bookmark[]>(() => {
    try {
      const raw = localStorage.getItem(PIN_CACHE_KEY);
      return raw ? (JSON.parse(raw) as Bookmark[]) : [];
    } catch { return []; }
  });

  const cachePinned = useCallback((list: Bookmark[]) => {
    try { localStorage.setItem(PIN_CACHE_KEY, JSON.stringify(list)); } catch {}
  }, [PIN_CACHE_KEY]);

  // Sync active folder bookmarks into the display cache (and localStorage).
  // Guard: only update when bookmarks actually belong to activeFolderId.
  useEffect(() => {
    if (!activeFolderId) return;
    if (bookmarks.length > 0 && bookmarks[0].folderId !== activeFolderId) return;
    setBookmarksByFolder(prev => {
      const next = { ...prev, [activeFolderId]: bookmarks };
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }, [bookmarks, activeFolderId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Bulk-load all bookmarks in one round-trip on first load
  useEffect(() => {
    if (!accessToken) return;
    apiGet<Bookmark[]>('/api/v1/bookmarks/all').then(all => {
      const grouped: Record<string, Bookmark[]> = {};
      const pinned: Bookmark[] = [];
      for (const bm of all) {
        // Pinned bookmarks show in BOTH the top pin grid and their own folder.
        if (bm.pinned) pinned.push(bm);
        if (bm.folderId == null) continue;
        if (!grouped[bm.folderId]) grouped[bm.folderId] = [];
        grouped[bm.folderId].push(bm);
      }
      setBookmarksByFolder(grouped);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(grouped)); } catch {}
      setPinnedBookmarks(pinned);
      cachePinned(pinned);
    }).catch(() => {});
  }, [accessToken]); // eslint-disable-line react-hooks/exhaustive-deps

  // Background feed checking - on folder switch and every 30min while the tab stays open
  const bookmarksRef = useRef(bookmarks);
  useEffect(() => { bookmarksRef.current = bookmarks; }, [bookmarks]);

  useEffect(() => {
    if (!activeFolderId) return;
    if (settings.rssEnabled === false) return;
    const STALE_MS = 30 * 60 * 1000;

    const runCheck = () => {
      bookmarksRef.current
        .filter(b => !b.feedCheckedAt || Date.now() - new Date(b.feedCheckedAt).getTime() > STALE_MS)
        .forEach(b => checkFeed(b.id).catch(() => {}));
    };

    // Delay initial check slightly so bookmarks have time to load
    const initial = setTimeout(runCheck, 2000);
    const interval = setInterval(runCheck, STALE_MS);
    return () => { clearTimeout(initial); clearInterval(interval); };
  }, [activeFolderId]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const [bookmarkletAddUrl, setBookmarkletAddUrl] = useState('');

  // Modal state
  const [showAddLink, setShowAddLink] = useState(false);
  // Which folder the add-link dialog should open filed into. Set by a folder
  // row's own + button; null for every other way in, which falls back to
  // whichever folder is open.
  const [addLinkFolderId, setAddLinkFolderId] = useState<string | null>(null);
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const { unread: notifUnread, notifications, loading: notifLoading, loadList: loadNotifications, markAllRead: markNotificationsRead } = useNotifications(accessToken);
  // The thread reader: opened on a shared article link the app was
  // loaded at, or from a comment card on a profile, which also names the comment
  // to land on. It is an overlay rather than a shell view, so it carries its own
  // state instead of routing - ArticleDetailModal owns the reader history entry
  // while it is up, and putting it in the router as well would leave two things
  // pushing the same URL.
  const [thread, setThread] = useState<{ url: string; commentId?: string } | null>(() => {
    const url = parseArticlePath(window.location.pathname);
    if (!url) return null;
    const c = new URLSearchParams(window.location.search).get('c');
    return { url, commentId: c ?? undefined };
  });
  const openThread = useCallback((url: string, commentId?: string) => setThread({ url, commentId }), []);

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

  // The Explore button on an article. Undefined when no model is connected, so
  // every surface that takes it (the reader, the feed, the reading list) hides
  // the button rather than offering one that opens a settings screen.
  //
  // The article travels in the URL rather than in state, so the thread that
  // comes back is a page you can reload, share with yourself, or reach with the
  // back button — the same treatment the reader path gets.
  const goExplore = useCallback(
    (url: string, title: string) => navigate(exploreArticlePath(url, title)),
    [navigate],
  );
  const openExplore = llm.hasModel ? goExplore : undefined;

  // Following from a site page goes through the shell's subscription list, so
  // the feed panel, the manager and the category filter all see the new feed
  // without a reload. The URL handed over is the site's front page - the server
  // does its own feed discovery, and rejects with a message if there's nothing
  // to find. Uncategorised on purpose: filing it is a separate decision.
  const handleFollowSite = useCallback(async (siteUrl: string) => {
    await addFeed(siteUrl);
  }, [addFeed]);

  // Profile (avatar) for the top bar; kept in sync by the settings Account tab
  const [profile, setProfile] = useState<UserProfile | null>(null);
  useEffect(() => {
    if (!accessToken) return;
    apiGet<UserProfile>('/api/v1/account').then(setProfile).catch(() => {});
  }, [accessToken]);
  const [articleUrl, setArticleUrl] = useState<string | null>(null);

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
    if (articleUrl) return { url: articleUrl, label: 'this article' };
    if (view?.kind === 'post') {
      return {
        url: `${window.location.origin}${blogPathFor(view.username, view.slug)}`,
        label: 'this post',
      };
    }
    return { url: undefined, label: null };
  }, [thread, articleUrl, view]);

  /**
   * The search bar's /ask, which goes straight to Explore.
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
   * there, /reference is a command of its own and lands in referenceInExplore
   * below.
   */
  const askInExplore = useCallback((question: string, refs: string[] = []) => {
    navigate(exploreAskPath(question, page.url, refs));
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
    });
  }, [page, saveItem]);

  /**
   * The search bar's /reference: carry an article to Explore and attach it to
   * whatever gets asked next.
   *
   * Nothing is sent — that is the difference from /ask, and the reason both
   * exist. /ask is a question that happens to have an article behind it;
   * /reference is an article in search of a question, and the question is typed
   * on the other side.
   */
  const referenceInExplore = useCallback((url: string) => {
    navigate(exploreReferencePath(url));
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

  // Stable identity: the search bar memoises its suggestions on this
  const openNoteFromSearch = useCallback((id: string, query: string) => {
    setNotesTarget({ id, query });
    setShowNotes(true);
  }, []);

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
  // Explore joins the gate for the same reason the console is on it: /reference
  // works in its composer too, and a picker that silently omits your own posts
  // on one screen and lists them on another is worse than either answer.
  const { posts: myPosts } = useMyPosts(
    showNotes || view?.kind === 'explore' ? accessToken : null,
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

  const [editingBookmark, setEditingBookmark] = useState<Bookmark | null>(null);
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null);

  // Only one overlay at a time. Opening the notes console, the command console,
  // or the new-bookmark dialog tears down every other dialog on screen -
  // otherwise a console typed over a half-filled dialog leaves two surfaces
  // fighting for Escape and for focus.
  //
  // Settings is not in this list any more. It is a page rather than an overlay,
  // so a console opened over it has nothing to fight with, and tearing it down
  // would mean a keypress silently navigating away from what you were editing.
  type Overlay = 'notes' | 'console' | 'addLink';
  const dismissOtherOverlays = useCallback((keep: Overlay) => {
    if (keep !== 'console') { setShowConsole(false); setConsoleFading(false); }
    if (keep !== 'notes') { setShowNotes(false); setNotesFading(false); setNotesTarget(null); setNotesNew(false); }
    if (keep !== 'addLink') { setShowAddLink(false); setBookmarkletAddUrl(''); setAddLinkFolderId(null); }
    setShowNewFolder(false);
    setShowImport(false);
    setEditingBookmark(null);
    setEditingFolder(null);
    setSavingArticle(null);
    setArticleUrl(null);
  }, []);

  useEffect(() => { if (showNotes) dismissOtherOverlays('notes'); }, [showNotes, dismissOtherOverlays]);
  useEffect(() => { if (showConsole) dismissOtherOverlays('console'); }, [showConsole, dismissOtherOverlays]);
  useEffect(() => { if (showAddLink) dismissOtherOverlays('addLink'); }, [showAddLink, dismissOtherOverlays]);

  // One way in for every "add a link" affordance. The folder is optional: the
  // + on a folder row names one, the sidebar footer and the grid's tile don't.
  const openAddLink = useCallback((folderId?: string) => {
    setAddLinkFolderId(folderId ?? null);
    setShowAddLink(true);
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
    } else if (intent === 'add-bookmark') {
      setBookmarkletAddUrl(url);
      setShowAddLink(true);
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

  // Refs for folder-switch animation
  const folderRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const tileRefs = useRef<Record<string, HTMLElement | null>>({});
  const switchingRef = useRef(false);
  const pendingEnterFolderIdRef = useRef<string | null>(null);

  const handleSelectFolder = useCallback((folderId: string, _folderEl: HTMLElement) => {
    if (folderId === activeFolderId || switchingRef.current) return;
    switchingRef.current = true;
    pendingEnterFolderIdRef.current = folderId;

    const tiles = Object.values(tileRefs.current).filter(Boolean) as HTMLElement[];

    if (tiles.length > 0) {
      const exitAnimations = tiles.map(tile =>
        tile.animate(
          [{ opacity: '1' }, { opacity: '0' }],
          { duration: 90, easing: 'ease-out', fill: 'forwards' }
        )
      );
      Promise.all(exitAnimations.map(a => a.finished)).then(() => {
        setActiveFolderId(folderId);
        switchingRef.current = false;
      });
    } else {
      setActiveFolderId(folderId);
      switchingRef.current = false;
    }
  }, [activeFolderId]);

  // Fires after activeFolderId changes (post-exit-animation). Because bookmarksByFolder
  // is populated from the bulk load / localStorage, tiles are in the DOM immediately.
  // useLayoutEffect lets us zero their opacity before the first paint so there's no flash.
  useLayoutEffect(() => {
    if (!pendingEnterFolderIdRef.current) return;
    pendingEnterFolderIdRef.current = null;
    const tiles = Object.values(tileRefs.current).filter(Boolean) as HTMLElement[];
    if (tiles.length === 0) return;
    tiles.forEach(t => (t.style.opacity = '0'));
    requestAnimationFrame(() => {
      tiles.forEach(t => {
        t.style.opacity = '';
        t.animate([{ opacity: '0' }, { opacity: '1' }], { duration: 110, easing: 'ease-out' });
      });
    });
  }, [activeFolderId]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeFolder = folders.find(f => f.id === activeFolderId) ?? null;

  async function handleAddLink(payload: {
    folderId: string; domain: string; name: string; faviconUrl: string; color: string;
  }) {
    const bookmark = await addBookmark(payload);
    if (payload.folderId !== activeFolderId) setActiveFolderId(payload.folderId);

    // Not awaited: the server has to fetch the site to find out, which takes
    // seconds, and the modal should close on the save rather than on a question
    // about it. The prompt appears whenever the answer does - or never, which is
    // the common case and looks like nothing happened, as it should.
    if (!rssOn) return;
    discoverFeed(bookmark.id).then(offer => {
      if (offer) setFeedOffer({ bookmarkId: bookmark.id, title: offer.title });
    });
  }

  // Accepting the prompt. The subscription list is reloaded rather than patched:
  // the server decides the feed's category and position, and the river behind
  // this page is the thing that has to agree with it.
  async function handleFollowOfferedFeed(bookmarkId: string) {
    await followFeed(bookmarkId);
    await reloadFeeds();
  }

  async function handleCreateFolder(name: string, color: string) {
    const folder = await createFolder(name, color);
    setActiveFolderId(folder.id);
  }

  async function handleSaveBookmark(id: string, updates: {
    domain: string; name: string; faviconUrl: string; color: string; folderId: string | null;
  }) {
    const updated = await updateBookmark(id, updates);
    // Refresh the sidebar preview cache by where the bookmark actually lives.
    //
    // This used to touch only `bookmarksByFolder[activeFolderId]`, but the
    // sidebar can edit any expanded folder - and an edit to a bookmark outside
    // the open one patched nothing, so the panel kept showing the old name and
    // URL and the save looked like it had failed. The cache is also written to
    // localStorage, so the stale copy came back on the next tab.
    setBookmarksByFolder(prev => {
      const next: Record<string, Bookmark[]> = {};
      for (const [fid, list] of Object.entries(prev)) {
        next[fid] = fid === updated.folderId
          ? list.map(b => b.id === id ? updated : b)
          : list.filter(b => b.id !== id);
      }
      // Moved into a folder the cache hasn't listed it under yet.
      if (updated.folderId && !next[updated.folderId]?.some(b => b.id === id)) {
        next[updated.folderId] = [...(next[updated.folderId] ?? []), updated];
      }
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
    // Keep the pinned list in sync - the edited bookmark may be a pinned one
    // (edited from the sidebar). Only drop it if it's no longer pinned.
    if (updated) {
      setPinnedBookmarks(prev => {
        const next = prev.map(b => b.id === id ? updated : b).filter(b => b.pinned);
        cachePinned(next);
        return next;
      });
    }
  }

  async function handleDeleteBookmark(id: string) {
    await deleteBookmark(id);
    if (activeFolderId) {
      setBookmarksByFolder(prev => ({
        ...prev,
        [activeFolderId]: prev[activeFolderId]?.filter(b => b.id !== id) ?? [],
      }));
    }
    setPinnedBookmarks(prev => {
      if (!prev.some(b => b.id === id)) return prev;
      const next = prev.filter(b => b.id !== id);
      cachePinned(next);
      return next;
    });
  }

  // Pin: surface a bookmark in the top pin grid. It stays in its folder too, so
  // update it in place there (pinned flag) and add it to the pin list.
  async function handlePinBookmark(id: string) {
    const updated = await apiPost<Bookmark>(`/api/v1/bookmarks/${id}/pin`, {});
    setBookmarks(prev => prev.map(b => b.id === id ? updated : b));
    setBookmarksByFolder(prev => {
      const next: Record<string, Bookmark[]> = {};
      for (const [fid, list] of Object.entries(prev)) next[fid] = list.map(b => b.id === id ? updated : b);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
    setPinnedBookmarks(prev => {
      const next = [...prev.filter(b => b.id !== id), updated];
      cachePinned(next);
      return next;
    });
  }

  // Unpin: drop it from the pin grid. It remains in its folder - update in place.
  async function handleUnpinBookmark(id: string) {
    const updated = await apiPost<Bookmark>(`/api/v1/bookmarks/${id}/unpin`, {});
    setPinnedBookmarks(prev => {
      const next = prev.filter(b => b.id !== id);
      cachePinned(next);
      return next;
    });
    setBookmarks(prev => prev.map(b => b.id === id ? updated : b));
    setBookmarksByFolder(prev => {
      const next: Record<string, Bookmark[]> = {};
      for (const [fid, list] of Object.entries(prev)) next[fid] = list.map(b => b.id === id ? updated : b);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }

  async function handleReorderPinned(reordered: Bookmark[]) {
    setPinnedBookmarks(reordered);
    cachePinned(reordered);
    await apiPut('/api/v1/bookmarks/reorder', reordered.map((b, i) => ({ id: b.id, position: i })));
  }

  // Reorder bookmarks inside any folder (the inline sidebar can reorder a folder
  // that isn't the active one, so this updates that folder's cache directly).
  async function handleReorderBookmarksInFolder(folderId: string, reordered: Bookmark[]) {
    setBookmarksByFolder(prev => {
      const next = { ...prev, [folderId]: reordered };
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
    if (folderId === activeFolderId) setBookmarks(reordered);
    await persistBookmarkOrder(reordered);
  }

  async function handleSaveFolder(id: string, updates: { name: string; color: string }) {
    await updateFolder(id, updates);
  }

  function handleMarkFolderRead(folderId: string) {
    // Optimistic: clear badges immediately, persist in the background
    apiFetch(`/api/v1/folders/${folderId}/mark-read`, { method: 'POST' }).catch(() => {});
    if (folderId === activeFolderId) {
      setBookmarks(prev => prev.map(b => ({ ...b, unreadCount: 0 })));
    }
    setBookmarksByFolder(prev => {
      const next = { ...prev, [folderId]: (prev[folderId] ?? []).map(b => ({ ...b, unreadCount: 0 })) };
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }

  // "Mark all read" in the feed clears every site badge in the rail. The server
  // has already recomputed them and hands back only what changed, but that list
  // covers subscribed feeds - a bookmark whose site you don't follow keeps its
  // own badge, so this zeroes what the feed can actually speak for rather than
  // wiping the rail wholesale.
  const handleAllFeedsMarkedRead = useCallback(() => {
    const followed = new Set(subscriptions.map(s => canonicalFeedUrl(s.url)));
    const clear = (b: Bookmark) =>
      b.feedUrl && followed.has(canonicalFeedUrl(b.feedUrl)) ? { ...b, unreadCount: 0 } : b;
    setBookmarks(prev => prev.map(clear));
    setBookmarksByFolder(prev => {
      const next: Record<string, Bookmark[]> = {};
      for (const [fid, list] of Object.entries(prev)) next[fid] = list.map(clear);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }, [subscriptions, setBookmarks]);

  // Scrolling past a feed article draws down the badge on the site it came
  // from; the server does the article→site matching and reports the new counts
  const handleUnreadCountsChange = useCallback((updates: { id: string; unreadCount: number }[]) => {
    const byId = new Map(updates.map(u => [u.id, u.unreadCount]));
    const apply = (b: Bookmark) => byId.has(b.id) ? { ...b, unreadCount: byId.get(b.id)! } : b;
    setBookmarks(prev => prev.map(apply));
    setBookmarksByFolder(prev => {
      const next: Record<string, Bookmark[]> = {};
      for (const [folderId, list] of Object.entries(prev)) next[folderId] = list.map(apply);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }, [setBookmarks, CACHE_KEY]);

  async function handleDeleteFolder(id: string) {
    await deleteFolder(id);
    setBookmarksByFolder(prev => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (id === activeFolderId) {
      const remaining = folders.filter(f => f.id !== id);
      setActiveFolderId(remaining[0]?.id ?? null);
    }
  }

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

  const bookmarkLayout = settings.bookmarkLayout ?? 'panel';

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
  const renderRail = (close: () => void) => (
    <ShellRail
      hasModel={llm.hasModel}
      path={railPath}
      navigate={navigate}
      onNavigated={close}
      pinned={pinnedBookmarks.length > 0 ? (
        <PinGrid
          pinned={pinnedBookmarks}
          openMode={settings.bookmarkOpenMode ?? 'same-tab'}
          onOpen={id => { close(); markVisited(id); }}
          onEdit={b => { close(); setEditingBookmark(b); }}
          onDelete={handleDeleteBookmark}
          onUnpin={handleUnpinBookmark}
          onReorder={handleReorderPinned}
        />
      ) : undefined}
      tree={(
        <FolderSidebar
          folders={folders}
          activeFolderId={activeFolderId}
          bookmarksByFolder={bookmarksByFolder}
          pinnedBookmarks={pinnedBookmarks}
          // The rail renders these itself, at the head of its bookmarks group.
          showPinned={false}
          layout={bookmarkLayout}
          username={username}
          bookmarkOpenMode={settings.bookmarkOpenMode}
          onSelectFolder={(id, el) => {
            handleSelectFolder(id, el);
            // Inline layout expands the folder in place - that's the result, and
            // closing the menu would hide it. Panel layout renders the result
            // behind the menu, so step aside.
            if (bookmarkLayout === 'panel') close();
          }}
          onNewFolder={() => { close(); setShowNewFolder(true); }}
          onNewBookmark={folderId => { close(); openAddLink(folderId); }}
          onEditFolder={f => { close(); setEditingFolder(f); }}
          onDeleteFolder={handleDeleteFolder}
          onMarkFolderRead={handleMarkFolderRead}
          onReorderFolders={reorderFolders}
          onEditBookmark={b => { close(); setEditingBookmark(b); }}
          onDeleteBookmark={handleDeleteBookmark}
          onVisitBookmark={id => { close(); markVisited(id); }}
          onPinBookmark={handlePinBookmark}
          onUnpinBookmark={handleUnpinBookmark}
          onReorderPinned={handleReorderPinned}
          onReorderBookmarks={handleReorderBookmarksInFolder}
          folderRefs={folderRefs}
        />
      )}
    />
  );

  // The app's one search box, handed to the bar that hosts it.
  const searchEl = (
    <SearchBar
      searchEngine={settings.searchEngine}
      searchNewTab={settings.searchNewTab}
      bookmarks={[...Object.values(bookmarksByFolder).flat(), ...pinnedBookmarks]}
      readingItems={readingList}
      notes={(settings.noteDocs ?? []).filter(n => !n.deletedAt)}
      onOpenNote={openNoteFromSearch}
      onOpenArticle={openSearchResult}
      onAsk={llm.hasModel ? askInExplore : undefined}
      onReference={llm.hasModel ? referenceInExplore : undefined}
      onSearch={openSearchPage}
    />
  );

  // Background motion - the blobs lean gently toward the cursor. The pointer is
  // lerped in a single rAF loop so the motion glides instead of tracking 1:1
  // (transforms are compositor-only, so the per-frame cost is negligible).
  useEffect(() => {
    if (!bgKey) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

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
      {/* One chrome for every page the shell hosts - the new tab, a profile, a
          post, the blog manager. The bar carries the only search box in the
          app, so it is never conditional. */}
      <ShellBar
        username={username}
        avatar={profile?.avatar}
        isAdmin={isAdmin}
        notifUnread={notifUnread}
        navigate={navigate}
        onOpenSettings={() => navigate(SETTINGS_PATH)}
        onOpenAdmin={() => navigate(ADMIN_PATH)}
        onOpenNotifications={() => setShowNotifications(true)}
        onLogout={onLogout}
        search={searchEl}
        rail={renderRail}
      />

      <div className={styles.content}>
        {/* One body shape for every page the shell hosts: the rail on the left,
            whatever you came for on the right. The rail is chrome, not part of
            the new tab - where you can go and what you have kept are just as
            worth reaching from a profile or a post as from the feed. Only the
            right-hand column changes. */}
        <div className={styles.bodyGrid}>
          {/* The rail pins itself beside the body so it stays reachable however
              far the page scrolls. Below RAIL_NARROW it isn't here at all - the
              shell bar's menu has it. */}
          {!railNarrow && (
            <div className={styles.leftCol}>
              {renderRail(() => {})}
            </div>
          )}

        {view ? (
          <div className={styles.viewBody}>
            {view.kind === 'profile' && (
              <ProfilePage
                embedded
                username={view.username}
                accessToken={accessToken}
                currentUsername={username}
                navigate={navigate}
                library={readingListBinding}
                onOpenArticle={setArticleUrl}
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
                bookmarks={[...Object.values(bookmarksByFolder).flat(), ...pinnedBookmarks]}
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
                onExplore={openExplore}
                // The Topic filter stars the same words the feed's does, into
                // the same list - a favourite is one thing, not one per page.
                favoriteTags={settings.favoriteTags ?? []}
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
                  onImport={() => setShowImport(true)}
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
                  } : null}
                  seedRefs={view.seedRefs}
                  // The same corpus a note's /reference points at, so the
                  // command means one thing in both places. Explore searches
                  // the feed archive alongside it, on the server.
                  references={noteReferences}
                  hasModel={llm.hasModel}
                  onOpenSettings={() => navigate(settingsPathFor('ai'))}
                  // The source card at the top of a thread opens the same reader
                  // the feed does — the article's text and its comment thread,
                  // over the conversation rather than away from it.
                  onOpenArticle={openThread}
                />
              </Suspense>
            )}
          </div>
        ) : (
          <div>
            {bookmarkLayout === 'panel' && (
              <BookmarksGrid
                folder={activeFolder}
                bookmarks={activeFolderId ? (bookmarksByFolder[activeFolderId] ?? []) : []}
                tileRefs={tileRefs}
                onAddLink={() => openAddLink()}
                onReorder={reorderBookmarks}
                onEditBookmark={setEditingBookmark}
                onDeleteBookmark={handleDeleteBookmark}
                onVisit={markVisited}
                onPin={handlePinBookmark}
                onOpenSite={goSite}
                bookmarkOpenMode={settings.bookmarkOpenMode}
              />
            )}
            <div className={styles.bottomRow}>
              <ReadingList
                items={readingList}
                onExplore={openExplore}
                onSave={saveItem}
                onUpdate={updateItem}
                onAddToLibrary={setInLibrary}
                onDelete={removeItem}
                onRestore={restoreItem}
                onArchive={handleArchiveReadingItem}
                onRefresh={refreshReadingList}
                readingFolders={readingFolders}
                onCreateFolder={handleCreateReadingFolder}
                onMoveToFolder={moveToFolder}
                onOpenLibrary={() => navigate(`${profilePathFor(username)}?tab=library`)}
                articleOpenMode={(() => {
                const m = settings.readingListOpenMode ?? settings.articleOpenMode;
                return m === 'reader' ? 'iframe' : m;
              })()}
                onOpenArticle={setArticleUrl}
                layout={settings.readingListLayout ?? 'magazine'}
                onLayoutChange={l => updateSetting({ readingListLayout: l })}
                commentPrefs={commentPrefs}
                onViewProfile={onViewProfile}
                onOpenSite={goSite}
                favoriteTags={settings.favoriteTags ?? []}
                onToggleFavoriteTag={handleToggleFavoriteTag}
                onSetFavoriteTags={handleSetFavoriteTags}
              />
            </div>
            {/* No longer gated on the active folder having feeds: the feed is
                the whole account's, and the panel handles its own empty state
                (which is the one that offers to fix it). */}
            {rssOn && (
              <FeedPanel
                onExplore={openExplore}
                feedFolders={feedFolders}
                subscriptions={subscriptions}
                onManageFeeds={() => setShowFeedManager(true)}
                savedKeys={savedArticleKeys}
                onUnsaveArticle={handleUnsaveArticle}
                onSaveArticle={handleSaveArticle}
                readingFolders={readingFolders}
                onCreateFolder={handleCreateReadingFolder}
                refreshKey={feedRefreshKey}
                pageSize={settings.rssFeedPageSize ?? 10}
                layout={settings.rssLayout ?? 'magazine'}
                onLayoutChange={l => updateSetting({ rssLayout: l })}
                markReadOnScroll={settings.markReadOnScroll !== false}
                onUnreadCountsChange={handleUnreadCountsChange}
                commentPrefs={commentPrefs}
                onAllMarkedRead={handleAllFeedsMarkedRead}
                onViewProfile={onViewProfile}
                onOpenSite={goSite}
                favoriteTags={settings.favoriteTags ?? []}
                onToggleFavoriteTag={handleToggleFavoriteTag}
              />
            )}
          </div>
        )}
        </div>

      </div>

      {/* Outside .content so the footer's hairline spans the page rather than
          stopping at the body column's 32px gutters. */}
      <SiteFooter />
      </div>

      {/* Fixed to the viewport, so it belongs outside .page's flow. Stacks above
          the notes launcher below. */}
      <BackToTop />

      {/* "That site has a feed - want it?", after a bookmark is saved. Bottom
          left, opposite the two controls above. */}
      {feedOffer && (
        <FeedOfferPrompt
          key={feedOffer.bookmarkId}
          title={feedOffer.title}
          onFollow={() => handleFollowOfferedFeed(feedOffer.bookmarkId)}
          onDismiss={() => setFeedOffer(null)}
        />
      )}

      {/* The newt button - the round "n" in a bottom corner. Hidden while the
          notes console is up, which covers the corner it sits in.

          Ask is gated on a connected model in the same breath as every other AI
          affordance: without one the field is replaced by the way to connect
          one, rather than a box with nowhere to send. */}
      {!showNotes && (
        <NewtButton
          onOpenNotes={openNotes}
          onNewNote={openNewNote}
          onAsk={llm.hasModel ? askInExplore : undefined}
          onOpenSettings={() => navigate(settingsPathFor('ai'))}
          contextLabel={page.label}
          references={articleReferences}
          // Share and Save appear only with something open to share or save,
          // which is the same condition `page.label` reports to the Ask field.
          shareUrl={page.url}
          onSave={page.url ? savePage : undefined}
        />
      )}

      {showAddLink && (
        <AddLinkModal
          folders={folders}
          defaultFolderId={addLinkFolderId ?? activeFolderId}
          defaultUrl={bookmarkletAddUrl || undefined}
          onAdd={handleAddLink}
          onCreateFolder={createFolder}
          onClose={() => {
            setShowAddLink(false);
            setAddLinkFolderId(null);
            setBookmarkletAddUrl('');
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

      {editingBookmark && (
        <EditBookmarkModal
          bookmark={editingBookmark}
          folders={folders}
          onSave={handleSaveBookmark}
          onDelete={handleDeleteBookmark}
          onClose={() => setEditingBookmark(null)}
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

      {showFeedManager && (
        <FeedManagerModal
          subscriptions={subscriptions}
          folders={feedFolders}
          importable={importable}
          suggested={suggested}
          onAddFeed={addFeed}
          onAddFeeds={addFeeds}
          onUpdateFeed={updateFeed}
          onRemoveFeed={removeFeed}
          onCreateFolder={createFeedFolder}
          onUpdateFolder={updateFeedFolder}
          onRemoveFolder={removeFeedFolder}
          onRefreshImportable={reloadImportable}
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
          onFollow={feeds => addFeeds(feeds)}
          onDone={() => {
            updateSetting({ feedOnboarded: true });
            setFeedRefreshKey(k => k + 1);
          }}
        />
      )}

      {showImport && (
        <ImportBookmarksModal
          folders={folders}
          activeFolderId={activeFolderId}
          onClose={() => setShowImport(false)}
          onImported={() => {
            // Refetch the bulk bookmark cache so new imports appear immediately
            apiGet<Bookmark[]>('/api/v1/bookmarks/all').then(all => {
              const grouped: Record<string, Bookmark[]> = {};
              const pinned: Bookmark[] = [];
              for (const bm of all) {
                if (bm.pinned) pinned.push(bm);
                if (bm.folderId == null) continue;
                if (!grouped[bm.folderId]) grouped[bm.folderId] = [];
                grouped[bm.folderId].push(bm);
              }
              setBookmarksByFolder(grouped);
              try { localStorage.setItem(CACHE_KEY, JSON.stringify(grouped)); } catch {}
              setPinnedBookmarks(pinned);
              cachePinned(pinned);
            }).catch(() => {});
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
            await saveItem(data);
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

      {articleUrl && (
        <ArticleModal
          url={articleUrl}
          onClose={() => setArticleUrl(null)}
        />
      )}

      {showNotifications && (
        <NotificationsModal
          accessToken={accessToken}
          notifications={notifications}
          notifLoading={notifLoading}
          onLoadNotifications={loadNotifications}
          onMarkAllRead={markNotificationsRead}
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
          title=""
          prefs={commentPrefs}
          focusCommentId={thread.commentId}
          onClose={() => setThread(null)}
          onViewProfile={onViewProfile}
          onExplore={openExplore}
        />
      )}

      {showConsole && (
        <Console
          folders={folders}
          theme={resolvedTheme}
          isAdmin={!!isAdmin}
          onSelectFolder={setActiveFolderId}
          onCreateFolder={handleCreateFolder}
          onSetTheme={handleSetTheme}
          onRefreshFeeds={() => setFeedRefreshKey(k => k + 1)}
          onAddSite={handleAddLink}
          closing={consoleFading}
          onClose={closeConsole}
        />
      )}

      {/* Not until the settings are in. The console seeds its working set from
          these props once, at mount, so opening it against the defaults would
          seed it with no notes and a blank one made to fill the gap - and then
          fold that blank note into the real tree when the settings arrived. */}
      {showNotes && settingsLoaded && (
        <Suspense fallback={FEATURE_FALLBACK}>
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
