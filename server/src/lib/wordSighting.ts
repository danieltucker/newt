/**
 * The word of the day, caught in the wild: the newest article in this reader's
 * feeds that uses it, and the sentence it is used in.
 *
 * Bodies are searched as well as headlines, which is the whole chance of finding
 * anything - "crepuscular" is a word for the ninth paragraph. The archive's
 * search index leaves bodies out on purpose (see ArticleArchive), so this reads
 * the river itself, and only the last week of it: a bounded scan over the feeds
 * of one reader, for one word, once a day.
 */

import prisma from './prisma';
import { canonicalFeedKey } from './feedUtils';
import { subscribedFeeds } from './articleSearch';
import { htmlToText } from './llm/htmlText';

const DAYS = 7;
const CANDIDATES = 12;
const MAX_SENTENCE = 240;

export interface WordSighting {
  /** The sentence, in three so the word can be marked without parsing it again. */
  before: string;
  match: string;
  after: string;
  title: string;
  url: string;
  source: string;
  pubDate: Date | null;
}

/** One lower-case dictionary word, or null. What keeps the LIKE below literal. */
export function cleanWord(raw: unknown): string | null {
  const w = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return /^[a-z]{3,30}$/.test(w) ? w : null;
}

/**
 * The word and its plain inflections - "imbue" finds "imbued", "burgeon" finds
 * "burgeoning". Spelled out rather than stemmed: a stem for "eft" finds "left"
 * and one for "repose" finds "repos".
 */
function formsOf(word: string): RegExp {
  const ends = word.endsWith('e')
    ? `${word}(?:s|d|ly)?|${word.slice(0, -1)}ing`
    : `${word}(?:s|es|ed|ing|ly)?`;
  return new RegExp(`\\b(?:${ends})\\b`, 'i');
}

/** The sentence of `text` that uses `word`, or null if none does. */
export function sentenceUsing(text: string, word: string): Pick<WordSighting, 'before' | 'match' | 'after'> | null {
  const re = formsOf(word);
  // A line break ends a sentence too: a heading has no full stop, and would
  // otherwise run on into the paragraph under it.
  for (const line of text.split(/\n+/)) {
    for (const raw of line.split(/(?<=[.!?][”"’')\]]*)\s+(?=[“"‘'(]?[A-Z0-9])/)) {
      const s = raw.replace(/\s+/g, ' ').trim();
      const m = re.exec(s);
      if (!m) continue;
      let before = s.slice(0, m.index);
      let after = s.slice(m.index + m[0].length);
      // Long sentences keep the part around the word, cut between words.
      const room = Math.max(40, Math.floor((MAX_SENTENCE - m[0].length) / 2));
      if (s.length > MAX_SENTENCE) {
        if (before.length > room) before = '…' + before.slice(-room).replace(/^\S*\s/, '');
        if (after.length > room) after = after.slice(0, room).replace(/\s\S*$/, '') + '…';
      }
      return { before, match: m[0], after };
    }
  }
  return null;
}

export async function findWordSighting(userId: string, word: string): Promise<WordSighting | null> {
  const { feedIds, feedById, subByKey } = await subscribedFeeds(userId);
  if (feedIds.length === 0) return null;

  const like = `%${word.endsWith('e') ? word.slice(0, -1) : word}%`;
  const since = new Date(Date.now() - DAYS * 86_400_000);
  const rows = await prisma.$queryRaw<{
    title: string; link: string; feedId: string; pubDate: Date | null; snippet: string | null; content: string | null;
  }[]>`
    SELECT i."title", i."link", i."feedId", i."pubDate", i."snippet", i."content"
    FROM "FeedItem" i
    WHERE i."feedId" = ANY(${feedIds}::text[])
      AND i."pubDate" > ${since}
      AND (i."title" ILIKE ${like} OR i."snippet" ILIKE ${like} OR i."content" ILIKE ${like})
    ORDER BY i."pubDate" DESC, i."id"
    LIMIT ${CANDIDATES}`;

  for (const r of rows) {
    // The body first, for a whole sentence; then what was cut from it; then the
    // headline. A match in a link's address or a picture's name is in none.
    const hit = (r.content ? sentenceUsing(htmlToText(r.content), word) : null)
      ?? (r.snippet ? sentenceUsing(r.snippet, word) : null)
      ?? sentenceUsing(r.title, word);
    if (!hit) continue;
    const feed = feedById.get(r.feedId);
    const sub = feed ? subByKey.get(canonicalFeedKey(feed.fetchUrl)) : undefined;
    return { ...hit, title: r.title, url: r.link, source: sub?.name || feed?.title || '', pubDate: r.pubDate };
  }
  return null;
}
