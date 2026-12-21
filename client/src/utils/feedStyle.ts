/**
 * Today's four views, and how any older preference becomes one of them.
 *
 * v2.5.0 settled Today on four shapes - Mosaic, Reader, Headlines, Paper - the
 * same four on every screen. Before that one setting carried six (the phone
 * board's Cards / Headlines / Mosaic / Timeline beside the desktop board's
 * Reader and Paper), each device quietly drawing some of them as others, so
 * the switcher offered six icons whose meaning depended on the width of the
 * window. Four, everywhere, is the cleanup.
 *
 * Accounts still hold every value any version ever wrote, under two keys
 * ('rssLayout' from v1, 'feedStyle' from v2.2). This file is the seam: a
 * resolver that maps whatever is stored onto one of the four, and the
 * catalogue the switcher draws its options from. It stays pure for the same
 * reason feedDay does - the mapping is a rule with edge cases, and rules are
 * what gets tested without a DOM.
 */

export type FeedStyle = 'mosaic' | 'reader' | 'headlines' | 'paper';

/** The switcher's order, which is the board's. */
export const FEED_STYLES: readonly FeedStyle[] = ['mosaic', 'reader', 'headlines', 'paper'];

export const FEED_STYLE_META: Record<FeedStyle, { name: string; caption: string }> = {
  mosaic: { name: 'Mosaic', caption: 'Cards sized by interest' },
  reader: { name: 'Reader', caption: 'List beside the story' },
  headlines: { name: 'Headlines', caption: 'Fastest to scan' },
  paper: { name: 'Paper', caption: 'One front page' },
};

/** A setting blob's worth of ambiguity, resolved. */
export interface FeedStyleInput {
  /** The v2 key, if the reader has ever picked a style. */
  feedStyle?: string | null;
  /** The v1 key, for readers who have not. */
  rssLayout?: string | null;
}

/**
 * Resolve to one of the four. Every retired value lands on its nearest
 * survivor, by what the reader was choosing it for:
 *
 *   cards, magazine  -> mosaic     pictures and words, card by card
 *   list, timeline   -> headlines  rows of text, fastest to scan
 *
 * The v2 key wins over the v1 key whenever it holds anything recognisable,
 * retired names included: it was written by a deliberate pick, and the pick
 * still means something even if its exact shape is gone. Anything else falls
 * back to Mosaic, the default.
 */
export function resolveFeedStyle(input: FeedStyleInput): FeedStyle {
  return translate(input.feedStyle) ?? translate(input.rssLayout) ?? 'mosaic';
}

function translate(value: string | null | undefined): FeedStyle | null {
  switch (value) {
    case 'mosaic':
    case 'reader':
    case 'headlines':
    case 'paper':
      return value;
    case 'cards':
    case 'magazine':
      return 'mosaic';
    case 'list':
    case 'timeline':
      return 'headlines';
    default:
      return null;
  }
}
