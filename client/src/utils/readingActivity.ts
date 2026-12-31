/**
 * The reading-activity arithmetic: contribution weeks, cells, and how dark a
 * cell gets.
 *
 * The board's goal drawing is GitHub's: week columns running left to right,
 * the weekday of each row fixed, a short month name above the column where a
 * month begins, and the whole thing scaled to the reader's own busiest day
 * rather than to a fixed worldwide standard - twenty reads on an ordinary week
 * should still show as *something*, or the grid punishes light readers for
 * reading. What the card shows is about half a year; the modal the card opens
 * shows a year, and walks years, because "larger periods" is the whole point
 * of opening it.
 *
 * All calendar math here is done on plain year/month/day numbers - never
 * timezone-bearing instants - because a day is a fact about the reader's
 * calendar, and the server keys its days the same way (see routes/account).
 */

import { formatDuration } from './readingTime';

export interface ActivityDay {
  /** YYYY-MM-DD, the reader's local date. */
  date: string;
  count: number;
  /** What those articles run to, by the read-time estimate. Absent from a
      server that predates it. */
  minutes?: number;
}

export interface ContribCell {
  /** YYYY-MM-DD when this cell is in range and not yet past; null otherwise. */
  date: string | null;
  /** The day of the month, always present - blanks are painted, not absent. */
  day: number;
  count: number;
  minutes: number;
  /** Ramp step 0-4; 0 also covers blanks. */
  level: 0 | 1 | 2 | 3 | 4;
  /** Outside the requested range, or after today: painted, never counted. */
  outside: boolean;
}

export interface ContribColumn {
  /** Seven cells, Sunday first, the way the rows read. */
  cells: ContribCell[];
  /** The short month name, on the column where a month begins; else null. */
  monthLabel: string | null;
}

export interface ContribGrid {
  columns: ContribColumn[];
  total: number;
  /** Days in range with at least one read. */
  activeDays: number;
  /** Busiest single day in range, 0 when nothing was read. */
  peak: number;
}

export const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

const pad = (n: number) => String(n).padStart(2, '0');

/** Inclusive first/last YYYY-MM-DD of a month, 0-based month - the range the
    server's from/to takes. */
export function monthRange(year: number, month: number): { from: string; to: string } {
  const last = new Date(year, month + 1, 0).getDate();
  return { from: `${year}-${pad(month + 1)}-01`, to: `${year}-${pad(month + 1)}-${pad(last)}` };
}

/**
 * Lay a range out in week columns. The first column starts on the Sunday at or
 * before `fromKey`, the last ends on the Saturday at or after `toKey`, so the
 * grid's edges are clean weeks - and a month is labelled on the column where
 * its first in-range day lands, once, in order.
 *
 * Days outside the range and days after today are blanks: painted in the
 * empty step, never counted, never clickable as data. A stamp in the range but
 * after today (the server shouldn't produce one) is treated the same way.
 */
export function buildContribGrid(
  days: readonly ActivityDay[],
  fromKey: string,
  toKey: string,
  today: string,
): ContribGrid {
  const counts = new Map<string, number>();
  const minutes = new Map<string, number>();
  let total = 0;
  let activeDays = 0;
  let peak = 0;
  for (const d of days) {
    if (d.date < fromKey || d.date > toKey) continue;
    if (!(d.count > 0) || d.date > today) continue;
    counts.set(d.date, (counts.get(d.date) ?? 0) + d.count);
    minutes.set(d.date, (minutes.get(d.date) ?? 0) + (d.minutes ?? 0));
    total += d.count;
    activeDays += 1;
    peak = Math.max(peak, d.count);
  }

  // Quarter cuts, each at least a step above the last so small maxima do not
  // collapse into indistinguishable steps.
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

  const [fy, fm, fd] = fromKey.split('-').map(Number);
  const start = new Date(fy, fm - 1, fd);
  start.setDate(start.getDate() - start.getDay());
  const [ty, tm, td] = toKey.split('-').map(Number);
  const end = new Date(ty, tm - 1, td);
  end.setDate(end.getDate() + (6 - end.getDay()));

  const columns: ContribColumn[] = [];
  const labelled = new Set<string>();
  const cursor = new Date(start);
  while (cursor <= end) {
    const cells: ContribCell[] = [];
    let monthLabel: string | null = null;
    for (let row = 0; row < 7; row++) {
      const key = `${cursor.getFullYear()}-${pad(cursor.getMonth() + 1)}-${pad(cursor.getDate())}`;
      const outside = key < fromKey || key > toKey || key > today;
      const count = outside ? 0 : (counts.get(key) ?? 0);
      cells.push({
        date: outside ? null : key,
        day: cursor.getDate(),
        count,
        minutes: outside ? 0 : (minutes.get(key) ?? 0),
        level: outside ? 0 : levelOf(count),
        outside,
      });
      // The month begins on this column: label it, once, the first time a
      // fresh month shows up in range (its first few days carry it).
      if (!outside && monthLabel === null && cursor.getDate() <= 7) {
        const mk = `${cursor.getFullYear()}-${cursor.getMonth()}`;
        if (!labelled.has(mk)) {
          labelled.add(mk);
          monthLabel = MONTHS_SHORT[cursor.getMonth()];
        }
      }
      cursor.setDate(cursor.getDate() + 1);
    }
    columns.push({ cells, monthLabel });
  }

  return { columns, total, activeDays, peak };
}

/**
 * One day, in words: the date, how many articles, and what they ran to.
 * "about", because the minutes are the read-time estimate rather than a
 * stopwatch - and left off entirely when no article that day carried one.
 */
export function dayLabel(cell: Pick<ContribCell, 'date' | 'count' | 'minutes'>): { day: string; read: string } {
  const [y, m, d] = (cell.date ?? '').split('-').map(Number);
  const day = new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  if (cell.count === 0) return { day, read: 'Nothing read' };
  const articles = `${cell.count} article${cell.count === 1 ? '' : 's'}`;
  return { day, read: cell.minutes > 0 ? `${articles} · about ${formatDuration(cell.minutes)}` : articles };
}

/**
 * What the summary line says, honestly: totals named as facts about the range
 * being looked at. An empty range gets its own sentence rather than a zero
 * shouted at twice.
 */
export function activitySummaryText(
  grid: Pick<ContribGrid, 'total' | 'activeDays' | 'peak'>,
  label: string,
): string {
  if (grid.total === 0) {
    return `Nothing read in ${label} yet. Articles show up here as you read them.`;
  }
  const plural = grid.activeDays === 1 ? 'day' : 'days';
  return `${grid.total} article${grid.total === 1 ? '' : 's'} in ${label}, across ${grid.activeDays} ${plural}. Busiest day: ${grid.peak}.`;
}