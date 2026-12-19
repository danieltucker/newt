import { useEffect, useRef } from 'react';
import { FEED_STYLES, FEED_STYLE_META, type FeedStyle } from '../utils/feedStyle';
import type { FeedAppearancePatch } from './FeedPanel';
import styles from './FeedStyleSheet.module.css';

/*
 * ── "How should it read?" ──
 *
 * The board's bottom sheet for everything about the river's shape that isn't
 * one of the four quick icons in the strip: the style picked from a 2x2 of
 * wireframe cards, the density, and the three switches - images, read-dimming,
 * grouping same-source runs. Nothing here is committed by a tap: every control
 * writes through immediately (the picker shows state, not a proposal), which
 * is why the sheet has no Save button and the board gave it none.
 *
 * It is a sheet on a phone and a centred card on a wide screen - same DOM, one
 * media query - because the content wants to sit under the thumb at 390px and
 * beside the cursor at 1280. Escape, the backdrop, and the corner cross all
 * close it; opening moves focus inside, closing hands nothing back (the
 * trigger re-renders around it and keyboard users tab from the top regardless,
 * which matches how the app's other overlays behave).
 */

interface Props {
  open: boolean;
  onClose: () => void;
  style: FeedStyle;
  density: 'comfortable' | 'compact';
  showImages: boolean;
  dimRead: boolean;
  groupSource: boolean;
  onChange: (patch: FeedAppearancePatch) => void;
}

// The little wireframes the board draws inside each style card: grey bars
// standing in for words and pictures, arranged the way each shape arranges
// them. Divs, not SVG - they are decoration describing layout, ten pixels of
// intent each.
function Wireframe({ style }: { style: FeedStyle }) {
  if (style === 'cards') {
    return (
      <div className={styles.wf} aria-hidden>
        <span className={`${styles.wfBar} ${styles.wfBlock}`} />
        <span className={`${styles.wfBar} ${styles.wfLineWide}`} />
        <span className={`${styles.wfBar} ${styles.wfLineHalf}`} />
      </div>
    );
  }
  if (style === 'headlines') {
    return (
      <div className={styles.wf} aria-hidden>
        <span className={`${styles.wfBar} ${styles.wfLineFull}`} />
        <span className={`${styles.wfBar} ${styles.wfLine70}`} />
        <span className={`${styles.wfBar} ${styles.wfLineFull}`} />
        <span className={`${styles.wfBar} ${styles.wfLine60}`} />
        <span className={`${styles.wfBar} ${styles.wfLine80}`} />
      </div>
    );
  }
  if (style === 'mosaic') {
    return (
      <div className={`${styles.wf} ${styles.wfCols}`} aria-hidden>
        <div>
          <span className={`${styles.wfBar} ${styles.wfBlock}`} />
          <span className={`${styles.wfBar} ${styles.wfBlockSmall}`} />
        </div>
        <div>
          <span className={`${styles.wfBar} ${styles.wfBlockSmall}`} />
          <span className={`${styles.wfBar} ${styles.wfBlock}`} />
        </div>
      </div>
    );
  }
  if (style === 'reader') {
    return (
      <div className={`${styles.wf} ${styles.wfCols}`} aria-hidden>
        <div>
          <span className={`${styles.wfBar} ${styles.wfLineFull}`} />
          <span className={`${styles.wfBar} ${styles.wfLine70}`} />
          <span className={`${styles.wfBar} ${styles.wfLine85}`} />
          <span className={`${styles.wfBar} ${styles.wfLine60}`} />
        </div>
        <div>
          <span className={`${styles.wfBar} ${styles.wfBlock}`} />
          <span className={`${styles.wfBar} ${styles.wfLine90}`} />
          <span className={`${styles.wfBar} ${styles.wfLine70}`} />
        </div>
      </div>
    );
  }
  if (style === 'paper') {
    return (
      <div className={styles.wf} aria-hidden>
        <span className={`${styles.wfBar} ${styles.wfLineFull} ${styles.wfMast}`} />
        <div className={styles.wfCols}>
          <span className={`${styles.wfBar} ${styles.wfBlock}`} />
          <div>
            <span className={`${styles.wfBar} ${styles.wfLine90}`} />
            <span className={`${styles.wfBar} ${styles.wfLine70}`} />
            <span className={`${styles.wfBar} ${styles.wfLine85}`} />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className={`${styles.wf} ${styles.wfCols}`} aria-hidden>
      <span className={styles.wfRail} />
      <div className={styles.wfCol}>
        <span className={`${styles.wfBar} ${styles.wfLine90}`} />
        <span className={`${styles.wfBar} ${styles.wfLine70}`} />
        <span className={`${styles.wfBar} ${styles.wfLine85}`} />
        <span className={`${styles.wfBar} ${styles.wfLine60}`} />
      </div>
    </div>
  );
}

function ToggleRow({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <div className={styles.toggleRow}>
      <span className={styles.toggleLabel}>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        className={`${styles.switch} ${on ? styles.switchOn : ''}`}
        onClick={onToggle}
      >
        <span className={styles.knob} />
      </button>
    </div>
  );
}

export default function FeedStyleSheet({ open, onClose, style, density, showImages, dimRead, groupSource, onChange }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="How should it read?"
        tabIndex={-1}
        className={styles.sheet}
        onClick={e => e.stopPropagation()}
      >
        <span className={styles.handle} aria-hidden />
        <button type="button" className={styles.close} onClick={onClose} aria-label="Close">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>

        <h2 className={styles.title}>How should it read?</h2>

        <div className={styles.grid} role="group" aria-label="Feed style">
          {FEED_STYLES.map(s => {
            const meta = FEED_STYLE_META[s];
            const on = style === s;
            return (
              <button
                key={s}
                type="button"
                aria-pressed={on}
                className={`${styles.styleCard} ${on ? styles.styleOn : ''}`}
                onClick={() => onChange({ feedStyle: s })}
              >
                <Wireframe style={s} />
                <span className={styles.styleName}>{meta.name}</span>
                <span className={styles.styleCaption}>{meta.caption}</span>
              </button>
            );
          })}
        </div>

        <div className={styles.zoneLabel}>Density</div>
        <div className={styles.segment} role="group" aria-label="Density">
          {(['comfortable', 'compact'] as const).map(d => (
            <button
              key={d}
              type="button"
              aria-pressed={density === d}
              className={`${styles.segBtn} ${density === d ? styles.segOn : ''}`}
              onClick={() => onChange({ feedDensity: d })}
            >
              {d === 'comfortable' ? 'Comfortable' : 'Compact'}
            </button>
          ))}
        </div>

        <div className={styles.toggles}>
          <ToggleRow label="Show images" on={showImages} onToggle={() => onChange({ feedShowImages: !showImages })} />
          <ToggleRow label="Dim read articles" on={dimRead} onToggle={() => onChange({ feedDimRead: !dimRead })} />
          <ToggleRow label="Group by source" on={groupSource} onToggle={() => onChange({ feedGroupSource: !groupSource })} />
        </div>
      </div>
    </div>
  );
}