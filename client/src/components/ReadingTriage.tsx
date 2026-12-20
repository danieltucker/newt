import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from 'react';
import type { ReadingListItem } from '../types';
import { QUEUE_CAPACITIES, parseMinutes } from '../utils/readingQueue';
import CloseButton from './CloseButton';
import styles from './ReadingTriage.module.css';

/*
 * ── The pile, asked how long you have ──
 *
 * Three pieces of the triage board, kept apart from the room they live in:
 * the capacity chips (which window the list below is packing itself to), the
 * UP NEXT card (the head of that window, with the board's two gestures - the
 * buttons, and the flick: left archives, right keeps), and the Pond cleanup
 * card at the foot (the month-old, never-opened pile, archived only when the
 * reader confirms, twice if need be).
 *
 * All three are chrome around lists the ReadingList room already owns: they
 * render nothing of the cards themselves, which keep every control they had.
 * The arithmetic behind the chips and the cleanup rule lives in
 * utils/readingQueue, tested; what stands here is glass and press.
 */

// How far a flick must travel to mean it, and how far it travels at most.
const FLICK_COMMIT = 72;
const FLICK_MAX = 96;

/** "saved 3 days ago", in the board's plain voice. */
function savedAgo(savedAt: string): string {
  const ms = Date.now() - Date.parse(savedAt);
  if (isNaN(ms)) return '';
  const days = Math.floor(ms / (24 * 60 * 60 * 1000));
  if (days <= 0) return 'saved today';
  if (days === 1) return 'saved yesterday';
  if (days < 14) return `saved ${days} days ago`;
  return `saved ${Math.round(days / 7)} weeks ago`;
}

export function TriageChips({ value, onChange }: {
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <div className={styles.chips} role="group" aria-label="How much time do you have?">
      {QUEUE_CAPACITIES.map(c => (
        <button
          key={c.key}
          type="button"
          aria-pressed={value === c.key}
          className={`${styles.chip} ${value === c.key ? styles.chipOn : ''}`}
          onClick={() => onChange(c.key)}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}

export function QueueLine({ capacityLabel, count, minutes }: {
  capacityLabel: string;
  count: number;
  minutes: number;
}) {
  return (
    <div className={styles.queueLine}>
      <span>Your {capacityLabel.toLowerCase()} queue</span>
      <span>{count} article{count === 1 ? '' : 's'} · {minutes} min</span>
    </div>
  );
}

/**
 * The head of the window. One story, its length and age, the lead out, and
 * the board's swipe: flick left and it archives, flick right and it stays -
 * which, since staying is what doing nothing means, answers the gesture with
 * a spring-back rather than an action. The buttons underneath are the same
 * two decisions for anyone who would rather press than flick.
 */
export function UpNextCard({ item, onArchive, onOpen, onDone }: {
  item: ReadingListItem;
  onArchive: () => void;
  onOpen: () => void;
  /** Marking it read without opening it: the board's Done press. */
  onDone: () => void;
}) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; axis: 'none' | 'x' | 'y' } | null>(null);
  const moved = useRef(false);

  const mins = parseMinutes(item.readTime);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: 'none' };
    moved.current = false;
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const mx = e.clientX - d.x;
    const my = e.clientY - d.y;
    if (d.axis === 'none') {
      if (Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my)) {
        d.axis = 'x';
        setDragging(true);
        // Capture only once the gesture has committed sideways. Capturing on
        // pointerdown instead retargets every later event - up and the click it
        // implies - to this container, which silently swallows presses meant
        // for the buttons underneath: Done and Remove stopped firing outright.
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* older engines */ }
      }
      else if (Math.abs(my) > 10) { drag.current = null; return; }
    }
    if (d.axis === 'x') {
      moved.current = true;
      setDx(Math.min(FLICK_MAX, Math.max(-FLICK_MAX, mx)));
    }
  };
  const finish = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (!d || d.id !== e.pointerId || d.axis !== 'x') { setDx(0); return; }
    // The board's two flicks: right marks it done, left removes it without
    // reading. Both commit; neither springs back into a decision you have to
    // make again.
    if (dx <= -FLICK_COMMIT) onArchive();
    else if (dx >= FLICK_COMMIT) onDone();
    setDx(0);
  };
  const onClickCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (moved.current) {
      e.preventDefault();
      e.stopPropagation();
      moved.current = false;
    }
  };

  return (
    <div className={styles.upStack}>
      {/* The stack beneath: decoration the board draws - a pile you can see
          through. Two hairlines of surface, purely paint. */}
      <div className={styles.upUnder2} aria-hidden />
      <div className={styles.upUnder} aria-hidden />

      <div
        className={styles.upCard}
        style={{ touchAction: 'pan-y' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        onClickCapture={onClickCapture}
      >
        {/* What the flick uncovers, both ends. Decorative - the presses that
            matter are the buttons under the card. */}
        <div className={`${styles.upBeneath} ${styles.upBeneathL}`} aria-hidden style={{ opacity: dx ? 1 : 0 }}>Done</div>
        <div className={`${styles.upBeneath} ${styles.upBeneathR}`} aria-hidden style={{ opacity: dx ? 1 : 0 }}>Remove</div>

        <div
          className={styles.upBody}
          style={{
            transform: dx ? `translateX(${dx}px)` : undefined,
            transition: dragging ? 'none' : undefined,
          }}
        >
          <div className={styles.upMetaLine}>
            <span className={styles.upLabel}>Up next</span>
            <span>
              {mins != null ? `${mins} min · ` : ''}
              {savedAgo(item.savedAt)}
            </span>
          </div>
          <a
            className={styles.upTitle}
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onOpen()}
          >
            {item.title}
          </a>
          {item.snippet && <p className={styles.upSnippet}>{item.snippet}</p>}
          <div className={styles.upActions}>
            <a
              className={styles.upPrimary}
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onOpen()}
            >
              Read now
            </a>
            <button type="button" className={styles.upGhost} onClick={onDone}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M20 6L9 17l-5-5" />
              </svg>
              Done
            </button>
            <button type="button" className={styles.upGhost} onClick={onArchive}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2.4" strokeLinecap="round" aria-hidden>
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
              Remove
            </button>
          </div>
          <div className={styles.upHint}>or swipe: right marks done, left removes</div>
        </div>
      </div>
    </div>
  );
}

