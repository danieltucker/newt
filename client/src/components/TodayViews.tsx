import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { apiGet } from '../services/api';
import { FeedArticle } from '../types';
import { faviconUrl } from '../utils/color';
import { agoLabel, shortAge, minutesLabel } from '../utils/feedTime';
import { mosaicColumns, mosaicCells, mosaicRows, placeMosaic, type MosaicLayout } from '../utils/mosaicLayout';
import { buildEdition } from '../utils/edition';
import styles from './TodayViews.module.css';

/*
 * ── Today's four views, and the welcome above them ──
 *
 * Mosaic, Reader, Headlines and Paper are four ways of drawing one river. The
 * river itself - loading, paging, what is read, what is saved, the filters -
 * belongs to FeedPanel, which hands every view the same small kit of facts and
 * presses (`TodayKit`). The views own nothing but their markup and the bits of
 * layout state that are only theirs: the Mosaic's measured heights, the Reader
 * pane's fetched text. That split is what keeps four shapes from drifting into
 * four behaviours: saving, opening and marking read mean the same thing in
 * all of them because there is only one of each.
 *
 * Every headline is a real link to the publisher, opened in a new tab, with
 * the click only reporting it (mark read, analytics) - middle-click, cmd-click
 * and "copy link" all behave. The comment glyph is the door into Newt's own
 * reader, the way it is on the reading list.
 */

export interface TodayKit {
  isNew: (a: FeedArticle) => boolean;
  isRead: (a: FeedArticle) => boolean;
  dimRead: boolean;
  showImages: boolean;
  isSaved: (link: string) => boolean;
  toggleSave: (a: FeedArticle) => void;
  /** The publisher link was followed: mark read and report. Never navigates. */
  onFollow: (a: FeedArticle) => void;
  /** Newt's reader, on the conversation. */
  openReader: (a: FeedArticle) => void;
  /** Mark read without opening (the Reader's E key, a selected row). */
  markRead: (a: FeedArticle) => void;
  commentCount: (link: string) => number;
  /** 0 none, 1 a favorite site or tag, 2 both. */
  interest: (a: FeedArticle) => 0 | 1 | 2;
  /** Read-on-scroll's registration, absent when that setting is off. */
  observe?: (el: HTMLElement | null, id: string) => void;
}

// ── Small parts ──────────────────────────────────────────────────────────

export function Favicon({ link, className }: { link: string; className?: string }) {
  return (
    <img
      className={`${styles.fav} ${className ?? ''}`}
      src={faviconUrl(link)}
      alt=""
      loading="lazy"
      onError={e => { e.currentTarget.style.visibility = 'hidden'; }}
    />
  );
}

export function CommentIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}

export function BookmarkIcon({ filled }: { filled?: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 4h12v17l-6-4-6 4z" />
    </svg>
  );
}

/** The comment glyph and the bookmark, the pair every row and card ends in. */
export function RowActions({ a, kit, discuss = true }: { a: FeedArticle; kit: TodayKit; discuss?: boolean }) {
  const saved = kit.isSaved(a.link);
  const count = kit.commentCount(a.link);
  return (
    <span className={styles.acts}>
      {discuss && (
        <button
          type="button"
          className={styles.iconBtn}
          onClick={() => kit.openReader(a)}
          aria-label={count > 0 ? `Discuss ${a.title} - ${count} comment${count === 1 ? '' : 's'}` : `Discuss ${a.title}`}
          title="Discuss"
        >
          <CommentIcon />
          {count > 0 && <span className={styles.iconCount}>{count}</span>}
        </button>
      )}
      <button
        type="button"
        className={`${styles.iconBtn} ${saved ? styles.iconOn : ''}`}
        onClick={() => kit.toggleSave(a)}
        aria-pressed={saved}
        aria-label={saved ? `Remove ${a.title} from your list` : `Save ${a.title} for later`}
        title={saved ? 'Saved' : 'Save'}
      >
        <BookmarkIcon filled={saved} />
      </button>
    </span>
  );
}

