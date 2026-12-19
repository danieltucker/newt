/**
 * Grouping the river by the day it was published.
 *
 * The feed arrives as one long ordered list; the board draws it in days - a
 * divider per calendar day, "Today" and "Yesterday" named the way people say
 * them, and the older days named by date. This is the rule that decides which
 * side of a divider an article falls on, kept apart from the feed component so
 * the tricky part - what "today" means, at 00:30, across a DST boundary - is
 * testable without a DOM.
 *
 * Two things this deliberately does not do:
 *
 *   - It does not sort. The server's order is the feed's order (newest first,
 *     with favorites weighted); regrouping here preserves whatever sequence it
 *     handed down and only cuts it where the day changes. A day that reappears
 *     later in the list joins its first group rather than opening a second one,
 *     so the dividers can never contradict the order they sit in.
 *
 *   - It does not guess timezones. Days are compared as the reader's own local
 *     calendar dates (year/month/day triples), because the pubDate strings come
 *     with offsets and "yesterday" for this reader is a fact about their clock,
 *     not the server's. An article with no usable date lands in a trailing
 *     "Earlier" group rather than being dropped or fake-dated.
 */

export interface DayGroup<T> {
  /** Stable key for the group: the local date, or 'undated'. */
  key: string;
  /** What the divider says. */
  label: string;
  items: T[];
}

/**
 * The hours inside a day, for the Timeline style. Four bands, cut where people
 * actually experience the day changing rather than where the clock ticks:
 * Night holds the small hours and late ones together (a 01:00 story and a
 * 23:00 one belong to the same quiet), Morning ends at noon, Afternoon runs
 * through the working stretch, Evening covers dusk till the sky goes.
 */
export type TimeBand = 'night' | 'morning' | 'afternoon' | 'evening';

export const TIME_BAND_LABEL: Record<TimeBand, string> = {
  night: 'Night',
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
};

/** Which band an instant falls in, on the reader's clock. Null for nothing
    parseable - callers park those wherever their shape puts "someday". */
export function timeBandOf(value: string | null | undefined): TimeBand | null {
  const d = parseDate(value);
  if (!d) return null;
  const h = d.getHours();
  if (h < 5) return 'night';
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  if (h < 22) return 'evening';
  return 'night';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The local calendar day of an instant as a sortable, comparable triple-key. */
function dayKeyOf(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * The divider's words. Today and Yesterday are said plainly; anything older
 * gets its weekday and date, and the year when the day is not in this one -
 * "Friday, 27 Dec" reads fine mid-December and reads wrong across New Year.
 */
function dayLabel(key: string, todayKey: string, yesterdayKey: string, now: Date): string {
  if (key === todayKey) return 'Today';
  if (key === yesterdayKey) return 'Yesterday';
  const [y, m, d] = key.split('-').map(Number);
  const weekday = WEEKDAYS[new Date(y, m - 1, d).getDay()];
  const base = `${weekday}, ${d} ${MONTHS[m - 1]}`;
  return y === now.getFullYear() ? base : `${base} ${y}`;
}

/**
 * Cut a sequence into day groups. `getDate` names each item's publication
 * instant; `now` is injectable for tests, and defaults to the moment of the
 * call. Items keep their relative order inside and across groups; groups appear
 * in the order their first item did.
 */
export function groupByDay<T>(
  items: readonly T[],
  getDate: (item: T) => string | null | undefined,
  now: Date = new Date(),
): DayGroup<T>[] {
  const todayKey = dayKeyOf(now);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yesterdayKey = dayKeyOf(yesterday);

  const groups: DayGroup<T>[] = [];
  const byKey = new Map<string, DayGroup<T>>();
  let undated: DayGroup<T> | null = null;

  for (const item of items) {
    const parsed = parseDate(getDate(item));
    let group: DayGroup<T>;
    if (!parsed) {
      if (!undated) {
        undated = { key: 'undated', label: 'Earlier', items: [] };
        groups.push(undated);
      }
      group = undated;
    } else {
      const key = dayKeyOf(parsed);
      let found = byKey.get(key);
      if (!found) {
        found = { key, label: dayLabel(key, todayKey, yesterdayKey, now), items: [] };
        byKey.set(key, found);
        groups.push(found);
      }
      group = found;
    }
    group.items.push(item);
  }

  return groups;
}