import { useEffect } from 'react';
import NewtMark from './NewtMark';
import styles from './MobileDock.module.css';

/*
 * ── The phone dock: one circle that opens into a pill of doors ──
 *
 * The shape is borrowed from the apps that do this best: collapsed it is a
 * single floating circle - the newt's mark - and one tap expands it into a
 * rounded pill of labelled destinations, icon over text the way a tab bar
 * carries them. Pick a destination and it performs and folds away; tap the
 * cap, the page, or press Escape and it folds too. Scroll away from the top
 * of the page and it folds, because an expanded pill sitting over the cards
 * you are reading is covering the thing you came for.
 *
 * What is in the pill is not the dock's decision: the destinations are the
 * doors appropriate to where the reader is, and the shell decides them (see
 * dockItems in NewTabPage). The dock is deliberately dumb about them - a
 * list of items, each an icon, a label and a press - because the same
 * circle means different things on the feed, on the ask page, over a
 * comment, and inside the reading list.
 */

export type DockIconName = 'notes' | 'bookmark' | 'funnel' | 'spark' | 'feed';

export interface DockItem {
  key: string;
  label: string;
  icon: DockIconName;
  onClick: () => void;
  /** Straddles the item's top-right corner: the reading list's pile count. */
  badge?: number;
}

interface Props {
  open: boolean;
  onToggle: () => void;
  /** The pile's count for the collapsed circle's shoulder badge. */
  pileCount?: number;
  items: DockItem[];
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

const FeedIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3 10.5L12 3l9 7.5" />
    <path d="M5 9.5V21h14V9.5" />
  </svg>
);

const ICONS: Record<DockIconName, () => ReturnType<typeof NoteIcon>> = {
  notes: NoteIcon,
  bookmark: BookmarkIcon,
  funnel: FunnelIcon,
  spark: SparkIcon,
  feed: FeedIcon,
};

const XIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.4" strokeLinecap="round" aria-hidden>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

export default function MobileDock({ open, onToggle, pileCount, items }: Props) {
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
        {/* The track that morphs: destinations and cap, clipped to the circle
            when closed. The badge lives OUTSIDE it, on the dock itself - a
            badge straddling the circle's edge is the design, and a clipping
            ancestor would cut it in half. */}
        <div className={styles.clip}>
          {/* The cap leads the row because it IS the circle: collapsed - the
              dock's only other form - this same button is the whole control,
              wearing the newt's mark, and open it holds the pinned edge while
              the destinations unroll to its right. Leading here is what keeps
              the pressed thing under the thumb through the morph; when the
              dock hung on the right edge this slot was the row's LAST child,
              playing the same anchor role from the other corner. */}
          <button
            type="button"
            className={styles.cap}
            onClick={onToggle}
            aria-label={open ? 'Close the dock' : 'Open the dock'}
            aria-expanded={open}
          >
            {open ? <XIcon /> : <NewtMark className={styles.mark} />}
          </button>

          <div className={styles.items}>
            {items.map(item => {
              const Icon = ICONS[item.icon];
              return (
                <button
                  key={item.key}
                  type="button"
                  className={styles.item}
                  onClick={pick(item.onClick)}
                >
                  <Icon />
                  <span className={styles.itemLabel}>{item.label}</span>
                  {item.badge != null && item.badge > 0 && (
                    <span className={styles.itemBadge}>{item.badge}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* The pile's count on the cap's shoulder while the dock is a circle -
            the one glance the collapsed form is for. Open, the reading-list
            item carries its own. */}
        {!open && pileCount != null && pileCount > 0 && (
          <span className={styles.badge}>{pileCount}</span>
        )}
      </div>
    </>
  );
}
