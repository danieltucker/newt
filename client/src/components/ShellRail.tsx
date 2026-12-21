import { ReactNode, useEffect, useRef, useState } from 'react';
import NewtMark from './NewtMark';
import styles from './ShellRail.module.css';
import { railPlaces, activeRailPlace } from '../utils/railPlaces';
import { useRailMarker } from '../hooks/useRailMarker';
import { accountMenuItems, ShellMenuItem } from '../utils/shellNav';

/**
 * The navigation rail: the app's face, where you can go, what you have kept,
 * and who you are.
 *
 * The Pond board redrew this column with four zones top to bottom:
 *
 *   Wordmark    the mark and the name - the sidebar is now the app's front
 *               door on desktop, so it opens the way a page should.
 *   Places      where you can go. Short, fixed; every row either navigates or
 *               opens a surface (Reading), never both - see railPlaces.
 *   Sites       what you follow: the favorite tiles, then the folders.
 *   You         your avatar and name - the account menu, opening upward -
 *               then the settings gear and, for admins, the shield.
 *
 * That last zone amends an old rule. The rail used to be content and nothing
 * else, with your account entirely in the avatar menu - a deliberate split
 * that kept destinations and identity out of each other's hair. The board
 * puts the face back at the foot of the column anyway, and it is right that
 * it does: a sidebar is a place people look for themselves. What did not move
 * is the discipline behind the rule - the footer is one entry point, and the
 * menu keeps every destination and the sign-out. See shellNav.
 *
 * Since v2.5.0 the footer IS the account menu: pressing your name opens it
 * upward (Profile, Settings, Admin, Sign out), and the avatar menu in the top
 * right is gone. Two menus of the same four rows, one in each corner, was one
 * too many, and the corner with your face and name in it is the one people
 * look in. The rail rides in the hamburger on a narrow screen, so the menu -
 * and the way out - goes wherever the rail goes.
 *
 * Pinned sits directly above the folders rather than above everything, because
 * favorites and folders are the same subject and reading them as one block is
 * what makes the rail scannable. It still outlives the tree changing with the
 * place - once Feed and Reading have their own trees, the sites group stays
 * where it is and the tree above it is what swaps.
 *
 * There is one presentation and no collapsed variant. A folded icons-only rail
 * was built and taken out again: it cost the folder list its names, the pinned
 * links their labels, and every affordance a second design - a flyout for
 * folders, a deck for pins, a hover-to-open for the column - none of which paid
 * for itself against simply having the rail there. If it comes back it comes
 * back on its own terms rather than as a squeeze of this one.
 */

interface Props {
  /** Adds the Ask row. Gated as the old avatar menu gated it. */
  hasModel?: boolean;
  /** Pathname, so the current place highlights. Not the full URL. */
  path: string;
  navigate: (to: string) => void;
  /** Opens the reading-list room. Its presence puts the Reading row there. */
  onOpenReading?: () => void;
  /** The pile's size, on the Reading row's shoulder. Hidden at zero. */
  readingCount?: number;

  /** The favorite tiles, at the head of the sites group. */
  pinned?: ReactNode;
  /** The folder tree. */
  tree?: ReactNode;
  /** What the sites group is called. */
  treeLabel?: string;

  /** Who you are, for the footer. Null or omitted while the account loads. */
  me?: {
    name: string;
    avatarUrl?: string | null;
    isAdmin?: boolean;
  } | null;
  /** The footer's presses: your profile, the settings, and the console. */
  onOpenProfile?: () => void;
  onOpenSettings?: () => void;
  onOpenAdmin?: () => void;
  /** Your handle, at the head of the account menu. */
  handle?: string;
  /** The menu's last row. Absent leaves the menu without a way out. */
  onSignOut?: () => void;

  /**
   * Called after any row is picked, so a drawer can dismiss itself. The column
   * passes nothing: there is no drawer to close, and navigating is the result.
   */
  onNavigated?: () => void;
}

// ── Icons ──
// One per place id. Kept here rather than in railPlaces because that file is
// the rule about which places exist and this is what they look like.
const PlaceIcon = ({ id }: { id: string }) => {
  const p = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (id) {
    case 'today':
      return <svg {...p}><path d="M4 11l8-7 8 7v9H4z" /></svg>;
    case 'reading':
      // The bookmark the whole reading list is named after - the same glyph
      // the phone tab bar carries, so the two doors look like one system.
      return <svg {...p}><path d="M6 4h12v17l-6-4-6 4z" /></svg>;
    case 'posts':
      return <svg {...p}><path d="M4 20l4-1 11-11-3-3L5 16z" /></svg>;
    case 'ask':
      // Centred at 12,12 like the others. Drawn from 3.5 to 17.5 it sat a
      // unit and a half high in a 24-unit box, which on a row of three icons
      // is the one that looks like it slipped.
      return <svg {...p}><path d="M12 5l1.9 5.1 5.1 1.9-5.1 1.9L12 19l-1.9-5.1L5 12l5.1-1.9z" /></svg>;
    case 'explore':
      // A compass: going out to look. The sparkle below was Explore's until
      // v2 and stayed with the AI feature when it became Ask.
      return <svg {...p}><circle cx="12" cy="12" r="8" /><path d="m15.2 8.8-1.9 4.5-4.5 1.9 1.9-4.5z" /></svg>;
    default:
      return <svg {...p}><circle cx="12" cy="12" r="7.5" /></svg>;
  }
};

const GearIcon = () => (
  <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55h.01a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z" />
  </svg>
);

const ShieldIcon = () => (
  <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
  </svg>
);

