import { useState, useEffect, useCallback, useMemo, useRef, Fragment } from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ResearchThread, ResearchMessage, ResearchSource,
  listThreads, getThread, startThread, renameThread, deleteThread, condenseThread,
  streamResearchReply, apiErrorText,
  listScheduled, createScheduled, patchScheduled, ScheduledAsk,
} from '../services/llm';
import { apiGet, apiPost } from '../services/api';
import { blogEditPathFor } from '../utils/blogUrl';
import { askPathFor } from '../utils/askUrl';
import { MAX_REFERENCES, referenceCommandAt, referenceSuggestions } from '../utils/referenceCommand';
import { EmbedData, commentLabel } from '../utils/noteEmbed';
import { relTime } from '../utils/notifications';
import { matchSlashCommands, SlashCommand } from '../utils/askSlash';
import { formatScheduleTime, localToUtc, utcToLocal, MORNING_LOCAL } from '../utils/scheduleTime';
import { faviconUrl } from '../utils/color';
import { useFeedSearch } from '../hooks/useFeedSearch';
import { useMediaQuery } from '../hooks/useMediaQuery';
import NewtMark from '../components/NewtMark';
import ExploreShareModal from '../components/ExploreShareModal';
import CloseButton from '../components/CloseButton';
import { VIS_META } from '../components/VisibilityMeta';
// Type only, erased at compile time: the save fields a cited card fills in are
// the shell's own shape (SearchPage owns it), not a second copy of one.
import type { SaveFields } from './SearchPage';
import styles from './ResearchPage.module.css';

/**
 * Explore: a conversation with your own model, kept.
 *
 * Called Research until v1.17.0, and the rename was the honest one — you are
 * not conducting research, you are asking for more about something you just
 * read. Everything below the surface still says research: this file, the API
 * routes, the tables. Only what a reader sees changed.
 *
 * Threads are the unit. One starts from a question typed here or from an
 * Explore button on an article, and it lives in the list until deleted —
 * which is the whole point of it being a page rather than a panel. A thread you
 * cannot come back to is a chat window, and there are plenty of those.
 *
 * The page is a chat window first: the conversation fills the room under the
 * shell bar, the transcript scrolls inside it, and the composer sits at its
 * foot. Previous asks live beside it — a sidebar at the widths that have room
 * for one, a button and an overlay below them. The line between the two is
 * 900px, the shell's own line (RAIL_NARROW): two columns of chrome above it,
 * overlays below, so the bookmarks rail and the asks list never have to
 * negotiate the same strip of window.
 *
 * The condense button turns a thread into a private draft post and drops the
 * author into the composer with it. It is the reason the transcript is worth
 * keeping: the conversation is the working-out, and the post is what comes of
 * it.
 */

interface Props {
  navigate: (to: string, replace?: boolean) => void;
  /** Deep link: open this thread on mount. */
  threadId?: string | null;
  /**
   * Start a new thread, from `?url=` (an article's Explore button) or `?q=`
   * (the search bar's /ask). Each distinct seed is consumed exactly once — see
   * the effect that reads it, and why "once per mount" was the wrong rule.
   */
  seed?: { question: string; url?: string } | null;
  /**
   * Articles to attach to the next question, from `?ref=` — the search bar's
   * /reference. Unlike `seed` this asks nothing: it fills the composer's
   * attachment row and waits for a question to be typed.
   */
  seedRefs?: string[];
  /**
   * What /reference can point at, in the same shape the editor's picker takes
   * (see utils/noteEmbed): saved articles and your own posts. Deliberately the
   * same corpus and the same command, because it is the same sentence — "this
   * one, the piece I mean" — said to a note in one place and to a model in the
   * other.
   *
   * The feed archive is searched on the server alongside it: it is too large to
   * hold in the page, and it is the half a reader is least likely to have
   * already filed anywhere.
   */
  references?: EmbedData[];
  /** The reader's folders, so a folder scope can be named and picked. */
  folders?: { id: string; name: string }[];
  /** False while the account has no model connected — the page says so instead. */
  hasModel: boolean;
  onOpenSettings: () => void;
  /**
   * Opens the article reader (text, comments) over the page. Undefined only in
   * a context that has no reader to open, in which case the source card falls
   * back to linking out to the publisher.
   */
  onOpenArticle?: (url: string) => void;
  /**
   * Saves a cited article to the reading list, through the shell's own pipeline
   * — review dialog and shelves included, whatever Settings says it means to
   * save. `card` is the same optimistic-feedback contract every surface hands
   * it: markSaved fires when the save commits, restore when it fails. Absent
   * hides the affordance rather than offering a button that goes nowhere.
   */
  onSaveSource?: (a: SaveFields, card: { markSaved: () => void; restore: () => void }) => void;
  /** Hands an answer to the shell's notes pipeline as a new note. Absent where
      notes aren't mounted, and the door simply isn't drawn. */
  onSaveNote?: (markdown: string, title: string) => void;
  /**
   * The phone's tab bar is standing under the page. The shell shows it on
   * Ask's home (the board draws it there) and stands it down inside a
   * conversation, so the page only needs to clear it on the home - which is
   * the one face whose composer sits at the very foot of the window.
   */
  dockBelow?: boolean;
}

/**
 * How long the Previous asks overlay takes to go back down, in milliseconds.
 *
 * Kept in step with the drawer's exit animation in the stylesheet by hand,
 * because the animation is CSS and the unmount is React and one of them has to
 * wait for the other. Erring short is the safe direction: an overlay that
 * vanishes a frame early is invisible, while one that lingers is a page that
 * feels stuck.
 */
const EXIT_MS = 200;

/**
 * Below this the Previous asks overlay stops being a panel over the chat and
 * becomes a screen, the way every other overlay in the app does on a phone:
 * full bleed, square, over the shell bar rather than beside it. There is no
 * bookmarks rail at this width to be careful of, and a list that insets itself
 * from edges the window has no room to spare buys nothing on a 390px screen.
 *
 * Must match the media query of the same width in the stylesheet — the layout
 * is CSS and the portal below is not, and they have to change together.
 */
const FULLSCREEN = '(max-width: 860px)';

/**
 * A node, either where it was written or lifted out to <body>.
 *
 * Full screen means `position: fixed`, and fixed is only fixed to the window
 * while no ancestor carries a transform — which the shell's body grid does, for
 * good, because its entrance animation is filled both ways. Left in place the
 * "full screen" card would cover the body grid and scroll away with the page.
 * Inset in its own column it has no such problem and stays where it is written,
 * which keeps the rail and the bar live beside it.
 */
function maybePortal(toBody: boolean, node: React.ReactNode) {
  return toBody ? createPortal(node, document.body) : node;
}

/** A turn that is still arriving. Not a ResearchMessage until the server saves it. */
interface Streaming {
  text: string;
  error: string | null;
  /** Articles from the reader's own feed that were pulled in for this answer. */
  sources: ResearchSource[];
  /** What the retrieval did, as checkmarked notes while Newt writes. */
  progress: string[];
}

/** What /api/v1/articles knows about the URL a thread started from. */
interface SourceArticle {
  title: string;
  source: string;
  pubDate: string | null;
  readTime: number | null;
  snippet: string | null;
  imageUrl: string | null;
}

function domainOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

function shortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * The share glyph: a tray with an arrow leaving it, the board's header icon.
 *
 * A conversation that has not been shared has no visibility icon worth showing
 * - a padlock reads as "locked, and it will stay that way". The three tier
 * icons take over the moment it has been.
 */
function ShareIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 15V3" /><path d="M7 8l5-5 5 5" /><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
    </svg>
  );
}

/** Hide an image that 404s rather than leaving a broken-image glyph behind. */
function hideBroken(e: React.SyntheticEvent<HTMLImageElement>) {
  (e.currentTarget as HTMLImageElement).style.display = 'none';
}

/**
 * The article a thread started from, as the card it deserves.
 *
 * The link back used to be one line of grey text under the title, which was
 * strictly less than the app already knew: there is a hero image, a standfirst,
 * a publisher, a date, and a comment thread of your own. Six weeks later the
 * question "what was this about?" is answered by the picture faster than by the
 * URL, so the picture is here — and the whole card opens the reader, which is
 * where the text and the comments are.
 *
 * Both requests fail quietly. A thread whose source article has since dropped
 * out of the feed still shows its title and still links out; a card that could
 * not be enriched is not a reason to break the conversation above it.
 */
