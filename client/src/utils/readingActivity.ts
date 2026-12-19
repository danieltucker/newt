/**
 * The contribution grid's arithmetic - weeks, cells, and how dark a cell gets.
 *
 * A GitHub-style graph is three decisions: where the columns fall (calendar
 * weeks, Sunday-first, ending with the week holding today), what each cell is
 * (that reader-local day's newly-read article count, or nothing at all when
 * the day has not happened yet), and the five-step ramp that turns counts into
 * shades (§2 of the handoff names both themes' ramps; this file only produces
 * the step number, the tokens paint it).
 *
 * The ramp is relative to the reader's own peak rather than fixed worldwide:
 * twenty reads on an ordinary week should still show as *something*, or the
 * grid punishes light readers for reading. Cuts sit at quarters of the busiest
 * day, each at least one above the last, so tiny maxima stay distinguishable.
 */

export interface ActivityDay {
  /** YYYY-MM-DD, the reader's local date. */
  date: string;
  count: number;
}

export interface ActivityCell {
  /** YYYY-MM-DD, or null for days that have not happened yet. */
  date: string | null;
  count: number;
  /** Weekday-row index 0..6, Sunday first - rows are drawn down a column. */
  row: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface ActivityWeeks {
  weeks: ActivityCell[][];
  total: number;
  /** Days with at least one read inside the window. */
  activeDays: number;
  /** Busiest single day in the window, 0 when nothing was read. */
  peak: number;
}

const DAY_MS = 86_400_000; // kept for callers that reason about spans; the grid walks day-by-day

/**
 * Assemble the grid. `now` defaults to the moment of the call and injectable
 * for tests; `weeks` is the number of columns (the board shows about 22).
 * The last column is always the week containing today, so the right edge of
 * the grid is "now" wherever the reader opens it; leading days before any data
 * exists are real empty cells, and days after today are null - painted as
 * placeholders, never counted.
 */
export function buildActivityWeeks(
  days: readonly ActivityDay[],
  now: Date = new Date(),
  weeks = 22,
): ActivityWeeks {
  const counts = new Map<string, number>();
  let total = 0;
  let activeDays = 0;
  let peak = 0;
  for (const d of days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date) || !(d.count > 0)) continue;
    counts.set(d.date, (counts.get(d.date) ?? 0) + d.count);
    total += d.count;
    activeDays += 1;
    peak = Math.max(peak, d.count);
  }

  // The quarter cuts, each at least a step above the last so small maxima do
  // not collapse into indistinguishable steps.
  const q1 = Math.max(1, Math.ceil(peak * 0.25));
  const q2 = Math.max(q1 + 1, Math.ceil(peak * 0.5));
  const q3 = Math.max(q2 + 1, Math.ceil(peak * 0.75));

  const levelOf = (count: number): 0 | 1 | 2 | 3 | 4 => {
    if (count <= 0) return 0;
    if (count < q1) return 1;
    if (count < q2) return 2;
    if (count < q3) return 3;
    return 4;
  };

  // Sunday of the current week, then walk back whole weeks. Week math counts
  // steps rather than dividing milliseconds: a DST week is still seven days
  // long, and only its hours disagree.
  const todayLocalMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const sundayThisWeek = new Date(todayLocalMidnight);
  sundayThisWeek.setDate(sundayThisWeek.getDate() - todayLocalMidnight.getDay());

  const colStart = new Date(sundayThisWeek);
  colStart.setDate(colStart.getDate() - (weeks - 1) * 7);

  const localKey = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  const out: ActivityWeeks['weeks'] = [];
  let weekIndex = 0;
  out.push([]);
  const cursor = new Date(colStart);
  // Every day from the first Sunday through today - the grid ends AT now, so
  // there are no future keys to skip; the current week is padded to a square
  // afterwards with null cells, which read as "not yet" and never as data.
  while (cursor.getTime() <= todayLocalMidnight.getTime()) {
    const row = cursor.getDay();
    const key = localKey(cursor);
    const count = counts.get(key) ?? 0;
    out[weekIndex].push({ date: key, count, row, level: levelOf(count) });
    cursor.setDate(cursor.getDate() + 1);
    if (cursor.getDay() === 0) {
      weekIndex += 1;
      out.push([]);
    }
  }
  // Square the current (partial) week off.
  while (out[out.length - 1].length < 7) {
    const row = out[out.length - 1].length;
    out[out.length - 1].push({ date: null, count: 0, row, level: 0 });
  }

  return { weeks: out, total, activeDays, peak };
}

/**
 * What the summary line says, honestly: totals and range are facts about this
 * reader's loaded window, so they are named as such. An empty history gets its
 * own sentence rather than a zero shouted at twice.
 */
export function activitySummaryText(grid: ActivityWeeks, weeksLabel: string): string {
  if (grid.total === 0) {
    return `No articles opened in the last ${weeksLabel}. They will show up here as you read.`;
  }
  const plural = grid.activeDays === 1 ? 'day' : 'days';
  return `${grid.total} article${grid.total === 1 ? '' : 's'} over the last ${weeksLabel}, across ${grid.activeDays} ${plural}. Busiest day: ${grid.peak}.`;
}