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

// ── Where each card goes ─────────────────────────────────────────────────

/** One card's place: which column it starts in, and how many it covers. */
export interface MosaicPlace {
  id: string;
  col: number;
  span: number;
}

/** A settled layout: the cards in stacking order, for one number of columns. */
export interface MosaicLayout {
  cols: number;
  /** The stories it was made for, in the order they were handed over. */
  ids: readonly string[];
  places: readonly MosaicPlace[];
}

/** Drop a card into the columns, returning the row it starts on. */
function stack(heights: number[], col: number, span: number, rows: number): number {
  const top = Math.max(...heights.slice(col, col + span));
  for (let c = col; c < col + span; c++) heights[c] = top + rows;
  return top;
}

/**
 * Choose a column for every card that hasn't got one.
 *
 * A card that has been placed is never moved to another column. This used to be
 * `grid-auto-flow: dense`, which decides afresh every time anything changes: one
 * picture failing to load made its card shorter, and every card after it was
 * dealt out again, so the story being read could land eight hundred pixels away.
 * Kept in its column, a card only ever moves by what changed above it.
 *
 * `settled` carries on from the last layout when these stories start with the
 * ones it was made for, which is what loading more is. Anything else - a filter,
 * a reload, a different number of columns - starts again.
 *
 * Each card goes to the shortest column that fits it. A wide card can leave a
 * gap over one of its columns; a later card from the same batch that fits is put
 * there. Only the same batch, because a gap from an earlier page is above what
 * the reader has reached, and a story put there would never be seen.
 */
export function placeMosaic(
  cards: readonly { id: string; span: number }[],
  cols: number,
  rowsOf: (id: string) => number,
  settled: MosaicLayout | null,
): MosaicLayout {
  const keep = settled !== null && settled.cols === cols
    && settled.ids.length <= cards.length
    && settled.ids.every((id, i) => cards[i].id === id);
  const places: MosaicPlace[] = keep ? [...settled.places] : [];
  const heights = new Array<number>(cols).fill(0);
  for (const p of places) stack(heights, p.col, p.span, rowsOf(p.id));

  const gaps: { col: number; rows: number; under: string }[] = [];
  for (const card of cards.slice(keep ? settled.ids.length : 0)) {
    const span = Math.min(card.span, cols);
    const rows = rowsOf(card.id);
    const gap = span === 1 ? gaps.find(g => g.rows >= rows) : undefined;
    if (gap) {
      places.splice(places.findIndex(p => p.id === gap.under), 0, { id: card.id, col: gap.col, span });
      gap.rows -= rows;
      continue;
    }
    let col = 0;
    let best = Infinity;
    for (let c = 0; c + span <= cols; c++) {
      const top = Math.max(...heights.slice(c, c + span));
      if (top < best) { best = top; col = c; }
    }
    for (let c = col; c < col + span; c++) {
      if (heights[c] < best) gaps.push({ col: c, rows: best - heights[c], under: card.id });
    }
    stack(heights, col, span, rows);
    places.push({ id: card.id, col, span });
  }
  return { cols, ids: cards.map(c => c.id), places };
}

/** The row each card starts on, from nothing but the layout and the heights. */
export function mosaicRows(layout: MosaicLayout, rowsOf: (id: string) => number): Map<string, MosaicPlace & { row: number }> {
  const heights = new Array<number>(layout.cols).fill(0);
  return new Map(layout.places.map(p => [p.id, { ...p, row: stack(heights, p.col, p.span, rowsOf(p.id)) }]));
}
