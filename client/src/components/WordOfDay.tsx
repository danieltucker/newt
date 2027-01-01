import { createContext, useContext, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { apiGet } from '../services/api';
import { recordOpen } from '../services/articleOpens';
import { agoLabel } from '../utils/feedTime';
import { shareTextOrCopy } from '../utils/share';
import { pastWords, wordOfDay, type Word } from '../utils/wordOfDay';
import { BookmarkIcon } from './TodayViews';
import CloseButton from './CloseButton';
import styles from './WordOfDay.module.css';

/*
 * ── The word of the day ──
 *
 * A card in Today's rail on a wide screen; one line under the greeting where
 * there is no rail. Both open the same sheet, which has everything: what the
 * word means, where it comes from, the reader's own feeds using it, and the
 * words before it.
 */

export interface WordNotes {
  /** Titles of the reader's notes, lower-cased, to the note's id. */
  saved: ReadonlyMap<string, string>;
  onSave: (word: Word, sighting: Sighting | null) => Promise<void>;
  onOpen: (noteId: string) => void;
}

/**
 * The notes, by context rather than by prop: the card is drawn inside the
 * memoized feed, and a prop that changes with every notes autosave would redraw
 * all of it while somebody is typing.
 */
export const WordNotesContext = createContext<WordNotes>({
  saved: new Map(), onSave: () => Promise.reject(new Error('no notes')), onOpen: () => {},
});

/** A sentence from the reader's feeds that uses the word. See lib/wordSighting. */
export interface Sighting {
  before: string;
  match: string;
  after: string;
  title: string;
  url: string;
  source: string;
  pubDate: string | null;
}

// Asked once per word for the life of the page; the card and the sheet share it.
const sightings = new Map<string, Promise<Sighting | null>>();

function useSighting(word: string): Sighting | null {
  const [found, setFound] = useState<{ word: string; sighting: Sighting | null } | null>(null);
  useEffect(() => {
    let live = true;
    let ask = sightings.get(word);
    if (!ask) {
      ask = apiGet<{ sighting: Sighting | null }>(`/api/v1/feeds/word?w=${encodeURIComponent(word)}`).then(r => r.sighting ?? null);
      sightings.set(word, ask);
      // A failed ask is not an answer: the next mount tries again.
      ask.catch(() => sightings.delete(word));
    }
    ask.then(sighting => { if (live) setFound({ word, sighting }); }).catch(() => {});
    return () => { live = false; };
  }, [word]);
  return found?.word === word ? found.sighting : null;
}

/** Today, kept true for a tab left open past midnight. */
function useToday(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const check = () => setNow(was => {
      const d = new Date();
      return d.toDateString() === was.toDateString() ? was : d;
    });
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, []);
  return now;
}

const CAN_SPEAK = typeof window !== 'undefined' && 'speechSynthesis' in window;

function SayButton({ word }: { word: string }) {
  if (!CAN_SPEAK) return null;
  return (
    <button
      type="button"
      className={styles.iconBtn}
      aria-label={`Hear ${word}`}
      title="Hear it"
      onClick={() => {
        const u = new SpeechSynthesisUtterance(word);
        u.lang = 'en-US';
        u.rate = 0.85;
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
      }}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M11 5 6 9H3v6h3l5 4z" /><path d="M15.5 9a4 4 0 0 1 0 6" /><path d="M18.5 6.5a8 8 0 0 1 0 11" />
      </svg>
    </button>
  );
}

/** Keep the word as a note, or go to the note it already is. */
function useSave(word: Word, sighting: Sighting | null, onLeave?: () => void) {
  const notes = useContext(WordNotesContext);
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle');
  useEffect(() => setState('idle'), [word]);
  const noteId = notes.saved.get(word.word);
  const press = async () => {
    if (noteId) { onLeave?.(); notes.onOpen(noteId); return; }
    if (state === 'saving') return;
    setState('saving');
    try { await notes.onSave(word, sighting); setState('idle'); } catch { setState('failed'); }
  };
  const label = noteId ? 'Saved · Open note' : state === 'saving' ? 'Saving…' : state === 'failed' ? 'Couldn’t save · Try again' : 'Save to Notes';
  return { saved: !!noteId, label, press };
}

function SightingBlock({ s }: { s: Sighting }) {
  const today = !!s.pubDate && new Date(s.pubDate).toDateString() === new Date().toDateString();
  return (
    <div className={styles.section}>
      <div className={styles.label}>{today ? 'In your feeds today' : 'In your feeds this week'}</div>
      <p className={styles.quote}>{s.before}<mark className={styles.mark}>{s.match}</mark>{s.after}</p>
      <a className={styles.from} href={s.url} target="_blank" rel="noopener noreferrer" onClick={() => recordOpen(s.url)}>
        {[s.title, s.source, today ? null : agoLabel(s.pubDate)].filter(Boolean).join(' · ')}
      </a>
    </div>
  );
}

function OriginBlock({ word }: { word: Word }) {
  return (
    <div className={styles.section}>
      <div className={styles.label}>Where it comes from</div>
      <p className={styles.quote}>{word.origin}</p>
    </div>
  );
}