function SourceCard({ url, title, onOpen }: {
  url: string;
  title: string;
  onOpen?: (url: string) => void;
}) {
  const [article, setArticle] = useState<SourceArticle | null>(null);
  const [comments, setComments] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setArticle(null);
    setComments(null);
    apiGet<{ article: SourceArticle | null }>(`/api/v1/articles?url=${encodeURIComponent(url)}`)
      .then(d => { if (!cancelled) setArticle(d.article ?? null); })
      .catch(() => {});
    apiPost<{ counts: Record<string, number> }>('/api/v1/comments/counts', { urls: [url] })
      .then(d => { if (!cancelled) setComments(d.counts?.[url] ?? 0); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [url]);

  const domain = domainOf(url);
  const heading = article?.title || title || domain || url;
  const source = article?.source || domain;
  const image = article?.imageUrl || null;
  const meta = [
    shortDate(article?.pubDate),
    article?.readTime != null ? `${article.readTime} min read` : '',
  ].filter(Boolean);
  const open = onOpen ? () => onOpen(url) : null;

  return (
    <aside className={styles.card}>
      <span className={styles.cardRail} aria-hidden />

      {image && (
        open ? (
          <button className={styles.cardThumb} onClick={open} aria-label={`Read ${heading}`}>
            <img src={image} alt="" referrerPolicy="no-referrer" onError={hideBroken} />
          </button>
        ) : (
          <a className={styles.cardThumb} href={url} target="_blank" rel="noopener noreferrer">
            <img src={image} alt="" referrerPolicy="no-referrer" onError={hideBroken} />
          </a>
        )
      )}

      <div className={styles.cardBody}>
        <div className={styles.cardKicker}>
          <span className={styles.cardKickerLabel}>Exploring</span>
          {domain && (
            <img className={styles.cardFavicon} src={faviconUrl(domain)} alt="" onError={hideBroken} />
          )}
          {source && <span className={styles.cardSource}>{source}</span>}
          {meta.map(bit => (
            <span key={bit}>
              <span className={styles.cardDot}>·</span> {bit}
            </span>
          ))}
        </div>

        {open
          ? <button className={styles.cardTitle} onClick={open}>{heading}</button>
          : (
            <a className={styles.cardTitle} href={url} target="_blank" rel="noopener noreferrer">
              {heading}
            </a>
          )}

        {article?.snippet && <p className={styles.cardSnippet}>{article.snippet}</p>}

        <div className={styles.cardActions}>
          {open && (
            <button className={styles.cardAction} onClick={open}>
              Read it here
            </button>
          )}
          {open && comments !== null && comments > 0 && (
            <button className={styles.cardAction} onClick={open}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
              </svg>
              {commentLabel(comments)}
            </button>
          )}
          <a className={styles.cardAction} href={url} target="_blank" rel="noopener noreferrer">
            Open original
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
              <polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" />
            </svg>
          </a>
        </div>
      </div>
    </aside>
  );
}

/**
 * One cited article: where you can go and read it, and what else is worth
 * doing about it once you have. Named for what it is - the citation cards -
 * to keep it apart from the thread's own pinned SourceCard above.
 *
 * These were flat links-to-the-reader, which undersold them twice over. They
 * are articles from your own subscriptions, so Newt has the text and the
 * comment thread — and an answer citing one is usually the moment you most
 * want to act on it: read it here, skim what the model actually saw without
 * leaving the thread (the stored lead), keep it for later (the reading list),
 * or turn it into the next question ("ask about this" attaches it and drafts
 * the ask). Every affordance here goes through plumbing that already existed
 * somewhere else in the app — the reader, the shell's save pipeline with its
 * review dialog, the composer's /reference attachments — rather than inventing
 * a second copy of any of them.
 *
 * The list is stored with the message (see the sources column), snippets and
 * all, so it is still here on a thread opened next month rather than vanishing
 * when the stream ends — which is exactly when a citation stops being
 * decoration and starts being the thing you came back to check.
 */
function CitedSourceCard({ s, onOpen, onSave, saved, onAskAbout }: {
  s: ResearchSource;
  onOpen?: (url: string) => void;
  onSave?: (s: ResearchSource) => void;
  saved: boolean;
  onAskAbout?: (s: ResearchSource) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const domain = domainOf(s.url);
  const when = shortDate(s.pubDate);

  // The card opens the reader where there is one. Where there isn't, the same
  // region is a plain link out — the affordance stays put and only the
  // destination changes.
  const main = (
    <>
      <span className={styles.feedCardKicker}>
        {domain && (
          <img className={styles.feedCardFavicon} src={faviconUrl(domain)} alt="" onError={hideBroken} />
        )}
        <span className={styles.feedCardSource}>{s.source || domain}</span>
        {when && <><span className={styles.cardDot}>·</span><span>{when}</span></>}
      </span>
      <span className={styles.feedCardTitle}>{s.title || s.url}</span>
    </>
  );

  const hasActions = Boolean(s.snippet) || Boolean(onSave) || Boolean(onAskAbout);

  return (
    <div className={styles.feedCard}>
      {onOpen
        ? (
          <button type="button" className={styles.feedCardMain} onClick={() => onOpen(s.url)} title={s.title}>
            {main}
          </button>
        )
        : (
          <a
            className={styles.feedCardMain}
            href={s.url}
            target="_blank"
            rel="noopener noreferrer"
            title={s.title}
          >
            {main}
          </a>
        )}

      {/* What the model saw, skippably. Plain text — these leads come out of
          the ingest extractor, never raw HTML — so nothing here needs
          sanitising before it lands in the DOM. */}
      {expanded && s.snippet && <p className={styles.feedCardSnippet}>{s.snippet}</p>}

      {hasActions && (
        <div className={styles.feedCardActions}>
          {s.snippet && (
            <button
              type="button"
              className={styles.feedCardAction}
              aria-expanded={expanded}
              onClick={() => setExpanded(v => !v)}
            >
              {expanded ? 'Less' : 'What it saw'}
            </button>
          )}
          {onSave && (
            <button
              type="button"
              className={`${styles.feedCardAction} ${saved ? styles.feedCardActionOn : ''}`}
              onClick={() => { if (!saved) onSave(s); }}
              disabled={saved}
            >
              {saved ? 'Saved ✓' : 'Save'}
            </button>
          )}
          {onAskAbout && (
            <button type="button" className={styles.feedCardAction} onClick={() => onAskAbout(s)}>
              Ask about this
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function FeedSources({ sources, onOpen, onSave, savedUrls, onAskAbout }: {
  sources: ResearchSource[];
  onOpen?: (url: string) => void;
  onSave?: (s: ResearchSource) => void;
  savedUrls?: ReadonlySet<string>;
  onAskAbout?: (s: ResearchSource) => void;
}) {
  if (sources.length === 0) return null;

  return (
    <div className={styles.sources}>
      <span className={styles.sourcesLabel}>
        Read {sources.length} article{sources.length === 1 ? '' : 's'} from your feed
      </span>
      <div className={styles.sourceGrid}>
        {sources.map(s => (
          <CitedSourceCard
            key={s.url}
            s={s}
            onOpen={onOpen}
            onSave={onSave}
            saved={savedUrls?.has(s.url) ?? false}
            onAskAbout={onAskAbout}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * How many articles one question may carry. Shared with the other boxes that
 * take /reference, and matching the server's own ceiling — see MAX_REFS in
 * routes/research.ts, which is the one that actually binds.
 */
const MAX_REFS = MAX_REFERENCES;

/**
 * The articles a question attached with /reference, under the question.
 *
 * Distinct from FeedSources above, which is what the *model* went and found.
 * These are what the reader put in front of it, so they are labelled as such and
 * sit under the question rather than over the answer: a citation and an
 * instruction look alike on the page and are not the same claim.
 */
function AttachedRefs({ refs, onOpen, onRemove }: {
  refs: ResearchSource[];
  onOpen?: (url: string) => void;
  onRemove?: (url: string) => void;
}) {
  if (refs.length === 0) return null;

  return (
    <div className={styles.refRow}>
      <span className={styles.refRowLabel}>
        {onRemove ? 'Attached' : `Referenced ${refs.length === 1 ? 'article' : 'articles'}`}
      </span>
      {refs.map(r => {
        const domain = domainOf(r.url);
        return (
          <span key={r.url} className={styles.refChip}>
            <img className={styles.refChipFavicon} src={faviconUrl(domain)} alt="" onError={hideBroken} />
            {/* A chip opens the reader where there is one to open. On the
                composer's own row it doesn't: that row is being edited, and a
                click that navigates away mid-question is the wrong default. */}
            {onOpen && !onRemove ? (
              <button className={styles.refChipTitle} onClick={() => onOpen(r.url)} title={r.title}>
                {r.title || domain || r.url}
              </button>
            ) : (
              <span className={styles.refChipTitle} title={r.title}>{r.title || domain || r.url}</span>
            )}
            {onRemove && (
              <button
                className={styles.refChipRemove}
                onClick={() => onRemove(r.url)}
                aria-label={`Remove ${r.title || domain}`}
              >
                ×
              </button>
            )}
          </span>
        );
      })}
    </div>
  );
}

/** The board's recency buckets for the chats column. */
function threadBucket(iso: string): 'today' | 'week' | 'earlier' {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'earlier';
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (d >= startToday) return 'today';
  const weekStart = new Date(startToday);
  weekStart.setDate(weekStart.getDate() - 6);
  if (d >= weekStart) return 'week';
  return 'earlier';
}

const BUCKET_LABEL = { today: 'Today', week: 'This week', earlier: 'Earlier' } as const;

/** The model cites sources as [n], the number each is listed under; the
    renderer turns those into superscripts that open the numbered source. The
    lookahead keeps real markdown links whose text happens to be a number. */
function citeSuperscripts(body: string): string {
  return body.replace(/\[(\d+)\](?!\()/g, (_m, n: string) => `[${n}](#cite-${n})`);
}

/** Whether a stamp fell on today's local date - "the brief is ready" means it
    ran today, not merely that a run exists. */
function ranToday(iso: string | null): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return false;
  const now = new Date();
  return d.getFullYear() === now.getFullYear()
    && d.getMonth() === now.getMonth()
    && d.getDate() === now.getDate();
}

/**
 * The two questions a blank page offers, as the board draws them: a kicker
 * saying what kind of ask it is, and a whole question that sends on a press.
 *
 * Real questions rather than templates - a card sends the moment it is pressed,
 * so it has to be something this can actually answer. "What happened across my
 * feeds today?" has no keywords to search for, which is why the planner
 * recognises recency questions and hands over the newest articles instead (the
 * digest mode in lib/llm/prompts). The second points at the shelf the reader
 * filled themselves, because saved articles travel with every grounded answer.
 */
const STARTER_CARDS = [
  { kicker: 'Catch up', icon: 'spark', text: 'What happened across my feeds today?' },
  { kicker: 'Reading list', icon: 'bookmark', text: 'What is worth my next 15 minutes?' },
] as const;

/**
 * The inline "Read N articles" affordance. The board collapses what used to be
 * an always-on grid of source cards into one chip that says how much reading
 * went into the answer and opens on a press - the sources are proof, not the
 * point, and the right-hand rail indexes them when there is room for it.
 */
function SourcesChip({ sources, open, onToggle, onOpen, onSave, savedUrls, onAskAbout }: {
  sources: ResearchSource[];
  open: boolean;
  onToggle: () => void;
  onOpen?: (url: string) => void;
  onSave?: (s: ResearchSource) => void;
  savedUrls?: ReadonlySet<string>;
  onAskAbout?: (s: ResearchSource) => void;
}) {
  if (sources.length === 0) return null;
  return (
    <div className={styles.srcChipWrap}>
      <button type="button" className={styles.srcChip} onClick={onToggle} aria-expanded={open}>
        <span className={styles.srcChipFavicons} aria-hidden>
          {sources.slice(0, 4).map(sv => (
            <img key={sv.url} className={styles.srcChipFavicon} src={faviconUrl(domainOf(sv.url))} alt="" onError={hideBroken} />
          ))}
        </span>
        Read {sources.length} article{sources.length === 1 ? '' : 's'} from your feeds
        <svg
          className={styles.srcChipChevron}
          width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden
          style={{ transform: open ? 'rotate(90deg)' : undefined }}
        >
          <polyline points="9 18 15 12 9 6" />
        </svg>
      </button>
      {open && (
        <FeedSources
          sources={sources}
          onOpen={onOpen}
          onSave={onSave}
          savedUrls={savedUrls}
          onAskAbout={onAskAbout}
        />
      )}
    </div>
  );
}

function CopyGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" />
    </svg>
  );
}

function PostGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 20l4-1L19 8l-3-3L5 16z" /><path d="M15 5l3 3" />
    </svg>
  );
}

function SendGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 19V5" /><path d="M5 12l7-7 7 7" />
    </svg>
  );
}

function StopGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <rect x="5" y="5" width="14" height="14" rx="2.5" />
    </svg>
  );
}

/** Ask again / try again: the arrow coming back round. */
function RetryGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" />
    </svg>
  );
}

function PaperclipGlyph() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </svg>
  );
}

/** Quick: the bolt. */
function BoltGlyph() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M13 2L4 14h7l-1 8 9-12h-7z" />
    </svg>
  );
}

/** Deep: rings going in. */
function DeepGlyph() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.2" strokeLinecap="round" aria-hidden>
      <circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" />
    </svg>
  );
}

function SparkGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinejoin="round" aria-hidden>
      <path d="M12 3l2.2 6.3L21 12l-6.8 2.7L12 21l-2.2-6.3L3 12l6.8-2.7z" />
    </svg>
  );
}

function MenuGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M4 7h16" /><path d="M4 12h16" /><path d="M4 17h16" />
    </svg>
  );
}

function PlusGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.4" strokeLinecap="round" aria-hidden>
      <path d="M12 5v14" /><path d="M5 12h14" />
    </svg>
  );
}

function SearchGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" />
    </svg>
  );
}

function ChevronRightGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M9 18l6-6-6-6" />
    </svg>
  );
}

function BookmarkGlyph({ filled }: { filled?: boolean }) {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 4h12v17l-6-4-6 4z" />
    </svg>
  );
}

/** The composer's scope: one chip that says where the answer looks and opens
    the three it can look at. The board draws it beside the send rather than in
    a settings page, because it is a property of the question being asked. */
