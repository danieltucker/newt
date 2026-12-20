/**
 * The reading-activity arithmetic: months, cells, and how dark a cell gets.
 *
 * The board shipped a GitHub-style 22-week grid; the reader's ask replaced it
 * with something more legible - the current month alone, cells big enough to
 * carry their day number, and a modal that walks back through previous months.
 * This file is the calendar half of that: which days a month contains, which
 * row and column each lands on, and the five-step ramp (§2 of the handoff
 * names both themes' ramps; this file only produces the step number, the
 * tokens paint it).
 *
 * The ramp stays relative to the month's own peak rather than fixed worldwide:
 * twenty reads on an ordinary month should still show as *something*, or the
 * grid punishes light readers for reading. Cuts sit at quarters of the busiest
 * day, each at least one above the last, so tiny maxima stay distinguishable.
 *
 * All calendar math here is done on plain year/month/day numbers - never
 * timezone-bearing instants - because a month is a fact about the reader's
 * calendar, and the server keys its days the same way (see routes/account).
 */

export interface ActivityDay {
  /** YYYY-MM-DD, the reader's local date. */
  date: string;
  count: number;
}

export interface MonthCell {
  /** YYYY-MM-DD, or null for the leading/trailing blanks of the month. */
  date: string | null;
  /** The day of the month, 1-31, or null on a blank. */
  day: number | null;
  count: number;
  /** Ramp step 0-4; 0 also covers blanks and days with no reads. */
  level: 0 | 1 | 2 | 3 | 4;
  /** True for a day after today in the month being viewed - blanks, not data. */
  future: boolean;
}

export interface MonthGrid {
  /** YYYY-MM of the month being drawn. */
  key: string;
  /** Sunday-first weekday of the 1st, for the leading blanks. */
  leadBlanks: number;
  cells: MonthCell[];
  total: number;
  /** Days in the month with at least one read. */
  activeDays: number;
  /** Busiest single day in the month, 0 when nothing was read. */
  peak: number;
}

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

/** The month key ('YYYY-MM') and bounds for a (year, month) pair, 0-based month. */
export function monthKeyOf(year: number, month: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}

export function monthLabel(year: number, month: number): string {
  return `${MONTH_NAMES[month]} ${year}`;
}

/** Inclusive first/last YYYY-MM-DD of a month - the range the server takes. */
export function monthRange(year: number, month: number): { from: string; to: string } {
  const last = new Date(year, month + 1, 0).getDate();
  const mm = String(month + 1).padStart(2, '0');
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(last).padStart(2, '0')}` };
}

/** Step the month key by delta months (negative walks back). */
export function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return monthKeyOf(d.getFullYear(), d.getMonth());
}

/**
 * Lay a month out: every day of it as a cell, with the ramp steps computed
 * against this month's own peak. `today` is the reader's current local date as
 * YYYY-MM-DD; days after it are blanks painted as future, never counted.
 */
export function buildMonthGrid(
  days: readonly ActivityDay[],
  key: string,
  today: string,
): MonthGrid {
  const [year, month1] = key.split('-').map(Number);
  const month = month1 - 1; // the key's month is 1-based; Date wants 0-based
  const counts = new Map<string, number>();
  let total = 0;
  let activeDays = 0;
  let peak = 0;
  for (const d of days) {
    if (!d.date.startsWith(`${key}-`) || !(d.count > 0)) continue;
    // A day after today holds no reads by definition; counting one would put
    // articles in the month's total that the calendar has not happened to yet.
    if (d.date > today) continue;
    counts.set(d.date, (counts.get(d.date) ?? 0) + d.count);
    total += d.count;
    activeDays += 1;
    peak = Math.max(peak, d.count);
  }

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

  const lastDay = new Date(year, month + 1, 0).getDate();
  const leadBlanks = new Date(year, month, 1).getDay(); // 0 = Sunday
  const cells: MonthCell[] = [];
  for (let i = 0; i < leadBlanks; i++) {
    cells.push({ date: null, day: null, count: 0, level: 0, future: false });
  }
  for (let day = 1; day <= lastDay; day++) {
    const date = `${key}-${String(day).padStart(2, '0')}`;
    const future = date > today;
    const count = future ? 0 : (counts.get(date) ?? 0);
    cells.push({ date: future ? null : date, day, count, level: future ? 0 : levelOf(count), future });
  }
  return { key, leadBlanks, cells, total, activeDays, peak };
}

/**
 * What the summary line says, honestly: totals named as facts about the month
 * being looked at. An empty month gets its own sentence rather than a zero
 * shouted at twice.
 */
export function activitySummaryText(grid: MonthGrid, label: string): string {
  if (grid.total === 0) {
    return `Nothing read in ${label} yet. Articles show up here as you read them.`;
  }
  const plural = grid.activeDays === 1 ? 'day' : 'days';
  return `${grid.total} article${grid.total === 1 ? '' : 's'} in ${label}, across ${grid.activeDays} ${plural}. Busiest day: ${grid.peak}.`;
}