/** A link out to the publisher that reports itself without taking over. */
export function Out({ a, kit, className, children, hidden }: {
  a: FeedArticle; kit: TodayKit; className?: string; children: ReactNode; hidden?: boolean;
}) {
  return (
    <a
      className={className}
      href={a.link}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => kit.onFollow(a)}
      onAuxClick={e => { if (e.button === 1) kit.onFollow(a); }}
      {...(hidden ? { tabIndex: -1, 'aria-hidden': true } : {})}
    >
      {children}
    </a>
  );
}

export function byline(a: FeedArticle, opts: { age?: 'ago' | 'short'; length?: boolean; source?: boolean } = {}) {
  const { age = 'ago', length = true, source = true } = opts;
  return [
    source ? a.source : null,
    age === 'ago' ? agoLabel(a.pubDate) : shortAge(a.pubDate),
    length ? minutesLabel(a.readTime) : null,
  ].filter(Boolean).join(' · ');
}

/**
 * A story's picture, in a frame that is its final size from the first paint.
 *
 * The frame stays when the picture doesn't arrive. It used to be taken away, and
 * lazy pictures fail late - often once the reader is past them - so the page
 * gave back a few hundred pixels above whatever they were reading.
 */
export function Art({ a, kit, className }: { a: FeedArticle; kit: TodayKit; className: string }) {
  return (
    <Out a={a} kit={kit} className={`${styles.artFrame} ${className}`} hidden>
      <img
        src={a.imageUrl ?? ''}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={e => { e.currentTarget.style.visibility = 'hidden'; }}
      />
    </Out>
  );
}

// ── The welcome ──────────────────────────────────────────────────────────

