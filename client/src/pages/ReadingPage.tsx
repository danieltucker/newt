import { useCallback, useMemo, useState } from 'react';
import { CleanupCard, QueueLine, TriageChips, UpNextCard, type CleanupRunResult } from '../components/ReadingTriage';
import { QUEUE_CAPACITIES, buildQueue, staleCandidates } from '../utils/readingQueue';
import { totalMinutes } from '../utils/readingTime';
import type { ReadingListBinding } from '../hooks/useReadingList';
import type { ReadingListItem } from '../types';
import { relTime } from '../utils/notifications';
import styles from './ReadingPage.module.css';

/*
 * ── The reading list, as a place rather than a window over one ──
 *
 * It used to be a modal room: a sheet raised over whatever you were reading,
 * which meant the list only ever existed on top of something else. The board
 * gives it an address and a page instead — the rail's Reading door lands here,
 * the phone tab bar's does too — so it can be where you are rather than an
 * interruption.
 *
 * The pieces are the room's own: the capacity chips, the queue header, the
 * up-next card (swipe included) and the cleanup card were drawn from this same
 * board, and reusing them is what keeps the page and any future surface of the
 * list from disagreeing about what triage means.
 */

interface Props {
  binding: ReadingListBinding;
  onOpenArticle: (url: string) => void;
}

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** Items finished in each day of the current week, Monday first. The opened
    stamp is the signal: opening is how an article gets marked done. */
function doneThisWeek(items: ReadingListItem[]): { counts: number[]; total: number } {
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dow = (monday.getDay() + 6) % 7;
  monday.setDate(monday.getDate() - dow);
  const counts = [0, 0, 0, 0, 0, 0, 0];
  let total = 0;
  for (const i of items) {
    if (!i.openedAt) continue;
    const d = new Date(i.openedAt);
    if (isNaN(d.getTime()) || d < monday) continue;
    const idx = (d.getDay() + 6) % 7;
    counts[idx] += 1;
    total += 1;
  }
  return { counts, total };
}

function relSaved(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return relTime(iso);
}

export default function ReadingPage({ binding, onOpenArticle }: Props) {
  const { items, archiveItem, setInLibrary, reloadReadingList } = binding;
  // The board opens on the fifteen-minute window; the reader widens or narrows
  // it with the chips, and All is the whole pile.
  const [capacity, setCapacity] = useState('15');

  const pile = useMemo(() => items.filter(i => !i.inLibrary), [items]);
  const done = items.length - pile.length;
  const queue = capacity !== 'all' ? buildQueue(pile, capacity) : null;
  const upNext = queue ? queue.items[0] ?? null : pile[0] ?? null;
  const restRows = queue ? queue.items.slice(1) : pile.slice(1);
  const minutes = queue ? queue.totalMinutes : totalMinutes(pile);
  const capacityLabel = QUEUE_CAPACITIES.find(c => c.key === capacity)?.label ?? capacity;

  const stale = useMemo(() => staleCandidates(pile), [pile]);
  const week = useMemo(() => doneThisWeek(items), [items]);

  // The same per-article archive the room ran, in a loop that reports progress
  // so the card can say what it is doing while it does it.
  const bulkArchive = useCallback(async (
    onProgress: (done: number, total: number) => void,
  ): Promise<CleanupRunResult> => {
    let archived = 0;
    for (const item of stale) {
      try {
        await archiveItem(item.id);
        archived += 1;
      } catch { /* one that fails does not stop the rest */ }
      onProgress(archived, stale.length);
    }
    await reloadReadingList();
    return { archived, failed: stale.length - archived };
  }, [stale, archiveItem, reloadReadingList]);

  return (
    <div className={styles.page}>
      <div className={styles.main}>
        <div className={styles.tally}>
          <span className={styles.tallyChip}>To read {pile.length}</span>
          <span className={styles.tallyChip}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M20 6L9 17l-5-5" />
            </svg>
            Done {done}
          </span>
        </div>

        <h1 className={styles.heading}>How long have you got?</h1>

        <TriageChips value={capacity} onChange={setCapacity} />

        {upNext ? (
          <>
            <QueueLine capacityLabel={capacityLabel} count={queue ? queue.items.length : pile.length} minutes={minutes} />
            <UpNextCard
              item={upNext}
              onArchive={() => { void archiveItem(upNext.id); }}
              onOpen={() => onOpenArticle(upNext.url)}
              onDone={() => { void setInLibrary(upNext.id, true); }}
            />
            <ol className={styles.queue}>
              {restRows.map((item, i) => (
                <li key={item.id} className={styles.queueRow}>
                  <span className={styles.queueNum} aria-hidden>{i + 1}</span>
                  <button type="button" className={styles.queueMain} onClick={() => onOpenArticle(item.url)}>
                    <span className={styles.queueTitle}>{item.title}</span>
                    <span className={styles.queueMeta}>
                      {item.source || 'Saved article'} · {relSaved(item.savedAt)}
                    </span>
                  </button>
                  <span className={styles.queueMin}>{item.readTime}</span>
                  <span className={styles.queueCheck} aria-hidden>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                      strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M20 6L9 17l-5-5" />
                    </svg>
                  </span>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <p className={styles.empty}>Nothing in the pile. Save something from your feeds and it lands here.</p>
        )}
      </div>

      <aside className={styles.rail}>
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Keyboard</h2>
          <ul className={styles.keys}>
            {[['J', 'Next article'], ['E', 'Done'], ['X', 'Remove without reading'], ['S', 'Keep for later'], ['Enter', 'Open and read']].map(([k, label]) => (
              <li key={k}>
                <kbd className={styles.key}>{k}</kbd>
                <span className={styles.keyLabel}>{label}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className={styles.card}>
          <div className={styles.cardHeadRow}>
            <h2 className={styles.cardTitle}>Done this week</h2>
            <span className={styles.weekTotal}>{week.total}</span>
          </div>
          <div className={styles.week}>
            {week.counts.map((c, i) => (
              <span key={i} className={styles.weekCol}>
                <span className={styles.weekCell} data-count={c > 0 ? String(Math.min(c, 3)) : '0'} aria-hidden />
                <span className={styles.weekDay}>{WEEKDAYS[i]}</span>
              </span>
            ))}
          </div>
          <p className={styles.cardNote}>Everything you mark done counts toward the reading activity on your profile.</p>
        </section>

        <CleanupCard count={stale.length} run={bulkArchive} />
      </aside>
    </div>
  );
}