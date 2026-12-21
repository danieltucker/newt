import useSlidingThumb from '../hooks/useSlidingThumb';
import styles from './LayoutSwitch.module.css';

export type LayoutOption<T extends string> = {
  value: T;
  title: string;
  icon: React.ReactNode;
};

export function ListIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <path d="M1.5 3h11M1.5 7h11M1.5 11h11" />
    </svg>
  );
}

export function CardsIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4">
      <rect x="1" y="1" width="5.2" height="5.2" rx="1.2" />
      <rect x="7.8" y="1" width="5.2" height="5.2" rx="1.2" />
      <rect x="1" y="7.8" width="5.2" height="5.2" rx="1.2" />
      <rect x="7.8" y="7.8" width="5.2" height="5.2" rx="1.2" />
    </svg>
  );
}

export function MagazineIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
      <rect x="1" y="1" width="7.4" height="6" rx="1.2" />
      <path d="M10.8 1.5h2.2M10.8 4h2.2M10.8 6.5h2.2" strokeWidth="1.6" />
      <rect x="1" y="9.4" width="12" height="3.6" rx="1.2" />
    </svg>
  );
}

// ── Pond feed-style icons ──
// Two more shapes for the redesigned switcher, drawn in the same 14-unit
// vocabulary: Mosaic is the two-column picture grid, Timeline a rail with the
// stops hanging off it. Cards and Headlines keep CardsIcon and ListIcon -
// four squares and three lines were already saying those words.
export function MosaicIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4">
      <rect x="1" y="1" width="5.2" height="7.4" rx="1.2" />
      <rect x="7.8" y="1" width="5.2" height="4.6" rx="1.2" />
      <rect x="1" y="10" width="5.2" height="3" rx="1.2" />
      <rect x="7.8" y="7.2" width="5.2" height="5.8" rx="1.2" />
    </svg>
  );
}

export function TimelineIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
      <path d="M3 1.5v11" />
      <circle cx="3" cy="4" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="3" cy="9.5" r="1.1" fill="currentColor" stroke="none" />
      <path d="M6 4h6.5M6 9.5h4.5" />
    </svg>
  );
}

// The desktop pair: Reader is one frame divided - list beside the story;
// Paper is a masthead over its columns.
export function ReaderIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4">
      <rect x="1.5" y="1.5" width="11" height="11" rx="1.6" />
      <path d="M5.5 1.5v11" />
    </svg>
  );
}

export function PaperIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
      <rect x="1.5" y="1.5" width="11" height="11" rx="1.6" />
      <path d="M3.5 4.5h7M3.5 7h3.5M3.5 9.5h3.5M9.5 7v3" />
    </svg>
  );
}

interface Props<T extends string> {
  value: T;
  options: LayoutOption<T>[];
  onChange: (value: T) => void;
  label?: string;
  /** Print each option's name beside its icon - Today's switcher under the
      greeting. The names hide again on a phone (see the stylesheet), leaving
      the icons and their tooltips. */
  labeled?: boolean;
}

export default function LayoutSwitch<T extends string>({ value, options, onChange, label = 'Layout', labeled = false }: Props<T>) {
  const { trackRef, setItem, thumbProps } = useSlidingThumb(value);

  return (
    <div className={`${styles.switch} ${labeled ? styles.labeled : ''}`} role="group" aria-label={label} ref={trackRef}>
      {/* The selection itself, as one box that moves between the segments
          rather than a fill that jumps from one to the next. */}
      <span className={styles.thumb} {...thumbProps} />
      {options.map(o => (
        <button
          key={o.value}
          ref={setItem(o.value)}
          type="button"
          title={o.title}
          aria-pressed={value === o.value}
          className={`${styles.btn} ${value === o.value ? styles.active : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.icon}
          {labeled && <span className={styles.lbl}>{o.title}</span>}
        </button>
      ))}
    </div>
  );
}
