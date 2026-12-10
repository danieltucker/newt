import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { FilterGroup } from './FeedFilterBar';
import { StarIcon } from './TagChip';
import CloseButton from './CloseButton';
import { tagKey } from '../utils/favoriteTags';
import styles from './MobileFilterSheet.module.css';

/*
 * ── The phone's filter sheet, built for a sheet and not for a bar ──
 *
 * The feed's filters used to answer the dock's … by lifting the horizontal
 * filter bar - the one-line control that folds, sheds and drills down to fit
 * a 360px row - into a scrolling panel. A bar designed never to wrap was
 * being asked to stack: its dropdowns hung out of the panel's clipped box,
 * its fold thresholds measured a sheet as though it were a row, and what you
 * got was a chip pile whose menus opened onto nothing. It read as broken
 * because it was.
 *
 * So the sheet gets its own shape instead: everything visible at once, stacked
 * top to bottom, nothing folded and nothing hovering. What is on is printed
 * in its own section, every choice is one tap from the top of the list, the
 * search boxes live where the lists they narrow are, and starring a topic is
 * a star on the row itself - the same bargain the folded bar struck, spelled
 * out vertically instead of two taps down.
 *
 * The data model is unchanged and deliberately so: this renders the same
 * FilterGroup[] the bar consumes, with the same semantics (a group's `toggle`
 * composes with its selection, `orphanStars` stay reachable, `searchable`
 * earns a box at any length). Two renderings of one model cannot disagree
 * about what a filter means; only their shapes differ.
 */

interface Props {
  open: boolean;
  onClose: () => void;
  /** The feed's groups, exactly as the bar receives them. */
  groups: FilterGroup[];
  unread?: { count: number; active: boolean; onToggle: () => void };
  /** The "Mark all read" control, from the consumer - the sheet places it,
   *  the feed owns what it does. */
  markAllRead?: ReactNode;
  /** The layout switch, likewise. */
  layout?: ReactNode;
  /** Manage feeds, likewise. */
  manageFeeds?: ReactNode;
}

/** The rows you pick from, one group's worth, as a vertical list. */
function GroupSection({ group }: { group: FilterGroup }) {
  const [q, setQ] = useState('');
  const star = group.onToggleStar;
  const query = q.trim();
  const lower = query.toLowerCase();

  // Matches the hint as well as the label, for the same reason the bar's does:
  // a subscription carries the reader's name for it and the host it publishes
  // from, and whichever word someone thinks in has to find the row.
  const matches = (o: { label: string; hint?: string }) =>
    o.label.toLowerCase().includes(lower) || (o.hint ?? '').toLowerCase().includes(lower);

  const filtered = query ? group.options.filter(matches) : group.options;
  const orphans = star
    ? (group.orphanStars ?? []).filter(t => !query || t.toLowerCase().includes(lower))
    : [];
  // Typing a tag nothing has published yet is how you favourite it ahead of
  // time; the row withdraws once the tag is in the list either way.
  const canAdd = !!star && query !== '' && tagKey(query) !== '' &&
    ![...group.options.map(o => o.label), ...(group.orphanStars ?? [])]
      .some(l => tagKey(l) === tagKey(query));

  const bits = [
    ...(group.toggle?.active ? [group.toggle.label] : []),
    ...(group.value !== null
      ? [group.options.find(o => o.value === group.value)?.label ?? group.value]
      : []),
  ];

  const pick = (value: string) => {
    group.onChange(value === group.value ? null : value);
  };

  return (
    <section className={styles.section}>
      <div className={styles.sectionHead}>
        <h3 className={styles.sectionLabel}>{group.label}</h3>
        {bits.length > 0 && (
          <button
            type="button"
            className={styles.clearOne}
            onClick={() => {
              if (group.toggle?.active) group.toggle.onToggle();
              if (group.value !== null) group.onChange(null);
            }}
          >
            Clear
          </button>
        )}
      </div>

      {/* The group's own axis, switched on and off rather than picked from -
          the feed's favourites filter, which selects by star and so cannot be
          one of the rows below. First, above even "All topics". */}
      {group.toggle && (
        <button
          type="button"
          className={`${styles.option} ${group.toggle.active ? styles.optionActive : ''}`}
          onClick={group.toggle.onToggle}
          disabled={!group.toggle.active && group.toggle.count === 0}
          aria-pressed={group.toggle.active}
        >
          <StarIcon filled className={styles.starGlyph} />
          <span className={styles.optionLabel}>{group.toggle.label}</span>
          <span className={styles.optionHint}>{group.toggle.count}</span>
        </button>
      )}

      {(group.searchable || star) && (
        <input
          className={styles.search}
          placeholder={star ? 'Search or add a favorite…' : 'Search…'}
          value={q}
          onChange={e => setQ(e.target.value)}
        />
      )}

      <div className={styles.options}>
        <button
          type="button"
          className={`${styles.option} ${group.value === null ? styles.optionActive : ''}`}
          onClick={() => group.onChange(null)}
        >
          {group.allColor && (
            <span className={styles.optionDot} style={{ background: group.allColor }} aria-hidden />
          )}
          <span className={styles.optionLabel}>{group.allLabel}</span>
          {group.allHint && <span className={styles.optionHint}>{group.allHint}</span>}
        </button>

        {filtered.map((o, i) => {
          const heading = o.section && o.section !== filtered[i - 1]?.section
            ? <div key={`section-${o.section}`} className={styles.groupHead}>{o.section}</div>
            : null;
          const row = (
            <>
              {o.color && <span className={styles.optionDot} style={{ background: o.color }} aria-hidden />}
              <span className={styles.optionLabel}>{o.label}</span>
              {o.hint && <span className={styles.optionHint}>{o.hint}</span>}
            </>
          );
          if (!star) {
            return [
              heading,
              <button
                key={o.value}
                type="button"
                className={`${styles.option} ${o.value === group.value ? styles.optionActive : ''}`}
                onClick={() => pick(o.value)}
              >
                {row}
              </button>,
            ];
          }
          // Two controls in one row when the group is starrable: the star
          // curates, the label filters. In a sheet there is room to say both
          // plainly, so they sit side by side instead of behind a caret.
          return [
            heading,
            <span
              key={o.value}
              className={`${styles.option} ${styles.optionStarrable} ${o.value === group.value ? styles.optionActive : ''}`}
            >
              <button
                type="button"
                className={`${styles.starBtn} ${o.starred ? styles.starOn : ''}`}
                onClick={() => star(o.value)}
                aria-pressed={o.starred === true}
                title={o.starTitle ?? (o.starred
                  ? `Remove "${o.label}" from favorites`
                  : `Favorite "${o.label}" - articles tagged this way get flagged`)}
              >
                <StarIcon filled={o.starred === true} />
              </button>
              <button type="button" className={styles.optionPick} onClick={() => pick(o.value)}>
                {row}
              </button>
            </span>,
          ];
        })}

        {filtered.length === 0 && orphans.length === 0 && !canAdd && (
          <div className={styles.noMatch}>No matches</div>
        )}

        {orphans.length > 0 && (
          <>
            <div className={styles.groupHead}>Favorites not in this feed</div>
            {orphans.map(t => (
              <span key={`orphan:${t}`} className={`${styles.option} ${styles.orphanRow}`}>
                <button
                  type="button"
                  className={`${styles.starBtn} ${styles.starOn}`}
                  onClick={() => star!(t)}
                  aria-pressed
                  title={`Remove "${t}" from favorites`}
                >
                  <StarIcon filled />
                </button>
                <span className={styles.optionLabel}>{t}</span>
              </span>
            ))}
          </>
        )}

        {canAdd && (
          <button
            type="button"
            className={styles.addStar}
            onClick={() => { star!(query); setQ(''); }}
          >
            <StarIcon filled={false} />
            <span className={styles.optionLabel}>Favorite "{query}"</span>
          </button>
        )}
      </div>
    </section>
  );
}

