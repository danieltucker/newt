/**
 * "saved 3 days ago", in the board's plain voice: the age of a reading-list
 * row as the up-next card, the cleanup sheet and the pile's reader all say it.
 * One place, so the three cannot drift - the reader opens on the same line the
 * card showed. Coarse by design (weeks past a fortnight, months past two), a
 * saved date being a feeling rather than a deadline.
 */
export function savedAgo(savedAt: string, now: number = Date.now()): string {
  const ms = now - Date.parse(savedAt);
  if (isNaN(ms)) return '';
  const days = Math.floor(ms / (24 * 60 * 60 * 1000));
  if (days <= 0) return 'saved today';
  if (days === 1) return 'saved yesterday';
  if (days < 14) return `saved ${days} days ago`;
  if (days < 60) return `saved ${Math.round(days / 7)} weeks ago`;
  if (days < 365) return `saved ${Math.round(days / 30)} months ago`;
  const years = Math.round(days / 365);
  return `saved ${years} year${years === 1 ? '' : 's'} ago`;
}
