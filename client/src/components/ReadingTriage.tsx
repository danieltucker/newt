import {
  useEffect, useRef, useState,
  type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import type { ReadingListItem } from '../types';
import { QUEUE_CAPACITIES, parseMinutes } from '../utils/readingQueue';
import { READING_ORDERS, type ReadingOrderKey } from '../utils/readingOrder';
import { capacityPhrase } from '../utils/readingSession';
import { savedAgo } from '../utils/savedAgo';
import { shareOrCopy } from '../utils/share';
import { COPIED_FAIL, COPIED_OK, shareLinkFor } from '../utils/shareLink';
import CloseButton from './CloseButton';
import styles from './ReadingTriage.module.css';

/*
 * ── The pile, asked how long you have ──
 *
 * The pieces of the triage board, kept apart from the page that lays them out:
 * the capacity chips (which window the sitting is packed to), the queue line
 * (with its progress once something has landed), the UP NEXT card (the head of
 * the sitting, with the board's gestures - Done and Comment as presses, the
 * card itself as the way in, and the flick: right marks done, left puts it off
 * to the next batch), the toasts that answer both, the finish when the sitting is over, the week
 * grid, and the Pond cleanup card with its review sheet.
 *
 * None of them own a list. The arithmetic behind the chips, the sitting and
 * the cleanup rule lives in utils/readingQueue and utils/readingSession,
 * tested; what stands here is glass and press.
 */

// How far a flick must travel to mean it, how far it travels at most, and how
// far the card leans while it does - the board draws the card tipping as it
// slides, which is what says "this is going somewhere" before it goes.
const FLICK_COMMIT = 72;
const FLICK_MAX = 110;
const FLICK_TILT_DEG = 4;

const CheckGlyph = ({ size = 12 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M20 6L9 17l-5-5" />
  </svg>
);

const ShareGlyph = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M12 15V3M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
  </svg>
);

const ClockGlyph = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
  </svg>
);

const CommentGlyph = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M21 12a8 8 0 0 1-8 8H8l-5 3 1.2-4.2A8 8 0 1 1 21 12z" />
  </svg>
);

const PenGlyph = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M4 20l4-1 11-11-3-3L5 16z" />
  </svg>
);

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

/**
 * Which end of the pile the sitting starts from. Quieter than the windows above
 * it: how long you have is asked every time, this is set once. Random answers
 * every press, lit or not, with another shuffle.
 */