export interface WelcomeChip {
  value: string | null;
  label: string;
  count?: number;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function greetingFor(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

/** "MONDAY, 21 DEC", over Today and over the signed-out front page. */
export function dateEyebrow(now: Date): string {
  return `${WEEKDAYS[now.getDay()]}, ${now.getDate()} ${MONTHS[now.getMonth()].slice(0, 3)}`.toUpperCase();
}

/**
 * The top of Today: the date, a greeting, the favorites as chips, one story
 * to lead and three to follow - and, on a wide screen, the reading list's
 * rail beside it. The chips filter the whole page, not just this block; they
 * are the Favorites filter, drawn as the board drew it.
 */
export function TodayWelcome({ name, chips, chip, onChip, lead, more, kit, aside, switcher, word }: {
  name?: string | null;
  chips: WelcomeChip[];
  chip: string | null;
  onChip: (value: string | null) => void;
  lead: FeedArticle | null;
  more: FeedArticle[];
  kit: TodayKit;
  aside?: ReactNode;
  /** The view switcher, drawn under the greeting. */
  switcher?: ReactNode;
  /** The word of the day's line, where there is no room for the aside. */
  word?: ReactNode;
}) {
  // Read once per mount: the greeting is when the reader arrived, not a clock.
  const [now] = useState(() => new Date());

  return (
    <section className={`${styles.welcome} ${aside ? styles.welcomeWithAside : ''}`} aria-label="Welcome">
      {/* The head - date, greeting, chips - sits over the main column alone,
          so the rail beside it starts level with the lead card, not with the
          greeting. The same grid the reading page uses for the same reason. */}
      <div className={styles.welcomeHead}>
        <div className={styles.eyebrow}>{dateEyebrow(now)}</div>
        <h1 className={styles.greeting}>{greetingFor(now.getHours())}{name ? `, ${name}` : ''}</h1>
        {word}
        {switcher && <div className={styles.switcherRow}>{switcher}</div>}

        {chips.length > 1 && (
          <div className={styles.chipRow} role="group" aria-label="Favorites">
            {chips.map(c => (
              <button
                key={c.value ?? 'all'}
                type="button"
                className={`${styles.chip} ${chip === c.value ? styles.chipOn : ''}`}
                aria-pressed={chip === c.value}
                onClick={() => onChip(c.value)}
              >
                {c.label}
                {c.count ? <span className={styles.chipCount}>{c.count > 99 ? '99+' : c.count}</span> : null}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className={styles.welcomeMain}>
        {lead && <WelcomeLead a={lead} kit={kit} />}

        {more.length > 0 && (
          <ul className={styles.hlList}>
            {more.map(a => (
              <li
                key={a.id}
                ref={kit.observe ? el => kit.observe!(el, a.id) : undefined}
                className={`${styles.hlRow} ${kit.dimRead && kit.isRead(a) ? styles.dim : ''}`}
              >
                <div className={styles.hlText}>
                  <Out a={a} kit={kit} className={styles.hlTitle}>{a.title}</Out>
                  <div className={styles.meta}>{byline(a)}</div>
                </div>
                <RowActions a={a} kit={kit} />
                {kit.showImages && a.imageUrl && <Art a={a} kit={kit} className={styles.hlThumb} />}
              </li>
            ))}
          </ul>
        )}
      </div>
      {aside && <div className={styles.welcomeAside}>{aside}</div>}
    </section>
  );
}

function WelcomeLead({ a, kit }: { a: FeedArticle; kit: TodayKit }) {
  const saved = kit.isSaved(a.link);
  const fav = kit.interest(a) > 0;
  const art = kit.showImages && !!a.imageUrl;
  return (
    <article
      ref={kit.observe ? el => kit.observe!(el, a.id) : undefined}
      className={`${styles.leadCard} ${kit.dimRead && kit.isRead(a) ? styles.dim : ''}`}
    >
      {art && (
        <div className={styles.leadArtWrap}>
          <Art a={a} kit={kit} className={styles.leadArt} />
          {fav && <span className={styles.favBadge}>★ Favorite</span>}
        </div>
      )}
      <div className={styles.leadBody}>
        {!art && fav && <span className={`${styles.favBadge} ${styles.favBadgeInline}`}>★ Favorite</span>}
        {a.categories.length > 0 && (
          <div className={styles.tags}>
            {a.categories.slice(0, 2).map((c, i) => (
              <span key={c} className={i === 0 ? styles.tag : styles.tagOutline}>{c}</span>
            ))}
          </div>
        )}
        <Out a={a} kit={kit} className={styles.leadTitle}>{a.title}</Out>
        <div className={styles.metaLine}>
          <Favicon link={a.link} />
          <span>{[a.source, agoLabel(a.pubDate), a.readTime ? `${a.readTime} min read` : null].filter(Boolean).join(' · ')}</span>
        </div>
        <div className={styles.btnRow}>
          <Out a={a} kit={kit} className={styles.btnPrimary}>Read article</Out>
          <button type="button" className={styles.btnGhost} onClick={() => kit.toggleSave(a)} aria-pressed={saved}>
            <BookmarkIcon filled={saved} /> {saved ? 'Saved' : 'Save'}
          </button>
          <button type="button" className={styles.btnGhost} onClick={() => kit.openReader(a)}>
            <CommentIcon /> Discuss
          </button>
        </div>
      </div>
    </article>
  );
}

// ── Mosaic ───────────────────────────────────────────────────────────────

const ROW_UNIT = 4;     // px per implicit grid row; heights round up to it
const MOSAIC_GAP = 16;

/**
 * Cards of different sizes packed into columns. The sizes are decided in
 * utils/mosaicLayout (favorites wide, the rest by what they carry); this
 * places them. CSS has no masonry that also lets a card span columns, so it
 * is a grid of 4px rows: each card is measured and told how many rows it
 * covers, and utils/mosaicLayout says which column and row it starts on. Once a
 * card has a column it keeps it (see placeMosaic). One ResizeObserver watches
 * every card, so one that grows pushes its column down instead of overlapping.
 *
 * `plain` is the front page's: picture, headline, byline and Save, without the
 * tag, the lead or the comment glyph. A visitor is scanning for whether any of
 * this is for them, and the shorter card answers with more headlines a screen.
 */
export function MosaicView({ items, kit, plain = false }: { items: FeedArticle[]; kit: TodayKit; plain?: boolean }) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(3);
  // Heights belong to the column width they were measured at.
  const [sizes, setSizes] = useState<{ cols: number; rows: Record<string, number> }>({ cols: 0, rows: {} });
  const settled = useRef<MosaicLayout | null>(null);

  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const fit = () => setCols(mosaicColumns(el.clientWidth, MOSAIC_GAP));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keyed on the stories, not the array: the panel hands over a fresh array
  // on every render (each read mark is one), and rebuilding the observer for
  // the same cards would be all cost and no news.
  const idKey = items.map(a => a.id).join(',');
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const measure = (els: Element[]) => {
      setSizes(was => {
        const prev = was.cols === cols ? was.rows : {};
        let next: Record<string, number> | null = null;
        for (const el of els) {
          const id = (el as HTMLElement).dataset.mid;
          if (!id) continue;
          const span = Math.ceil((el.getBoundingClientRect().height + MOSAIC_GAP) / ROW_UNIT);
          if (prev[id] !== span) { next ??= { ...prev }; next[id] = span; }
        }
        return next ? { cols, rows: next } : was;
      });
    };
    const ro = new ResizeObserver(entries => measure(entries.map(e => e.target)));
    const cards = Array.from(grid.querySelectorAll('[data-mid]'));
    cards.forEach(c => ro.observe(c));
    measure(cards);
    return () => ro.disconnect();
  }, [idKey, cols]);

  const cells = mosaicCells(items, { cols, interest: kit.interest, images: kit.showImages });
  const rows = sizes.cols === cols ? sizes.rows : {};
  const rowsOf = (id: string) => rows[id] ?? 60;
  const layout = placeMosaic(items.map((a, i) => ({ id: a.id, span: cells[i].span })), cols, rowsOf, settled.current);
  const places = mosaicRows(layout, rowsOf);
  // A layout is kept once it was made from real heights. The pass before the
  // cards are measured places them on a guess, and nobody sees that one.
  useLayoutEffect(() => {
    if (items.every(a => rows[a.id] !== undefined)) settled.current = layout;
  });

  return (
    <div
      ref={gridRef}
      className={styles.mosaic}
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: `${ROW_UNIT}px`, columnGap: MOSAIC_GAP }}
    >
      {items.map((a, i) => {
        const at = places.get(a.id)!;
        const cell = { ...cells[i], span: at.span };
        const spanClass = cell.span === 3 ? styles.m3 : cell.span === 2 ? styles.m2 : '';
        const text = (cell.span > 1 ? a.longSnippet ?? a.snippet : a.snippet) ?? '';
        return (
          <div
            key={a.id}
            className={styles.mCell}
            style={{ gridColumn: `${at.col + 1} / span ${at.span}`, gridRow: `${at.row + 1} / span ${rowsOf(a.id)}` }}
          >
            <article
              data-mid={a.id}
              ref={kit.observe ? el => kit.observe!(el, a.id) : undefined}
              className={`${styles.mCard} ${spanClass} ${kit.dimRead && kit.isRead(a) ? styles.dim : ''}`}
            >
              {cell.art && <Art a={a} kit={kit} className={styles.mArt} />}
              <div className={styles.mBody}>
                {!plain && a.categories[0] && <span className={styles.tag}>{a.categories[0]}</span>}
                <Out a={a} kit={kit} className={styles.mTitle}>{a.title}</Out>
                {!plain && cell.lead && <p className={styles.mLead}>{text}</p>}
                <div className={styles.mFoot}>
                  <span className={styles.metaLine}>
                    <Favicon link={a.link} />
                    <span className={styles.metaText}>{byline(a, { age: cell.span > 1 ? 'ago' : 'short' })}</span>
                  </span>
                  <RowActions a={a} kit={kit} discuss={!plain} />
                </div>
              </div>
            </article>
          </div>
        );
      })}
    </div>
  );
}

// ── Reader ───────────────────────────────────────────────────────────────

type PaneDetail = { content: string | null; snippet: string | null; categories: string[] };

/**
 * The story beside the list, email-style. It fetches what Newt's reader
 * fetches - /api/v1/articles by URL, content sanitized server-side under the
 * same rules as everywhere user HTML enters this app - and shows the full
 * text when there is one, or the lead and a plain way to the original when
 * there isn't. Cached per link for the life of the view: J and K through a
 * page of stories must not fire a page of refetches.
 */
function ReaderPane({ a, kit, keys }: { a: FeedArticle | null; kit: TodayKit; keys: boolean }) {
  const cache = useRef(new Map<string, PaneDetail>());
  const [detail, setDetail] = useState<PaneDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const paneRef = useRef<HTMLDivElement>(null);
  // The story itself rides a ref; the effect is keyed on its id. The panel
  // hands over a fresh object for the same story on many renders (every read
  // mark is one), and an effect keyed on the object scrolled the pane back to
  // the top while the reader was halfway down it.
  const current = useRef(a);
  current.current = a;
  const id = a?.id ?? null;

  useEffect(() => {
    const a = current.current;
    paneRef.current?.scrollTo({ top: 0 });
    if (!a) { setDetail(null); return; }
    const hit = cache.current.get(a.link);
    if (hit) { setDetail(hit); setLoading(false); return; }
    let live = true;
    setDetail(null);
    setLoading(true);
    const fallback: PaneDetail = { content: null, snippet: a.longSnippet ?? a.snippet, categories: a.categories ?? [] };
    apiGet<{ article: PaneDetail | null }>(`/api/v1/articles?url=${encodeURIComponent(a.link)}`)
      .then(res => {
        const got = res.article
          ? { content: res.article.content, snippet: res.article.snippet ?? fallback.snippet, categories: res.article.categories?.length ? res.article.categories : fallback.categories }
          : fallback;
        cache.current.set(a.link, got);
        if (live) setDetail(got);
      })
      .catch(() => { if (live) setDetail(fallback); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [id]);

  if (!a) return <div className={styles.rdEmpty}>Pick a story and it opens here.</div>;
  const saved = kit.isSaved(a.link);
  const cats = (detail?.categories ?? a.categories).slice(0, 3);

  return (
    <div className={styles.rdPane} ref={paneRef}>
      {cats.length > 0 && (
        <div className={styles.tags}>
          {cats.map((c, i) => <span key={c} className={i === 0 ? styles.tag : styles.tagOutline}>{c}</span>)}
        </div>
      )}
      <h2 className={styles.rdTitle}>{a.title}</h2>
      <div className={styles.metaLine}>
        <Favicon link={a.link} />
        <span>{byline(a)}</span>
      </div>
      <div className={styles.btnRow}>
        <Out a={a} kit={kit} className={styles.btnPrimary}>Open original</Out>
        <button type="button" className={styles.btnGhost} onClick={() => kit.toggleSave(a)} aria-pressed={saved}>
          <BookmarkIcon filled={saved} /> {saved ? 'Saved' : 'Save'}
        </button>
        <button type="button" className={styles.btnGhost} onClick={() => kit.openReader(a)}>
          <CommentIcon /> Discuss
        </button>
      </div>
      <div className={styles.rdBody}>
        {loading ? (
          <p className={styles.rdHint}>Fetching the full text…</p>
        ) : detail?.content ? (
          // Sanitized server-side (sanitize-html) - the same trust Newt's
          // reader places in this markup.
          <div className={styles.prose} dangerouslySetInnerHTML={{ __html: detail.content }} />
        ) : (
          <p className={styles.rdLead}>
            {detail?.snippet || 'No full text stored for this one - the original is one press away above.'}
          </p>
        )}
      </div>
      {keys && <p className={styles.rdKeys}>Keyboard: J and K move through the list, E marks read and moves on, S saves, O opens the original.</p>}
    </div>
  );
}

/**
 * The list on the left, the story on the right. On a phone there is no room
 * for the right, so the list is the view and a row opens Newt's reader - the
 * same pane, in the place a phone puts one.
 */
export function ReaderView({ items, kit, wide, selectedId, onSelect, keys = true }: {
  items: FeedArticle[];
  kit: TodayKit;
  wide: boolean;
  selectedId: string | null;
  onSelect: (a: FeedArticle) => void;
  /** The host listens for J, K, E, S and O. Off, the pane doesn't offer them. */
  keys?: boolean;
}) {
  const selected = items.find(a => a.id === selectedId) ?? null;
  return (
    <div className={wide ? styles.rdGrid : styles.rdNarrow}>
      <div className={styles.rdList} role="list">
        {items.map(a => {
          const on = wide && a.id === selectedId;
          const read = kit.isRead(a);
          return (
            <button
              key={a.id}
              type="button"
              role="listitem"
              data-rd={a.id}
              ref={kit.observe ? el => kit.observe!(el, a.id) : undefined}
              aria-current={on ? 'true' : undefined}
              className={`${styles.rdRow} ${on ? styles.rdRowOn : ''} ${read ? styles.rdRowRead : ''}`}
              onClick={() => (wide ? onSelect(a) : kit.openReader(a))}
            >
              <span className={styles.rdRowMeta}>
                <span className={styles.metaLine}>
                  <Favicon link={a.link} />
                  {a.source}
                </span>
                <span>{shortAge(a.pubDate)}</span>
              </span>
              <span className={styles.rdRowTitle}>{a.title}</span>
            </button>
          );
        })}
      </div>
      {wide && (
        <div className={styles.rdPaneWrap}>
          <ReaderPane a={selected} kit={kit} keys={keys} />
        </div>
      )}
    </div>
  );
}

// ── Headlines ────────────────────────────────────────────────────────────

const SWIPE_COMMIT = 72;
const SWIPE_MAX = 96;

/**
 * A row you can flick right to save, on a phone. The row moves by transform
 * only, never by re-laying-out, so no word loses a pixel to the motion; the
 * axis locks once the drag proves itself, so a vertical drag stays the page's
 * scroll; and the click a drag would otherwise end in is swallowed.
 */
function SwipeSaveRow({ onSave, children }: { onSave: () => void; children: ReactNode }) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; axis: 'none' | 'x' | 'y' } | null>(null);
  const moved = useRef(false);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse') return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: 'none' };
    moved.current = false;
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const mx = e.clientX - d.x;
    const my = e.clientY - d.y;
    if (d.axis === 'none') {
      if (Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my)) {
        d.axis = 'x';
        setDragging(true);
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* older engines */ }
      } else if (Math.abs(my) > 10) { drag.current = null; return; }
    }
    if (d.axis === 'x') {
      moved.current = true;
      setDx(Math.min(SWIPE_MAX, Math.max(0, mx)));
    }
  };
  const finish = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (d && d.id === e.pointerId && d.axis === 'x' && dx >= SWIPE_COMMIT) onSave();
    setDx(0);
  };
  const onClickCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (moved.current) { e.preventDefault(); e.stopPropagation(); moved.current = false; }
  };

  return (
    <div
      className={styles.swipeWrap}
      style={{ touchAction: 'pan-y' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onClickCapture={onClickCapture}
    >
      <div className={styles.swipeUnder} aria-hidden>
        <BookmarkIcon />
        Save
      </div>
      <div className={styles.swipeBody} style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: dragging ? 'none' : undefined }}>
        {children}
      </div>
    </div>
  );
}