function ScopeChip({ scope, onScope, folders, open, setOpen, down = false }: {
  scope: string;
  onScope: (s: string) => void;
  folders: { id: string; name: string }[];
  open: boolean;
  setOpen: (o: boolean) => void;
  /** Open below the chip rather than above it - the blank page's composer is
      near the top of the window, the docked one at its foot. */
  down?: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setOpen(false); }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, setOpen]);
  const folder = scope.startsWith('folder:') ? folders.find(f => f.id === scope.slice('folder:'.length)) : undefined;
  const label = folder ? folder.name
    : scope === 'saved' ? 'Reading list'
    : scope === 'today' ? 'Today' : 'All feeds';
  return (
    <div className={styles.scopeChipWrap} ref={wrapRef}>
      <button
        type="button"
        className={styles.scopeChip}
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Where the answer looks"
      >
        <FeedsGlyph />
        {label}
        <ChevronGlyph />
      </button>
      {open && (
        <div className={`${styles.scopePop} ${down ? styles.scopePopDown : ''}`} role="menu" aria-label="Where the answer looks">
          {([['feeds', 'All feeds'], ['saved', 'Reading list'], ['today', 'Today']] as const).map(([v, l]) => (
            <button
              key={v}
              type="button"
              role="menuitemradio"
              aria-checked={scope === v}
              className={scope === v ? styles.scopeOn : styles.scopeOff}
              onClick={() => { onScope(v); setOpen(false); }}
            >
              {l}
            </button>
          ))}
          {folders.length > 0 && <div className={styles.scopeSep} aria-hidden />}
          {folders.map(f => (
            <button
              key={f.id}
              type="button"
              role="menuitemradio"
              aria-checked={scope === `folder:${f.id}`}
              className={scope === `folder:${f.id}` ? styles.scopeOn : styles.scopeOff}
              onClick={() => { onScope(`folder:${f.id}`); setOpen(false); }}
            >
              {f.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function CheckGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 6L9 17l-5-5" />
    </svg>
  );
}

function ClockGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 3" />
    </svg>
  );
}

function NoteGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <path d="M14 3v6h6" /><path d="M9 13h6" /><path d="M9 17h4" />
    </svg>
  );
}

/** All feeds: the stack of layers the board draws on the scope chip. */
function FeedsGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 3l9 5-9 5-9-5z" /><path d="M3 13l9 5 9-5" />
    </svg>
  );
}

function ChevronGlyph() {
  return (
    <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2.5 4.5L6 8l3.5-3.5" />
    </svg>
  );
}

