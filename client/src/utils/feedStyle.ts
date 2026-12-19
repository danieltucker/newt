/**
 * The feed's four shapes, and how an old preference becomes one of them.
 *
 * The redesign board gave Today four styles - Cards, Headlines, Mosaic,
 * Timeline - chosen once per reader and kept. The app had three layouts with
 * different names ('list', 'cards', 'magazine') stored in every account that
 * ever touched the setting. This file is the seam between the two vocabularies:
 * a resolver that maps whatever is stored onto a style, and the catalogue the
 * switcher and the picker draw their options from.
 *
 * It stays pure and separate for the same reason feedDay does: the mapping is
 * a rule with edge cases (what does a saved 'magazine' become?), and rules are
 * what gets tested without a DOM.
 */

export type FeedStyle = 'cards' | 'headlines' | 'mosaic' | 'timeline';

export const FEED_STYLES: readonly FeedStyle[] = ['cards', 'headlines', 'mosaic', 'timeline'];

/**
 * What each style promises, in the picker's own words - name and caption come
 * straight off the board so the sheet says what the designer said.
 */
export const FEED_STYLE_META: Record<FeedStyle, { name: string; caption: string }> = {
  cards: { name: 'Cards', caption: 'Big, calm, visual' },
  headlines: { name: 'Headlines', caption: 'Fastest to scan' },
  mosaic: { name: 'Mosaic', caption: 'Two columns' },
  timeline: { name: 'Timeline', caption: 'By time of day' },
};

/** A setting blob's worth of ambiguity, resolved. */
export interface FeedStyleInput {
  /** The new key, if the reader has ever picked a style. */
  feedStyle?: string | null;
  /** The legacy key, for readers who have not. */
  rssLayout?: string | null;
}

/**
 * Resolve to a style. The new key wins whenever it holds a known value - it
 * was written by a deliberate pick. Otherwise the legacy layout translates:
 *
 *   list     -> headlines  both are rows of text, fastest to scan
 *   cards    -> cards      unchanged in all but name
 *   magazine -> cards      the editorial grid was the calm default the board
 *                          replaced Cards with; mosaicing someone's magazine
 *                          would swap their pictures in unasked
 *
 * Anything unrecognised falls back to cards - the default shape, and the one
 * that degrades most gracefully when a story has no image.
 */
export function resolveFeedStyle(input: FeedStyleInput): FeedStyle {
  if (input.feedStyle && (FEED_STYLES as readonly string[]).includes(input.feedStyle)) {
    return input.feedStyle as FeedStyle;
  }
  switch (input.rssLayout) {
    case 'headlines':
    case 'list':
      return 'headlines';
    case 'mosaic':
    case 'timeline':
      // Tolerated for half-finished writes from a newer client hitting an
      // older bundle; they mean themselves.
      return input.rssLayout;
    case 'cards':
    case 'magazine':
    default:
      return 'cards';
  }
}