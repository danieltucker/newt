/**
 * The signed-out front page's small decisions: which topics it offers, what it
 * calls the ones that are on, and which stories lead.
 *
 * Topics are the suggested directory's own category names, because the server
 * filters by them and the site picker after signup groups by them. The page
 * offers eight of the nineteen: enough to find yourself in, few enough to read
 * as a sentence. The server says which of them this instance can fill.
 */

export const FRONT_TOPICS = ['Tech', 'AI', 'Design', 'Science', 'Gaming', 'News', 'Programming', 'Culture'] as const;
const DEFAULT_TOPICS = ['Tech', 'AI'];
const TOPICS_KEY = 'newt:frontTopics';

/** The topics this browser last had on. An empty list is a choice too: everything. */
export function storedTopics(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(TOPICS_KEY) ?? 'null');
    if (Array.isArray(parsed)) return FRONT_TOPICS.filter(t => parsed.includes(t));
  } catch { /* unreadable or unavailable: the default is fine */ }
  return DEFAULT_TOPICS;
}

export function storeTopics(topics: string[]): void {
  try { localStorage.setItem(TOPICS_KEY, JSON.stringify(topics)); } catch { /* as above */ }
}

/** Turn one topic on or off, keeping the page's order. */
export function toggleTopic(topics: readonly string[], topic: string): string[] {
  return FRONT_TOPICS.filter(t => (t === topic ? !topics.includes(t) : topics.includes(t)));
}

/**
 * "Tech and AI", "Tech, AI and Design", "Tech, AI and 3 more" - or '' for none,
 * which each caller words for itself. In the page's order, not the server's.
 */
export function topicPhrase(topics: readonly string[]): string {
  const list: string[] = FRONT_TOPICS.filter(t => topics.includes(t));
  if (list.length <= 1) return list[0] ?? '';
  if (list.length <= 3) return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
  return `${list.slice(0, 2).join(', ')} and ${list.length - 2} more`;
}

interface Pickable {
  id: string;
  source: string;
  imageUrl?: string | null;
}

export const EDITION_ROWS = 4;

/**
 * The top story and the rows under it, from the first page of the feed. The
 * lead is the newest story with a picture. The rows are the newest after it,
 * one per site while there are sites to go round: five headlines from one busy
 * publisher would say this is that publisher's page. Newest first throughout,
 * like the rest of Newt.
 */
export function pickEdition<T extends Pickable>(items: readonly T[]): { lead: T | null; rows: T[] } {
  const lead = items.find(i => !!i.imageUrl) ?? items[0] ?? null;
  if (!lead) return { lead: null, rows: [] };
  const rest = items.filter(i => i !== lead);
  const seen = new Set([lead.source]);
  const fresh = rest.filter(i => !seen.has(i.source) && !!seen.add(i.source));
  const picked = new Set([...new Set([...fresh, ...rest])].slice(0, EDITION_ROWS));
  return { lead, rows: rest.filter(i => picked.has(i)) };
}

/** A headline cut at a word, for a card with room for part of one. */
export function shortTitle(title: string, max = 60): string {
  if (title.length <= max) return title;
  const cut = title.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.–-]+$/, '')}…`;
}
