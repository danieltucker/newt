import styles from './PondTabBar.module.css';

/*
 * ── The phone tab bar: five doors, always there ──
 *
 * It replaces the dock (one circle that opened into a pill of context-chosen
 * doors). The brand review was blunt about why: a floating bubble and a pop-up
 * toolbar meant the way around the app was itself something to find. A tab bar
 * is never hidden behind a tap - it sits at the bottom of the screen like the
 * furniture it is, and what changes as you move is which label wears fern.
 *
 * Today · Sources · (Ask) · Reading · Posts. Ask is the one ember thing on the
 * bar, because the sheet reserves ember for the action, and it disappears with
 * every other AI affordance when no model is connected.
 *
 * This component is dumb about all of it, same as the dock was: slots in, an
 * active id, presses out. The shell decides which door is lit and where each
 * one goes - including the awkward ones, like Today having to close the reading
 * list room before navigating, because the room lives over the feed.
 *
 * What stays from the dock: the zone contract. --dock-h is published on :root
 * exactly as MobileDock published it (same 64px), so the reading list's sheet
 * and the feed's bottom padding - both of which stop above this strip - keep
 * working untouched. See ReadingList.module.css and NewTabPage.module.css.
 */

export type PondTabId = 'today' | 'sources' | 'reading' | 'posts';

interface Props {
  /** Which door is lit, or null when none of them names where you are. */
  active: PondTabId | null;
  onToday: () => void;
  onSources: () => void;
  onReading: () => void;
  onPosts: () => void;
  /** Omitted entirely when no model is connected: four slots, no ember. */
  onAsk?: () => void;
  /** The pile's size, on the Reading slot's shoulder. Hidden at zero. */
  readingCount?: number;
}

// Icons at the design's stroke weight, drawn from the artboards: a house, a
// compass (going out to look at sources), a bookmark, a pen. The Ask sparkle
// is filled rather than stroked - it rides on the ember fill and reads as the
// one solid mark on the bar.
const P = {
  width: 22,
  height: 22,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

const HomeIcon = () => <svg {...P}><path d="M4 11l8-7 8 7v9H4z" /></svg>;
const SourcesIcon = () => <svg {...P}><circle cx="12" cy="12" r="9" /><path d="M15.5 8.5l-2 5-5 2 2-5z" /></svg>;
const BookmarkIcon = () => <svg {...P}><path d="M6 4h12v17l-6-4-6 4z" /></svg>;
const PenIcon = () => <svg {...P}><path d="M4 20l4-1 11-11-3-3L5 16z" /></svg>;
const NotesIcon = () => <svg {...P}><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /></svg>;

const SparkIcon = () => (
  <svg width={24} height={24} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M12 3l2.2 6.3L21 12l-6.8 2.7L12 21l-2.2-6.3L3 12l6.8-2.7z" />
  </svg>
);

interface SlotProps {
  id: PondTabId;
  label: string;
  active: boolean;
  onPress: () => void;
  icon: () => ReturnType<typeof HomeIcon>;
  badge?: number;
}

function Slot({ id, label, active, onPress, icon: Icon, badge }: SlotProps) {
  return (
    <button
      type="button"
      className={`${styles.slot} ${active ? styles.slotOn : ''}`}
      onClick={onPress}
      // `current`, not `pressed`: this is the door you came through, held down
      // nothing. The artboard lights the label; the class does the lighting.
      aria-current={active ? 'page' : undefined}
      data-tab={id}
    >
      <span className={styles.icon}>
        <Icon />
        {badge != null && badge > 0 && <span className={styles.badge}>{badge > 99 ? '99+' : badge}</span>}
      </span>
      <span className={styles.label}>{label}</span>
    </button>
  );
}

export default function PondTabBar({ active, onToday, onSources, onReading, onPosts, onAsk, readingCount }: Props) {
  return (
    <nav aria-label="Main" className={styles.bar}>
      <Slot id="today" label="Today" active={active === 'today'} onPress={onToday} icon={HomeIcon} />
      <Slot id="sources" label="Notes" active={active === 'sources'} onPress={onSources} icon={NotesIcon} />
      {onAsk && (
        <button type="button" className={styles.fab} onClick={onAsk} aria-label="Ask">
          <SparkIcon />
        </button>
      )}
      <Slot id="reading" label="Reading" active={active === 'reading'} onPress={onReading} icon={BookmarkIcon} badge={readingCount} />
      <Slot id="posts" label="Posts" active={active === 'posts'} onPress={onPosts} icon={PenIcon} />
    </nav>
  );
}