export function OrderSwitch({ value, onChange }: {
  value: ReadingOrderKey;
  onChange: (key: ReadingOrderKey) => void;
}) {
  return (
    <div className={styles.order} role="group" aria-label="Which articles come first?">
      <span className={styles.orderLabel} aria-hidden>Start with</span>
      {READING_ORDERS.map(o => (
        <button
          key={o.key}
          type="button"
          aria-pressed={value === o.key}
          className={`${styles.orderBtn} ${value === o.key ? styles.orderOn : ''}`}
          title={o.key === 'random' && value === 'random' ? 'Shuffle again' : undefined}
          onClick={() => { if (o.key === 'random' || o.key !== value) onChange(o.key); }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The line over the card: which window, how far through it, what is left.
 * Once one article has landed the line grows a progress bar and the right-hand
 * tally turns into what remains - the board's "1 of 4 done · 3 articles · 8 min".
 */
export function QueueLine({ capacity, done, total, remaining, remainingMinutes }: {
  capacity: string;
  done: number;
  total: number;
  remaining: number;
  remainingMinutes: number;
}) {
  const phrase = capacityPhrase(capacity);
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <div className={styles.queueLineWrap}>
      <div className={styles.queueLine}>
        <span>
          {phrase ? `Your ${phrase} queue` : 'Your queue'}
          {done > 0 && <span className={styles.queueProgressText}> · {done} of {total} done</span>}
        </span>
        <span>{remaining} article{remaining === 1 ? '' : 's'} · {remainingMinutes} min</span>
      </div>
      {done > 0 && (
        <div className={styles.progressBar} role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}
          aria-label={`${done} of ${total} done`}>
          <span className={styles.progressFillBar} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

/**
 * The head of the sitting. One story, its length and age, the lead, and the
 * board's three ways in: the card itself opens the article at the publisher,
 * Done marks it read without opening, Comment goes to Newt's reader for the
 * conversation. And the flick: right marks done, left is read later - both
 * commit, neither springs back into a decision you have to make twice.
 *
 * Left used to remove. A flick is the quick answer to "not now", and the quick
 * answer should not be the one that takes the article off the list. The card
 * has no Remove at all now: X still does it from a keyboard, and cleanup
 * sweeps what was never opened. Read later is an icon as well as a flick, for
 * anyone who can't or doesn't swipe, with Share beside it.
 */
export function UpNextCard({ item, commentCount, onLater, onOpen, onDone, onComment }: {
  item: ReadingListItem;
  /** How much discussion there is to come back for; absent until counted. */
  commentCount?: number;
  /** Out of this batch and into the next one. */
  onLater: () => void;
  /** Opens the publisher's page in a new tab (and stamps the row opened). */
  onOpen: () => void;
  /** Marking it read without opening it: the board's Done press. */
  onDone: () => void;
  onComment: () => void;
}) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; axis: 'none' | 'x' | 'y' } | null>(null);
  const moved = useRef(false);

  const mins = parseMinutes(item.readTime);

  // The system's share sheet where there is one, the clipboard where there
  // isn't. The link is Newt's page for the article, as Share sends everywhere.
  const [shareMsg, setShareMsg] = useState('');
  const shareTimer = useRef<number | null>(null);
  useEffect(() => () => { if (shareTimer.current !== null) window.clearTimeout(shareTimer.current); }, []);
  const share = async () => {
    const sheet = typeof navigator.share === 'function';
    const outcome = await shareOrCopy(item.title, shareLinkFor(item.url));
    if (sheet) return;
    setShareMsg(outcome === 'copied' ? COPIED_OK : COPIED_FAIL);
    if (shareTimer.current !== null) window.clearTimeout(shareTimer.current);
    shareTimer.current = window.setTimeout(() => setShareMsg(''), 1600);
  };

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
        // for the buttons underneath: Done and Comment stopped firing outright.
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
    if (dx <= -FLICK_COMMIT) onLater();
    else if (dx >= FLICK_COMMIT) onDone();
    setDx(0);
  };
  // A press that travelled is a flick, not a tap: it must not also open the
  // article, which is what a click on the card body means.
  const onClickCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (moved.current) {
      e.preventDefault();
      e.stopPropagation();
      moved.current = false;
    }
  };
  // The card is the way in: a tap anywhere on it opens the publisher's page.
  // The title is the real control - a link, so the keyboard and a screen
  // reader have one thing to land on and cmd-click, long-press and "copy link"
  // all behave - and the body's handler is the convenience around it. The
  // title and the two presses answer for themselves and stop here.
  const onBodyClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, a')) return;
    onOpen();
  };
  // The link's own click goes through onOpen too, so the opened stamp lands;
  // the default is held back so the tab is not opened twice.
  const onTitleClick = (e: ReactMouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    onOpen();
  };

  const tilt = (dx / FLICK_MAX) * FLICK_TILT_DEG;
  const reach = Math.min(1, Math.abs(dx) / FLICK_COMMIT);

  return (
    <div className={styles.upStack}>
      {/* The stack beneath: decoration the board draws - a pile you can see
          through. Two hairlines of surface, purely paint. */}
      <div className={styles.upUnder2} aria-hidden />
      <div className={styles.upUnder} aria-hidden />

      <div
        className={`${styles.upCard} ${dragging ? styles.upCardDragging : ''}`}
        style={{ touchAction: 'pan-y' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        onClickCapture={onClickCapture}
      >
        {/* What the flick uncovers. A rightward slide bares the left edge, which
            is where Done lives; leftward bares the right, which is Read later. Each
            shows only for its own direction, and brightens as the flick nears
            the point where it will mean it. */}
        <div className={`${styles.upBeneath} ${styles.upBeneathDone}`} aria-hidden
          style={{ opacity: dx > 0 ? 0.55 + reach * 0.45 : 0 }}>
          <span className={styles.beneathMark}><CheckGlyph size={18} /><span>Done</span></span>
        </div>
        <div className={`${styles.upBeneath} ${styles.upBeneathLater}`} aria-hidden
          style={{ opacity: dx < 0 ? 0.55 + reach * 0.45 : 0 }}>
          <span className={styles.beneathMark}><ClockGlyph size={18} /><span>Read later</span></span>
        </div>

        <div
          className={styles.upBody}
          onClick={onBodyClick}
          style={{
            transform: dx ? `translateX(${dx}px) rotate(${tilt}deg)` : undefined,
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
          <h2 className={styles.upTitle}>
            <a className={styles.upTitleLink} href={item.url} target="_blank" rel="noopener noreferrer"
              onClick={onTitleClick}>{item.title}</a>
          </h2>
          {item.snippet && <p className={styles.upSnippet}>{item.snippet}</p>}
          <div className={styles.upActions}>
            <button type="button" className={styles.upDone} onClick={onDone}>
              <CheckGlyph />
              Done
            </button>
            <button type="button" className={styles.upComment} onClick={onComment}>
              <CommentGlyph />
              Comment
              {commentCount != null && commentCount > 0 && (
                <span className={styles.upCommentCount}>{commentCount}</span>
              )}
            </button>
            <span className={styles.upHint}>
              <span className={styles.upHintWide}>Click the card to read</span>
              <span className={styles.upHintNarrow}>Tap to read · swipe left for later</span>
            </span>
            <span className={styles.upIcons}>
              <button type="button" className={styles.upIcon} onClick={onLater} aria-label="Read later" title="Read later">
                <ClockGlyph size={17} />
              </button>
              <button type="button" className={styles.upIcon} onClick={share} aria-label="Share" title={shareMsg || 'Share'}>
                {shareMsg === COPIED_OK ? <CheckGlyph size={17} /> : <ShareGlyph size={17} />}
              </button>
              {/* Only the copy speaks: a share sheet is its own answer. */}
              {shareMsg && <span className={styles.upShareMsg} role="status">{shareMsg}</span>}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * What answers a Done: the board's dark pill, with the way back and the two
 * things one might do with a finished article. The page decides when it goes;
 * this only draws it.
 */
export function DoneToast({ onUndo, onComment, onPost }: {
  onUndo: () => void;
  onComment: () => void;
  onPost: () => void;
}) {
  return (
    <div className={styles.toast} role="status">
      <div className={styles.toastHead}>
        <span className={styles.toastCheck} aria-hidden><CheckGlyph size={11} /></span>
        <span className={styles.toastText}>Done. Anything to say about it?</span>
        <button type="button" className={styles.toastUndo} onClick={onUndo}>Undo</button>
      </div>
      <div className={styles.toastActions}>
        <button type="button" className={styles.toastBtn} onClick={onComment}>
          <CommentGlyph /> Comment
        </button>
        <button type="button" className={styles.toastBtn} onClick={onPost}>
          <PenGlyph /> Write a post
        </button>
      </div>
    </div>
  );
}

/** What answers a Read later: where it went, and the way back. */
export function LaterToast({ onUndo }: { onUndo: () => void }) {
  return (
    <div className={styles.toast} role="status">
      <div className={styles.toastHead}>
        <span className={styles.toastCheck} aria-hidden><ClockGlyph size={12} /></span>
        <span className={styles.toastText}>Saved for your next batch.</span>
        <button type="button" className={styles.toastUndo} onClick={onUndo}>Undo</button>
      </div>
    </div>
  );
}

/**
 * The end of the sitting. Says what happened in it, offers another of the
 * same, and the door back to the feed. Whatever is passed as children sits
 * underneath - the page puts the week grid there on a phone, where there is no
 * rail to hold it.
 */
export function FinishedCard({ capacity, done, later, minutes, left, onAnother, onBackToToday, children }: {
  capacity: string;
  done: number;
  /** Put off during it; they open the next one. */
  later: number;
  minutes: number;
  left: number;
  /** Absent when there is nothing left to pack another sitting from. */
  onAnother?: () => void;
  onBackToToday: () => void;
  children?: ReactNode;
}) {
  const minutesCap = QUEUE_CAPACITIES.find(c => c.key === capacity)?.minutes;
  const timed = minutesCap != null && Number.isFinite(minutesCap);
  return (
    <div className={styles.finished}>
      <div className={styles.finishedMark} aria-hidden><CheckGlyph size={26} /></div>
      <h2 className={styles.finishedTitle}>
        {done === 0 && later > 0 ? 'Saved for later.'
          : timed ? `That’s your ${minutesCap} minutes.` : 'That’s the whole list.'}
      </h2>
      <p className={styles.finishedSub}>
        {done > 0 || later === 0 ? `${done} article${done === 1 ? '' : 's'} done · ${minutes} min of reading · ` : ''}
        {later > 0 ? `${later} first in your next batch · ` : ''}
        {left} left on the list
      </p>
      {onAnother && (
        <button type="button" className={styles.finishedAnother} onClick={onAnother}>
          {timed ? `Another ${minutesCap} minutes` : 'Another round'}
        </button>
      )}
      <button type="button" className={styles.finishedBack} onClick={onBackToToday}>Back to Today</button>
      {children}
    </div>
  );
}

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** The week's done cells, Monday first, tinted by how many landed each day. */
export function WeekCard({ counts, total, note, className }: {
  counts: readonly number[];
  total: number;
  note: string;
  className?: string;
}) {
  return (
    <section className={`${styles.weekCard} ${className ?? ''}`}>
      <div className={styles.weekHead}>
        <h2 className={styles.weekTitle}>Done this week</h2>
        <span className={styles.weekTotal}>{total}</span>
      </div>
      <div className={styles.week}>
        {counts.map((c, i) => (
          <span key={i} className={styles.weekCol}>
            <span className={styles.weekCell} data-count={c > 0 ? String(Math.min(c, 3)) : '0'} aria-hidden />
            <span className={styles.weekDay}>{WEEKDAYS[i]}</span>
          </span>
        ))}
      </div>
      <p className={styles.weekNote}>{note}</p>
    </section>
  );
}

export interface CleanupRunResult {
  archived: number;
  failed: number;
}

// How many named articles the sheet shows before it folds behind "See all".
const SHEET_PREVIEW = 3;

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
            {count} unread item{count === 1 ? ' is' : 's are'} over a month old.
          </div>
        </div>
        <button type="button" className={styles.cleanupBtn} onClick={() => setPhase('reviewing')}>
          Remove {count}
        </button>
      </div>
    );
  }

  const shown = expanded ? items : items.slice(0, SHEET_PREVIEW);

  // Hoisted to <body>, like every overlay the shell raises: the page column is
  // a stacking context of its own (z-index 1), so a sheet left inside it paints
  // under the phone's tab bar whatever z-index it claims - see the note on the
  // share dialog in ResearchPage for the transform half of the same story.
  return createPortal(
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
          {phase !== 'running' && <span className={styles.sheetClose}><CloseButton onClick={closeReview} /></span>}
        </div>

        {phase === 'reviewing' && (
          <>
            <p className={styles.sheetSub}>
              Saved more than a month ago and never opened. They leave the list and do not count as read.
            </p>
            <ul className={styles.sheetList}>
              {shown.map(item => {
                const isKept = kept.has(item.id);
                const mins = parseMinutes(item.readTime);
                return (
                  <li key={item.id} className={styles.sheetRow}>
                    <span className={styles.rowMain}>
                      <span className={styles.rowTitle}>{item.title}</span>
                      <span className={styles.rowMeta}>
                        {[savedAgo(item.savedAt).replace(/^saved/, 'Saved'), mins != null ? `${mins} min` : '']
                          .filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <button
                      type="button"
                      className={`${styles.keepChip} ${isKept ? styles.keepOn : ''}`}
                      onClick={() => toggleKeep(item.id)}
                      aria-pressed={isKept}
                    >
                      {isKept ? 'Kept' : 'Keep'}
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
              <button type="button" className={styles.removeAll} disabled={remaining === 0} onClick={go}>
                Remove {remaining}
              </button>
              <button type="button" className={styles.notNow} onClick={closeReview}>
                Not now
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
            <span className={styles.progressText}>Removing… {progress.done}/{progress.total}</span>
          </div>
        )}

        {phase === 'done' && result && (
          <>
            <p className={styles.sheetSub}>
              Removed {result.archived} stor{result.archived === 1 ? 'y' : 'ies'} from the list. They are on your Library’s Archived shelf if you want any back.
              {result.failed > 0 && ` ${result.failed} could not be moved just now.`}
              {kept.size > 0 && ` Kept ${kept.size}.`}
            </p>
            <div className={styles.sheetFoot}>
              <button type="button" className={styles.removeAll} onClick={closeReview}>
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