export default function ResearchPage({
  navigate, threadId, seed, seedRefs, references = [], folders = [], hasModel, onOpenSettings, onOpenArticle,
  onSaveSource, onSaveNote, dockBelow = false,
}: Props) {
  const [threads, setThreads] = useState<ResearchThread[]>([]);
  // The per-conversation answer depth the composer's Quick/Deep toggle sets:
  // the two ends of the server's depth dial, as the board draws them.
  const [depth, setDepth] = useState<'brief' | 'thorough'>('brief');
  // Where the answer looks: the whole feed, the reading list alone, or only
  // what arrived today. The chip in the composer says which; the slash commands
  // /saved and /today set it.
  const [scope, setScope] = useState<string>('feeds');
  // The scope popover's open state lives here so /folder can open it.
  const [scopeOpen, setScopeOpen] = useState(false);
  // Searching the kept conversations, the way the board's chats column draws
  // it: a glyph that becomes the field, filtering the list in place.
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatQuery, setChatQuery] = useState('');
  // The inline "Read N articles" chip, open or collapsed.
  const [sourcesOpen, setSourcesOpen] = useState(false);
  // Which answer's Copy has just been pressed, so it can say so.
  const [copiedId, setCopiedId] = useState<string | null>(null);
  // Which answer's Save-as-note has just been pressed, so it can say so.
  const [noteSavedId, setNoteSavedId] = useState<string | null>(null);
  /**
   * Null on mount even when the URL names a thread, and that is the fix rather
   * than the oversight.
   *
   * Seeding this from `threadId` is what a deep link looks like, so it read
   * correctly — and it meant the effect below, which fetches the transcript,
   * was guarded by `threadId !== activeId` against a value that already
   * matched. Nothing was ever fetched. Opening /ask/<id> directly, or
   * reloading one, gave you the conversation's title from the list and an empty
   * transcript underneath it, every time.
   *
   * Starting at null makes the URL and the state genuinely disagree for one
   * commit, which is what that effect exists to reconcile.
   */
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ResearchMessage[]>([]);
  const [streaming, setStreaming] = useState<Streaming | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [condensing, setCondensing] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  /**
   * A share asked for from the index, before its transcript is here.
   *
   * The dialog is a preview of the whole conversation, so it cannot open until
   * the messages have loaded — see the effect that hands off between the two.
   */
  /** Articles attached to the question being typed. Cleared when it is sent. */
  const [refs, setRefs] = useState<ResearchSource[]>([]);
  /**
   * Whether the Previous asks overlay is up — the narrow-width half of the
   * thread list.
   *
   * Above 900px the list is a sidebar beside the chat and this is never set.
   * Below it the list has no column to stand in, so the header's button
   * raises it over the chat and picking an ask puts it back down. The same
   * line the shell draws at RAIL_NARROW: two columns of chrome above it,
   * overlays below.
   */
  const [listOpen, setListOpen] = useState(false);
  /** On its way back down. Held for EXIT_MS so the animation can be seen. */
  const [listClosing, setListClosing] = useState(false);
  /**
   * The sidebar's width of screen. The inverse of the shell's own RAIL_NARROW,
   * so the page's column-or-overlay decision is made once, by the same number
   * the shell draws its rail at, and the two never disagree about the width.
   */
  const wide = useMediaQuery('(min-width: 901px)');
  /**
   * Room for the sources rail as well. The chats column, the shell's own rail
   * and a sources rail leave a 900px window a 220px conversation, which is a
   * column of three-word lines; below this the answer's own "Read N articles"
   * chip is the index, and it was always the whole of it on a phone.
   */
  const roomy = useMediaQuery('(min-width: 1240px)');
  const fullscreen = useMediaQuery(FULLSCREEN);
  // What the last answer cost, in dollars. Null when the model has no known
  // price — a self-hosted endpoint, or one Newt doesn't have in its catalogue.
  const [lastCost, setLastCost] = useState<number | null>(null);

  // The live stream's cancel function. Held in a ref rather than state because
  // nothing renders from it and replacing it must not schedule a render.
  const cancelRef = useRef<(() => void) | null>(null);
  /** The scroller, and the box inside it whose height is the content's. */
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const scrollInnerRef = useRef<HTMLDivElement | null>(null);
  /**
   * Whether the transcript is still following the newest turn.
   *
   * True until you scroll up to read something back, and true again the moment
   * you return to the bottom — following is only ever wrong while somebody is
   * deliberately looking at an older answer.
   */
  const stickRef = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  /**
   * The seed already acted on, as a string, rather than a "have I seeded yet"
   * boolean.
   *
   * The boolean was the bug behind /ask doing nothing from inside Explore. The
   * page is already mounted there, so asking again only changes the query
   * string — no remount, the flag is still set from the first time, and the new
   * question is silently dropped. It looked like /ask was broken and worked
   * after a reload, because a reload is the one thing that clears the flag.
   *
   * Keyed on the seed's content instead, a second question is a second seed and
   * fires. Asking the *same* question twice in a row still won't, which is the
   * right call: that is what re-rendering on an unchanged URL looks like, and
   * the composer is there for anyone who genuinely wants it asked twice.
   */
  const seededRef = useRef<string | null>(null);
  /** The same once-per-content rule, for the articles arriving on `?ref=`. */
  const seededRefsRef = useRef<string | null>(null);

  const active = threads.find(t => t.id === activeId) ?? null;

  // The share dialog belongs to one conversation. Leaving it open across a
  // switch would show one thread's transcript above another thread's controls.
  useEffect(() => { setSharing(false); }, [activeId]);

  // Share, asked for from a card in the index. The thread has to be opened and
  // its transcript fetched first — the dialog exists to show you what you are
  // about to publish, and it has nothing to show until then. Declared after the
  // reset above so that on the commit where both fire, this one wins.
  // ── Raising and lowering the Previous asks overlay ────────────────────────

  /**
   * The pending unmount, while the overlay plays its exit.
   *
   * A ref rather than state because nothing renders from it: it exists so that
   * the overlay can be raised again while it is on its way down, which is what
   * happens whenever somebody taps the button twice in a row.
   */
  const exitTimer = useRef<number | null>(null);

  const raiseList = useCallback(() => {
    if (exitTimer.current !== null) {
      window.clearTimeout(exitTimer.current);
      exitTimer.current = null;
    }
    setListClosing(false);
    setListOpen(true);
  }, []);

  /**
   * Put the overlay down.
   *
   * The chat it was covering never moved — picking an ask or tapping off it
   * changes nothing but the list — so there is nothing to restore underneath.
   * The unmount waits for the exit animation for the same reason the old
   * sheet's did: unmounting first and animating nothing is what "it just
   * disappears" looks like.
   */
  const closeList = useCallback(() => {
    if (exitTimer.current !== null) return;
    setListClosing(true);
    exitTimer.current = window.setTimeout(() => {
      exitTimer.current = null;
      setListClosing(false);
      setListOpen(false);
    }, EXIT_MS);
  }, []);

  // A page that goes away mid-exit must not come back to set state on itself.
  useEffect(() => () => {
    if (exitTimer.current !== null) window.clearTimeout(exitTimer.current);
  }, []);

  // Growing past the breakpoint brings the sidebar with it, and an overlay
  // raised below the line would be a list standing in for a list that is now
  // on screen beside the chat.
  useEffect(() => {
    if (wide && listOpen) {
      if (exitTimer.current !== null) {
        window.clearTimeout(exitTimer.current);
        exitTimer.current = null;
      }
      setListClosing(false);
      setListOpen(false);
    }
  }, [wide, listOpen]);

  // ── References ────────────────────────────────────────────────────────────

  /**
   * What the composer is currently searching for, or null when it holds an
   * ordinary question. `/reference` on its own is the empty string, which opens
   * the picker with nothing in it yet rather than leaving it closed.
   *
   * Read from the end of the draft rather than the start of it: this is a
   * question box, and "what caused /reference" is how a question that needs a
   * citation actually gets typed. See referenceCommandAt.
   */
  const refCmd = referenceCommandAt(draft);
  const refTerm = refCmd?.query ?? null;
  // A bare slash command being typed - no space yet, and not the reference
  // command itself, which opens its own picker - raises the command popover.
  // /reference has a picker of its own, so a bare "/reference" belongs to that
  // rather than to the command menu as well.
  const slashHits = refTerm === null ? matchSlashCommands(draft) : null;
  // Which row the arrow keys are on. Reset whenever the list it indexes
  // changes length, so it never points past the end of a narrowed list.
  const [slashIdx, setSlashIdx] = useState(0);
  const slashCount = slashHits?.length ?? 0;
  useEffect(() => { setSlashIdx(0); }, [slashCount]);
  /**
   * /schedule, chosen: the next question sent is also kept as a daily ask.
   *
   * The command used to schedule the composer's contents on the spot - but the
   * menu only shows while the composer holds a bare command, so what it
   * scheduled was the string "/sche". Now it arms the composer instead (the
   * chip says so, and its × disarms it), and the question it runs is the one
   * you then type.
   */
  const [scheduleNext, setScheduleNext] = useState(false);
  // Armed for the question being typed here, so it does not follow the reader
  // into another conversation. Sending clears it before the thread changes.
  useEffect(() => { setScheduleNext(false); }, [activeId]);

  // The scheduled asks: the SCHEDULED bucket in the chats column, the
  // "brief is ready" door on the home, and the runs-at line under the composer.
  const [scheduled, setScheduled] = useState<ScheduledAsk[]>([]);
  const [editOpen, setEditOpen] = useState(false);
  // Local, as the time input shows it; converted to the server's UTC on save.
  const [editTime, setEditTime] = useState(MORNING_LOCAL);
  const refreshScheduled = useCallback(() => {
    listScheduled().then(d => setScheduled(d.scheduled ?? [])).catch(() => {});
  }, []);
  useEffect(() => { refreshScheduled(); }, [refreshScheduled]);
  const briefReady = useMemo(
    () => scheduled.find(sc => sc.enabled && sc.lastThreadId && ranToday(sc.lastRunAt)) ?? null,
    [scheduled],
  );
  function saveEditTime() {
    if (!scheduled[0]) return;
    patchScheduled(scheduled[0].id, { timeUtc: localToUtc(editTime) })
      .then(() => { refreshScheduled(); setEditOpen(false); })
      .catch(() => {});
  }

  // An answer's markdown, with its [n] citations rendered as superscripts that
  // open the numbered source in the rail. Shared by the saved turn and the
  // streaming one so a citation behaves the same the moment it appears.
  const renderAnswer = (body: string, sources: ResearchSource[]) => (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        a: (props) => {
          const href = props.href ?? '';
          if (!href.startsWith('#cite-')) return <a {...props} />;
          const n = Number(href.slice('#cite-'.length));
          const src = sources[n - 1];
          // The number shown is the rail's, not the turn's: the model cites
          // within its own context block, but the reader reads one numbered
          // list for the whole conversation, so a citation has to point at the
          // number they can see beside it.
          const global = railSources.findIndex(sv => sv.url === src?.url) + 1;
          return (
            <sup className={styles.citeSup}>
              <button
                type="button"
                title={src ? src.title : `Source ${n}`}
                onClick={() => { if (src) onOpenArticle?.(src.url); }}
              >
                {global > 0 ? global : n}
              </button>
            </sup>
          );
        },
      }}
    >
      {citeSuperscripts(body)}
    </ReactMarkdown>
  );
  const refRest = refCmd?.rest ?? '';
  const refHits = useFeedSearch(refTerm ?? '');

  const attachRef = useCallback((source: ResearchSource) => {
    setRefs(prev => (
      prev.length >= MAX_REFS || prev.some(r => r.url === source.url) ? prev : [...prev, source]
    ));
    // The command has done its job, so it comes back out of the composer - it
    // would otherwise be sent to the model as part of what was asked. Only the
    // command: the question it was appended to stays put, with a space to carry
    // on typing after.
    setDraft(refRest ? `${refRest} ` : '');
    inputRef.current?.focus();
  }, [refRest]);

  const detachRef = useCallback((url: string) => {
    setRefs(prev => prev.filter(r => r.url !== url));
  }, []);

  // ── Cited-source actions ─────────────────────────────────────────────────

  /**
   * Which cited articles have been saved this session, so their cards can say
   * so. Optimistic like every other save surface here: markSaved fires when
   * the shell's pipeline commits, restore if the write fails. The reading list
   * remains the source of truth for whether one is actually on it - a stale ✓
   * only means this page hasn't heard about something you did somewhere else.
   */
  const [savedSources, setSavedSources] = useState<ReadonlySet<string>>(new Set());
  const markSourceSaved = useCallback((url: string) => setSavedSources(prev => {
    const next = new Set(prev); next.add(url); return next;
  }), []);
  const unmarkSourceSaved = useCallback((url: string) => setSavedSources(prev => {
    if (!prev.has(url)) return prev;
    const next = new Set(prev); next.delete(url); return next;
  }), []);

  /** Saving a citation goes through the shell's own pipeline, dialog and shelves included. */
  const saveCitedSource = useCallback((s: ResearchSource) => {
    if (!onSaveSource) return;
    const domain = domainOf(s.url);
    onSaveSource(
      {
        url: s.url,
        title: s.title.trim() || domain || s.url,
        source: s.source || domain || '',
        categories: [],
        readTime: null,
        imageUrl: null,
        // What the model saw becomes what the saved row leads with; absent
        // saves the column's empty default, the same as any feed-less save.
        snippet: s.snippet ?? null,
      },
      { markSaved: () => markSourceSaved(s.url), restore: () => unmarkSourceSaved(s.url) },
    );
  }, [onSaveSource, markSourceSaved, unmarkSourceSaved]);

  /**
   * "Ask about this": attach the cited article the way /reference would and
   * draft the question around it — but do not send. A suggestion chip is
   * already a whole question and sends on click; an article alone is not, and
   * firing one off would spend the turn on words the reader did not choose.
   */
  const askAboutSource = useCallback((s: ResearchSource) => {
    setRefs(prev => (
      prev.length >= MAX_REFS || prev.some(r => r.url === s.url) ? prev : [...prev, s]
    ));
    const subject = s.title.trim() || domainOf(s.url) || s.url;
    setDraft(`Go deeper on “${subject}” — pull out what matters and what I should watch for.`);
    inputRef.current?.focus();
  }, []);

  /**
   * The articles the picker is offering — see referenceSuggestions, which is
   * the same list the newt button's Ask field offers, ranked the same way.
   *
   * A date is the one thing a suggestion has no cheap way to know, so the
   * ResearchSource it becomes carries none. The chip it turns into doesn't show
   * one either, and the server resolves the article properly on send.
   */
  const refSuggestions = useMemo<ResearchSource[]>(
    () => referenceSuggestions(refTerm ?? '', references, refHits, refs.map(r => r.url))
      .map(s => ({ ...s, pubDate: null })),
    [refTerm, refHits, references, refs],
  );

  // ── Loading ───────────────────────────────────────────────────────────────

  const loadThreads = useCallback(async () => {
    try {
      const { threads: list } = await listThreads();
      // ?? [] for the same reason useMyPosts guards its list: a reply without
      // the key - a proxy, a broken gateway, a test mock - would otherwise
      // poison the state with undefined and crash every render that reads it.
      const safe = list ?? [];
      setThreads(safe);
      return safe;
    } catch {
      setError('Could not load your threads.');
      return [];
    }
  }, []);

  useEffect(() => { loadThreads(); }, [loadThreads]);

  const openThread = useCallback(async (id: string) => {
    // Whatever was streaming belonged to the thread being left.
    cancelRef.current?.();
    cancelRef.current = null;
    setStreaming(null);
    setActiveId(id);
    setLastCost(null);
    setError(null);
    // The overlay, if it is what the pick came from, goes down behind the
    // conversation that opened — the chat is already showing it.
    closeList();
    // Keeps the address bar honest about which thread is open, so reloading or
    // sharing gets you this one. `navigate` no-ops when the URL already matches,
    // which is the case when this ran *because* of the URL changing.
    navigate(askPathFor(id));
    try {
      const { messages: msgs } = await getThread(id);
      setMessages(msgs);
    } catch {
      setError('Could not open that thread.');
      setMessages([]);
    }
  }, [navigate, closeList]);

  useEffect(() => {
    if (threadId && threadId !== activeId) openThread(threadId);
    // activeId is deliberately not a dependency: this reacts to the URL
    // changing, not to the page opening a thread of its own accord.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId, openThread]);

  // ── Asking ────────────────────────────────────────────────────────────────

  /** Stream the next assistant turn into `streaming`, then fold it into the list. */
  const runReply = useCallback((id: string, question?: string, refUrls: string[] = []) => {
    setStreaming({ text: '', error: null, sources: [], progress: [] });
    cancelRef.current = streamResearchReply(id, question, refUrls, depth, scope, {
      onDelta: (text) => setStreaming(prev => (
        prev ? { ...prev, text: prev.text + text } : { text, error: null, sources: [], progress: [] }
      )),
      onSources: (sources) => setStreaming(prev => (
        prev ? { ...prev, sources } : { text: '', error: null, sources, progress: [] }
      )),
      onProgress: (text) => setStreaming(prev => (
        prev ? { ...prev, progress: [...prev.progress, text] } : { text: '', error: null, sources: [], progress: [text] }
      )),
      // What the server made of the attachments, which is not always what was
      // sent: a URL it has no record of resolves to nothing. Written back over
      // the optimistic question so the chips under it stop claiming an article
      // the model never actually saw.
      onReferences: (references) => setMessages(prev => {
        const last = prev.length - 1;
        if (last < 0 || prev[last].role !== 'user') return prev;
        return prev.map((m, i) => (i === last ? { ...m, sources: references } : m));
      }),
      // The turn stays on screen with its error, but it is over: the stream
      // never sends `done` after an `error`, and leaving the cancel and the
      // in-flight state up left the composer showing Stop and refusing every
      // follow-up until somebody thought to press it. See `inFlight`.
      onError: (message) => {
        cancelRef.current = null;
        setStreaming(prev => ({
          text: prev?.text ?? '', error: message, sources: prev?.sources ?? [],
          progress: prev?.progress ?? [],
        }));
      },
      onDone: (payload) => {
        cancelRef.current = null;
        setStreaming(null);
        if (payload.message) setMessages(prev => [...prev, payload.message!]);
        // Kept out of the message list because it isn't part of the answer: it
        // describes the request that produced it, and it applies to the most
        // recent turn only.
        setLastCost(typeof payload.costUsd === 'number' ? payload.costUsd : null);
        // The thread's updatedAt just changed, which is what the sidebar sorts
        // on — and its title may have been set from the first question.
        loadThreads();
      },
    });
    // depth and scope are read when the request goes out, so they have to be
    // dependencies: with only loadThreads here the callback was built once,
    // closed over the first render's 'brief' and 'feeds', and every answer went
    // out Quick over all feeds whatever the toggle and the chip said.
  }, [loadThreads, depth, scope]);

  /**
   * Send a question.
   *
   * `fresh` forces a new thread instead of a follow-up in whatever is open. A
   * seed always sets it: arriving at /explore?q= or ?url= means "start
   * something", and the thread on screen is whatever you happened to be reading
   * before — appending to that would file a question about one article inside a
   * conversation about another.
   */
  const ask = useCallback(async (
    question: string,
    opts?: { url?: string; fresh?: boolean; refs?: ResearchSource[] },
  ) => {
    const text = question.trim();
    const { url, fresh = false, refs: attached = [] } = opts ?? {};
    if (!text) return;
    // A seed outranks an answer already in flight — the reader has navigated
    // somewhere new, so the old turn is abandoned rather than allowed to block
    // the new one. Everything else waits its turn.
    if (!fresh && (busy || (streaming && !streaming.error))) return;
    if (fresh) {
      cancelRef.current?.();
      cancelRef.current = null;
      setStreaming(null);
      setMessages([]);
      setLastCost(null);
      // The old thread goes with its transcript. Clearing one without the other
      // would leave a blank page still pointed at the thread that was open, and
      // if the create below fails that is where the next follow-up would
      // silently land.
      setActiveId(null);
    }
    setError(null);
    setBusy(true);
    const refUrls = attached.map(r => r.url);

    // Empty the composer only if what went out is what was in it. A question
    // that came from a follow-up chip or an article's Explore button must not
    // take a half-typed one down with it. Written as a functional update so
    // this doesn't have to depend on `draft` and be rebuilt on every keystroke.
    const clearDraftIfSent = () => setDraft(prev => (prev.trim() === text ? '' : prev));
    // The attachments belong to the question that has just left, whether or not
    // the composer's text did — a follow-up chip clicked with articles pinned
    // sends them, and it would be a strange thing to leave them behind for the
    // next question to inherit silently.
    const clearRefs = () => { if (refUrls.length > 0) setRefs([]); };

    try {
      if (activeId && !fresh) {
        // Show the question immediately with a placeholder id. The server sends
        // the real one back on `meta`, but nothing here needs it — the message
        // is replaced wholesale when the thread reloads.
        setMessages(prev => [...prev, {
          id: `pending-${Date.now()}`,
          role: 'user',
          body: text,
          suggestions: [],
          // Shown straight away as the chips under the question, then corrected
          // by the server's `meta` if any of them didn't resolve.
          sources: attached,
          createdAt: new Date().toISOString(),
        }]);
        clearDraftIfSent();
        clearRefs();
        runReply(activeId, text, refUrls);
      } else {
        const { thread, messages: msgs } = await startThread(text, url, refUrls);
        setThreads(prev => [thread, ...prev]);
        setActiveId(thread.id);
        setMessages(msgs);
        clearDraftIfSent();
        clearRefs();
        // Put the thread's own address in the bar, replacing whatever got us
        // here. Two things depend on it: a thread started by /ask is
        // linkable and reloadable from the moment it exists, and the spent
        // `?q=` instruction is gone — so a reload re-opens this thread instead
        // of starting an identical second one, which is what it used to do.
        //
        // Safe against the deep-link effect below: `activeId` is already set to
        // this thread in the same commit, so the `threadId !== activeId` guard
        // there holds and nothing re-fetches over the stream about to start.
        navigate(askPathFor(thread.id), true);
        // The opening question is already stored, so the reply is asked for
        // without re-sending it.
        runReply(thread.id);
      }
    } catch (err) {
      setError(apiErrorText(err, 'Could not start that.'));
    } finally {
      setBusy(false);
    }
  }, [activeId, busy, streaming, runReply, navigate]);

  /**
   * A `?ref=` URL, as the chip it has to become.
   *
   * Titles are resolved here rather than carried in the URL: a chip needs a
   * headline, and a link with the headline in it would be unreadable and would
   * go stale the moment the publisher fixed a typo. A URL Newt has no record of
   * falls back to its domain rather than vanishing — the server drops it on
   * send, and being told which one it dropped beats a chip that never appeared.
   */
  const resolveRefs = useCallback((urls: string[]): Promise<ResearchSource[]> => (
    Promise.all(urls.map(async (url) => {
      const data = await apiGet<{ article: SourceArticle | null }>(
        `/api/v1/articles?url=${encodeURIComponent(url)}`,
      ).catch(() => null);
      const domain = domainOf(url);
      return {
        url,
        title: data?.article?.title || domain || url,
        source: data?.article?.source || domain,
        pubDate: data?.article?.pubDate ?? null,
      };
    }))
  ), []);

  // Both seeds, as strings. The props they come from are rebuilt on every
  // render of the shell above, so depending on them directly would re-run these
  // effects for no reason.
  const seedKey = seed ? `${seed.url ?? ''}\n${seed.question}` : '';
  const seedRefsKey = (seedRefs ?? []).slice(0, MAX_REFS).join('\n');

  /**
   * Has this page really gone away?
   *
   * Both effects below claim their seed up front and then wait on the network,
   * and what happens in between decides whether the question is asked at all.
   * An effect-scoped `cancelled` flag is the wrong instrument for that, because
   * an effect cleanup does not mean the page has gone: StrictMode runs every
   * effect as mount → cleanup → mount, so in development the cleanup fired
   * while the request was still out, cancelled it, and the re-run then found
   * the seed already claimed and did nothing. A question typed into the newt
   * button arrived at an empty Explore with `?q=` still in the address bar, and
   * a `?ref=` link attached nothing — every time, on every dev reload.
   *
   * Only a real unmount should stop the work, which is what this is. Set on the
   * way in as well as cleared on the way out, since StrictMode's cleanup runs
   * against a page that is still very much on screen.
   */
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  /**
   * The live `ask`, for the seed effect to call without depending on it.
   *
   * Its identity changes with `activeId`, `busy` and `streaming` — all three of
   * which change the moment a question goes out. Taking it as a dependency
   * would re-run the effect mid-flight, which is the same trap as above from
   * the other direction.
   */
  const askRef = useRef(ask);
  askRef.current = ask;

  // A thread started from an article's Explore button, the search bar's /ask, or
  // the newt button's Ask field. Keyed on the seed rather than on the mount —
  // see `seededRef`.
  useEffect(() => {
    if (!seed || !hasModel) return;
    const key = `${seedKey}\n${seedRefsKey}`;
    if (seededRef.current === key) return;
    seededRef.current = key;
    // Articles arriving alongside a question belong *to* that question, so they
    // are resolved before it goes rather than in parallel with it. The effect
    // below would otherwise be racing this one to attach them, and losing: it
    // sets state the question was read from several milliseconds earlier, and
    // the model would be asked to compare three articles it was never handed.
    seededRefsRef.current = seedRefsKey;
    const { question, url } = seed;
    const wanted = seedRefsKey ? seedRefsKey.split('\n') : [];
    (async () => {
      const attached = wanted.length > 0 ? await resolveRefs(wanted) : [];
      if (!mountedRef.current) return;
      askRef.current(question, { url, fresh: true, refs: attached });
    })();
    // No cleanup, deliberately — see mountedRef. The seed is claimed once and
    // is always sent.
    //
    // seed is read for its two fields, which seedKey already stands for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedKey, seedRefsKey, hasModel, resolveRefs]);

  /**
   * Articles handed over on their own by the search bar's /reference, on
   * `?ref=` with no `?q=`.
   *
   * Nothing is asked. They land in the composer's attachment row and wait for a
   * question, which is the whole difference between this and `?q=` above — and
   * why they do *not* force a new thread: attaching an article to the
   * conversation already open is a normal thing to want, and starting a fresh
   * one behind the reader's back would be a strange way to answer it.
   */
  useEffect(() => {
    if (!seedRefsKey || seededRefsRef.current === seedRefsKey) return;
    // A question in the same URL owns them — the seed effect above resolves and
    // sends them itself.
    if (seedKey) return;
    seededRefsRef.current = seedRefsKey;

    (async () => {
      const resolved = await resolveRefs(seedRefsKey.split('\n'));
      if (!mountedRef.current) return;
      setRefs(prev => {
        const merged = [...prev];
        for (const r of resolved) {
          if (merged.length >= MAX_REFS || merged.some(m => m.url === r.url)) continue;
          merged.push(r);
        }
        return merged;
      });
      inputRef.current?.focus();
      // Spend the instruction: without this a reload attaches the same article
      // again, and the thread that was open would drop out of the address bar.
      navigate(askPathFor(activeId ?? undefined), true);
    })();
    // Unmount is the only thing that stops this - see mountedRef above.
    // activeId is read to keep the address bar pointed at the open thread, not
    // to re-run this — the key guard above owns when it fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedRefsKey, seedKey, resolveRefs, navigate]);

  /**
   * Keep the newest turn in view while it writes.
   *
   * A standing pin rather than one scroll per message, because things arrive in
   * the transcript after the message they belong to does: the source card fills
   * in from two requests of its own, and an answer's feed sources land before
   * its prose. Scrolling once, when the message list changed, therefore left
   * the view a card's height short of the bottom — reliably, on every thread
   * that started from an article.
   *
   * Watching the content box instead means every one of those late arrivals
   * moves the view, and none of them has to announce itself to do so.
   */
  useEffect(() => {
    const box = scrollRef.current;
    const inner = scrollInnerRef.current;
    if (!box || !inner) return;
    // 48px of slack: a scroller is rarely at exactly its end, and a pixel of
    // drift must not be read as "gone back to look at something".
    const onScroll = () => {
      stickRef.current = box.scrollHeight - box.scrollTop - box.clientHeight < 48;
    };
    box.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(() => {
      if (stickRef.current) box.scrollTop = box.scrollHeight;
    });
    ro.observe(inner);
    return () => {
      box.removeEventListener('scroll', onScroll);
      ro.disconnect();
    };
    // The transcript is mounted for the life of the page now — the chat is the
    // page — so there is nothing to re-attach when a conversation opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A conversation just opened is one you want the end of, whatever you were
  // doing in the last one.
  useEffect(() => { stickRef.current = true; }, [activeId]);


  // Stop the upstream call if the page goes away mid-answer.
  useEffect(() => () => cancelRef.current?.(), []);

  // ── Thread actions ────────────────────────────────────────────────────────

  /**
   * Everything about the open thread, cleared. Deleting a thread from the list
   * and starting a new one are the same clearing-up, and neither has a layer
   * to raise or put down any more — the chat is the page.
   */
  function clearThread() {
    cancelRef.current?.();
    cancelRef.current = null;
    setStreaming(null);
    setActiveId(null);
    setMessages([]);
    setDraft('');
    setRefs([]);
    setLastCost(null);
    setError(null);
    // Back to the bare /explore, dropping both the old thread's id and any
    // spent `?q=`. Without this a reload would reopen the thread just left.
    navigate(askPathFor());
  }

  function newThread() {
    clearThread();
    // The composer is the only thing in an empty chat, so it is what the
    // button was pressed for.
    setTimeout(() => inputRef.current?.focus(), 0);
  }


  /**
   * Escape puts the Previous asks overlay down.
   *
   * Escape is claimed by the innermost thing that has a use for it, in this
   * order: a half-typed /reference (handled on the textarea, which sees the key
   * first), then the share dialog (its own listener), then this. So the guard
   * is only about the dialog — without it one press would close both.
   */
  useEffect(() => {
    if (!listOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !sharing) closeList();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [listOpen, sharing, closeList]);

  async function commitRename(id: string) {
    const title = renameText.trim();
    setRenaming(null);
    if (!title) return;
    setThreads(prev => prev.map(t => t.id === id ? { ...t, title } : t));
    try { await renameThread(id, title); } catch { loadThreads(); }
  }

  async function handleDelete(id: string) {
    setConfirmDelete(null);
    setThreads(prev => prev.filter(t => t.id !== id));
    // Deliberately not newThread(): deleting a card from the list is not a
    // request to start writing, and answering a tap on an × by throwing the
    // reader into a blank composer is a strange way to read one.
    if (id === activeId) clearThread();
    try { await deleteThread(id); } catch { loadThreads(); }
  }

  async function handleCondense() {
    if (!activeId || condensing) return;
    setCondensing(true);
    setError(null);
    try {
      const { post } = await condenseThread(activeId);
      navigate(blogEditPathFor(post.id));
    } catch (err) {
      setError(apiErrorText(err, 'Could not condense this into a post.'));
    } finally {
      setCondensing(false);
    }
  }

  /**
   * Whether an answer is actually arriving. `streaming` also holds a turn that
   * failed, so its words and its error stay on screen - and a failed turn must
   * not hold the composer hostage the way a live one does.
   */
  const inFlight = streaming !== null && !streaming.error;

  function send() {
    // A composer holding a half-typed /reference is picking an article, not
    // asking a question. Enter there would send "/reference clim" to the model.
    if (refTerm !== null) {
      if (refSuggestions.length > 0) attachRef(refSuggestions[0]);
      return;
    }
    const text = draft.trim();
    if (!text) return;
    // /schedule armed the composer: this question is also kept as a daily ask,
    // at seven on the reader's own clock, with the scope and depth it was asked
    // with. Fire-and-forget - the answer below is what the reader is waiting
    // for, and the list picks the schedule up when it lands.
    if (scheduleNext) {
      setScheduleNext(false);
      createScheduled(text, scope, depth, localToUtc(MORNING_LOCAL))
        .then(() => refreshScheduled())
        .catch(() => setError('Could not schedule that ask.'));
    }
    ask(text, { refs });
  }

  /** What a slash command does when it is picked, by key or by press. */
  function runSlash(c: SlashCommand) {
    switch (c.id) {
      case 'reference': setDraft('/reference '); break;
      case 'saved': setScope('saved'); setDraft(''); break;
      case 'today': setScope('today'); setDraft(''); break;
      case 'folder': setDraft(''); setScopeOpen(true); break;
      case 'schedule': setDraft(''); setScheduleNext(true); break;
    }
    inputRef.current?.focus();
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    send();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // The command menu, while one is being typed: the arrows walk it, Enter and
    // Tab take the highlighted row, Escape drops the command. Checked first so
    // Enter picks a command rather than sending "/sa" to the model.
    if (slashHits) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setSlashIdx(i => (i + step + slashHits.length) % slashHits.length);
        return;
      }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
        if ((e.nativeEvent as KeyboardEvent).isComposing) return;
        e.preventDefault();
        runSlash(slashHits[Math.min(slashIdx, slashHits.length - 1)]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setDraft('');
        return;
      }
    }
    // Escape abandons a /reference mid-search, leaving whatever is already
    // attached alone — the picker is a detour, not a mode you get stuck in.
    // The command is what gets abandoned, not the question it was typed onto.
    if (e.key === 'Escape' && refTerm !== null) {
      e.preventDefault();
      setDraft(refRest ? `${refRest} ` : '');
      return;
    }
    // Enter sends, Shift+Enter breaks the line — the convention every
    // conversation surface uses, and the one people try first.
    if (e.key === 'Enter' && !e.shiftKey) {
      if ((e.nativeEvent as KeyboardEvent).isComposing) return;
      e.preventDefault();
      send();
    }
  }

  // The conversation's sources, deduped by URL in the order the answers leaned
  // on them - the right rail's numbered index.
  const railSources = useMemo(() => {
    const seen = new Map<string, ResearchSource>();
    for (const m of messages) {
      if (m.role !== 'assistant') continue;
      for (const s of m.sources) if (!seen.has(s.url)) seen.set(s.url, s);
    }
    return [...seen.values()];
  }, [messages]);

  const canCondense = messages.some(m => m.role === 'assistant') && !inFlight;
  /**
   * Whether this conversation is far enough along to be worth publishing.
   *
   * Deliberately not `canCondense`, which is false for as long as an answer is
   * streaming. Sharing is a decision about the thread, not about the turn in
   * flight, and a control that vanishes every time you ask something is a
   * control nobody finds twice.
   */
  const canShare = Boolean(active) && messages.some(m => m.role === 'assistant');
  const lastMessage = messages.length > 0 ? messages[messages.length - 1] : null;
  const latestSuggestions = !streaming && lastMessage?.role === 'assistant' ? lastMessage.suggestions : [];
  /**
   * A question with no answer under it, and nothing on its way: a stream that
   * failed, or a thread left mid-answer and opened again later. The server
   * answers a waiting question when asked for a reply with no new one (it is
   * how a new thread's first answer is fetched), so this is one press - and it
   * does not store the question a second time, which re-asking would.
   */
  const awaitingAnswer = Boolean(activeId) && !inFlight && !busy && lastMessage?.role === 'user';
  function retryAnswer() {
    if (!activeId) return;
    setError(null);
    runReply(activeId);
  }

  /** The question an answer was to, for its Ask again: the user turn above it. */
  function askAgain(answerIndex: number) {
    const q = messages[answerIndex - 1];
    if (q?.role !== 'user') return;
    ask(q.body, { refs: q.sources });
  }

  function stop() {
    cancelRef.current?.();
    cancelRef.current = null;
    setStreaming(null);
  }

  // ── No model connected ────────────────────────────────────────────────────

  if (!hasModel) {
    return (
      <div className={styles.wrap}>
        <div className={styles.empty}>
          <h1 className={styles.emptyHeading}>Ask needs a model</h1>
          <p className={styles.emptyBody}>
            Ask runs on your own AI provider, using your own API key. Nothing is
            connected to this account yet, so there is nothing to ask.
          </p>
          <button className={styles.primaryBtn} onClick={onOpenSettings}>
            Connect a model
          </button>
        </div>
      </div>
    );
  }

  /**
   * The page has three faces, and these say which one is up.
   *
   * - The desktop new chat (`desktopNew`): no header at all, the hero centred
   *   in the window with the composer under it - the board's first screen.
   * - The narrow home (`mobileHome`): "Ask", the two starters, the brief and the
   *   recent chats, with the composer docked at the foot. Below 900px there is
   *   no chats column, and a list one drawer deep is too deep for the thing
   *   people come back to.
   * - A conversation: its title in the header, the transcript, the dock.
   */
  // Keyed on the ids, not on `active`: a deep link's thread is in the URL a
  // render before the list that names it has loaded, and reading `active`
  // flashed the blank page - hero and all - over a conversation on its way in.
  const blankPage = !activeId && !threadId && messages.length === 0 && !streaming;
  const mobileHome = !wide && blankPage;
  const desktopNew = wide && blankPage;
  const headingText = active ? active.title : 'Something new';
  const headingHref = active?.sourceUrl || '';
  const openSource = headingHref && onOpenArticle ? () => onOpenArticle(headingHref) : null;
  // The sources rail stands only where there is room for it and something in it.
  const showRail = roomy && railSources.length > 0;
  // The board's phone composer: one rounded row - paperclip, field, send - with
  // the scope chip and the follow-ups in a strip above it. Wider screens get the
  // full box with the dials inside it.
  const pill = !wide;

  /**
   * The kept conversations, as rows.
   *
   * One list, three places it can stand: the chats column beside the chat, the
   * drawer over it below the breakpoint, and the narrow home under the
   * starters. The same rows everywhere, so there is one implementation of what
   * a row means. `home` is the narrow home's cut of it: the brief has its own
   * card above, so the scheduled group steps aside, and each row ends in the
   * chevron of a list you tap into.
   */
  const visibleThreads = chatQuery.trim()
    ? threads.filter(t => t.title.toLowerCase().includes(chatQuery.trim().toLowerCase()))
    : threads;
  const renderThreadList = (home = false) => (threads.length === 0 && (home || scheduled.length === 0) ? (
    <div className={styles.listEmpty}>
      <p className={styles.listEmptyLead}>Nothing kept yet</p>
      <p className={styles.listEmptySub}>
        Ask something and Newt keeps the whole conversation - the questions, the
        answers, and the articles from your own feeds that went into them.
      </p>
    </div>
  ) : (
    <div className={`${styles.threadList} ${home ? styles.threadListHome : ''}`}>
      {!home && scheduled.length > 0 && (
        <Fragment>
          <div className={styles.groupLabel}>Scheduled</div>
          {scheduled.map(sc => (
            <div key={sc.id} className={`${styles.convCard} ${sc.enabled ? '' : styles.convMuted}`}>
              <button
                className={styles.convOpen}
                onClick={() => { if (sc.lastThreadId) openThread(sc.lastThreadId); }}
                title={sc.lastThreadId ? 'Open the latest brief' : `Runs at ${formatScheduleTime(sc.timeUtc)}`}
              >
                <span className={styles.convTitle}>{sc.question}</span>
                <span className={styles.convMeta}>Every day at {formatScheduleTime(sc.timeUtc)}</span>
              </button>
              <span className={styles.convMark} aria-hidden><ClockGlyph /></span>
            </div>
          ))}
        </Fragment>
      )}
      {visibleThreads.length === 0 && chatQuery.trim() && (
        <p className={styles.listNoMatch}>No chats match that.</p>
      )}
      {visibleThreads.map((t, i) => {
        // The board buckets the list by recency; a header appears wherever the
        // bucket changes, so the column reads grouped rather than as one stack.
        // The narrow home's list is short and labelled already, so it doesn't.
        const bucket = threadBucket(t.updatedAt);
        const showHeader = !home && (i === 0 || bucket !== threadBucket(visibleThreads[i - 1].updatedAt));
        const shared = t.visibility !== 'private';
        return (
          <Fragment key={t.id}>
          {showHeader && <div className={styles.groupLabel}>{BUCKET_LABEL[bucket]}</div>}
          <div className={`${styles.convCard} ${t.id === activeId ? styles.convActive : ''}`}>
            {renaming === t.id ? (
              <input
                className={styles.renameInput}
                value={renameText}
                autoFocus
                onChange={e => setRenameText(e.target.value)}
                onBlur={() => commitRename(t.id)}
                onKeyDown={e => {
                  if (e.key === 'Enter') commitRename(t.id);
                  if (e.key === 'Escape') setRenaming(null);
                }}
              />
            ) : (
              <button
                className={styles.convOpen}
                onClick={() => openThread(t.id)}
                onDoubleClick={() => { setRenaming(t.id); setRenameText(t.title); }}
                title={t.title}
              >
                <span className={styles.convTitle}>{t.title}</span>
                <span className={styles.convMeta}>
                  {relTime(t.updatedAt)}
                  {shared && <> · shared</>}
                </span>
              </button>
            )}

            {/* What the row is, at a glance: shared conversations wear their
                tier, and the narrow home's rows end in a chevron. Under the
                tools, which take the same corner on hover. */}
            {shared
              ? <span className={styles.convMark} title={VIS_META[t.visibility].label} aria-hidden>{VIS_META[t.visibility].icon}</span>
              : home && <span className={styles.convMark} aria-hidden><ChevronRightGlyph /></span>}

            {renaming !== t.id && (
              <div className={styles.convTools}>
                {confirmDelete === t.id ? (
                  <span className={styles.confirmRow}>
                    <button className={styles.dangerBtn} onClick={() => handleDelete(t.id)}>Delete</button>
                    <button className={styles.ghostBtn} onClick={() => setConfirmDelete(null)}>No</button>
                  </span>
                ) : (
                  <button
                    className={styles.convDelete}
                    aria-label={`Delete ${t.title}`}
                    onClick={() => setConfirmDelete(t.id)}
                  >
                    Delete
                  </button>
                )}
              </div>
            )}
          </div>
          </Fragment>
        );
      })}
    </div>
  ));

  const chatSearch = chatSearchOpen ? (
    <input
      className={styles.chatSearch}
      autoFocus
      value={chatQuery}
      onChange={e => setChatQuery(e.target.value)}
      onBlur={() => { if (!chatQuery.trim()) setChatSearchOpen(false); }}
      onKeyDown={e => { if (e.key === 'Escape') { setChatQuery(''); setChatSearchOpen(false); } }}
      placeholder="Search chats"
      aria-label="Search chats"
    />
  ) : (
    <button
      type="button"
      className={styles.iconBtn}
      onClick={() => setChatSearchOpen(true)}
      aria-label="Search chats"
      title="Search chats"
    >
      <SearchGlyph />
    </button>
  );

  const scopeChip = (down: boolean) => (
    <ScopeChip scope={scope} onScope={setScope} folders={folders} open={scopeOpen} setOpen={setScopeOpen} down={down} />
  );

  const depthToggle = (
    <div className={styles.depthToggle} role="group" aria-label="Answer depth">
      <button
        type="button"
        className={depth === 'brief' ? styles.depthOn : styles.depthOff}
        onClick={() => setDepth('brief')}
        aria-pressed={depth === 'brief'}
        aria-label="Quick"
        title="Quick - a short answer from what is nearest to hand"
      >
        <BoltGlyph />
        <span className={styles.depthWord}>Quick</span>
      </button>
      <button
        type="button"
        className={depth === 'thorough' ? styles.depthOn : styles.depthOff}
        onClick={() => setDepth('thorough')}
        aria-pressed={depth === 'thorough'}
        aria-label="Deep"
        title="Deep - reads further and takes longer"
      >
        <DeepGlyph />
        <span className={styles.depthWord}>Deep</span>
      </button>
    </div>
  );

  const attachDisabled = busy || refs.length >= MAX_REFS;
  // Appended, not assigned: the button types the command for you, and typing
  // it should no more discard a half-written question than typing it yourself
  // would.
  function typeReference() {
    setDraft(prev => (prev.trim() ? `${prev.trimEnd()} /reference ` : '/reference '));
    inputRef.current?.focus();
  }

  const sendOrStop = inFlight ? (
    <button type="button" className={styles.sendRound} onClick={stop} aria-label="Stop" title="Stop the answer">
      <StopGlyph />
    </button>
  ) : (
    <button
      type="submit"
      className={styles.sendRound}
      disabled={busy || !draft.trim()}
      aria-label={refTerm === null ? 'Ask' : 'Attach'}
      title={refTerm === null ? 'Ask (Enter)' : 'Attach'}
    >
      <SendGlyph />
    </button>
  );

  /**
   * The composer, in the two shapes the board draws.
   *
   * `hero` is the blank desktop page's: it stands near the top of the window,
   * so the menus it raises drop below it rather than climbing over the
   * heading. Everywhere else it is docked at the foot and they open upward.
   */
  const renderComposer = (hero: boolean) => (
    <div className={`${styles.composerWrap} ${hero ? styles.composerWrapHero : ''}`}>
      {(refs.length > 0 || scheduleNext) && (
        <div className={styles.armedRow}>
          <AttachedRefs refs={refs} onRemove={detachRef} />
          {scheduleNext && (
            <span className={styles.refChip}>
              <span className={styles.armedIcon} aria-hidden><ClockGlyph /></span>
              <span className={styles.refChipTitle}>Every morning at {formatScheduleTime(localToUtc(MORNING_LOCAL))}</span>
              <button
                type="button"
                className={styles.refChipRemove}
                onClick={() => setScheduleNext(false)}
                aria-label="Don't schedule this ask"
              >
                ×
              </button>
            </span>
          )}
        </div>
      )}

      <form className={`${styles.composer} ${pill ? styles.composerPill : ''}`} onSubmit={handleSubmit}>
        {pill && (
          <button
            type="button"
            className={styles.attachBtn}
            onClick={typeReference}
            disabled={attachDisabled}
            title="Attach an article (/reference)"
            aria-label="Attach an article"
          >
            <PaperclipGlyph />
          </button>
        )}
        {/* The field's height comes from this wrapper's ::after, which holds
            the same text with the same metrics - see .grow in the stylesheet.
            `data-value` is the whole mechanism: React keeps it in step with
            the textarea, and CSS does the rest. */}
        <div className={styles.grow} data-value={draft}>
          <textarea
            ref={inputRef}
            className={styles.input}
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={1}
            placeholder={active ? 'Ask a follow-up' : 'Ask anything about your feeds'}
            disabled={busy}
            aria-label={active ? 'Ask a follow-up' : 'Ask anything about your feeds'}
            aria-autocomplete={slashHits ? 'list' : undefined}
            aria-controls={slashHits ? 'ask-slash-menu' : undefined}
          />
        </div>
        {pill ? sendOrStop : (
          <div className={styles.composerFoot}>
            {scopeChip(hero)}
            <button
              type="button"
              className={`${styles.footBtn} ${active ? styles.footBtnIcon : ''}`}
              onClick={typeReference}
              disabled={attachDisabled}
              title="Attach a saved article (/reference)"
              aria-label="Add article"
            >
              <PaperclipGlyph />
              {!active && <span>Add article</span>}
            </button>
            <span className={styles.footSpacer} />
            {/* Quick / Deep: the two ends of the server's depth dial, beside
                the send rather than in a settings page. */}
            {depthToggle}
            {sendOrStop}
          </div>
        )}
      </form>

      {/* The /reference picker, beside the composer that is driving it.
          Typing the command is the only way in — the paperclip types it for
          you rather than opening a second kind of search, so there is one
          code path and the command gets taught in passing. */}
      {refTerm !== null && (
        <div className={styles.picker}>
          <span className={styles.pickerLabel}>
            {refs.length >= MAX_REFS
              ? `That's ${MAX_REFS} articles — remove one to attach another`
              : 'Attach something you have saved, written or subscribed to'}
          </span>
          {refs.length < MAX_REFS && refSuggestions.map(s => (
            <button key={s.url} type="button" className={styles.pickerRow} onClick={() => attachRef(s)}>
              <img
                className={styles.pickerFavicon}
                src={faviconUrl(domainOf(s.url))}
                alt=""
                onError={hideBroken}
              />
              <span className={styles.pickerTitle}>{s.title || s.url}</span>
              <span className={styles.pickerSource}>{s.source || domainOf(s.url)}</span>
            </button>
          ))}
          {refs.length < MAX_REFS && refSuggestions.length === 0 && (
            <span className={styles.pickerEmpty}>
              {refTerm.length < 2
                ? 'Type part of a headline…'
                : 'Nothing saved or subscribed matches that.'}
            </span>
          )}
        </div>
      )}

      {/* The command menu, while a command is being typed. It narrows as you
          type and the arrow keys walk it (see handleKeyDown); a press runs the
          row the same way Enter does. */}
      {slashHits && (
        <div className={styles.slashPop} id="ask-slash-menu" role="listbox" aria-label="Commands">
          {slashHits.map((c, i) => (
            <button
              key={c.cmd}
              type="button"
              role="option"
              aria-selected={i === slashIdx}
              className={`${styles.slashRow} ${i === slashIdx ? styles.slashRowOn : ''}`}
              // mousedown, so the field keeps focus and the caret stays put.
              onMouseDown={e => e.preventDefault()}
              onMouseEnter={() => setSlashIdx(i)}
              onClick={() => runSlash(c)}
            >
              <code className={styles.slashCmd}>{c.cmd}</code>
              <span className={styles.slashDesc}>{c.desc}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  // The scheduled brief, said plainly: when it runs, and the door to change it.
  // On the blank page only - inside a conversation it is somebody else's news.
  const schedLine = scheduled.length > 0 && (
    <div className={styles.schedLine}>
      <ClockGlyph />
      <span>Morning brief runs every day at {formatScheduleTime(scheduled[0].timeUtc)}</span>
      {editOpen ? (
        <>
          <input
            className={styles.schedTime}
            type="time"
            value={editTime}
            onChange={e => setEditTime(e.target.value)}
            aria-label="Run the brief at"
          />
          <button type="button" className={styles.schedSave} onClick={saveEditTime}>Save</button>
          <button type="button" className={styles.schedCancel} onClick={() => setEditOpen(false)}>Cancel</button>
        </>
      ) : (
        <button
          type="button"
          className={styles.schedEdit}
          onClick={() => { setEditTime(utcToLocal(scheduled[0].timeUtc)); setEditOpen(true); }}
        >
          Edit
        </button>
      )}
    </div>
  );

  const starterCards = (
    <div className={styles.suggestCards}>
      {STARTER_CARDS.map(c => (
        <button key={c.text} type="button" className={styles.suggestCard} onClick={() => ask(c.text, { refs })}>
          <span className={styles.suggestKicker}>
            {c.icon === 'spark' ? <SparkGlyph /> : <BookmarkGlyph />}
            {c.kicker}
          </span>
          <span className={styles.suggestText}>{c.text}</span>
        </button>
      ))}
    </div>
  );

  // The brief's door on a blank page: "ready" once today's has run, otherwise
  // when it will. Only on the narrow home as a card - the desktop page says the
  // same thing in its one schedule line, under the starters.
  const briefSc = briefReady ?? scheduled.find(sc => sc.enabled) ?? null;
  const briefCard = briefSc && (
    <button
      type="button"
      className={styles.briefCard}
      onClick={() => { if (briefSc.lastThreadId) openThread(briefSc.lastThreadId); }}
      disabled={!briefSc.lastThreadId}
    >
      <span className={styles.briefIcon} aria-hidden><ClockGlyph /></span>
      <span className={styles.briefText}>
        <span className={styles.briefTitle}>{briefReady ? 'Morning brief is ready' : 'Morning brief'}</span>
        <span className={styles.briefMeta}>
          {briefReady ? 'Today' : 'Every day'} at {formatScheduleTime(briefSc.timeUtc)}
        </span>
      </span>
      {briefSc.lastThreadId && <span className={styles.briefArrow} aria-hidden><ChevronRightGlyph /></span>}
    </button>
  );

  const shareButton = active && canShare && (
    <button
      type="button"
      className={`${styles.iconBtn} ${active.visibility !== 'private' ? styles.iconBtnOn : ''}`}
      onClick={() => setSharing(true)}
      aria-label={active.visibility === 'private' ? 'Share this conversation' : `Shared - ${VIS_META[active.visibility].label}`}
      title={active.visibility === 'private'
        ? 'Choose who can see this conversation'
        : 'Shared - change who can see it, or copy the link'}
    >
      {active.visibility === 'private' ? <ShareIcon /> : VIS_META[active.visibility].icon}
    </button>
  );

  return (
    <div className={`${styles.wrap} ${dockBelow && mobileHome ? styles.wrapDocked : ''}`}>
      {/* ── The chats column ──
          The board's second column: the conversations on the page's own
          ground, separated from the chat by a hairline. Above the breakpoint it
          stands; below it the header's list button raises the same rows over
          the conversation instead. */}
      {wide && (
        <aside className={styles.sidebar} aria-label="Chats">
          <header className={styles.sidebarHead}>
            <h2 className={styles.sidebarTitle}>Chats</h2>
            <div className={styles.sidebarHeadActions}>
              {chatSearch}
              <button type="button" className={styles.chatNewBtn} onClick={newThread} aria-label="New chat" title="New chat">
                <PlusGlyph />
              </button>
            </div>
          </header>
          {renderThreadList()}
        </aside>
      )}

      {/* ── The chat ──
          Header, transcript, dock, filling the room under the shell bar. The
          transcript is the only part that scrolls: a conversation is read top
          to bottom and typed into at the foot, and neither end of it should be
          able to leave the window. */}
      {/* `chatEdge`: nothing stands to its right, so its foot is the window's
          bottom corner - where the newt button floats. See .chatEdge .dock. */}
      <section
        className={`${styles.chat} ${showRail ? '' : styles.chatEdge}`}
        aria-label={active ? active.title : 'New chat'}
      >
        {mobileHome ? (
          <header className={styles.head}>
            <NewtMark className={styles.headMark} />
            <h1 className={styles.heading}>Ask</h1>
            <span className={styles.headSpacer} />
            {chatSearch}
          </header>
        ) : !desktopNew && (
          <header className={styles.head}>
            {/* The list's way in below the breakpoint, where the chats column
                has no room to stand. Above it this button does not exist. */}
            {!wide && (
              <button type="button" className={styles.iconBtn} onClick={raiseList} aria-haspopup="dialog" aria-label="Chats" title="Chats">
                <MenuGlyph />
              </button>
            )}
            {/* The title, as the way back into the article a thread started
                from - on such a thread the title *is* the headline. */}
            <h1 className={styles.heading}>
              {openSource ? (
                <button className={styles.headingLink} onClick={openSource} title={`Read ${headingText}`}>
                  {headingText}
                </button>
              ) : headingHref ? (
                <a className={styles.headingLink} href={headingHref} target="_blank" rel="noopener noreferrer" title={`Read ${headingText}`}>
                  {headingText}
                </a>
              ) : <span title={headingText}>{headingText}</span>}
            </h1>
            {shareButton}
            {wide ? (
              canCondense && (
                <button type="button" className={styles.outlineBtn} onClick={handleCondense} disabled={condensing}>
                  <PostGlyph />
                  {condensing ? 'Making…' : 'Make a post'}
                </button>
              )
            ) : (
              <>
                {canCondense && (
                  <button
                    type="button"
                    className={styles.iconBtn}
                    onClick={handleCondense}
                    disabled={condensing}
                    aria-label="Make a post"
                    title="Make a post from this conversation"
                  >
                    <PostGlyph />
                  </button>
                )}
                <button type="button" className={styles.iconBtn} onClick={newThread} aria-label="New chat" title="New chat">
                  <PlusGlyph size={18} />
                </button>
              </>
            )}
          </header>
        )}

        {error && <div className={styles.error}>{error}</div>}

        <div className={styles.transcript} ref={scrollRef}>
          <div className={`${styles.transcriptInner} ${desktopNew ? styles.transcriptHero : ''}`} ref={scrollInnerRef}>
            {/* Pinned above the first question: what the conversation is about,
                with a way back into it. */}
            {active?.sourceUrl && (
              <SourceCard
                key={active.sourceUrl}
                url={active.sourceUrl}
                title={active.sourceTitle}
                onOpen={onOpenArticle}
              />
            )}

            {desktopNew && (
              <div className={styles.hero}>
                <NewtMark className={styles.heroMark} />
                <h1 className={styles.heroLead}>What are you looking into?</h1>
                <p className={styles.heroSub}>
                  Newt answers from your feeds and reading list, and shows what it read.
                </p>
                {renderComposer(true)}
                {starterCards}
                {briefReady && briefCard}
                {schedLine}
              </div>
            )}

            {mobileHome && (
              <div className={styles.home}>
                <h2 className={styles.homeLead}>What are you looking into?</h2>
                <p className={styles.homeSub}>Answers from your feeds and reading list.</p>
                {starterCards}
                {briefCard}
                <div className={styles.recentWrap}>
                  <div className={styles.recentLabel}>Recent chats</div>
                  {renderThreadList(true)}
                </div>
              </div>
            )}

            {messages.map((m, idx) => (
              <article key={m.id} className={m.role === 'user' ? styles.turnUser : styles.turnAssistant}>
                {m.role === 'assistant' && (
                  <div className={styles.turnRole}>
                    <NewtMark className={styles.roleMarkIcon} />
                    Newt
                  </div>
                )}
                {/* Above the answer, in the same place they appeared while it
                    was streaming — so the layout does not shuffle the moment
                    the turn is saved. */}
                {m.role === 'assistant' && m.sources.length > 0 && (
                  <SourcesChip
                    sources={m.sources}
                    open={sourcesOpen}
                    onToggle={() => setSourcesOpen(o => !o)}
                    onOpen={onOpenArticle}
                    onSave={onSaveSource ? saveCitedSource : undefined}
                    savedUrls={savedSources}
                    onAskAbout={askAboutSource}
                  />
                )}
                <div className={styles.turnBody}>
                  {m.role === 'user'
                    ? <p className={styles.userText}>{m.body}</p>
                    : renderAnswer(m.body, m.sources)}
                </div>
                {/* What you do with an answer once you have it, in the board's
                    order: take the words, ask it again, keep them as a note,
                    turn the conversation into a post. The first two are glyphs
                    alone; on a phone all four are. */}
                {m.role === 'assistant' && (
                  <div className={styles.answerActions}>
                    <button
                      type="button"
                      className={`${styles.answerAction} ${styles.answerActionIcon}`}
                      onClick={() => {
                        void navigator.clipboard.writeText(m.body);
                        setCopiedId(m.id);
                        window.setTimeout(() => setCopiedId(c => (c === m.id ? null : c)), 1600);
                      }}
                      aria-label={copiedId === m.id ? 'Copied' : 'Copy the answer'}
                      title={copiedId === m.id ? 'Copied' : 'Copy the answer'}
                    >
                      {copiedId === m.id ? <CheckGlyph /> : <CopyGlyph />}
                    </button>
                    {/* The latest answer only: asking an old question again
                        lands its answer at the bottom, a screen away from the
                        one it was meant to replace. */}
                    {idx === messages.length - 1 && !inFlight && (
                      <button
                        type="button"
                        className={`${styles.answerAction} ${styles.answerActionIcon}`}
                        onClick={() => askAgain(idx)}
                        disabled={busy}
                        aria-label="Ask again"
                        title="Ask the same question again"
                      >
                        <RetryGlyph />
                      </button>
                    )}
                    {onSaveNote && (
                      <button
                        type="button"
                        className={styles.answerAction}
                        onClick={() => {
                          onSaveNote(m.body, active?.title ?? 'Ask answer');
                          setNoteSavedId(m.id);
                          window.setTimeout(() => setNoteSavedId(c => (c === m.id ? null : c)), 1600);
                        }}
                        aria-label="Save as note"
                        title="Save the answer as a note"
                      >
                        <NoteGlyph />
                        <span className={styles.actionLabel}>{noteSavedId === m.id ? 'Saved' : 'Save as note'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className={styles.answerAction}
                      onClick={handleCondense}
                      disabled={condensing || inFlight}
                      aria-label="Make a post"
                      title="Make a post from this conversation"
                    >
                      <PostGlyph />
                      <span className={styles.actionLabel}>Make a post</span>
                    </button>
                  </div>
                )}
                {/* On a question, `sources` is what /reference attached — what
                    the reader put in front of the model rather than what it
                    went and found. Under the question, since that is where it
                    was said. */}
                {m.role === 'user' && (
                  <AttachedRefs refs={m.sources} onOpen={onOpenArticle} />
                )}
              </article>
            ))}

            {awaitingAnswer && !streaming && (
              <div className={styles.retryRow}>
                <span>This question has no answer yet.</span>
                <button type="button" className={styles.retryBtn} onClick={retryAnswer}>
                  <RetryGlyph />
                  Answer it
                </button>
              </div>
            )}

            {streaming && (
              <article className={styles.turnAssistant}>
                <div className={styles.turnRole}>
                  <NewtMark className={styles.roleMarkIcon} />
                  Newt
                  {inFlight && <span className={styles.writingTag}>Writing</span>}
                </div>
                {/* What the retrieval did, as the board shows it: checkmarked
                    notes above the words, the real counts, so a pause is
                    explained and a claim about what was read is checkable. */}
                {streaming.progress.length > 0 && (
                  <ul className={styles.progressList}>
                    {streaming.progress.map((t, i) => (
                      <li key={i} className={styles.progressRow}>
                        <CheckGlyph />
                        <span>{t}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {/* Shown as soon as the feed search comes back, before the
                    answer starts. It explains the pause, and it is the part
                    that makes a claim about last week checkable. */}
                {streaming.sources.length > 0 && (
                  <SourcesChip
                    sources={streaming.sources}
                    open={sourcesOpen}
                    onToggle={() => setSourcesOpen(o => !o)}
                    onOpen={onOpenArticle}
                    onSave={onSaveSource ? saveCitedSource : undefined}
                    savedUrls={savedSources}
                    onAskAbout={askAboutSource}
                  />
                )}
                <div className={styles.turnBody}>
                  {streaming.text
                    ? <>{renderAnswer(streaming.text, streaming.sources)}{inFlight && <span className={styles.caret} aria-hidden />}</>
                    : inFlight && (
                      <p className={styles.thinking}>
                        <span className={styles.dots} aria-hidden>
                          <span className={styles.dot} />
                          <span className={styles.dot} />
                          <span className={styles.dot} />
                        </span>
                        Thinking…
                      </p>
                    )}
                  {streaming.error && (
                    <div className={styles.error}>
                      {streaming.error}
                      {activeId && lastMessage?.role === 'user' && (
                        <button type="button" className={styles.retryBtn} onClick={retryAnswer}>
                          <RetryGlyph />
                          Try again
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            )}

            {/* Under the finished answer rather than beside the composer: it is
                a fact about the turn that just happened, and it disappears the
                moment the next one starts. */}
            {!streaming && lastCost !== null && (
              <p className={styles.cost}>
                That answer cost about {lastCost < 0.01 ? 'less than $0.01' : `$${lastCost.toFixed(2)}`}
              </p>
            )}
          </div>
        </div>

        {/* Follow-ups and the composer travel together along the foot of the
            window. Not on the desktop's blank page, whose composer is the
            hero's. */}
        {!desktopNew && (
          <div className={styles.dock}>
            {/* One strip that scrolls sideways rather than a stack that wraps:
                the follow-ups are a glance, and three rows of chips ate a
                third of a phone's conversation. On narrow screens the scope
                chip leads it, because the composer there is a single row with
                no room for the dials. The follow-ups send on a press - they
                are whole questions already - and leave a half-typed question
                of your own where it is. */}
            {/* The narrow home draws no strip - unless the scope has been
                moved off All feeds (by /saved, /today or /folder), which would
                otherwise change where the answer looks with nothing on the
                screen to say so. */}
            {(mobileHome ? scope !== 'feeds' || scopeOpen : pill || latestSuggestions.length > 0)
              && refTerm === null && !slashHits && (
              <div className={styles.suggestions}>
                {pill && scopeChip(false)}
                {pill && depthToggle}
                {latestSuggestions.map((s, i) => (
                  <button key={i} type="button" className={styles.suggestion} onClick={() => ask(s, { refs })} disabled={busy}>
                    {s}
                  </button>
                ))}
              </div>
            )}
            {renderComposer(false)}
          </div>
        )}
      </section>

      {/* ── The sources of this conversation, beside it ──
          The board's right rail: every article the answers leaned on, numbered
          to match the citations, each one savable on its own and the whole set
          in one press. */}
      {showRail && (
        <aside className={styles.sourcesRail} aria-label="Sources in this chat">
          <header className={styles.railHead}>
            <h2 className={styles.railTitle}>Sources</h2>
            <span className={styles.railCount}>{railSources.length} in this chat</span>
          </header>
          <ol className={styles.railList}>
            {railSources.map((s, i) => (
              <li key={s.url} className={styles.railItem}>
                <span className={styles.railNum} aria-hidden>{i + 1}</span>
                <button type="button" className={styles.railMain} onClick={() => onOpenArticle?.(s.url)}>
                  <span className={styles.railTitleText}>{s.title || domainOf(s.url)}</span>
                  <span className={styles.railSite}>
                    <img className={styles.railFavicon} src={faviconUrl(domainOf(s.url))} alt="" onError={hideBroken} />
                    {s.source || domainOf(s.url)}
                  </span>
                </button>
                {onSaveSource && (
                  <button
                    type="button"
                    className={styles.railSave}
                    onClick={() => saveCitedSource(s)}
                    disabled={savedSources.has(s.url)}
                    aria-label={savedSources.has(s.url) ? 'Already in your reading list' : 'Save to reading list'}
                    title={savedSources.has(s.url) ? 'Already saved' : 'Save to reading list'}
                  >
                    <BookmarkGlyph filled={savedSources.has(s.url)} />
                  </button>
                )}
              </li>
            ))}
          </ol>
          {onSaveSource && railSources.some(s => !savedSources.has(s.url)) && (
            <button
              type="button"
              className={styles.railSaveAll}
              onClick={() => railSources.filter(s => !savedSources.has(s.url)).forEach(saveCitedSource)}
            >
              <BookmarkGlyph />
              Save all to reading list
            </button>
          )}
        </aside>
      )}

      {/* ── Chats, over the conversation ──
          The narrow widths' list: raised by the header's button, put down by
          picking a chat, tapping off it, or Escape. Below FULLSCREEN it goes
          to <body> like every other overlay in the app, because fixed is only
          fixed to the window while no ancestor carries a transform — and the
          shell's body grid does. */}
      {!wide && listOpen && maybePortal(fullscreen, (
        <div
          className={`${styles.drawerLayer} ${listClosing ? styles.drawerClosing : ''}`}
          /* mousedown rather than click: a selection that starts inside the
             list and ends outside it is a drag, not a dismissal, and
             `click` fires on the backdrop for exactly that gesture. */
          onMouseDown={e => { if (e.target === e.currentTarget) closeList(); }}
        >
          <div className={styles.drawer} role="dialog" aria-modal="true" aria-label="Chats">
            <header className={styles.drawerHead}>
              <h2 className={styles.drawerTitle}>Chats</h2>
              <button type="button" className={styles.chatNewBtn} onClick={() => { closeList(); newThread(); }} aria-label="New chat" title="New chat">
                <PlusGlyph />
              </button>
              <CloseButton onClick={closeList} label="Close" />
            </header>
            {renderThreadList()}
          </div>
        </div>
      ))}

      {/* The share dialog keeps a portal to <body>, and the reason is not taste.
          `position: fixed` is only fixed to the window while no ancestor has a
          transform — and the shell's body grid animates in with one, which
          `animation-fill-mode: both` then leaves applied for good. An ancestor
          in that state becomes the containing block for everything fixed under
          it, so a dialog meant to be centred in the window is instead centred
          in the grid and scrolls away with the page. The shell hoists its own
          overlays out of the grid for the same reason — see ArticleDetailModal
          and NewtButton in NewTabPage. */}
      {sharing && active && createPortal(
        <ExploreShareModal
          threadId={active.id}
          title={active.title}
          visibility={active.visibility}
          messages={messages}
          onChanged={v => {
            // Patch both copies: the list reads it, the chat header reads
            // the active thread, and they must not disagree about whether
            // this conversation is shared.
            setThreads(ts => ts.map(t => (t.id === active.id ? { ...t, visibility: v } : t)));
          }}
          onClose={() => setSharing(false)}
        />,
        document.body,
      )}
    </div>
  );
}
