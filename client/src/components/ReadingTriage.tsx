import { useRef, useState, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from 'react';
import type { ReadingListItem } from '../types';
import { QUEUE_CAPACITIES, parseMinutes } from '../utils/readingQueue';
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
    try { (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId); } catch { /* older engines */ }
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: 'none' };
    moved.current = false;
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const mx = e.clientX - d.x;
    const my = e.clientY - d.y;
    if (d.axis === 'none') {
      if (Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my)) { d.axis = 'x'; setDragging(true); }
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

/**
 * Pond cleanup. States, in order and nowhere else: idle (what the board says -
 * how many, and the one outlined ember press), confirming (the same press,
 * asked twice, because the handoff's rule is confirmable-never-automatic),
 * running (progress, counted), done (what happened, and whether anything
 * refused). Nothing archives until the second press, and every article it
 * moves lands on the Library's Archived shelf - recoverable, one at a time,
 * which is why the card can say so plainly.
 */
export function CleanupCard({ count, run }: {
  count: number;
  /** Archives everything named, reporting progress as it goes. */
  run: (onProgress: (done: number, total: number) => void) => Promise<CleanupRunResult>;
}) {
  const [phase, setPhase] = useState<'idle' | 'confirming' | 'running' | 'done'>('idle');
  const [progress, setProgress] = useState({ done: 0, total: count });
  const [result, setResult] = useState<CleanupRunResult | null>(null);

  if (count <= 0) return null;

  const go = async () => {
    setPhase('running');
    setProgress({ done: 0, total: count });
    const res = await run((done, total) => setProgress({ done, total }));
    setResult(res);
    setPhase('done');
  };

  return (
    <div className={styles.cleanup}>
      <div className={styles.cleanupText}>
        <div className={styles.cleanupTitle}>Pond cleanup</div>
        {phase !== 'done' && (
          <div className={styles.cleanupSub}>
            {count} item{count === 1 ? '' : 's'} are over a month old{phase === 'confirming' ? ' and never opened.' : '.'}
            {phase === 'confirming' && ' They stay in your Library — one tap brings any back.'}
          </div>
        )}
        {phase === 'done' && result && (
          <div className={styles.cleanupSub}>
            Moved {result.archived} stor{result.archived === 1 ? 'y' : 'ies'} to the Library.
            {result.failed > 0 && ` ${result.failed} could not be moved just now.`}
          </div>
        )}
      </div>

      {phase === 'idle' && (
        <button type="button" className={styles.cleanupBtn} onClick={() => setPhase('confirming')}>
          Archive {count}
        </button>
      )}
      {phase === 'confirming' && (
        <div className={styles.confirmRow}>
          <button type="button" className={styles.confirmCancel} onClick={() => setPhase('idle')}>
            Not now
          </button>
          <button type="button" className={styles.cleanupBtn} onClick={go}>
            Archive all {count}
          </button>
        </div>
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
      {phase === 'done' && (
        <button
          type="button"
          className={styles.dismiss}
          onClick={() => setPhase('idle')}
          aria-label="Dismiss the cleanup summary"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      )}
    </div>
  );
}