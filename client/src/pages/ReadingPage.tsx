import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CleanupCard, QueueLine, TriageChips, UpNextCard, type CleanupRunResult } from '../components/ReadingTriage';
import { QUEUE_CAPACITIES, buildQueue, staleCandidates } from '../utils/readingQueue';
import { totalMinutes } from '../utils/readingTime';
import type { ReadingListBinding } from '../hooks/useReadingList';
import type { ReadingListItem, ReadingFolder } from '../types';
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
  /** The reader's shelves. They live beside the pile rather than over it: the
      board's page is about what to read next, and a shelf is where things go
      once read, so the two get one quiet control between them. */
  folders: ReadingFolder[];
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


/** Finished articles grouped by when they landed: today, yesterday, earlier. */
function groupDone(items: ReadingListItem[]): [string, ReadingListItem[]][] {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startYesterday = new Date(startToday);
  startYesterday.setDate(startYesterday.getDate() - 1);
  const buckets: [string, ReadingListItem[]][] = [['Today', []], ['Yesterday', []], ['Earlier', []]];
  for (const i of [...items].sort((a, b) =>
    new Date(b.openedAt ?? b.savedAt).getTime() - new Date(a.openedAt ?? a.savedAt).getTime())) {
    const d = new Date(i.openedAt ?? i.savedAt);
    if (isNaN(d.getTime())) { buckets[2][1].push(i); continue; }
    if (d >= startToday) buckets[0][1].push(i);
    else if (d >= startYesterday) buckets[1][1].push(i);
    else buckets[2][1].push(i);
  }
  return buckets.filter(([, list]) => list.length > 0);
}

