import { useState, useEffect, useCallback, useRef } from 'react';
import { apiGet, apiPost, apiPatch, apiPut, apiDelete } from '../services/api';
import { FeedSubscription, FeedFolder, SuggestedFeed } from '../types';
import { track, hostOf, Surface } from '../utils/analytics';

/**
 * The site a subscription is, for analytics: its siteDomain's host when it has
 * one, since a feed is often served from elsewhere (feeds.arstechnica.com is
 * Ars Technica), and the feed's own host when it doesn't.
 */
function siteHost(sub: Pick<FeedSubscription, 'url' | 'siteDomain'>): string | null {
  if (sub.siteDomain) return hostOf(sub.siteDomain.includes('://') ? sub.siteDomain : `https://${sub.siteDomain}`);
  return hostOf(sub.url);
}

interface FeedsResponse {
  folders: FeedFolder[];
  subscriptions: FeedSubscription[];
}

function byPosition<T extends { position: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.position - b.position);
}

/**
 * The sites someone follows and the folders they're filed in. One hook rather
 * than two because nothing ever wants only half of it: the sidebar draws both,
 * the manager edits both, and the filter bar needs a folder's name to label
 * the sites inside it.
 *
 * In v2 this is also what the sidebar runs on (sites replaced bookmarks), so it
 * carries the sidebar's operations too: favorite, reorder, unread badges.
 */
