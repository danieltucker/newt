import { apiFetch, hasAccessToken } from './api';
import { canonicalArticleKey } from '../utils/articleKey';

// What the profile's reading activity counts, reported from the places an
// article is really opened: followed out to the publisher, or read in Newt.
// Scrolling past a card and "Mark all read" are the feed's read marks, a
// different fact with a path of its own (FeedPanel's flushRead).

const reported = new Set<string>();
let version = 0;

/** Goes up with every article opened, so a graph already drawn knows it is behind. */
export function opensVersion(): number {
  return version;
}

/**
 * Fire and forget. `keepalive` because the press that calls this is often the
 * one that leaves the page. The server keeps the first open, so a repeat would
 * be harmless; the set only saves the request.
 */
export function recordOpen(url: string): void {
  if (!hasAccessToken()) return;
  const key = canonicalArticleKey(url);
  if (reported.has(key)) return;
  reported.add(key);
  apiFetch('/api/v1/account/reading-activity', { method: 'POST', body: JSON.stringify({ url }), keepalive: true })
    .then(r => { if (r.ok) version++; else reported.delete(key); })
    .catch(() => { reported.delete(key); });
}
