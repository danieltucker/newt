/**
 * How old a story is, in the two lengths Today prints it.
 *
 * Bylines say "1h ago"; the tight columns (the Reader list, the Headlines Age
 * column) say "1h". Both are the same arithmetic, so they live here once and
 * the cards and the columns can never disagree about what an hour is. A week
 * or older stops being an age and becomes a date, because "23d" is a sum the
 * reader then has to do.
 */

export function shortAge(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const mins = Math.floor((now - t) / 60000);
  if (mins < 2) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(t).toLocaleDateString('en', { month: 'short', day: 'numeric' });
}

export function agoLabel(iso: string | null | undefined, now: number = Date.now()): string {
  const s = shortAge(iso, now);
  if (!s) return '';
  if (s === 'now') return 'just now';
  return /^\d+[mhd]$/.test(s) ? `${s} ago` : s;
}

/** "1 min" / "6 min", or nothing when the feed never estimated it. */
export function minutesLabel(readTime: number | null | undefined): string {
  return readTime != null && readTime > 0 ? `${readTime} min` : '';
}
