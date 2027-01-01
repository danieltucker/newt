import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiGet } from '../services/api';
import { opensVersion } from '../services/articleOpens';
import {
  buildContribGrid, dayLabel, activitySummaryText,
  MONTHS_SHORT, type ActivityDay, type ContribGrid,
} from '../utils/readingActivity';
import styles from './ReadingActivity.module.css';

/*
 * ── Reading activity: three months on the card, a year in the modal ──
 *
 * The board's goal drawing is GitHub's, so that is what this is: week columns
 * running left to right, the weekday of each row fixed, a short month above
 * the column where a month begins, cells scaled to the reader's own busiest
 * day. The card carries three months - enough to see the shape of a habit
 * without needing a modal for it - and "See the year" opens a year, with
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

/** Versioned, so opening an article and coming back here asks again. */
const cacheKey = (from: string, to: string) => `${from}..${to}#${opensVersion()}`;

function fetchRange(from: string, to: string): Promise<ActivityDay[]> {
  const key = cacheKey(from, to);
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
  const [data, setData] = useState<ActivityDay[] | null>(cache.get(cacheKey(from, to)) ?? null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const hit = cache.get(cacheKey(from, to));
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

interface PickedDay { col: number; row: number; x: number; y: number }

/**
 * The week-column grid itself - month labels above, cells below, row-major -
 * and what one day held, in a small card over it.
 *
 * A mouse gets the card by hovering, a thumb by tapping, a keyboard by focusing
 * the grid and walking it with the arrows: one tab stop for a year, not 365.
 * Which day is meant is worked out from where the pointer is rather than from
 * the cell under it, so the gaps between squares answer too - on a phone a
 * square is a third the size of the thumb aiming at it.
 */
function ContribCells({ grid }: { grid: ContribGrid }) {
  const cols = grid.columns.length;
  const style = { gridTemplateColumns: `repeat(${cols}, var(--ra-cell))` };
  const rowsRef = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<PickedDay | null>(null);

  const pick = useCallback((col: number, row: number) => {
    const el = rowsRef.current?.children[row * cols + col];
    if (!el || grid.columns[col]?.cells[row]?.outside !== false) { setPicked(null); return; }
    const r = el.getBoundingClientRect();
    setPicked({ col, row, x: r.left + r.width / 2, y: r.top });
  }, [cols, grid]);

  function pickAt(e: React.PointerEvent) {
    const box = rowsRef.current?.getBoundingClientRect();
    if (!box) return;
    const at = (v: number, size: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor((v / size) * n)));
    pick(at(e.clientX - box.left, box.width, cols), at(e.clientY - box.top, box.height, 7));
  }

  // Pinned to the window, so anything that moves the grid under it puts it away.
  useEffect(() => {
    if (!picked) return;
    const close = () => setPicked(null);
    const onDown = (e: PointerEvent) => { if (!rowsRef.current?.contains(e.target as Node)) close(); };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    document.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [picked]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape' && picked) { e.stopPropagation(); setPicked(null); return; }
    const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    // The year dialog walks years on the same keys; while a day is being
    // walked, they are the grid's.
    e.stopPropagation();
    let at = picked ? picked.col * 7 + picked.row + step : lastDay();
    const cell = grid.columns[Math.floor(at / 7)]?.cells[at % 7];
    if (at < 0 || !cell || cell.outside) at = picked ? picked.col * 7 + picked.row : lastDay();
    pick(Math.floor(at / 7), at % 7);
  }

  /** The most recent day in range: where walking the grid starts. */
  function lastDay(): number {
    for (let at = cols * 7 - 1; at >= 0; at--) if (!grid.columns[Math.floor(at / 7)].cells[at % 7].outside) return at;
    return 0;
  }

  const cell = picked ? grid.columns[picked.col]?.cells[picked.row] : null;
  const label = cell?.date ? dayLabel(cell) : null;

  return (
    <>
      <div className={styles.monthRow} style={style} aria-hidden>
        {grid.columns.map((c, i) => (
          <span key={i} className={styles.monthLabel}>{c.monthLabel ?? ''}</span>
        ))}
      </div>
      <div
        ref={rowsRef}
        className={styles.rows}
        style={style}
        role="group"
        tabIndex={0}
        aria-label="Days. Use the arrow keys to read each one."
        onKeyDown={onKeyDown}
        onBlur={() => setPicked(null)}
        onPointerMove={e => { if (e.pointerType === 'mouse') pickAt(e); }}
        onPointerLeave={e => { if (e.pointerType === 'mouse') setPicked(null); }}
        onClick={e => pickAt(e as unknown as React.PointerEvent)}
      >
        {Array.from({ length: 7 }, (_, row) =>
          grid.columns.map((c, col) => {
            const day = c.cells[row];
            const on = picked?.col === col && picked.row === row;
            return (
              <span
                key={`${col}-${row}`}
                className={`${styles.cell} ${day.outside ? styles.cellOutside : ''} ${on ? styles.cellOn : ''}`}
                style={day.outside ? undefined : { background: `var(--activity-${day.level})` }}
              />
            );
          }),
        )}
      </div>
      <span className={styles.summary} role="status">{label ? `${label.day}: ${label.read}` : ''}</span>
      {picked && label && createPortal(
        <div className={styles.tip} style={{ left: clampTip(picked.x), top: picked.y }} aria-hidden>
          <strong>{label.read}</strong>
          <span>{label.day}</span>
        </div>,
        document.body,
      )}
    </>
  );
}

/** Keeps the card's middle far enough from the window's edges to show all of it. */
function clampTip(x: number): number {
  const half = 110;
  return Math.max(half, Math.min(window.innerWidth - half, x));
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
            <div className={styles.gridScroll}>
              <ContribCells grid={grid} />
            </div>
            <div className={styles.legendRow}>
              <button type="button" className={styles.yearBtn} onClick={() => setModal(true)}>
                See the year
              </button>
              <Legend />
            </div>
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