export default function ReadingPage({ binding, onOpenArticle, folders }: Props) {
  const { items, archiveItem, setInLibrary, markOpened, reloadReadingList } = binding;
  // The board opens on the fifteen-minute window; the reader widens or narrows
  // it with the chips, and All is the whole pile.
  const [capacity, setCapacity] = useState('15');
  // Which shelf the page is showing: the pile and its triage by default, or one
  // named shelf once filed. And whether the add-a-URL field is open.
  // The two tallies are a switch, not just counts: the board's phone home moves
  // between what is waiting and what is finished on those same two chips.
  const [mode, setMode] = useState<'read' | 'done'>('read');
  const [shelf, setShelf] = useState<string>('pile');
  const [shelfMenu, setShelfMenu] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addUrl, setAddUrl] = useState('');
  const [addTitle, setAddTitle] = useState('');
  const [addBusy, setAddBusy] = useState(false);

  const pile = useMemo(() => items.filter(i => !i.inLibrary), [items]);
  const shelfItems = shelf === 'pile' ? null : items.filter(i => i.folderId === shelf);
  const shelfName = folders.find(f => f.id === shelf)?.name ?? 'Shelf';

  const submitAdd = useCallback(async () => {
    const url = addUrl.trim();
    if (!url || addBusy) return;
    setAddBusy(true);
    try {
      await binding.saveItem({
        url,
        title: addTitle.trim() || url,
        source: '',
        readTime: '1 min',
        tag: '',
        imageUrl: '',
        snippet: '',
      });
      setAddUrl(''); setAddTitle(''); setAdding(false);
    } finally { setAddBusy(false); }
  }, [addUrl, addTitle, addBusy, binding]);
  const done = items.length - pile.length;
  const queue = capacity !== 'all' ? buildQueue(pile, capacity) : null;
  const restRows = queue ? queue.items.slice(1) : pile.slice(1);
  const minutes = queue ? queue.totalMinutes : totalMinutes(pile);
  const capacityLabel = QUEUE_CAPACITIES.find(c => c.key === capacity)?.label ?? capacity;

  // Marking something done says so once, briefly, with the way back: the board's
  // post-done toast. Any newer press replaces it; five seconds is enough to read
  // the title and decide.
  const toastTimer = useRef<number | null>(null);
  const [toast, setToast] = useState<{ id: string; title: string } | null>(null);
  const showToast = useCallback((item: ReadingListItem) => {
    setToast({ id: item.id, title: item.title });
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 5000);
  }, []);
  useEffect(() => () => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
  }, []);
  const markDone = useCallback((item: ReadingListItem) => {
    void setInLibrary(item.id, true);
    showToast(item);
  }, [setInLibrary, showToast]);

  // The board's keys, wired to the card in front of the reader: J steps to the
  // next article, E marks this one done, X removes it without reading, S keeps
  // it for later by sending it to the back of the pile, Enter opens it. A key
  // pressed inside a field is somebody typing, not triaging.
  const [pointer, setPointer] = useState(0);
  const [deferred, setDeferred] = useState<string[]>([]);
  const baseList = queue ? queue.items : pile;
  const ordered = useMemo(() => {
    const rest = baseList.filter(i => !deferred.includes(i.id));
    const held = baseList.filter(i => deferred.includes(i.id));
    return [...rest, ...held];
  }, [baseList, deferred]);
  const upNextKeyed = ordered[Math.min(pointer, Math.max(0, ordered.length - 1))] ?? null;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      // The keys triage the pile. While a shelf is lit or the done side of the
      // tallies is showing, there is no card in front of the reader to act on -
      // an E pressed over a shelf list would quietly mark some invisible pile
      // item instead, which is worse than nothing answering.
      if (shelf !== 'pile' || mode !== 'read') return;
      if (!upNextKeyed) return;
      const k = e.key.toLowerCase();
      if (k === 'j') { setPointer(p => Math.min(p + 1, Math.max(0, ordered.length - 1))); }
      else if (k === 'e') { markDone(upNextKeyed); }
      else if (k === 'x') { void archiveItem(upNextKeyed.id); }
      else if (k === 's') { setDeferred(d => (d.includes(upNextKeyed.id) ? d : [...d, upNextKeyed.id])); }
      else if (k === 'enter') { void markOpened(upNextKeyed.id); onOpenArticle(upNextKeyed.url); }
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [upNextKeyed, ordered.length, markDone, markOpened, archiveItem, onOpenArticle, shelf, mode]);

  const upNext = upNextKeyed;

  const stale = useMemo(() => staleCandidates(pile), [pile]);
  const week = useMemo(() => doneThisWeek(items), [items]);

  // The same per-article archive the room ran, in a loop that reports progress
  // so the card can say what it is doing while it does it.
  const bulkArchive = useCallback(async (
    ids: readonly string[],
    onProgress: (done: number, total: number) => void,
  ): Promise<CleanupRunResult> => {
    let archived = 0;
    for (const id of ids) {
      try {
        await archiveItem(id);
        archived += 1;
      } catch { /* one that fails does not stop the rest */ }
      onProgress(archived, ids.length);
    }
    await reloadReadingList();
    return { archived, failed: ids.length - archived };
  }, [archiveItem, reloadReadingList]);

  // The finished side of the two tallies: what is done, grouped by when it
  // landed, each one undoable. It shares the page's shell so the phone home can
  // move between waiting and finished on the same two chips.
  if (mode === 'done') {
    const finished = items.filter(i => i.inLibrary);
    const since = new Date(Math.min(...finished.map(i => new Date(i.savedAt).getTime()), Date.now()));
    const sinceLabel = isNaN(since.getTime()) ? '' :
      since.toLocaleDateString('en-US', { month: 'long' }) + (since.getFullYear() !== new Date().getFullYear() ? ` ${since.getFullYear()}` : '');
    const tally = (
      <div className={styles.tally}>
        <button type="button" className={styles.tallyChip}
          onClick={() => setMode('read')} aria-pressed={false}>
          To read {pile.length}
        </button>
        <button type="button" className={styles.tallyOn}
          onClick={() => setMode('done')} aria-pressed={true}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M20 6L9 17l-5-5" />
          </svg>
          Done {done}
        </button>
      </div>
    );
    return (
      <div className={styles.page}>
        <div className={styles.main}>
          {tally}
          <h1 className={styles.heading}>Done</h1>
          <p className={styles.doneSub}>
            {finished.length} article{finished.length === 1 ? '' : 's'} finished
            {sinceLabel ? ` since ${sinceLabel}` : ''}
          </p>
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
          </section>
          {groupDone(finished).map(([label, list]) => (
            <div key={label} className={styles.doneGroup}>
              <div className={styles.doneGroupLabel}>{label}</div>
              <ul className={styles.doneList}>
                {list.map(i => (
                  <li key={i.id} className={styles.doneRow}>
                    <span className={styles.doneCheck} aria-hidden>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                        strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M20 6L9 17l-5-5" />
                      </svg>
                    </span>
                    <button type="button" className={styles.doneMain} onClick={() => onOpenArticle(i.url)}>
                      <span className={styles.queueTitle}>{i.title}</span>
                      <span className={styles.queueMeta}>
                        {[i.source || 'Saved article', i.readTime,
                          relSaved(i.openedAt ?? i.savedAt)].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                    <button
                      type="button"
                      className={styles.doneUndo}
                      onClick={() => { void setInLibrary(i.id, false); }}
                      aria-label={`Undo done: ${i.title}`}
                      title="Move back to the pile"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                        <path d="M9 14L4 9l5-5" /><path d="M20 20v-7a4 4 0 0 0-4-4H4" />
                      </svg>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <aside className={styles.rail}>
          <CleanupCard items={stale} run={bulkArchive} />
        </aside>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.main}>
        <div className={styles.tally}>
          <div className={styles.shelfWrap}>
            <button
              type="button"
              className={styles.shelfChip}
              onClick={() => setShelfMenu(o => !o)}
              aria-haspopup="menu"
              aria-expanded={shelfMenu}
            >
              {shelf === 'pile' ? 'The pile' : shelfName}
            </button>
            {shelfMenu && (
              <div className={styles.shelfMenu} role="menu">
                <button type="button" role="menuitemradio" aria-checked={shelf === 'pile'}
                  className={shelf === 'pile' ? styles.shelfOn : ''}
                  onClick={() => { setShelf('pile'); setShelfMenu(false); }}>
                  The pile
                </button>
                {folders.map(f => (
                  <button key={f.id} type="button" role="menuitemradio" aria-checked={shelf === f.id}
                    className={shelf === f.id ? styles.shelfOn : ''}
                    onClick={() => { setShelf(f.id); setShelfMenu(false); }}>
                    {f.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button type="button" className={styles.addToggle} onClick={() => setAdding(o => !o)} title="Add an article by URL">
            + Add
          </button>
          <button type="button" className={styles.tallyOn}
            onClick={() => setMode('read')} aria-pressed={true}>
            To read {pile.length}
          </button>
          <button type="button" className={styles.tallyChip}
            onClick={() => setMode('done')} aria-pressed={false}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M20 6L9 17l-5-5" />
            </svg>
            Done {done}
          </button>
        </div>

        {adding && (
          <form
            className={styles.addForm}
            onSubmit={e => { e.preventDefault(); void submitAdd(); }}
          >
            <input
              className={styles.addInput}
              value={addUrl}
              onChange={e => setAddUrl(e.target.value)}
              placeholder="https://…"
              aria-label="Article URL"
            />
            <input
              className={styles.addInput}
              value={addTitle}
              onChange={e => setAddTitle(e.target.value)}
              placeholder="Title (optional)"
              aria-label="Title"
            />
            <button type="submit" className={styles.addSave} disabled={addBusy || !addUrl.trim()}>
              Save
            </button>
          </form>
        )}

        <h1 className={styles.heading}>{shelf === 'pile' ? 'How long have you got?' : shelfName}</h1>

        {shelf === 'pile' && <TriageChips value={capacity} onChange={setCapacity} />}

        {shelf !== 'pile' ? (
          <ol className={styles.queue}>
            {(shelfItems ?? []).map((item, i) => (
              <li key={item.id} className={styles.queueRow}>
                <span className={styles.queueNum} aria-hidden>{i + 1}</span>
                <button type="button" className={styles.queueMain} onClick={() => { void markOpened(item.id); onOpenArticle(item.url); }}>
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
        ) : upNext ? (
          <>
            <QueueLine capacityLabel={capacityLabel} count={queue ? queue.items.length : pile.length} minutes={minutes} />
            <UpNextCard
              item={upNext}
              onArchive={() => { void archiveItem(upNext.id); }}
              onOpen={() => { void markOpened(upNext.id); onOpenArticle(upNext.url); }}
              onDone={() => markDone(upNext)}
            />
            <ol className={styles.queue}>
              {restRows.map((item, i) => (
                <li key={item.id} className={styles.queueRow}>
                  <span className={styles.queueNum} aria-hidden>{i + 1}</span>
                  <button type="button" className={styles.queueMain} onClick={() => { void markOpened(item.id); onOpenArticle(item.url); }}>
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
        {toast && (
          <div className={styles.toast} role="status">
            <span className={styles.toastText}>
              Marked done<span className={styles.toastTitle}> · {toast.title}</span>
            </span>
            <button
              type="button"
              className={styles.toastUndo}
              onClick={() => {
                void setInLibrary(toast.id, false);
                setToast(null);
              }}
            >
              Undo
            </button>
          </div>
        )}
      </div>

      <aside className={styles.rail}>
        <section className={`${styles.card} ${styles.keysCard}`}>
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

        <CleanupCard items={stale} run={bulkArchive} />
      </aside>
    </div>
  );
}