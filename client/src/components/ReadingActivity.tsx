import { useEffect, useMemo, useState } from 'react';
import { apiGet } from '../services/api';
import {
  buildMonthGrid, monthKeyOf, monthLabel, monthRange, shiftMonth,
  activitySummaryText, type ActivityDay,
} from '../utils/readingActivity';
import styles from './ReadingActivity.module.css';

/*
 * ── Reading activity: this month, and the months behind it ──
 *
 * The board shipped a 22-week grid; the reader's ask replaced it with
 * something more legible - the current month alone, cells big enough to carry
 * their day number, and a click that opens a modal walking back through
 * previous months. The ramp stays the sheet's five steps (tokens paint them);
 * what changed is the shape of the question: not "how have I read for half a
 * year" but "what did December do", with the history one press away.
 *
 * One fetch per month per session, cached at module level: the header slot and
 * the rail card can both be mounted, and the modal re-asks for months as the
 * reader walks them - the cache is what keeps that from being a request per
 * click. A failed month is not cached, so walking back to it retries.
 *
 * Self-only by construction: the endpoint sits behind requireAuth, and this
 * component is only rendered on the reader's own profile.
 */

const cache = new Map<string, ActivityDay[]>();
const inflight = new Map<string, Promise<ActivityDay[]>>();

function fetchMonth(key: string, tzOff: number): Promise<ActivityDay[]> {
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  const pending = inflight.get(key);
  if (pending) return pending;
  const [y, m] = key.split('-').map(Number);
  const { from, to } = monthRange(y, m - 1);
  const p = apiGet<{ days: ActivityDay[] }>(
    `/api/v1/account/reading-activity?tzOff=${tzOff}&from=${from}&to=${to}`,
  ).then(d => {
    const days = Array.isArray(d.days) ? d.days : [];
    cache.set(key, days);
    inflight.delete(key);
    return days;
  }).catch(() => {
    // Not cached: a failed month stays retryable when the reader walks back.
    inflight.delete(key);
    throw new Error('month load failed');
  });
  inflight.set(key, p);
  return p;
}

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const WEEKDAY_HEADS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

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

/** The month's cells as a grid, sized by the --ra-cell variable the caller sets. */
function MonthCells({ grid, onDay, modal }: {
  grid: ReturnType<typeof buildMonthGrid>;
  onDay?: (date: string) => void;
  modal?: boolean;
}) {
  return (
    <>
      <div className={styles.weekHeads} aria-hidden>
        {WEEKDAY_HEADS.map((w, i) => <span key={i}>{w}</span>)}
      </div>
      <div
        className={`${styles.grid} ${modal ? styles.gridModal : ''}`}
        style={{ gridTemplateColumns: 'repeat(7, var(--ra-cell))' }}
      >
        {grid.cells.map((cell, i) => {
          const label = cell.date
            ? `${cell.count} read${cell.count === 1 ? '' : 's'} · ${cell.date}`
            : cell.future ? 'Not yet' : undefined;
          const inner = (
            <>
              {cell.day != null && <span className={styles.dayNum}>{cell.day}</span>}
            </>
          );
          if (!cell.date) {
            return (
              <span
                key={i}
                className={`${styles.cell} ${cell.future ? styles.cellFuture : styles.cellBlank}`}
                title={label}
              >
                {inner}
              </span>
            );
          }
          return (
            <button
              key={i}
              type="button"
              className={styles.cell}
              style={{ background: `var(--activity-${cell.level})` }}
              title={label}
              onClick={() => onDay?.(cell.date as string)}
            >
              {inner}
            </button>
          );
        })}
      </div>
    </>
  );
}

/** The walk-back modal: one month at a time, bigger cells, no end behind. */
function MonthModal({ startKey, currentKey, onClose }: {
  startKey: string;
  currentKey: string;
  onClose: () => void;
}) {
  const today = useMemo(todayKey, []);
  const [key, setKey] = useState(startKey);
  const [data, setData] = useState<ActivityDay[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setData(null);
    setFailed(false);
    fetchMonth(key, new Date().getTimezoneOffset())
      .then(d => { if (live) setData(d); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [key]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const grid = useMemo(() => (data ? buildMonthGrid(data, key, today) : null), [data, key, today]);
  const [y, m] = key.split('-').map(Number);
  const atCurrent = key >= currentKey;

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Reading activity, ${monthLabel(y, m - 1)}`}
        className={styles.modal}
        onClick={e => e.stopPropagation()}
      >
        <div className={styles.modalHead}>
          <div>
            <h3 className={styles.modalTitle}>Reading activity</h3>
            <div className={styles.modalMonth}>{monthLabel(y, m - 1)}</div>
          </div>
          <div className={styles.modalNav}>
            <button type="button" className={styles.navBtn} aria-label="Previous month" onClick={() => setKey(shiftMonth(key, -1))}>‹</button>
            <button type="button" className={styles.navBtn} disabled={atCurrent} aria-label="Next month" onClick={() => setKey(shiftMonth(key, 1))}>›</button>
            <button type="button" className={styles.navClose} aria-label="Close" onClick={onClose}>✕</button>
          </div>
        </div>

        {failed && <div className={styles.modalError}>That month couldn't be loaded — try again.</div>}
        {!failed && !grid && <div className={styles.modalLoading}>Loading…</div>}
        {grid && (
          <>
            <MonthCells grid={grid} modal />
            <p className={styles.modalTotal}>
              {activitySummaryText(grid, monthLabel(y, m - 1))}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

export default function ReadingActivity({ compact }: { compact?: boolean }) {
  const today = useMemo(todayKey, []);
  const currentKey = useMemo(() => monthKeyOf(new Date().getFullYear(), new Date().getMonth()), []);
  const [viewKey, setViewKey] = useState(currentKey);
  const [data, setData] = useState<ActivityDay[] | null>(cache.get(currentKey) ?? null);
  const [failed, setFailed] = useState(false);
  const [modal, setModal] = useState(false);

  useEffect(() => {
    let live = true;
    const hit = cache.get(viewKey);
    if (hit) { setData(hit); setFailed(false); return; }
    setData(null);
    setFailed(false);
    fetchMonth(viewKey, new Date().getTimezoneOffset())
      .then(d => { if (live) setData(d); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [viewKey]);

  const grid = useMemo(() => (data ? buildMonthGrid(data, viewKey, today) : null), [data, viewKey, today]);
  const [y, m] = viewKey.split('-').map(Number);

  return (
    <>
      <section
        className={`${styles.root} ${compact ? styles.compact : ''}`}
        aria-label="Reading activity"
      >
        <div className={styles.head}>
          <h3 className={styles.title}>Reading activity</h3>
          <Legend />
        </div>

        <button
          type="button"
          className={styles.monthButton}
          onClick={() => setModal(true)}
          title="View previous months"
        >
          {monthLabel(y, m - 1)}
          <span aria-hidden> ›</span>
        </button>

        {failed && <div className={styles.failed}>Couldn't load this month.</div>}
        {!failed && grid && (
          <>
            <MonthCells grid={grid} onDay={() => setModal(true)} />
            <p className={styles.summary}>{activitySummaryText(grid, monthLabel(y, m - 1))}</p>
          </>
        )}
      </section>

      {modal && <MonthModal startKey={viewKey} currentKey={currentKey} onClose={() => setModal(false)} />}
    </>
  );
}