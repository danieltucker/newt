import { useState, useEffect, useCallback, useRef } from 'react';
import { apiGet, apiPatch } from '../services/api';

export interface NoteDoc {
  id: string;
  title: string;
  body: string;      // HTML from the rich editor
  updatedAt?: number;
  deletedAt?: number;  // in Recently Deleted since this time; purged after 15 days
  folderId?: string;   // which note folder it lives in; undefined = ungrouped
}

// One flat level of folders in the notes tree - named, colored, no nesting.
export interface NoteFolder {
  id: string;
  name: string;
  color: string;
  collapsed?: boolean;   // persisted expand/collapse state
}

export interface UserSettings {
  searchEngine: 'google' | 'duckduckgo' | 'bing' | 'brave';
  searchNewTab: boolean;
  theme: 'dark' | 'light' | 'auto';
  consoleEnabled: boolean;
  notes: string;
  noteDocs?: NoteDoc[];
  noteFolders?: NoteFolder[];
  // Top-level tree order: tokens are `folder:<id>` for folders and a note id for
  // each ungrouped note, so folders and loose notes can be interleaved freely.
  noteTreeOrder?: string[];
  noteSidebarWidth?: number;   // width (px) of the notes console tree column
  /**
   * Which revision of the notes tree this copy is. Handed out by the server and
   * echoed back on every notes write so it can tell an edit made against the
   * current tree from one made against whatever an old tab still has on screen.
   * See utils/noteMerge and the PATCH handler in server routes/settings.
   */
  notesRev?: number;
  /**
   * Set on a PATCH *reply* only, never stored: the write was reconciled against
   * newer notes rather than taken as sent, and the caller should adopt what
   * came back.
   */
  notesMerged?: boolean;
  articleOpenMode: 'new-tab' | 'same-tab' | 'iframe';
  readingListOpenMode?: 'new-tab' | 'same-tab' | 'reader';
  bookmarkOpenMode?: 'same-tab' | 'new-tab';
  backgroundGradient?: 'none' | 'default';
  rssLayout?: 'list' | 'cards' | 'magazine';
  // ── Today's view ── see server routes/settings for the shape of this block
  // and why feedStyle may be absent (the legacy rssLayout resolves). Only the
  // four current views are written; 'cards' and 'timeline' are retired names
  // older clients stored, which utils/feedStyle maps onto the four.
  feedStyle?: 'cards' | 'headlines' | 'mosaic' | 'timeline' | 'reader' | 'paper';
  feedDensity?: 'comfortable' | 'compact';
  feedShowImages?: boolean;
  feedDimRead?: boolean;
  /** The word of the day, at the top of Today. On unless switched off. */
  wordOfDay?: boolean;
  /** Retired with the style sheet in v2.5.0; nothing reads it any more. */
  feedGroupSource?: boolean;
  readingListLayout?: 'list' | 'cards' | 'magazine';
  /** How a publisher's page (/s/<domain>) draws its articles. Separate from
      the feed's: a site page is one publisher's output, which people read
      differently from the river. */
  siteLayout?: 'list' | 'cards' | 'magazine';
  /** How the search page draws its results. Its own setting for the same
      reason siteLayout is: a page of things you went looking for is read
      differently from a river you are skimming. */
  searchLayout?: 'list' | 'cards' | 'magazine';
  rssEnabled?: boolean;
  saveArticleMode?: 'dialog' | 'instant';
  markReadOnScroll?: boolean;
  commentsShowPublic?: boolean;
  commentsDefaultPublic?: boolean; // legacy, superseded by commentsDefaultVisibility
  commentsDefaultVisibility?: 'public' | 'friends' | 'private';
  commentsSort?: 'newest' | 'oldest';
  commentsAutoExpand?: boolean;
  // Topics worth noticing. Stored as typed, matched by token - see
  // utils/favoriteTags. Decoration only: it marks what's on screen, it does not
  // reorder or filter the server's pages.
  favoriteTags?: string[];
  /** Set once the first-run feed picker has been shown - by following
      something or by skipping it. Its absence is what triggers the picker, so
      it must be written in both cases. */
  feedOnboarded?: boolean;
  // ── AI ──
  // How much answer to ask for, which is also the main control on what the AI
  // features cost. See server/src/lib/llm/depth.ts.
  aiDepth?: 'brief' | 'balanced' | 'thorough';
  /** Whether Explore may search this user's own feed before answering. */
  aiFeedSearch?: boolean;
  /** Show the estimated price of each answer under it. */
  aiShowCost?: boolean;
  // Settings → Appearance, applied to the document by utils/appearance.
  accent?: 'fern' | 'ember' | 'mono';
  textSize?: 's' | 'm' | 'l';
  reduceMotion?: boolean;
  rssFeedUrls: string[];
  rssFeedPageSize?: 5 | 10 | 20 | 50;
}

