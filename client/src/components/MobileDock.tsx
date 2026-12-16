import { useEffect } from 'react';
import NewtMark from './NewtMark';
import styles from './MobileDock.module.css';

/*
 * ── The phone dock: one circle that opens into a pill ──
 *
 * The shape is borrowed from the apps that do this best (see the Reddit tab
 * bar): collapsed it is a single floating circle - the newt's mark, with the
 * reading list's count straddling its shoulder - and one tap expands it into
 * a labelled pill: Notes, Reading list, Filters, and Ask when a model is
 * connected. Pick a destination and it performs and folds away; tap the cap,
 * the page, or press Escape and it folds too. Scroll away from the top of the
 * page and it folds, because an expanded pill sitting over the cards you are
 * reading is covering the thing you came for.
 *
 * The circle is also why the old three-button composition is gone: an oval
 * tucked behind a disc reads as jewellery in a screenshot and as a target
 * you have to aim at with a thumb. One thing, opened deliberately, is a
 * thing you can find again without looking.
 *
 * The newt button's own menu does not live here any more - on a phone it
 * does not exist: Notes and New note were its only two rows, and both are
 * destinations now, reached from the pill instead of from a popover that
 * collided with the keyboard. Ask keeps its own entrance (the cards' caret
 * and the ask page), and the pill carries it too when there is a model to
 * talk to.
 */

interface Props {
  open: boolean;
  onToggle: () => void;
  /** Articles on the reading-list pile, for the cap's badge and the row's. */
  rlCount: number;
  onOpenReadingList: () => void;
  onOpenNotes: () => void;
  /** Absent when the feed is switched off in settings: there is nothing to
   *  filter, so the destination is not drawn. */
  onOpenFilters?: () => void;
  /** Absent when no model is connected: the Ask destination is not drawn. */
  onOpenAsk?: () => void;
}

const NoteIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <path d="M14 2v6h6M9 13h6M9 17h4" />
  </svg>
);

const BookmarkIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
  </svg>
);

const FunnelIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3 5h18M6 12h12M10 19h4" />
  </svg>
);

const SparkIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
  </svg>
);

const XIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.4" strokeLinecap="round" aria-hidden>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

export default function MobileDock({ open, onToggle, rlCount, onOpenReadingList, onOpenNotes, onOpenFilters, onOpenAsk }: Props) {
  // A destination performs and then folds: the pill is a doorway, not a room
  // you live in. Opening the thing it opens is the whole press.
  const pick = (fn: () => void) => () => { fn(); onToggle(); };

  // Escape folds it, the way every other overlay in the app answers Escape.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onToggle();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onToggle]);

  return (
    <>
      {/* The page around an open pill answers to a tap by folding it, so the
          pill never traps the reader under it. Transparent on purpose: it is
          a gesture surface, not a dim. */}
      {open && <div className={styles.catcher} onClick={onToggle} aria-hidden />}

      <div className={`${styles.dock} ${open ? styles.open : ''}`}>
        {/* The track that morphs: cap and destinations, clipped to the
            circle when closed. The badge lives OUTSIDE it, on the dock
            itself - a badge straddling the circle's edge is the design, and
            a clipping ancestor would cut it in half. */}
        <div className={styles.clip}>
          <div className={styles.items}>
            <button type="button" className={styles.item} onClick={pick(onOpenNotes)}>
              <NoteIcon />
              <span className={styles.itemLabel}>Notes</span>
            </button>
            <button type="button" className={styles.item} onClick={pick(onOpenReadingList)}>
              <BookmarkIcon />
              <span className={styles.itemLabel}>Reading list</span>
              {rlCount > 0 && <span className={styles.itemBadge}>{rlCount}</span>}
            </button>
            {onOpenFilters && (
            <button type="button" className={styles.item} onClick={pick(onOpenFilters)}>
              <FunnelIcon />
              <span className={styles.itemLabel}>Filters</span>
            </button>
            )}
            {onOpenAsk && (
            <button type="button" className={styles.item} onClick={pick(onOpenAsk)}>
              <SparkIcon />
              <span className={styles.itemLabel}>Ask</span>
            </button>
            )}
          </div>

          {/* The close button, last in the row: destinations first, the way
              the row reads left to right, and the way out at the end of it.
              Collapsed - the dock's only other form - this same button is the
              circle itself, wearing the newt's mark. */}
          <button
            type="button"
            className={styles.cap}
            onClick={onToggle}
            aria-label={open ? 'Close the dock' : 'Open the dock - notes, reading list, filters'}
            aria-expanded={open}
          >
            {open ? <XIcon /> : <NewtMark className={styles.mark} />}
          </button>
        </div>

        {/* The pile's count, on the cap's shoulder while the dock is a circle
            - the one glance the collapsed form is for. Open, the reading-list
            row carries its own. */}
        {!open && rlCount > 0 && <span className={styles.badge}>{rlCount}</span>}
      </div>
    </>
  );
}
