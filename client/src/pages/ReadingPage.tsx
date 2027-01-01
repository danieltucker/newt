import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CleanupCard, DoneToast, FinishedCard, LaterToast, OrderSwitch, QueueLine, TriageChips, UpNextCard, WeekCard,
  type CleanupRunResult,
} from '../components/ReadingTriage';
import ArticleDetailModal from '../components/ArticleDetailModal';
import { useCommentCounts } from '../hooks/useCommentCounts';
import type { ReadingListBinding } from '../hooks/useReadingList';
import type { CommentPrefs, ReadingFolder, ReadingListItem } from '../types';
import { parseMinutes, staleCandidates } from '../utils/readingQueue';
import {
  clearOutcome, positionOf, recordOutcome, restartIfEmpty, startSession, viewSession,
  type ReadingSession,
} from '../utils/readingSession';
import { orderPile, type ReadingOrder, type ReadingOrderKey } from '../utils/readingOrder';
import { loadReadLater, putOff, storeReadLater } from '../utils/readLater';
import { relTime } from '../utils/notifications';
import { articleEmbed } from '../utils/noteEmbed';
import { startRepost } from '../utils/composerSeed';
import styles from './ReadingPage.module.css';

/*
 * ── The reading list, as a place rather than a window over one ──
 *
 * It used to be a modal room: a sheet raised over whatever you were reading,
 * which meant the list only ever existed on top of something else. The board
 * gives it an address and a page instead - the rail's Reading door lands here,
 * the phone tab bar's does too - so it can be where you are rather than an
 * interruption.
 *
 * Two faces on the same two chips. To read is the triage: "How long have you
 * got?", a window picked, a sitting packed to it (utils/readingSession - the
 * queue freezes when you pick, counts up as you go, and ends with the finish),
 * the UP NEXT card with its presses and flicks, the rest of the sitting under
 * it, and Pond cleanup at the foot. Done is the record: what landed, by day,
 * each row undoable, with the week's grid at the top.
 *
 * The article itself opens in Newt's own reader, carrying the sitting's
 * context (ArticleDetailModal's ReaderContext): "← Reading list · 1 of 4",
 * Keep reading, and the dock with Done. Never an iframe - most publishers
 * refuse to be framed, and the reader that tried anyway ended in a popup.
 */

interface Props {
  binding: ReadingListBinding;
  /** The reader's shelves. Only consulted for which one is the Archived shelf:
      a row there was removed without reading, and must not count as done. */
  folders: ReadingFolder[];
  /** Removing without reading. The shell's, not the binding's, because the
      first archive is what creates the Archived shelf and the shell folds the
      shelf it gets back into `folders` - without that, the rows just removed
      would count as Done until the next reload. */
  onArchive: (id: string) => Promise<ReadingFolder | undefined>;
  /** Which end of the pile a sitting starts from. The shell's, because the rail
      beside Today names the same next article. */
  order: ReadingOrder;
  /** Picks an order, and hands back the one now in force. */
  onOrder: (key: ReadingOrderKey) => ReadingOrder;
  prefs: CommentPrefs;
  onViewProfile?: (username: string) => void;
  onAsk?: (url: string, title: string) => void;
  /** The finish's "Back to Today". */
  onBackToToday: () => void;
}