export function useFeeds(accessToken: string | null) {
  const [subscriptions, setSubscriptions] = useState<FeedSubscription[]>([]);
  // The current list, for the analytics calls below, which need a site's
  // address after an await. A state updater can't be read from: React runs it
  // when it renders, which may be after the line that wanted the answer.
  const subsRef = useRef(subscriptions);
  subsRef.current = subscriptions;
  const [folders, setFolders] = useState<FeedFolder[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // The fetch failed, as opposed to following nothing. The panel's empty pitch
  // is for the second case only; this is how it tells them apart.
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    try {
      const data = await apiGet<FeedsResponse>('/api/v1/feeds');
      // ?? [] for the same reason every other list-fetch in the app guards its
      // lists: a reply without the key would otherwise poison the state with
      // undefined and crash every render that reads it.
      setFolders(byPosition(data.folders ?? []));
      setSubscriptions(byPosition(data.subscriptions ?? []));
      setFailed(false);
      setLoaded(true);
    } catch {
      // A rejected promise from an effect is a console error nobody can act
      // on; the panel needs to know instead, and offer a retry rather than
      // telling a reader with thirty sites that they follow none.
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => { load(); }, [load]);

  /**
   * Follow a site. `url` is whatever the user typed - a feed, a site's front
   * page, or a bare hostname; the server resolves it and refuses anything
   * without a feed, so the returned row's `url` may differ from what went in.
   * `skipValidation` is accepted for older callers and ignored: the server
   * decides what it can vouch for.
   */
  const addFeed = useCallback(async (
    url: string,
    opts: {
      name?: string; feedFolderId?: string | null; skipValidation?: boolean; siteUrl?: string; favorite?: boolean;
      /** Where the follow started, for the admin's follows-by-source chart. */
      surface?: Surface;
    } = {},
  ) => {
    let sub = await apiPost<FeedSubscription>('/api/v1/feeds', {
      url,
      name: opts.name ?? '',
      feedFolderId: opts.feedFolderId ?? null,
      ...(opts.siteUrl ? { siteUrl: opts.siteUrl } : {}),
    });
    if (opts.favorite) {
      sub = { ...sub, ...(await apiPatch<FeedSubscription>(`/api/v1/feeds/${sub.id}`, { favorite: true })) };
    }
    setSubscriptions(prev => byPosition([...prev, sub]));
    // Counted here, after the server said yes, rather than where the button
    // is: a follow the server refused (no feed found) is not a follow.
    const domain = siteHost(sub);
    track('site_follow', { surface: opts.surface ?? 'sidebar', domain });
    if (opts.favorite) track('site_favorite', { surface: opts.surface ?? 'sidebar', domain });
    return sub;
  }, []);

  /**
   * Follow several at once. Categories may be named rather than identified -
   * the first-run picker offers ones that don't exist yet - so this reloads
   * afterwards rather than trying to reconstruct what the server created.
   */
  const addFeeds = useCallback(async (
    feeds: Array<{ url: string; name?: string; category?: string; feedFolderId?: string | null; siteUrl?: string }>,
    surface: Surface = 'manager',
  ) => {
    const result = await apiPost<{ added: FeedSubscription[]; skipped: { url: string; reason: string }[] }>(
      '/api/v1/feeds/batch', { feeds });
    for (const sub of result.added ?? []) track('site_follow', { surface, domain: siteHost(sub) });
    await load();
    return result;
  }, [load]);

  const updateFeed = useCallback(async (
    id: string,
    updates: { name?: string; url?: string; feedFolderId?: string | null; favorite?: boolean; color?: string | null; siteDomain?: string | null },
  ) => {
    const sub = await apiPatch<FeedSubscription | { ok: true }>(`/api/v1/feeds/${id}`, updates);
    if (updates.favorite === true && 'id' in sub) track('site_favorite', { surface: 'sidebar', domain: siteHost(sub) });
    // `{ ok: true }` means nothing changed (favoriting a favorite).
    if ('id' in sub) setSubscriptions(prev => byPosition(prev.map(s => s.id === id ? { ...s, ...sub } : s)));
    return sub;
  }, []);

  /**
   * Favorite or unfavorite, shown at once and put back if the server says no.
   * favoritedAt is stamped locally too, so a new favorite joins the end of the
   * grid immediately rather than after the round trip.
   */
  const setFavorite = useCallback(async (id: string, favorite: boolean) => {
    let previous: FeedSubscription | undefined;
    setSubscriptions(prev => prev.map(s => {
      if (s.id !== id) return s;
      previous = s;
      return { ...s, favorite, favoritedAt: favorite ? new Date().toISOString() : null };
    }));
    try {
      await apiPatch(`/api/v1/feeds/${id}`, { favorite });
      const site = subsRef.current.find(s => s.id === id);
      if (favorite) track('site_favorite', { surface: 'sidebar', domain: site ? siteHost(site) : null });
    } catch (err) {
      if (previous) { const p = previous; setSubscriptions(prev => prev.map(s => s.id === id ? p : s)); }
      throw err;
    }
  }, []);

  /**
   * Apply a drag: new positions, and optionally a new folder, for the sites it
   * touched. Shown at once; on failure the list is reloaded from the server,
   * which is simpler and safer than unpicking a multi-row move by hand.
   */
  const reorderSites = useCallback(async (rows: { id: string; position: number; feedFolderId?: string | null }[]) => {
    const byId = new Map(rows.map(r => [r.id, r]));
    setSubscriptions(prev => byPosition(prev.map(s => {
      const r = byId.get(s.id);
      return r ? { ...s, position: r.position, ...(r.feedFolderId !== undefined ? { feedFolderId: r.feedFolderId } : {}) } : s;
    })));
    try {
      await apiPut('/api/v1/feeds/reorder', rows);
    } catch {
      await load();
    }
  }, [load]);

  /** New badge counts from any read-state change (the `sites` the read endpoints return). */
  const applyUnreadCounts = useCallback((updates: { id: string; unreadCount: number }[]) => {
    if (updates.length === 0) return;
    const byId = new Map(updates.map(u => [u.id, u.unreadCount]));
    setSubscriptions(prev => prev.map(s => byId.has(s.id) ? { ...s, unreadCount: byId.get(s.id)! } : s));
  }, []);

  /** Mark everything in one folder read, from the folder's ··· menu. */
  const markFolderRead = useCallback(async (folderId: string) => {
    const res = await apiPost<{ sites?: { id: string; unreadCount: number }[] }>(
      '/api/v1/feeds/articles/read-all', { folder: folderId });
    applyUnreadCounts(res.sites ?? []);
  }, [applyUnreadCounts]);

  const removeFeed = useCallback(async (id: string) => {
    const site = subsRef.current.find(s => s.id === id);
    await apiDelete(`/api/v1/feeds/${id}`);
    setSubscriptions(prev => prev.filter(s => s.id !== id));
    track('site_unfollow', { domain: site ? siteHost(site) : null });
  }, []);

  const createFolder = useCallback(async (name: string, color?: string) => {
    const folder = await apiPost<FeedFolder>('/api/v1/feeds/folders', { name, color });
    setFolders(prev => byPosition([...prev, folder]));
    return folder;
  }, []);

  const updateFolder = useCallback(async (id: string, updates: { name?: string; color?: string }) => {
    await apiPatch(`/api/v1/feeds/folders/${id}`, updates);
    setFolders(prev => prev.map(f => f.id === id ? { ...f, ...updates } : f));
  }, []);

  /** Drag-reorder the folders. Shown at once; reloaded from the server if it fails. */
  const reorderFolders = useCallback(async (reordered: FeedFolder[]) => {
    const next = reordered.map((f, i) => ({ ...f, position: i }));
    setFolders(next);
    try {
      await apiPut('/api/v1/feeds/folders/reorder', next.map(f => ({ id: f.id, position: f.position })));
    } catch {
      await load();
    }
  }, [load]);

  // Deleting a category never unsubscribes you from what was in it - those
  // feeds fall back to Uncategorised, and the server says which ones so the
  // list can be corrected without a refetch.
  const removeFolder = useCallback(async (id: string) => {
    const { uncategorizedIds } = await apiDelete<{ uncategorizedIds: string[] }>(
      `/api/v1/feeds/folders/${id}`);
    const orphaned = new Set(uncategorizedIds);
    setFolders(prev => prev.filter(f => f.id !== id));
    setSubscriptions(prev => prev.map(s =>
      orphaned.has(s.id) ? { ...s, feedFolderId: null } : s));
  }, []);

  return {
    subscriptions, folders, loading, loaded, failed,
    addFeed, addFeeds, updateFeed, removeFeed,
    setFavorite, reorderSites, applyUnreadCounts, markFolderRead,
    createFolder, updateFolder, removeFolder, reorderFolders,
    reload: load,
  };
}

/**
 * The curated list, for the surfaces that exist only to add things.
 *
 * The endpoint sends the whole directory now, flagged with what the reader
 * already follows; this filters those out so the first-run picker and the
 * manager's Discover tab behave exactly as they did when the server filtered.
 * Explore reads the endpoint directly instead - showing your own sites among
 * everyone else's is half of why it exists.
 */
export function useSuggestedFeeds(accessToken: string | null, enabled: boolean) {
  const [suggested, setSuggested] = useState<SuggestedFeed[]>([]);
  const [categories, setCategories] = useState<{ name: string; color: string }[]>([]);

  const load = useCallback(async () => {
    if (!accessToken || !enabled) return;
    try {
      const data = await apiGet<{ categories: { name: string; color: string }[]; feeds: SuggestedFeed[] }>(
        '/api/v1/feeds/suggested');
      setCategories(data.categories);
      setSuggested(data.feeds.filter(f => !f.subscribed));
    } catch { /* non-essential */ }
  }, [accessToken, enabled]);

  useEffect(() => { load(); }, [load]);

  return { suggested, categories, reload: load };
}
