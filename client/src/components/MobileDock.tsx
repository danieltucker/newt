import { ReactNode } from 'react';
import styles from './MobileDock.module.css';

// The phone dock: the app's bottom bar, in the shape an iOS app's is.
//
// On a phone the shell's controls were a scroll away from the thumb: the
// reading list and the favorites sat above the feed, the filters stuck under
// the shell bar, and the newt button floated in a corner over whatever the
// feed's bottom edge happened to be - and scrolling back up to any of them
// fought the magazine's pager for the gesture, because on a phone the cards
// scroll inside the pager's own port and the window barely moves at all.
// The dock puts them where the thumb already is.
//
// Two of the three are always there: the newt button (moved out of its
// corner, not copied - one instance, one place) and the … that holds the
// feed's whole filter bar in a sheet above the dock. The reading list is the
// one that animates: its launcher in the page is the place it belongs while
// you're at the top, and once that has scrolled away the button takes it
// over, in, with a slide - the control arriving where it was promised to.
interface Props {
  /** Articles on the reading-list pile, for the button's badge. */
  rlCount: number;
  /** The reader has moved away from the top of the page: animate the button in. */
  rlIn: boolean;
  onOpenReadingList: () => void;
  /** The filter sheet is open - the … wears its state. */
  filtersOpen: boolean;
  onToggleFilters: () => void;
  /** False when the feed is switched off in settings: there is nothing to
   *  filter, so the … that would open its filters is not drawn at all. */
  showFilters: boolean;
  /** The newt button, hosted here instead of floating in a corner. */
  newt: ReactNode;
}

// The same bookmark the Save pills carry: the reading list is made of saved
// articles, and the dock's button opens it.
const StackIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
  </svg>
);

const MoreIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <circle cx="5" cy="12" r="1.9" />
    <circle cx="12" cy="12" r="1.9" />
    <circle cx="19" cy="12" r="1.9" />
  </svg>
);

// The silhouette: two ovals on a glass capsule, and the newt's disc riding
// centred over them, bigger than either, its edge casting onto the capsules'
// surface - so each oval reads as coming out from behind the disc rather than
// as a peer beside it. The capsule is exactly as wide as what is in it.
export default function MobileDock({ rlCount, rlIn, onOpenReadingList, filtersOpen, onToggleFilters, showFilters, newt }: Props) {
  return (
    <div className={styles.dock}>
      <button
        type="button"
        className={`${styles.side} ${styles.listBtn} ${rlIn ? styles.listIn : ''}`}
        onClick={onOpenReadingList}
        aria-label={`Open reading list - ${rlCount} article${rlCount === 1 ? '' : 's'} waiting`}
        // While it is animated out the button is not there to press, and a
        // control that is not there should not answer to the tab key either.
        tabIndex={rlIn ? 0 : -1}
      >
        <StackIcon />
        {rlCount > 0 && <span className={styles.listCount}>{rlCount}</span>}
      </button>

      {/* The centre disc sits above the ovals' inner ends (z-index below),
          which is the whole trick of "coming out from behind": their caps
          slide under it and its shadow falls on them. */}
      <div className={styles.center}>{newt}</div>

      {showFilters && (
        <button
          type="button"
          className={`${styles.side} ${styles.moreBtn} ${filtersOpen ? styles.moreOn : ''}`}
          onClick={onToggleFilters}
          aria-label="Feed filters and layout"
          aria-expanded={filtersOpen}
          title="Filters"
        >
          <MoreIcon />
        </button>
      )}
    </div>
  );
}
