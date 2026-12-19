import { useEffect, useMemo, useState } from 'react';
import { apiGet } from '../services/api';
import {
  buildActivityWeeks, activitySummaryText,
  type ActivityDay, type ActivityWeeks,
} from '../utils/readingActivity';
import styles from './ReadingActivity.module.css';

/*
 * ── Reading activity, honestly ──
 *
 * The contribution grid §4.7 asked for, fed by the real thing: articles whose
 * first read landed on each day, counted server-side over the reader's own
 * local calendar (see routes/account.ts). The design shipped this block with
 * sample data; what ships here names its totals, keeps its legend to five
 * steps off the theme's ramp tokens, and says plainly when there is nothing
 * to show yet - an empty grid that admits it beats a fake streak.
 *
 * One fetch per page, hoisted to the profile (useReadingActivity below) so
 * the header slot and the desktop rail card never ask twice. Self profiles
 * only: the endpoint sits behind requireAuth precisely because another
 * reader's habits aren't public property.
 */

export interface ActivityPayload {
  days: ActivityDay[];
}

export function useReadingActivity(enabled: boolean): { grid: ActivityWeeks | null } {
  const [days, setDays] = useState<ActivityDay[] | null>(null);
  useEffect(() => {
    if (!enabled) { setDays(null); return; }
    let live = true;
    // The reader's own offset, sent so the server keys days on THEIR calendar
    // rather than UTC's. See the route for why midnight matters.
    const tzOff = new Date().getTimezoneOffset();
    apiGet<ActivityPayload>(`/api/v1/account/reading-activity?tzOff=${tzOff}`)
      .then(d => { if (live) setDays(Array.isArray(d.days) ? d.days : []); })
      .catch(() => { if (live) setDays([]); });
    return () => { live = false; };
  }, [enabled]);
  const grid = useMemo(() => (days ? buildActivityWeeks(days) : null), [days]);
  return { grid };
}

const LEVELS = [0, 1, 2, 3, 4] as const;

export default function ReadingActivity({ grid, compact }: { grid: ActivityWeeks | null; compact?: boolean }) {
  if (!grid) return null;
  const summary = activitySummaryText(grid, `${grid.weeks.length} weeks`);

  return (
    <section className={`${styles.root} ${compact ? styles.compact : ''}`} aria-label="Reading activity">
      <div className={styles.head}>
        <h3 className={styles.title}>Reading activity</h3>
        <span className={styles.legend} aria-hidden>
          Less
          {LEVELS.map(l => (
            <span key={l} className={styles.legendCell} style={{ background: `var(--activity-${l})` }} />
          ))}
          More
        </span>
      </div>

      {/* Screen readers get the sentence; the cells themselves are decoration
          with tooltips for anyone who hovers. The grid is aria-hidden so the
          same information is not announced twice, once per cell. */}
      <p className={styles.summary}>{summary}</p>

      <div
        className={styles.grid}
        aria-hidden
        style={{ gridTemplateColumns: `repeat(${grid.weeks.length}, var(--ra-cell))` }}
      >
        {grid.weeks.flatMap((week, wi) => week.map((cell, ci) => (
          <span
            key={`${wi}-${ci}`}
            className={styles.cell}
            style={{ background: `var(--activity-${cell.level})` }}
            title={cell.date ? `${cell.count} read${cell.count === 1 ? '' : 's'} · ${cell.date}` : undefined}
          />
        )))}
      </div>
    </section>
  );
}