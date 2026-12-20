import { useEffect, useMemo, useState } from 'react';
import { apiGet } from '../services/api';
import { isTypingTarget } from '../utils/isTypingTarget';
import {
  buildContribGrid, monthRange, activitySummaryText,
  MONTHS_SHORT, type ActivityDay, type ContribGrid,
} from '../utils/readingActivity';
import styles from './ReadingActivity.module.css';

/*
 * ── Reading activity: half a year on the card, a year in the modal ──
 *
 * The board's goal drawing is GitHub's, so that is what this is: week columns
 * running left to right, the weekday of each row fixed, a short month above
 * the column where a month begins, cells scaled to the reader's own busiest
 * day. The card carries about six months - enough to see the shape of a habit
 * without needing a modal for it - and clicking the grid opens a year, with
 * arrows to walk years backwards and forwards. "Scroll through larger
 * periods" is what the arrows are for.
 *
 * One fetch per range per session, cached at module level: the card and the
 * modal ask for different ranges, and walking years re-asks - the cache is
 * what keeps that from being a request per arrow. A failed range is not
 * cached, so walking back to it retries. Real data only: the endpoint sits
 * behind requireAuth and counts the reader's own opened articles.
 */

const cache = new Map<string, ActivityDay[]>();
const inflight = new Map<string, Promise<ActivityDay[]>>();

const pad = (n: number) => String(n).padStart(2, '0');
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayKey = () => keyOf(new Date());

function fetchRange(from: string, to: string): Promise<ActivityDay[]> {
  const key = `${from}..${to}`;
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  const pending = inflight.get(key);
  if (pending) return pending;
  const tzOff = new Date().getTimezoneOffset();
  const p = apiGet<{ days: ActivityDay[] }>(
    `/api/v1/account/reading-activity?tzOff=${tzOff}&from=${from}&to=${to}`,
  ).then(d => {
    const days = Array.isArray(d.days) ? d.days : [];
    cache.set(key, days);
    inflight.delete(key);
    return days;
  }).catch(() => {
    // Not cached: a failed range stays retryable when it is asked for again.
    inflight.delete(key);
    throw new Error('range load failed');
  });
  inflight.set(key, p);
  return p;
}

