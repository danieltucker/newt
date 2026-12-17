// The 7 / 30 / 90 / 1-year control both admin reports offer.
//
// It started life inside AdminAnalyticsPanel; Overview grew the same picker,
// and a range is a shared idea before it is a shared stylesheet — the two
// panels must agree on which ranges exist and what they are called, or "90
// days" means one window on one tab and another on the next. The server backs
// this up: /admin/stats and /admin/analytics validate ?days= against the same
// REPORT_RANGES list.
import styles from './DateRangeSwitch.module.css';

export const DATE_RANGES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 365, label: '1 year' },
] as const;

/**
 * The range named by the address bar, when it names one of the offered ranges.
 * The range lives in the URL like the tab itself does: a 90-day view is
 * something to link to or bookmark, and the router matches on the pathname
 * alone, so a query param here disturbs nothing. The default is written as no
 * param, so the clean address stays clean.
 */
export function rangeFromUrl(fallback: number = 30): number {
  const n = Number(new URLSearchParams(window.location.search).get('days'));
  return DATE_RANGES.some(r => r.days === n) ? n : fallback;
}

/** Writes the range back to the address bar; the default leaves no param. */
export function rangeToUrl(days: number, fallback: number = 30): void {
  const url = new URL(window.location.href);
  if (days === fallback) url.searchParams.delete('days');
  else url.searchParams.set('days', String(days));
  window.history.replaceState(null, '', url);
}

/** Compact form for stat-card labels: "Active (90d)". */
export function shortRange(days: number): string {
  return days >= 365 ? '1y' : `${days}d`;
}

/** Prose form for chart titles: "Total users - last 90 days". */
export function rangePhrase(days: number): string {
  return days >= 365 ? 'last year' : `last ${days} days`;
}

export default function DateRangeSwitch({ value, onChange, label = 'Date range' }: {
  value: number;
  onChange: (days: number) => void;
  label?: string;
}) {
  return (
    <div className={styles.range} role="group" aria-label={label}>
      {DATE_RANGES.map(r => (
        <button
          key={r.days}
          type="button"
          className={`${styles.rangeBtn} ${value === r.days ? styles.rangeOn : ''}`}
          aria-pressed={value === r.days}
          onClick={() => onChange(r.days)}
        >
          {r.label}
        </button>
      ))}
    </div>
  );
}