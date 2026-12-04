// The hostname a feed URL lives on, minus the "www." - the last-resort label.
export function feedHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

// What to call a feed, in order of how much it knows about the user's intent:
// the name they typed, then the publisher's own title, then the bare hostname.
// Feeds added by raw URL have only the last of these until they're named,
// which is why naming was worth storing. (Before v2 a matching bookmark's name
// came second; sites carry their own name now, migrated from the bookmark.)
export function feedLabel(feed: { name?: string; url: string; title?: string }): string {
  const own = feed.name?.trim();
  if (own) return own;
  const title = feed.title?.trim();
  if (title) return title;
  return feedHost(feed.url);
}