export default function MobileFilterSheet({ open, onClose, groups, unread, markAllRead, layout, manageFeeds }: Props) {
  const sheetRef = useRef<HTMLDivElement>(null);

  // Only groups with something to choose between are worth showing - the same
  // predicate the bar uses, for the same reason: a feed from a single site has
  // no site filter worth opening, and an empty section is a question mark.
  const usable = groups.filter(g =>
    g.options.length > 1 ||
    g.value !== null ||
    g.toggle !== undefined ||
    (g.orphanStars?.length ?? 0) > 0
  );

  // What is on, counted the way the bar counts it: a group's toggle and its
  // selection are two filters that happen to share an axis.
  const activeBits = usable.flatMap(g => [
    ...(g.toggle?.active ? [g.toggle] : []),
    ...(g.value !== null ? [{ onToggle: () => g.onChange(null) }] : []),
  ]);

  // A sheet is a modal: Escape closes it, the page behind does not scroll,
  // and focus comes home when it does.
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    sheetRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      prev?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div
        ref={sheetRef}
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label="Feed filters"
        tabIndex={-1}
        onClick={e => e.stopPropagation()}
      >
        <div className={styles.head}>
          <h2 className={styles.title}>Filters</h2>
          {activeBits.length > 0 && (
            <span className={styles.badge}>{activeBits.length} on</span>
          )}
          <CloseButton onClick={onClose} label="Close filters" className={styles.close} />
        </div>

        <div className={styles.body}>
          {unread && (
            <section className={styles.section}>
              <div className={styles.readRow}>
                <button
                  type="button"
                  className={`${styles.unreadBtn} ${unread.active ? styles.unreadOn : ''}`}
                  onClick={unread.onToggle}
                  aria-pressed={unread.active}
                  disabled={!unread.active && unread.count === 0}
                >
                  Unread only
                  <span className={styles.unreadCount}>{unread.count}</span>
                </button>
                {markAllRead}
              </div>
            </section>
          )}

          {usable.map(g => <GroupSection key={g.id} group={g} />)}

          {layout && (
            <section className={styles.section}>
              <h3 className={styles.sectionLabel}>Layout</h3>
              <div className={styles.layoutRow}>{layout}</div>
            </section>
          )}
        </div>

        <div className={styles.foot}>
          {manageFeeds}
          {activeBits.length > 0 && (
            <button type="button" className={styles.clearAll} onClick={() => activeBits.forEach(b => b.onToggle())}>
              Clear all filters
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