export interface CleanupRunResult {
  archived: number;
  failed: number;
}

// How many named articles the sheet shows before it folds behind "See all".
const SHEET_PREVIEW = 8;

/**
 * Pond cleanup. The card at rest is an invitation; the press opens the board's
 * review sheet - every old article by name, each with a Keep beside it, so the
 * sweep answers "which of these can go?" rather than "all of them?". Nothing is
 * archived until the second press, and only the ones still un-kept move; each
 * one lands on the Library's Archived shelf, recoverable one at a time. Escape
 * or the backdrop closes the sheet; nothing presses mid-run.
 */
export function CleanupCard({ items, run }: {
  /** The old candidates, oldest first - what the page computed over the pile. */
  items: readonly ReadingListItem[];
  /** Archives exactly the given ids, reporting progress as it goes. */
  run: (ids: readonly string[], onProgress: (done: number, total: number) => void) => Promise<CleanupRunResult>;
}) {
  const [phase, setPhase] = useState<'idle' | 'reviewing' | 'running' | 'done'>('idle');
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set());
  const [expanded, setExpanded] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState<CleanupRunResult | null>(null);

  const count = items.length;

  // Escape closes the sheet while it is being read; once a run is underway the
  // sheet stays until it finishes. The page behind holds still too, the same as
  // under the article reader - a scrolled-under list makes the Keeps hard to aim.
  useEffect(() => {
    if (phase !== 'reviewing') return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { e.stopPropagation(); setPhase('idle'); setKept(new Set()); setExpanded(false); }
    }
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [phase]);

  if (count <= 0) return null;

  const closeReview = () => { setPhase('idle'); setKept(new Set()); setExpanded(false); };

  const toggleKeep = (id: string) => setKept(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const remaining = count - kept.size;

  const go = async () => {
    const ids = items.filter(i => !kept.has(i.id)).map(i => i.id);
    setPhase('running');
    setProgress({ done: 0, total: ids.length });
    const res = await run(ids, (done, total) => setProgress({ done, total }));
    setResult(res);
    setPhase('done');
  };

  // The card at rest: how many, plainly, and the press that opens the review.
  if (phase === 'idle') {
    return (
      <div className={styles.cleanup}>
        <div className={styles.cleanupText}>
          <div className={styles.cleanupTitle}>Pond cleanup</div>
          <div className={styles.cleanupSub}>
            {count} item{count === 1 ? '' : 's'} are over a month old and never opened.
          </div>
        </div>
        <button type="button" className={styles.cleanupBtn} onClick={() => setPhase('reviewing')}>
          Look over them
        </button>
      </div>
    );
  }

  const shown = expanded ? items : items.slice(0, SHEET_PREVIEW);

  return (
    <div
      className={styles.sheetBackdrop}
      onClick={e => { if (e.target === e.currentTarget && phase === 'reviewing') closeReview(); }}
    >
      <div className={styles.sheet} role="dialog" aria-modal="true"
        aria-label={phase === 'done' ? 'Pond cleanup results' : `Remove ${remaining} old items?`}>
        <div className={styles.sheetHead}>
          <span className={styles.sheetTitle}>
            {phase === 'done' ? 'Pond cleanup' : `Remove ${remaining} old item${remaining === 1 ? '' : 's'}?`}
          </span>
          {phase !== 'running' && <CloseButton onClick={closeReview} />}
        </div>

        {phase === 'reviewing' && (
          <>
            <p className={styles.sheetSub}>
              Over a month old and never opened. Keep anything you want; the rest
              move to your Library&rsquo;s Archived shelf, where each comes back on a tap.
            </p>
            <ul className={styles.sheetList}>
              {shown.map(item => {
                const isKept = kept.has(item.id);
                return (
                  <li key={item.id} className={`${styles.sheetRow} ${isKept ? styles.keptRow : ''}`}>
                    <span className={styles.rowMain}>
                      <span className={styles.rowTitle}>{item.title}</span>
                      <span className={styles.rowMeta}>
                        {[item.source || 'Saved article', savedAgo(item.savedAt)].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <button
                      type="button"
                      className={`${styles.keepChip} ${isKept ? styles.keepOn : ''}`}
                      onClick={() => toggleKeep(item.id)}
                      aria-pressed={isKept}
                    >
                      {isKept ? 'Keeping' : 'Keep'}
                    </button>
                  </li>
                );
              })}
            </ul>
            {!expanded && count > SHEET_PREVIEW && (
              <button type="button" className={styles.seeAll} onClick={() => setExpanded(true)}>
                See all {count}
              </button>
            )}
            <div className={styles.sheetFoot}>
              <button type="button" className={styles.confirmCancel} onClick={closeReview}>
                Not now
              </button>
              <button type="button" className={styles.cleanupBtn} disabled={remaining === 0} onClick={go}>
                Remove {remaining}
              </button>
            </div>
          </>
        )}

        {phase === 'running' && (
          <div className={styles.progressWrap} role="status">
            <div className={styles.progressTrack}>
              <div
                className={styles.progressFill}
                style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }}
              />
            </div>
            <span className={styles.progressText}>Archiving… {progress.done}/{progress.total}</span>
          </div>
        )}

        {phase === 'done' && result && (
          <>
            <p className={styles.sheetSub}>
              Moved {result.archived} stor{result.archived === 1 ? 'y' : 'ies'} to the Library.
              {result.failed > 0 && ` ${result.failed} could not be moved just now.`}
              {kept.size > 0 && ` Kept ${kept.size} that you asked for.`}
            </p>
            <div className={styles.sheetFoot}>
              <button type="button" className={styles.cleanupBtn} onClick={closeReview}>
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
