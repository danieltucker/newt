/**
 * Sharing a link, once.
 *
 * Two surfaces grew the same three branches independently (a profile post
 * footline, a blog post's action bar) before this existed: prefer the system
 * share sheet when the platform has one, fall back to the clipboard when it
 * doesn't, and say nothing when the reader waved the sheet away. That last
 * rule is the reason this is a function and not a habit - a cancelled share
 * sheet is a "no", and quietly copying the link anyway turns a refusal into
 * an ambush. Clipboard happens only where there was no sheet to refuse.
 */

export type ShareOutcome = 'shared' | 'copied' | 'failed';

export async function shareOrCopy(title: string, url: string): Promise<ShareOutcome> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, url });
      return 'shared';
    } catch {
      // Dismissed or refused by the sheet - see the note above. No clipboard.
      return 'failed';
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}