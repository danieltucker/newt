import type { ReactNode } from 'react';
import styles from './TodayPileRail.module.css';

/*
 * ── The right rail beside Today (§4.1) ──
 *
 * The board's desktop column, kept to what the data actually answers: how big
 * the pile is and what it costs, the head of a fifteen-minute window, and what
 * Pond cleanup would name. Three cards, no comic box - the app has no comic
 * source, and the handoff's rule for unsourced sample content is removal, not
 * a placeholder.
 *
 * Every press lands in the reading-list room rather than performing an action
 * here. That is deliberate for the cleanup card especially: the board drew a
 * direct "Archive" press, but §4.4's rule is confirmable-never-automatic, and
 * a one-tap archive from the feed is exactly the automatic the rule forbids -
 * so this door opens the room, where the confirmation lives.
 *
 * The numbers are computed by NewTabPage from the same binding the room uses
 * (one list, one set of pure utils), so the rail and the room can never quote
 * different piles.
 */

export interface TodayPileRailData {
  /** Stories waiting, unfiled. */
  count: number;
  /** Their total reading time, already formatted ("3h 17m"). */
  minutesLabel: string;
  /** How many of them are five minutes or shorter. */
  underFive: number;
  /** The head of the 15-minute window, when one fits. */
  upNext: { title: string; meta: string } | null;
  /** What cleanup would name - over a month old and never opened. */
  cleanupCount: number;
  /** The word of the day's card, over the cleanup one. */
  word?: ReactNode;
  /** Opens the room. Every card's way through. */
  onOpenRoom: () => void;
}

export default function TodayPileRail({ count, minutesLabel, underFive, upNext, cleanupCount, word, onOpenRoom }: TodayPileRailData) {
  return (
    <aside className={styles.rail} aria-label="At a glance">
      {count > 0 && (
        <div className={styles.card}>
          <div className={styles.statLine}>
            <span className={styles.statNum}>{count > 999 ? '999+' : count}</span>
            <span className={styles.statLabel}>saved to read</span>
          </div>
          <div className={styles.statSub}>
            {minutesLabel} total{underFive > 0 ? ` · ${underFive} under 5 min` : ''}
          </div>
          <button type="button" className={styles.triageBtn} onClick={onOpenRoom}>
            Start triage
          </button>
        </div>
      )}

      {upNext && (
        <button type="button" className={`${styles.card} ${styles.queueCard}`} onClick={onOpenRoom}>
          <div className={styles.queueLabel}>Up next · 15 min queue</div>
          <div className={styles.queueTitle}>{upNext.title}</div>
          <div className={styles.queueMeta}>{upNext.meta}</div>
        </button>
      )}

      {word}

      {cleanupCount > 0 && (
        <div className={`${styles.card} ${styles.cleanupCard}`}>
          <div className={styles.cleanupText}>
            <div className={styles.cleanupTitle}>Pond cleanup</div>
            <div className={styles.cleanupSub}>
              {cleanupCount} item{cleanupCount === 1 ? '' : 's'} are over a month old.
            </div>
          </div>
          {/* Review, not Archive - see the note at the top: the press that
              archives lives in the room, behind its confirmation. */}
          <button type="button" className={styles.cleanupBtn} onClick={onOpenRoom}>
            Review
          </button>
        </div>
      )}
    </aside>
  );
}