import prisma from './prisma';
import { canonicalArticleKey } from './comments';

/** The minutes out of a reading-list row's "6 min read". */
export function minutesIn(readTime: string | null | undefined): number | null {
  const m = /^\s*(\d{1,4})\b/.exec(readTime ?? '');
  return m ? Number(m[1]) : null;
}

/**
 * Record that this reader opened an article. The first open is the one that
 * stands: the activity graph counts articles, filed under the day each was first
 * opened, so coming back to one is not a second article.
 *
 * The length is looked up here rather than taken from the client. `fallback` is
 * for an article no feed carries, where the reading list's own estimate is the
 * only one there is.
 */
export async function recordArticleOpen(userId: string, url: string, fallback: number | null = null): Promise<void> {
  const articleKey = canonicalArticleKey(url);
  const stored = await prisma.feedItem.findFirst({
    where: { linkKey: articleKey, readTime: { not: null } },
    select: { readTime: true },
  });
  await prisma.articleOpen.createMany({
    data: [{ userId, articleKey, readTime: stored?.readTime ?? fallback }],
    skipDuplicates: true,
  });
}