const DEFAULTS: UserSettings = {
  searchEngine: 'google',
  searchNewTab: true,
  theme: 'dark',
  consoleEnabled: true,
  notes: '',
  noteDocs: [],
  noteFolders: [],
  noteTreeOrder: [],
  noteSidebarWidth: 210,
  notesRev: 0,
  articleOpenMode: 'new-tab',
  readingListOpenMode: 'new-tab',
  bookmarkOpenMode: 'same-tab',
  backgroundGradient: 'default',
  // Cards is the board's default reading shape - big-image cards, calm. The
  // others remain choices per reader, persisted here like every other pref.
  rssLayout: 'cards',
  feedDensity: 'comfortable',
  feedShowImages: true,
  feedDimRead: true,
  feedGroupSource: false,
  readingListLayout: 'magazine',
  siteLayout: 'list',
  // List by default. Results are heterogeneous - an article, a post, a note -
  // and the thing that tells them apart is the line of text, not the picture
  // most of them do not have.
  searchLayout: 'list',
  rssEnabled: true,
  saveArticleMode: 'instant',
  markReadOnScroll: true,
  commentsShowPublic: true,
  commentsDefaultPublic: false,
  commentsDefaultVisibility: 'private',
  commentsSort: 'newest',
  commentsAutoExpand: false,
  favoriteTags: [],
  rssFeedUrls: [],
  rssFeedPageSize: 10,
};

export function useSettings(accessToken: string | null) {
  const [settings, setSettings] = useState<UserSettings>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!accessToken) return;
    apiGet<UserSettings>('/api/v1/settings')
      .then(s => { setSettings(s); setLoaded(true); })
      .catch(() => setLoaded(true));
  }, [accessToken]);

  /**
   * Read the settings again. Everything here is fetched once, at sign-in, which
   * is right for a preference and wrong for the notes: a tab open since this
   * morning is holding this morning's notes, and opening the console in it is
   * the moment that matters. Callers do this before showing a surface whose
   * content another device may have moved on from.
   */
  const refresh = useCallback(async () => {
    const s = await apiGet<UserSettings>('/api/v1/settings');
    setSettings(s);
    return s;
  }, []);

  // Writes go one at a time, and show at once.
  //
  // The server merges a PATCH into what it read a moment before, so two in
  // flight together each wrote the other's key back as it was: clicking Ember
  // and then Paper quickly in Settings → Appearance kept whichever landed last
  // and quietly dropped the other. Queued, each one reads the previous one's
  // result. And the page shows the change before the round trip, because a
  // row of radio cards that lit up a third of a second after the click felt
  // like it had missed. The reply still replaces local state - it is the
  // account's word on what was stored - but only the last pending reply does,
  // so an earlier one cannot briefly undo a later click.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);
  const update = useCallback((patch: Partial<UserSettings>) => {
    setSettings(prev => ({ ...prev, ...patch }));
    pending.current += 1;
    const run = queue.current.catch(() => {}).then(async () => {
      try {
        const updated = await apiPatch<UserSettings>('/api/v1/settings', patch);
        // `notesMerged` describes the request, not the account - keeping it in
        // state would leave the flag raised over every later render.
        const { notesMerged: _merged, ...stored } = updated;
        if (pending.current === 1) setSettings(stored);
        return updated;
      } catch (err) {
        // The change shown at once was not stored: put the account's own copy
        // back rather than leave the page showing a setting it does not have.
        if (pending.current === 1) apiGet<UserSettings>('/api/v1/settings').then(setSettings).catch(() => {});
        throw err;
      } finally {
        pending.current -= 1;
      }
    });
    queue.current = run;
    return run;
  }, []);

  return { settings, update, refresh, loaded };
}
