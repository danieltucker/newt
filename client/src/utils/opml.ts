import { FeedFolder, FeedSubscription } from '../types';
import { siteHref, siteName } from './site';

// OPML is how every RSS reader hands over its list. Importing one is the
// reader's version of "bring your bookmarks", and exporting one is how
// somebody leaves without asking us.
//
// Parsed in the browser: the file never needs to reach the server whole, only
// the feed URLs in it do (through POST /feeds/batch, which resolves each one
// and refuses what isn't a feed).

export interface OpmlFeed {
  url: string;
  title: string;
  /** The outline's htmlUrl: the site, where clicking it should go. */
  siteUrl?: string;
  /** The outline it sat in, which becomes a folder of that name. */
  folder?: string;
}

/** An outline attribute, case-insensitively (some exporters write `xmlurl`). */
function attr(el: Element, name: string): string {
  const lower = name.toLowerCase();
  for (const a of Array.from(el.attributes)) if (a.name.toLowerCase() === lower) return a.value.trim();
  return '';
}

/**
 * The feeds in an OPML document, in document order, once each.
 *
 * A feed is any <outline> with an xmlUrl. Its folder is the nearest enclosing
 * outline without one, which is how every reader that has folders writes them;
 * deeper nesting is flattened to that nearest level, because folders here
 * don't nest. Throws when the text isn't OPML at all, so the dialog can say so
 * rather than reporting "0 feeds".
 */
export function parseOpml(text: string): OpmlFeed[] {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length > 0 || doc.documentElement?.nodeName.toLowerCase() !== 'opml') {
    throw new Error('not opml');
  }
  const seen = new Set<string>();
  const feeds: OpmlFeed[] = [];
  for (const el of Array.from(doc.getElementsByTagName('outline'))) {
    const url = attr(el, 'xmlUrl');
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    let folder: string | undefined;
    for (let p = el.parentElement; p && p.nodeName.toLowerCase() === 'outline'; p = p.parentElement) {
      if (!attr(p, 'xmlUrl')) { folder = attr(p, 'title') || attr(p, 'text') || undefined; break; }
    }
    const siteUrl = attr(el, 'htmlUrl');
    feeds.push({
      url,
      title: attr(el, 'title') || attr(el, 'text'),
      ...(/^https?:\/\//i.test(siteUrl) ? { siteUrl } : {}),
      ...(folder ? { folder } : {}),
    });
  }
  return feeds;
}

const esc = (s: string) => s
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** An OPML 2.0 document of these sites, grouped by folder, unfiled ones at the top level. */
export function buildOpml(sites: FeedSubscription[], folders: FeedFolder[], title = 'Newt'): string {
  const outline = (s: FeedSubscription, indent: string) =>
    `${indent}<outline type="rss" text="${esc(siteName(s))}" title="${esc(siteName(s))}" xmlUrl="${esc(s.url)}" htmlUrl="${esc(siteHref(s))}"/>`;
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    `  <head><title>${esc(title)}</title></head>`,
    '  <body>',
  ];
  for (const f of [...folders].sort((a, b) => a.position - b.position)) {
    const inside = sites.filter(s => s.feedFolderId === f.id).sort((a, b) => a.position - b.position);
    if (inside.length === 0) continue;
    lines.push(`    <outline text="${esc(f.name)}" title="${esc(f.name)}">`);
    for (const s of inside) lines.push(outline(s, '      '));
    lines.push('    </outline>');
  }
  const known = new Set(folders.map(f => f.id));
  for (const s of sites.filter(s => !s.feedFolderId || !known.has(s.feedFolderId)).sort((a, b) => a.position - b.position)) {
    lines.push(outline(s, '    '));
  }
  lines.push('  </body>', '</opml>', '');
  return lines.join('\n');
}