/** Items finished in each day of the current week, Monday first. */
function doneThisWeek(finished: readonly ReadingListItem[]): { counts: number[]; total: number } {
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dow = (monday.getDay() + 6) % 7;
  monday.setDate(monday.getDate() - dow);
  const counts = [0, 0, 0, 0, 0, 0, 0];
  let total = 0;
  for (const i of finished) {
    const d = new Date(i.openedAt ?? i.savedAt);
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

/** When a finished row landed, the board's way: the clock for today, the day otherwise. */
function doneWhen(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const start = new Date(); start.setHours(0, 0, 0, 0);
  if (d >= start) return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '');
  return relSaved(iso);
}

/** Finished articles grouped by when they landed: today, yesterday, earlier. */
function groupDone(items: readonly ReadingListItem[]): [string, ReadingListItem[]][] {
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

function commentsLabel(n: number | undefined): string {
  return n && n > 0 ? `${n} comment${n === 1 ? '' : 's'}` : '';
}

const CheckSmall = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M20 6L9 17l-5-5" />
  </svg>
);

const WEEK_NOTE = 'Everything you mark done counts toward the reading activity on your profile.';

export default function ReadingPage({ binding, folders, onArchive: archiveItem, order, onOrder, prefs, onViewProfile, onAsk, onBackToToday }: Props) {
  const { items, setInLibrary, markDone: markDoneRemote, markOpened, reloadReadingList } = binding;

  // The board opens on the fifteen-minute window; the reader widens or narrows
  // it with the chips, and each pick packs a fresh sitting.
  const [capacity, setCapacity] = useState('15');
  const [session, setSession] = useState<ReadingSession | null>(null);
  const [mode, setMode] = useState<'read' | 'done'>('read');
  // J moves this through the sitting without changing its order; the card
  // shows whichever waiting row it rests on, or the first one when it rests on
  // nothing. Null between sittings and after every pick.
  const [cursor, setCursor] = useState<string | null>(null);

  const pile = useMemo(() => items.filter(i => !i.inLibrary), [items]);
  const ordered = useMemo(() => orderPile(pile, order), [pile, order]);
  const archivedId = folders.find(f => f.system === 'archived')?.id ?? null;
  // Done means read, not merely out of the pile: a row on the Archived shelf
  // was removed without reading, and the sheet says in so many words that it
  // does not count.
  const finished = useMemo(
    () => items.filter(i => i.inLibrary && (archivedId === null || i.folderId !== archivedId)),
    [items, archivedId],
  );

  // What was put off for the next batch, this time or last. See utils/readLater.
  const [later, setLater] = useState<string[]>(loadReadLater);
  const changeLater = useCallback((next: string[]) => {
    setLater(next);
    storeReadLater(next);
  }, []);

  // The sitting: packed when the pile first arrives, repacked on each chip,
  // and left alone otherwise - see readingSession for why it does not refill.
  useEffect(() => {
    if (session === null) {
      if (pile.length > 0) setSession(startSession(ordered, capacity, later));
      return;
    }
    const next = restartIfEmpty(session, ordered, later);
    if (next !== session) setSession(next);
  }, [session, pile, ordered, capacity, later]);

  const view = useMemo(() => (session ? viewSession(session, items) : null), [session, items]);
  const upNext = useMemo(() => {
    if (!view) return null;
    return view.remaining.find(r => r.id === cursor) ?? view.upNext;
  }, [view, cursor]);

  const pickCapacity = useCallback((key: string) => {
    setCapacity(key);
    setSession(startSession(ordered, key, later));
    setCursor(null);
  }, [ordered, later]);

  // A new order is a new sitting, as a new window is: the queue is frozen, so
  // the press would otherwise change nothing until the next one.
  const pickOrder = useCallback((key: ReadingOrderKey) => {
    setSession(startSession(orderPile(pile, onOrder(key)), capacity, later));
    setCursor(null);
  }, [pile, onOrder, capacity, later]);

  // How much discussion each row has drawn: the sitting's rows, plus the first
  // screenful of the Done side when it is showing.
  const countUrls = useMemo(() => {
    const urls = (view?.rows ?? []).map(r => r.url);
    if (mode === 'done') for (const f of finished.slice(0, 60)) urls.push(f.url);
    return [...new Set(urls)];
  }, [view, mode, finished]);
  const { counts, setCount } = useCommentCounts(countUrls);

  // ── Two ways into an article ──
  // Reading it is the publisher's page, in a new tab: the card, a row's title
  // and Enter all go there, because that is where the article is. Talking about
  // it is Newt's reader with the composer open - Comment, C, and the comment
  // glyphs - which is the one thing the publisher's page cannot offer. Both
  // stamp the row opened, so neither leaves it on the cleanup list.
  const [reader, setReader] = useState<{ id: string; composeTick: number } | null>(null);
  const readerItem = reader ? items.find(i => i.id === reader.id) ?? null : null;
  const openOriginal = useCallback((item: ReadingListItem) => {
    void markOpened(item.id);
    window.open(item.url, '_blank', 'noopener,noreferrer');
  }, [markOpened]);
  const openComments = useCallback((item: ReadingListItem) => {
    void markOpened(item.id);
    setReader({ id: item.id, composeTick: Date.now() });
  }, [markOpened]);

  // ── The toast ──
  // Marking something done says so once, briefly, with the way back and the
  // two things one might do with it. Read later says where the card went, for
  // the same reason: it left the screen, and it should not look lost. Any newer press replaces it; six seconds
  // is enough to read it and decide.
  const toastTimer = useRef<number | null>(null);
  const [toast, setToast] = useState<{ item: ReadingListItem; kind: 'done' | 'later' } | null>(null);
  const showToast = useCallback((item: ReadingListItem, kind: 'done' | 'later') => {
    setToast({ item, kind });
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 6000);
  }, []);
  useEffect(() => () => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
  }, []);

  // ── The decisions ──
  // Each one records itself in the sitting at the same moment it fires the
  // request, so the card moves on without waiting for the server.
  const doneAt = useRef<Record<string, number>>({});
  const markDone = useCallback((item: ReadingListItem) => {
    doneAt.current[item.id] = Date.now();
    setSession(s => (s ? recordOutcome(s, item.id, 'done') : s));
    setCursor(null);
    void markDoneRemote(item.id);
    showToast(item, 'done');
  }, [markDoneRemote, showToast]);

  // Nothing for the server to hear: the article stays exactly where it is on
  // the list. What changes is this sitting, and who leads the next one.
  const readLater = useCallback((item: ReadingListItem) => {
    setSession(s => (s ? recordOutcome(s, item.id, 'later') : s));
    setCursor(null);
    changeLater(putOff(later, item.id, pile));
    showToast(item, 'later');
  }, [later, pile, changeLater, showToast]);

  const undoLater = useCallback((item: ReadingListItem) => {
    setSession(s => (s ? clearOutcome(s, item.id) : s));
    setCursor(item.id);
    changeLater(later.filter(id => id !== item.id));
    setToast(null);
  }, [later, changeLater]);

  const remove = useCallback((item: ReadingListItem) => {
    setSession(s => (s ? recordOutcome(s, item.id, 'removed') : s));
    setCursor(null);
    archiveItem(item.id).catch(() => { void reloadReadingList(); });
  }, [archiveItem, reloadReadingList]);

  const undo = useCallback((item: ReadingListItem) => {
    delete doneAt.current[item.id];
    setSession(s => (s ? clearOutcome(s, item.id) : s));
    void setInLibrary(item.id, false);
    setToast(t => (t?.item.id === item.id ? null : t));
  }, [setInLibrary]);

  const writePost = useCallback((item: ReadingListItem) => {
    startRepost({
      title: item.title,
      embed: articleEmbed({
        url: item.url, title: item.title, source: item.source,
        imageUrl: item.imageUrl || null, readTime: item.readTime,
      }),
    });
  }, []);

  // The board's keys, wired to the card in front of the reader: J steps to the
  // next article, E marks this one done, X removes it without reading, C opens
  // the conversation, S leaves it for the next batch, Enter opens it. A key pressed inside a field is somebody typing, not triaging;
  // one pressed with the reader or the Done side up has no card to act on.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (mode !== 'read' || reader || !view || !upNext) return;
      // The cleanup sheet keeps its own open state; a dialog anywhere on the
      // page means the card is not what the reader is looking at.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const k = e.key.toLowerCase();
      if (k === 'j') {
        const at = view.remaining.findIndex(r => r.id === upNext.id);
        const next = view.remaining[(at + 1) % view.remaining.length];
        if (next) setCursor(next.id);
      }
      else if (k === 'e') markDone(upNext);
      else if (k === 'x') remove(upNext);
      else if (k === 'c') openComments(upNext);
      else if (k === 's') readLater(upNext);
      else if (k === 'enter') openOriginal(upNext);
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, reader, view, upNext, markDone, remove, readLater, openOriginal, openComments]);

  // Oldest first: the sheet reads top-down, and the longest-forgotten is the
  // easiest call to make.
  const stale = useMemo(
    () => staleCandidates(pile).sort((a, b) => Date.parse(a.savedAt) - Date.parse(b.savedAt)),
    [pile],
  );
  const week = useMemo(() => doneThisWeek(finished), [finished]);

  // The same per-article archive the room ran, in a loop that reports progress
  // so the sheet can say what it is doing while it does it.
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

  // ── The two chips ──
  const tally = (
    <div className={styles.tally} role="tablist" aria-label="Reading list">
      <button type="button" role="tab" aria-selected={mode === 'read'}
        className={`${styles.tallyChip} ${mode === 'read' ? styles.tallyOn : ''}`}
        onClick={() => setMode('read')}>
        To read <span className={styles.tallyNum}>{pile.length}</span>
      </button>
      <button type="button" role="tab" aria-selected={mode === 'done'}
        className={`${styles.tallyChip} ${mode === 'done' ? styles.tallyOn : ''}`}
        onClick={() => setMode('done')}>
        <CheckSmall />
        Done <span className={styles.tallyNum}>{finished.length}</span>
      </button>
    </div>
  );

  // The reader and the toast are hoisted to <body>: the shell's page column is
  // a stacking context (z-index 1) with the phone's tab bar beside it, so an
  // overlay left inside the column paints under the bar whatever it claims.
  // Same hoist as the shell's own reader - see the note in ResearchPage.
  const readerEl = reader && readerItem && createPortal(
    <ArticleDetailModal
      url={readerItem.url}
      title={readerItem.title}
      source={readerItem.source}
      imageUrl={readerItem.imageUrl || null}
      readTime={readerItem.readTime}
      snippet={readerItem.snippet}
      prefs={prefs}
      onClose={() => setReader(null)}
      onViewProfile={onViewProfile}
      onAsk={onAsk}
      onCountChange={setCount}
      composeTick={reader.composeTick}
      context={{
        label: mode === 'done' ? 'Done' : 'Reading list',
        position: view ? positionOf(view, readerItem.id) : null,
        savedAt: readerItem.savedAt,
        done: readerItem.inLibrary,
        onDone: () => markDone(readerItem),
      }}
    />,
    document.body,
  );

  const toastEl = toast && createPortal(
    toast.kind === 'later' ? (
      <LaterToast onUndo={() => undoLater(toast.item)} />
    ) : (
      <DoneToast
        onUndo={() => undo(toast.item)}
        onComment={() => { openComments(toast.item); setToast(null); }}
        onPost={() => writePost(toast.item)}
      />
    ),
    document.body,
  );

  // ── The Done side ──
  if (mode === 'done') {
    const since = finished.reduce<number>((min, i) => Math.min(min, Date.parse(i.openedAt ?? i.savedAt) || Infinity), Infinity);
    const sinceDate = Number.isFinite(since) ? new Date(since) : null;
    const sinceLabel = sinceDate
      ? sinceDate.toLocaleDateString('en-US', { month: 'long' })
        + (sinceDate.getFullYear() !== new Date().getFullYear() ? ` ${sinceDate.getFullYear()}` : '')
      : '';
    return (
      <div className={styles.page}>
        <div className={styles.head}>
          {tally}
          <h1 className={styles.heading}>Done</h1>
          <p className={styles.doneSub}>
            {finished.length} article{finished.length === 1 ? '' : 's'} finished
            {sinceLabel ? ` since ${sinceLabel}` : ''}
          </p>
        </div>
        <div className={styles.main}>
          <WeekCard counts={week.counts} total={week.total} note="Counts toward the reading activity on your profile." />
          {finished.length === 0 && (
            <p className={styles.empty}>Nothing finished yet. Mark something done from the pile and it lands here.</p>
          )}
          {groupDone(finished).map(([label, list]) => (
            <div key={label} className={styles.doneGroup}>
              <div className={styles.groupLabel}>{label}</div>
              <ul className={styles.doneList}>
                {list.map(i => (
                  <li key={i.id} className={styles.doneRow}>
                    <span className={styles.doneCheck} aria-hidden><CheckSmall /></span>
                    <a className={styles.rowMain} href={i.url} target="_blank" rel="noopener noreferrer"
                      onClick={e => { e.preventDefault(); openOriginal(i); }}>
                      <span className={styles.rowTitle}>{i.title}</span>
                      <span className={styles.rowMeta}>
                        {[i.source || 'Saved article', i.readTime, doneWhen(i.openedAt ?? i.savedAt), commentsLabel(counts[i.url])]
                          .filter(Boolean).join(' · ')}
                      </span>
                    </a>
                    <button type="button" className={styles.rowIcon} onClick={() => openComments(i)}
                      aria-label={`Comment on ${i.title}`} title="Comment">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                        <path d="M21 12a8 8 0 0 1-8 8H8l-5 3 1.2-4.2A8 8 0 1 1 21 12z" />
                      </svg>
                    </button>
                    <button type="button" className={styles.rowIcon} onClick={() => undo(i)}
                      aria-label={`Undo done: ${i.title}`} title="Back to the pile">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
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
        {readerEl}
      </div>
    );
  }

  // ── The triage ──
  const left = pile.length;
  let cumulative = 0;
  const sitting = view && !view.finished && view.rows.length > 0 && upNext ? view : null;

  return (
    <div className={styles.page}>
      {/* The page's head - the chips, the question, the windows and the queue
          line - spans only the main column, so the rail beside it starts level
          with the first card under it rather than with the chips. */}
      <div className={styles.head}>
        {tally}
        <h1 className={styles.heading}>How long have you got?</h1>
        <TriageChips value={capacity} onChange={pickCapacity} />
        {pile.length > 1 && <OrderSwitch value={order.key} onChange={pickOrder} />}
        {sitting && (
          <QueueLine
            capacity={capacity}
            done={sitting.done}
            total={sitting.total}
            remaining={sitting.remaining.length}
            remainingMinutes={sitting.remainingMinutes}
          />
        )}
      </div>

      <div className={styles.main}>
        {!view || (view.rows.length === 0 && pile.length === 0) ? (
          <p className={styles.empty}>Nothing in the pile. Save something from your feeds and it lands here.</p>
        ) : view.finished ? (
          <FinishedCard
            capacity={capacity}
            done={view.done}
            later={view.later}
            minutes={view.doneMinutes}
            left={left}
            onAnother={left > 0 ? () => { setSession(startSession(ordered, capacity, later)); setCursor(null); } : undefined}
            onBackToToday={onBackToToday}
          >
            <WeekCard className={styles.weekInFinish} counts={week.counts} total={week.total}
              note="Counts toward the reading activity on your profile." />
          </FinishedCard>
        ) : view.rows.length === 0 ? (
          <p className={styles.empty}>
            Nothing on the list fits in {capacity} minutes. Pick a longer window, or All for the whole pile.
          </p>
        ) : upNext ? (
          <>
            <UpNextCard
              key={upNext.id}
              item={upNext}
              commentCount={counts[upNext.url]}
              onLater={() => readLater(upNext)}
              onOpen={() => openOriginal(upNext)}
              onDone={() => markDone(upNext)}
              onComment={() => openComments(upNext)}
            />

            {/* The rest of the sitting. On a wide screen every row, numbered,
                with the running total down the side and the done ones struck
                through where they stand; on the phone only what is still
                waiting, under the card, without the numbers - the card is the
                number. The difference is CSS, so the two never disagree. */}
            <section className={styles.queueCard}>
              <div className={styles.queueHead}>
                <span>Queue</span>
                <span>{view.total} article{view.total === 1 ? '' : 's'} · {view.doneMinutes + view.remainingMinutes} min</span>
              </div>
              <ol className={styles.queue}>
                {view.rows.map((item, i) => {
                  const mins = parseMinutes(item.readTime);
                  cumulative += mins ?? 0;
                  const isDone = !view.remaining.includes(item);
                  const isCurrent = item.id === upNext.id;
                  const when = doneAt.current[item.id];
                  return (
                    <li key={item.id}
                      className={`${styles.queueRow} ${isDone ? styles.queueRowDone : ''} ${isCurrent ? styles.queueRowCurrent : ''}`}>
                      <span className={styles.queueNum} aria-hidden>{i + 1}</span>
                      <div className={styles.rowMain}>
                        <a className={styles.rowTitleLink} href={item.url} target="_blank" rel="noopener noreferrer"
                          onClick={e => { e.preventDefault(); openOriginal(item); }}>
                          <span className={styles.rowTitle}>{item.title}</span>
                        </a>
                        {isDone ? (
                          <span className={styles.rowMeta}>
                            Done {when ? relTime(new Date(when).toISOString()) : ''}
                            <span className={styles.rowSep}> · </span>
                            <button type="button" className={styles.rowLink} onClick={() => undo(item)}>Undo</button>
                            <span className={styles.rowSep}> · </span>
                            <button type="button" className={styles.rowLink} onClick={() => openComments(item)}>Comment</button>
                            <span className={styles.rowSep}> · </span>
                            <button type="button" className={styles.rowLink} onClick={() => writePost(item)}>Write a post</button>
                          </span>
                        ) : (
                          /* The phone has no pill column, so the length joins
                             the line in place of the age. */
                          <span className={styles.rowMeta}>
                            <span className={styles.rowMetaWide}>
                              {[item.source || 'Saved article', relSaved(item.savedAt), commentsLabel(counts[item.url])]
                                .filter(Boolean).join(' · ')}
                            </span>
                            <span className={styles.rowMetaNarrow}>
                              {[item.source || 'Saved article', mins != null ? `${mins} min` : '', commentsLabel(counts[item.url])]
                                .filter(Boolean).join(' · ')}
                            </span>
                          </span>
                        )}
                      </div>
                      {mins != null && <span className={styles.queueMin}>{mins} min</span>}
                      <span className={styles.queueCum}>{cumulative} min</span>
                      {isDone ? (
                        <span className={`${styles.queueCheck} ${styles.queueCheckOn}`} aria-hidden><CheckSmall /></span>
                      ) : (
                        <button type="button" className={styles.queueCheck} onClick={() => markDone(item)}
                          aria-label={`Mark done: ${item.title}`} title="Done">
                          <CheckSmall />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>

            <div className={styles.cleanupNarrow}>
              <CleanupCard items={stale} run={bulkArchive} />
            </div>
          </>
        ) : null}
      </div>

      <aside className={styles.rail}>
        <section className={`${styles.card} ${styles.keysCard}`}>
          <h2 className={styles.cardTitle}>Keyboard</h2>
          <ul className={styles.keys}>
            {[['J', 'Next article'], ['E', 'Done'], ['X', 'Remove without reading'], ['C', 'Comment'], ['S', 'Read later'], ['Enter', 'Open and read']].map(([k, label]) => (
              <li key={k}>
                <kbd className={styles.key}>{k}</kbd>
                <span className={styles.keyLabel}>{label}</span>
              </li>
            ))}
          </ul>
        </section>

        <WeekCard className={styles.weekInRail} counts={week.counts} total={week.total} note={WEEK_NOTE} />

        <div className={styles.cleanupWide}>
          <CleanupCard items={stale} run={bulkArchive} />
        </div>
      </aside>

      {toastEl}
      {readerEl}
    </div>
  );
}