/** In Today's rail, on a wide screen. */
export function WordCard() {
  const now = useToday();
  const word = wordOfDay(now);
  const sighting = useSighting(word.word);
  const save = useSave(word, sighting);
  const [open, setOpen] = useState(false);
  return (
    <section className={styles.card} aria-label="Word of the day">
      <div className={styles.head}>
        <span className={styles.label}>Word of the day</span>
        <span className={styles.icons}>
          <SayButton word={word.word} />
          <button
            type="button"
            className={`${styles.iconBtn} ${save.saved ? styles.iconOn : ''}`}
            onClick={save.press}
            aria-label={save.label}
            title={save.label}
          >
            <BookmarkIcon filled={save.saved} />
          </button>
        </span>
      </div>
      <button type="button" className={styles.cardWord} onClick={() => setOpen(true)} aria-haspopup="dialog" title="More about this word">
        {word.word}
      </button>
      <div className={styles.say}>{word.say} · {word.part}</div>
      <p className={styles.meaning}>{word.meaning}</p>
      {sighting ? <SightingBlock s={sighting} /> : <OriginBlock word={word} />}
      {open && <WordSheet now={now} onClose={() => setOpen(false)} />}
    </section>
  );
}

/** Under the greeting, where there is no rail. */
export function WordLine() {
  const now = useToday();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.line} onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span>Word of the day</span>
        <span className={styles.lineWord}>{wordOfDay(now).word}</span>
        <Chevron />
      </button>
      {open && <WordSheet now={now} onClose={() => setOpen(false)} />}
    </>
  );
}

function Chevron({ back }: { back?: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={back ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6'} />
    </svg>
  );
}

const PAST_DAYS = 30;
const DRAG_CLOSE = 90;

/** Up from the foot of a phone, in the middle of anything wider. */
function WordSheet({ now, onClose }: { now: Date; onClose: () => void }) {
  const today = wordOfDay(now);
  // null is today's word; a date is one picked from the past words.
  const [picked, setPicked] = useState<{ date: Date; word: Word } | null>(null);
  const [listing, setListing] = useState(false);
  const [note, setNote] = useState('');
  const word = picked?.word ?? today;
  const sighting = useSighting(word.word);
  const save = useSave(word, sighting, onClose);
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panelRef.current?.focus({ preventScroll: true });
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); return; }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const stops = panelRef.current.querySelectorAll<HTMLElement>('button, a[href]');
      const first = stops[0];
      const last = stops[stops.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === panelRef.current)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first?.focus(); }
    }
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      if (CAN_SPEAK) window.speechSynthesis.cancel();
      before?.focus({ preventScroll: true });
    };
  }, []);

  // The press that changed the view was in the view that has gone.
  const show = (next: { listing: boolean; picked: { date: Date; word: Word } | null }) => {
    setListing(next.listing);
    setPicked(next.picked);
    setNote('');
    bodyRef.current?.scrollTo({ top: 0 });
    panelRef.current?.focus({ preventScroll: true });
  };

  // ── Dragged down by its handle ──
  const drag = useRef<{ id: number; y: number } | null>(null);
  const [dy, setDy] = useState(0);
  const grab = {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'mouse') return;
      drag.current = { id: e.pointerId, y: e.clientY };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (drag.current?.id === e.pointerId) setDy(Math.max(0, e.clientY - drag.current.y));
    },
    onPointerUp: () => { drag.current = null; if (dy > DRAG_CLOSE) onClose(); else setDy(0); },
    onPointerCancel: () => { drag.current = null; setDy(0); },
  };

  async function share() {
    const outcome = await shareTextOrCopy(word.word, `${word.word} (${word.say}, ${word.part}): ${word.meaning}`);
    if (outcome === 'copied') setNote('Copied');
  }

  return createPortal(
    <div className={styles.backdrop} onClick={onClose}>
      <div
        ref={panelRef}
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label={listing ? 'Past words' : `Word of the day: ${word.word}`}
        tabIndex={-1}
        style={dy ? { transform: `translateY(${dy}px)`, transition: 'none' } : undefined}
        onClick={e => e.stopPropagation()}
      >
        <div className={styles.handle} aria-hidden {...grab}><span /></div>
        <div className={styles.sheetHead}>
          {listing || picked ? (
            <button type="button" className={styles.back} onClick={() => show({ listing: !listing, picked: null })}>
              <Chevron back /> {listing ? 'Today’s word' : 'Past words'}
            </button>
          ) : <span className={styles.label}>Word of the day</span>}
          <span className={styles.icons}>
            <span className={styles.copied} role="status">{note}</span>
            {!listing && (
              <button type="button" className={styles.iconBtn} onClick={share} aria-label={`Share ${word.word}`} title="Share">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M12 3v12" /><path d="M8 7l4-4 4 4" /><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
                </svg>
              </button>
            )}
            <CloseButton onClick={onClose} />
          </span>
        </div>

        <div className={styles.sheetBody} ref={bodyRef}>
          {listing ? (
            <ul className={styles.past}>
              {pastWords(now, PAST_DAYS).map(p => (
                <li key={p.date.getTime()}>
                  <button type="button" className={styles.pastRow} onClick={() => show({ listing: false, picked: p })}>
                    <span className={styles.pastDate}>{p.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
                    <span>
                      <span className={styles.pastWord}>{p.word.word}</span>
                      <span className={styles.pastMeaning}>{p.word.meaning}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <>
              <div className={styles.sheetWordRow}>
                <h2 className={styles.sheetWord}>{word.word}</h2>
                <SayButton word={word.word} />
              </div>
              <div className={styles.say}>{word.say} · {word.part}</div>
              <p className={styles.sheetMeaning}>{word.meaning}</p>
              {sighting && <SightingBlock s={sighting} />}
              <OriginBlock word={word} />
              <button type="button" className={styles.saveBtn} onClick={save.press}>
                <BookmarkIcon filled={save.saved} /> {save.label}
              </button>
              {!picked && (
                <button type="button" className={styles.pastBtn} onClick={() => show({ listing: true, picked: null })}>
                  Past words
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