/**
 * Tabular data in a real table: Source, Headline, Topic, Length, Age, and the
 * two presses. Unread rows carry the ember dot and a bold headline; read ones
 * go quiet. On a phone the table becomes rows - headline, then source, age and
 * length - that flick right to save.
 */
export function HeadlinesView({ items, kit, wide, compact }: {
  items: FeedArticle[];
  kit: TodayKit;
  wide: boolean;
  compact: boolean;
}) {
  if (!wide) {
    return (
      <div className={`${styles.hlPhone} ${compact ? styles.compact : ''}`}>
        <div className={styles.hlPhoneHint}>Swipe right to save</div>
        {items.map(a => (
          <SwipeSaveRow key={a.id} onSave={() => { if (!kit.isSaved(a.link)) kit.toggleSave(a); }}>
            <div
              ref={kit.observe ? el => kit.observe!(el, a.id) : undefined}
              className={`${styles.hpRow} ${kit.isRead(a) ? styles.hpRead : ''}`}
            >
              <Out a={a} kit={kit} className={styles.hpTitle}>{a.title}</Out>
              <div className={styles.metaLine}>
                <Favicon link={a.link} />
                <span className={styles.metaText}>{byline(a)}</span>
              </div>
            </div>
          </SwipeSaveRow>
        ))}
      </div>
    );
  }

  return (
    <div className={`${styles.tableCard} ${compact ? styles.compact : ''}`}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col" className={styles.colDot}><span className={styles.srOnly}>Unread</span></th>
            <th scope="col">Source</th>
            <th scope="col">Headline</th>
            <th scope="col">Topic</th>
            <th scope="col">Length</th>
            <th scope="col">Age</th>
            <th scope="col"><span className={styles.srOnly}>Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {items.map(a => {
            const read = kit.isRead(a);
            return (
              <tr
                key={a.id}
                ref={kit.observe ? el => kit.observe!(el, a.id) : undefined}
                className={read ? styles.trRead : ''}
              >
                <td className={styles.colDot}>
                  {/* Unread is only tracked with read-on-scroll on; without it
                      the dot says nothing rather than calling everything read. */}
                  {kit.isNew(a)
                    ? <span className={styles.dotOn} role="img" aria-label="Unread" />
                    : <span className={styles.dotOff} aria-hidden />}
                </td>
                <td className={styles.colSource}>
                  <span className={styles.metaLine}><Favicon link={a.link} />{a.source}</span>
                </td>
                <td className={styles.colHeadline}>
                  <Out a={a} kit={kit} className={styles.tHeadline}>{a.title}</Out>
                </td>
                <td>{a.categories[0] ? <span className={styles.tag}>{a.categories[0]}</span> : <span aria-hidden>—</span>}</td>
                <td className={styles.colNum}>{minutesLabel(a.readTime) || '—'}</td>
                <td className={styles.colNum}>{shortAge(a.pubDate) || '—'}</td>
                <td className={styles.colActs}><RowActions a={a} kit={kit} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── Paper ────────────────────────────────────────────────────────────────

const LONG_MONTHS = MONTHS;

/**
 * "The newt evening edition": one front page cut out of the loaded river (the
 * decisions are utils/edition's, tested). A lead with art and two stories
 * under it, a Latest column, numbered Quick reads, and a comic in the corner
 * when the reader's feeds carry one. Whatever is left runs below the fold as
 * a plain list, so nothing loaded is unreachable. On a phone the columns
 * stack in the same order.
 */
export function PaperView({ items, kit }: { items: FeedArticle[]; kit: TodayKit }) {
  const [now] = useState(() => new Date());
  // How many stories the front page was made from: all of them, until more are
  // loaded onto the end.
  const front = useRef<{ first: string; last: string; count: number } | null>(null);
  const f = front.current;
  if (items.length > 0 && !(f && items[0].id === f.first && items[f.count - 1]?.id === f.last)) {
    front.current = { first: items[0].id, last: items[items.length - 1].id, count: items.length };
  }
  const ed = buildEdition(items, now, front.current?.count);
  if (!ed.lead) return null;
  const lead = ed.lead;
  const date = `${WEEKDAYS[now.getDay()]}, ${now.getDate()} ${LONG_MONTHS[now.getMonth()]}`.toUpperCase();
  const reg = (a: FeedArticle) => (kit.observe ? (el: HTMLElement | null) => kit.observe!(el, a.id) : undefined);
  const dim = (a: FeedArticle) => (kit.dimRead && kit.isRead(a) ? styles.dim : '');

  return (
    <div className={styles.paper}>
      <header className={styles.mast}>
        <h2 className={styles.mastName}>The newt {ed.word} edition</h2>
        <div className={styles.mastDate}>{date}</div>
      </header>

      <div className={styles.paperGrid}>
        <section className={styles.pLeadCol}>
          <article ref={reg(lead)} className={dim(lead)}>
            {kit.showImages && lead.imageUrl && <Art a={lead} kit={kit} className={styles.pLeadArt} />}
            {lead.categories[0] && <span className={styles.tag}>{lead.categories[0]}</span>}
            <Out a={lead} kit={kit} className={styles.pLeadTitle}>{lead.title}</Out>
            {(lead.longSnippet ?? lead.snippet) && <p className={styles.pLeadText}>{lead.longSnippet ?? lead.snippet}</p>}
            <div className={styles.metaLine}><Favicon link={lead.link} /><span>{byline(lead)}</span></div>
          </article>
          {ed.seconds.length > 0 && (
            <div className={styles.pSeconds}>
              {ed.seconds.map(a => (
                <article key={a.id} ref={reg(a)} className={dim(a)}>
                  <Out a={a} kit={kit} className={styles.pSecondTitle}>{a.title}</Out>
                  <div className={styles.meta}>{byline(a)}</div>
                </article>
              ))}
            </div>
          )}
        </section>

        {ed.latest.length > 0 && (
          <section className={styles.pCol}>
            <div className={styles.pLabel}>Latest</div>
            <ul className={styles.pList}>
              {ed.latest.map(a => (
                <li key={a.id} ref={reg(a)} className={dim(a)}>
                  <Out a={a} kit={kit} className={styles.pItem}>{a.title}</Out>
                  <div className={styles.meta}>{byline(a)}</div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {(ed.quick.length > 0 || ed.comic) && (
          <aside className={styles.pCol}>
            {ed.quick.length > 0 && (
              <>
                <div className={`${styles.pLabel} ${styles.pLabelEmber}`}>Quick reads</div>
                <ol className={styles.pQuick}>
                  {ed.quick.map((a, i) => (
                    <li key={a.id} ref={reg(a)} className={dim(a)}>
                      <span className={styles.pNum} aria-hidden>{i + 1}</span>
                      <div>
                        <Out a={a} kit={kit} className={styles.pQuickTitle}>{a.title}</Out>
                        <div className={styles.meta}>{minutesLabel(a.readTime)}</div>
                      </div>
                    </li>
                  ))}
                </ol>
              </>
            )}
            {ed.comic && (
              <div ref={reg(ed.comic)} className={`${styles.pComic} ${dim(ed.comic)}`}>
                <div className={styles.pLabel}>Comic</div>
                {kit.showImages && ed.comic.imageUrl && <Art a={ed.comic} kit={kit} className={styles.pComicArt} />}
                <Out a={ed.comic} kit={kit} className={styles.pQuickTitle}>{ed.comic.title}</Out>
                <div className={styles.meta}>{ed.comic.source}</div>
              </div>
            )}
          </aside>
        )}
      </div>

      {ed.rest.length > 0 && (
        <section className={styles.pMore}>
          <div className={styles.pLabel}>More in this edition</div>
          <ul className={styles.pMoreList}>
            {ed.rest.map(a => (
              <li key={a.id} ref={reg(a)} className={dim(a)}>
                <Out a={a} kit={kit} className={styles.pItem}>{a.title}</Out>
                <div className={styles.meta}>{byline(a)}</div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
