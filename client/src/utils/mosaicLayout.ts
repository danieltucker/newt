/**
 * The Mosaic's arithmetic: how many columns a width holds, and how much of the
 * grid each story gets.
 *
 * The idea, from the board: a mixture of card sizes, with the stories you are
 * likelier to care about given the bigger ones. "Likelier" is the two signals
 * the reader has actually given us - a favorite site, and favorite tags - so:
 *
 *   - favorite site AND a favorite tag   three columns (where there are three)
 *   - favorite site OR a favorite tag    two columns
 *   - everything else                    one column
 *
 * A wide card that cannot be honoured falls back a size rather than being
 * dropped: a three-wide on a two-column phone is a two-wide (the full width),
 * and anything on a one-column screen is one column.
 *
 * Spacing keeps it a mosaic. A favorites-only view would otherwise be a stack
 * of full-width slabs - the opposite of a mixture - so a wide card needs a few
 * ordinary ones since the last wide one, and a three-wide needs more. A story
 * that misses its turn is still one column with its art and its lead, which is
 * the one-column card at its fullest.
 *
 * Within one column the size is how much of itself the card shows: art when
 * the story brought a picture, the lead when it is a longer piece or has no
 * picture to lean on, and both are switched off by the reader's own Show
 * images setting upstream (the caller passes `images`).
 *
 * Pure: the component measures heights and places cards; this decides what
 * they are.
 */

export interface MosaicInput {
  id: string;
  imageUrl?: string | null;
  snippet?: string | null;
  readTime?: number | null;
}

export interface MosaicCell {
  /** Columns this card spans. */
  span: 1 | 2 | 3;
  /** Draw its picture. */
  art: boolean;
  /** Draw its lead. */
  lead: boolean;
}

/** Narrowest a column may get before the grid drops one. */
export const MOSAIC_MIN_COL = 230;
export const MOSAIC_MAX_COLS = 4;

/**
 * Columns for a container width. Two on a phone even though two 170px columns
 * are under the minimum - the board's phone Mosaic is two columns, and one
 * column of cards is what the other views already are.
 */
export function mosaicColumns(width: number, gap = 16): number {
  if (width <= 0) return 1;
  if (width < 320) return 1;
  const fit = Math.floor((width + gap) / (MOSAIC_MIN_COL + gap));
  return Math.max(2, Math.min(MOSAIC_MAX_COLS, fit));
}

// Ordinary cards that must separate two wide ones, by width.
const GAP_BEFORE_WIDE = 3;
const GAP_BEFORE_TRIPLE = 5;

export function mosaicCells<T extends MosaicInput>(
  items: readonly T[],
  opts: {
    cols: number;
    /** How strong the reader's interest is: 0 none, 1 site or tag, 2 both. */
    interest: (item: T) => 0 | 1 | 2;
    images: boolean;
  },
): MosaicCell[] {
  const { cols, interest, images } = opts;
  let sinceWide = GAP_BEFORE_TRIPLE; // lets the first favorite lead at full size
  return items.map(item => {
    const hasArt = images && !!item.imageUrl;
    const level = cols > 1 ? interest(item) : 0;
    let span: 1 | 2 | 3 = 1;
    if (level === 2 && cols >= 3 && sinceWide >= GAP_BEFORE_TRIPLE) span = 3;
    else if (level >= 1 && sinceWide >= GAP_BEFORE_WIDE) span = 2;
    if (span > 1) sinceWide = 0;
    else sinceWide++;
    // A wide card always speaks: its lead is what the width is for.
    const lead = span > 1 || !hasArt || (item.readTime ?? 0) >= 4 || level > 0;
    return { span, art: hasArt, lead: lead && !!item.snippet };
  });
}