/** One range of days, fetched and laid out, or null while it is in flight. */
function useRange(from: string, to: string) {
  const [data, setData] = useState<ActivityDay[] | null>(cache.get(`${from}..${to}`) ?? null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const hit = cache.get(`${from}..${to}`);
    if (hit) { setData(hit); setFailed(false); return; }
    setData(null);
    setFailed(false);
    fetchRange(from, to)
      .then(d => { if (live) setData(d); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [from, to]);
  const grid = useMemo(
    () => (data ? buildContribGrid(data, from, to, todayKey()) : null),
    [data, from, to],
  );
  return { grid, failed };
}

const LEVELS = [0, 1, 2, 3, 4] as const;

function Legend() {
  return (
    <span className={styles.legend} aria-hidden>
      Less
      {LEVELS.map(l => (
        <span key={l} className={styles.legendCell} style={{ background: `var(--activity-${l})` }} />
      ))}
      More
    </span>
  );
}

/** The week-column grid itself - month labels above, cells below, row-major. */
function ContribCells({ grid, className }: { grid: ContribGrid; className?: string }) {
  const cols = grid.columns.length;
  const style = { gridTemplateColumns: `repeat(${cols}, var(--ra-cell))` };
  return (
    <>
      <div className={`${styles.monthRow} ${className ?? ''}`} style={style} aria-hidden>
        {grid.columns.map((c, i) => (
          <span key={i} className={styles.monthLabel}>{c.monthLabel ?? ''}</span>
        ))}
      </div>
      <div className={`${styles.rows} ${className ?? ''}`} style={style}>
        {Array.from({ length: 7 }, (_, row) =>
          grid.columns.map((c, col) => {
            const cell = c.cells[row];
            return (
              <span
                key={`${col}-${row}`}
                className={`${styles.cell} ${cell.outside ? styles.cellOutside : ''}`}
                style={cell.outside ? undefined : { background: `var(--activity-${cell.level})` }}
                title={cell.date ? `${cell.count} read${cell.count === 1 ? '' : 's'} · ${cell.date}` : undefined}
              />
            );
          }),
        )}
      </div>
    </>
  );
}

/**
 * The year view: one year of week columns at a size worth reading, arrows to
 * the years either side, and the honest total under it. Forwards stops at the
 * present - there is no data past it to show.
 */
function YearModal({ startYear, onClose }: { startYear: number; onClose: () => void }) {
  const nowYear = new Date().getFullYear();
  const [year, setYear] = useState(startYear);
  const { grid, failed } = useRange(`${year}-01-01`, `${year}-12-31`);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') setYear(y => y - 1);
      else if (e.key === 'ArrowRight') setYear(y => (y < nowYear ? y + 1 : y));
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, nowYear]);

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Reading activity, ${year}`}
        className={styles.modal}
        onClick={e => e.stopPropagation()}
      >
        <div className={styles.modalHead}>
          <div>
            <h3 className={styles.modalTitle}>Reading activity</h3>
            <div className={styles.modalYear}>{year}</div>
          </div>
          <div className={styles.modalNav}>
            <button type="button" className={styles.navBtn} aria-label="Previous year" onClick={() => setYear(y => y - 1)}>‹</button>
            <button
              type="button"
              className={styles.navBtn}
              disabled={year >= nowYear}
              aria-label="Next year"
              onClick={() => setYear(y => y + 1)}
            >›</button>
            <button type="button" className={styles.navClose} aria-label="Close" onClick={onClose}>✕</button>
          </div>
        </div>

        {failed && <div className={styles.modalError}>That year couldn't be loaded — try again.</div>}
        {!failed && !grid && <div className={styles.modalLoading}>Loading…</div>}
        {grid && (
          <>
            <div className={styles.modalGrid}>
              <ContribCells grid={grid} />
            </div>
            <p className={styles.modalTotal}>
              {activitySummaryText(grid, String(year))}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

export default function ReadingActivity({ compact }: { compact?: boolean }) {
  const [now] = useState(() => new Date());
  // Three months back, including the present one. The card is a glance, not
  // a study: a quarter of week columns reads as shape at rail size, where half
  // a year shrank the cells past the point of telling one day from another.
  const from = useMemo(() => {
    const d = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    return keyOf(d);
  }, [now]);
  const to = useMemo(() => keyOf(now), [now]);
  const { grid, failed } = useRange(from, to);
  const [modal, setModal] = useState(false);

  const rangeLabel = useMemo(() => {
    const a = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    const sameYear = a.getFullYear() === now.getFullYear();
    return `${MONTHS_SHORT[a.getMonth()]}${sameYear ? '' : ` ${a.getFullYear()}`} – ${MONTHS_SHORT[now.getMonth()]} ${now.getFullYear()}`;
  }, [now]);

  return (
    <>
      <section
        className={`${styles.root} ${compact ? styles.compact : ''}`}
        aria-label="Reading activity"
      >
        <div className={styles.head}>
          <h3 className={styles.title}>Reading activity</h3>
          <span className={styles.rangeLabel}>{rangeLabel}</span>
        </div>

        {failed && <div className={styles.failed}>Couldn't load this range.</div>}
        {!failed && grid && (
          <>
            {/* The whole grid is the door: clicking it opens the year view.
                A button rather than a click handler on a div, because the
                grid is inside a card that is itself a thing people press. */}
            <button
              type="button"
              className={styles.gridButton}
              onClick={() => setModal(true)}
              title="View by year"
            >
              <span className={styles.gridScroll}>
                <ContribCells grid={grid} />
              </span>
              <span className={styles.legendRow}>
                <Legend />
              </span>
            </button>
            <p className={styles.summary}>
              {activitySummaryText(grid, rangeLabel)}
            </p>
          </>
        )}
      </section>

      {modal && <YearModal startYear={now.getFullYear()} onClose={() => setModal(false)} />}
    </>
  );
}