export default function ShellRail({
  hasModel, path, navigate, onOpenReading, readingCount,
  pinned, tree, treeLabel = 'Sites', me, onOpenProfile, onOpenSettings, onOpenAdmin, handle, onSignOut, onNavigated,
}: Props) {
  // ── The account menu ──
  // Opens upward from the footer, because the footer is the bottom of the
  // column and there is nowhere below it to open into. Closes on a pick, a
  // press anywhere outside it, and Escape (focus goes back to the trigger).
  const [menuOpen, setMenuOpen] = useState(false);
  const youRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    function onDown(e: MouseEvent) {
      if (youRef.current && !youRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { setMenuOpen(false); triggerRef.current?.focus(); }
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  function pick(item: ShellMenuItem) {
    setMenuOpen(false);
    switch (item.id) {
      case 'profile': onOpenProfile?.(); break;
      case 'settings': onOpenSettings?.(); break;
      case 'admin': onOpenAdmin?.(); break;
      case 'signout': onSignOut?.(); break;
    }
    onNavigated?.();
  }
  const menuItems = accountMenuItems({ isAdmin: me?.isAdmin }).filter(i => i.id !== 'signout' || !!onSignOut);

  const places = railPlaces({ hasModel, onOpenReading });
  const active = activeRailPlace(path);

  // The highlight rests on the place you are in and slides when you go
  // somewhere else. It does not follow the pointer - see useRailMarker.
  const placesRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const marker = useRailMarker({
    activeId: active,
    elementFor: id => rowRefs.current[id] ?? null,
    containerRef: placesRef,
    deps: [places.length],
  });

  function go(place: { href?: string; run?: () => void }) {
    if (place.run) place.run();
    else if (place.href) navigate(place.href);
    onNavigated?.();
  }

  return (
    <nav className={styles.rail} aria-label="Navigation">
      {/* ── The face ──
          A button now: the shell bar's wordmark steps aside at desktop widths
          (the rail owns it there), so this is the way home the bar used to be. */}
      <button type="button" className={styles.brand} onClick={() => navigate('/')} title="Newt - home">
        <NewtMark className={styles.brandMark} />
        <span className={styles.brandName}>newt</span>
      </button>

      {/* ── Places ── */}
      <div className={styles.places} ref={placesRef}>
        {/* Painted under the rows, so a row's own text and icon sit on top of it
            and inherit nothing from it. aria-hidden: the highlight repeats what
            aria-current already says. */}
        <span
          className={`${styles.lozenge} ${marker ? styles.lozengeOn : ''}`}
          style={marker ? { transform: `translateY(${marker.top}px)`, height: marker.height } : undefined}
          aria-hidden
        />
        {places.map(place => {
          const on = active === place.id;
          const count = place.id === 'reading' ? readingCount : undefined;
          return (
            <button
              key={place.id}
              ref={el => { rowRefs.current[place.id] = el; }}
              className={`${styles.row} ${on ? styles.rowOn : ''}`}
              onClick={() => go(place)}
              // A set of destinations, so the current one is the selected one -
              // `current` rather than `pressed`, which would say it is held down.
              aria-current={on ? 'page' : undefined}
            >
              <span className={styles.icon}><PlaceIcon id={place.id} /></span>
              <span className={styles.label}>{place.label}</span>
              {count != null && count > 0 && (
                <span className={styles.count}>{count > 99 ? '99+' : count}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* ── Sites: the favorite tiles and the folders, as one subject ──
          Two heads, the board's two words: what you star, then where the rest
          is filed. The folders head only exists when a tree exists to head. */}
      {(pinned || tree) && (
        <div className={styles.sites}>
          <div className={styles.zoneLabel}>{treeLabel}</div>
          {pinned && <div className={styles.pinned}>{pinned}</div>}
          {tree && (
            <>
              <div className={styles.zoneLabel}>Folders</div>
              <div className={styles.treeBody}>{tree}</div>
            </>
          )}
        </div>
      )}

      {/* ── You ──
          One entry point to yourself and, for admins, one to the console -
          see the note at the top about what amended what. The row is a button
          because the whole strip should be pressable; the shield breaks out as
          its own target so the two never share one. */}
      {me && (
        <div className={styles.you} ref={youRef}>
          {menuOpen && (
            <div className={styles.menu} role="menu" aria-label="Account">
              {handle && <div className={styles.menuHead}>@{handle}</div>}
              {menuItems.map(item => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  className={`${styles.menuItem} ${item.danger ? styles.menuItemDanger : ''}`}
                  onClick={() => pick(item)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
          <button
            ref={triggerRef}
            type="button"
            className={styles.youRow}
            onClick={() => setMenuOpen(o => !o)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="Your account"
          >
            {me.avatarUrl
              ? <img className={styles.avatarImg} src={me.avatarUrl} alt="" />
              : <span className={styles.avatarInit} aria-hidden>{(me.name.trim()[0] ?? '?').toUpperCase()}</span>}
            <span className={styles.youName}>{me.name}</span>
            <svg className={`${styles.youCaret} ${menuOpen ? styles.youCaretOpen : ''}`} width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M3 7.5 6 4.5 9 7.5" />
            </svg>
          </button>
          {onOpenSettings && (
            <button type="button" className={styles.shield} onClick={onOpenSettings} aria-label="Settings" title="Settings">
              <GearIcon />
            </button>
          )}
          {me.isAdmin && (
            <button type="button" className={styles.shield} onClick={onOpenAdmin} aria-label="Admin health">
              <ShieldIcon />
            </button>
          )}
        </div>
      )}
    </nav>
  );
}