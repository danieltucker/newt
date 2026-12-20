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
 * The share glyph, at the size VisibilityMeta's icons are drawn.
 *
 * A conversation that has not been shared has no visibility icon worth showing
 * — a padlock beside the word "Share" reads as "locked, and it will stay that
 * way". The three tier icons take over the moment it has been.
 */
function ShareIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
      <line x1="8.6" y1="10.5" x2="15.4" y2="6.5" /><line x1="8.6" y1="13.5" x2="15.4" y2="17.5" />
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

/**
 * Openers for a page with nothing on it yet.
 *
 * Real questions, not templates: a chip sends the moment it is clicked, so
 * "explain something everyone assumes I already know" would be a question the
 * model has to guess the subject of. They also have to be questions this can
 * actually answer.
 *
 * The first one was struck from an earlier draft of this list for a reason
 * that has since been fixed: "what happened across my feeds today?" reads
 * perfectly and cannot work when the feed is only searched by keyword - that
 * question has no keywords in it to search for. The planner now recognises
 * recency questions and hands over the newest articles instead (see the digest
 * mode in lib/llm/prompts), which makes it the one question every reader
 * actually has, and it is back. The last chip points at the shelf the reader
 * filled themselves, because suggesting from saved articles now travels with
 * every grounded answer.
 */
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

/** The composer's slash commands, as the board lists them. The two that the
    server has no meaning for yet are shown and disabled with their reason,
    rather than quietly absent - a command you can see but not yet use is a
    promise, and a command that isn't there is a surprise. */
const SLASH_COMMANDS = [
  { cmd: '/reference', desc: 'Put one of your articles in front of it', disabled: false, title: '' },
  { cmd: '/saved', desc: 'Ask across your reading list', disabled: false, title: '' },
  { cmd: '/folder', desc: 'Limit to one folder', disabled: false, title: '' },
  { cmd: '/today', desc: 'Only what arrived today', disabled: false, title: '' },
  { cmd: '/schedule', desc: 'Run this ask every morning', disabled: false, title: '' },
] as const;

const STARTERS = [
  'What happened across my feeds today?',
  'Explain how large language models actually work',
  'What changed in web browsers over the last year?',
  'Which of the articles I saved are worth reading right now?',
];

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
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M22 2L11 13" /><path d="M22 2l-7 20-4-9-9-4z" />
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
function ScopeChip({ scope, onScope, folders, open, setOpen }: {
  scope: string;
  onScope: (s: string) => void;
  folders: { id: string; name: string }[];
  open: boolean;
  setOpen: (o: boolean) => void;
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
        <div className={styles.scopePop} role="menu" aria-label="Where the answer looks">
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

function FeedsGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 3c4 3 6 7 6 11a6 6 0 0 1-12 0c0-4 2-8 6-11z" /><path d="M12 8v9" />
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
  onSaveSource, onSaveNote,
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
  const [shareWanted, setShareWanted] = useState<string | null>(null);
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
  useEffect(() => {
    if (!shareWanted || shareWanted !== activeId || messages.length === 0) return;
    setShareWanted(null);
    setSharing(true);
  }, [shareWanted, activeId, messages]);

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
  const slashCmd = draft.startsWith('/') && !draft.includes(' ')
    && draft.length <= 12 && !draft.slice(1).startsWith('reference')
    ? draft.slice(1) : null;

  // The scheduled asks: the SCHEDULED bucket in the chats column, the
  // "brief is ready" door on the home, and the runs-at line under the composer.
  const [scheduled, setScheduled] = useState<ScheduledAsk[]>([]);
  const [editOpen, setEditOpen] = useState(false);
  const [editTime, setEditTime] = useState('07:00');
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
    patchScheduled(scheduled[0].id, { timeUtc: editTime })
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
      onError: (message) => setStreaming(prev => ({
        text: prev?.text ?? '', error: message, sources: prev?.sources ?? [],
        progress: prev?.progress ?? [],
      })),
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
  }, [loadThreads]);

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
    if (!fresh && (busy || streaming)) return;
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

  function send() {
    // A composer holding a half-typed /reference is picking an article, not
    // asking a question. Enter there would send "/reference clim" to the model.
    if (refTerm !== null) {
      if (refSuggestions.length > 0) attachRef(refSuggestions[0]);
      return;
    }
    ask(draft, { refs });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    send();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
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

  const canCondense = messages.some(m => m.role === 'assistant') && !streaming;
  /**
   * Whether this conversation is far enough along to be worth publishing.
   *
   * Deliberately not `canCondense`, which is false for as long as an answer is
   * streaming. Sharing is a decision about the thread, not about the turn in
   * flight, and a control that vanishes every time you ask something is a
   * control nobody finds twice.
   */
  const canShare = Boolean(active) && messages.some(m => m.role === 'assistant');
  const latestSuggestions = !streaming && messages.length > 0
    && messages[messages.length - 1].role === 'assistant'
      ? messages[messages.length - 1].suggestions
      : [];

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

  // The title of the open conversation, as the way back into the article it came
  // from. On a thread started from an article the title *is* the headline, so a
  // heading that did nothing when clicked was the app declining to do the one
  // obvious thing with it. Falls back to a plain link out where there is no
  // reader to open, and to plain text on a thread that started from a question.
  // The board's phone home is its own clean page: "Ask" and the suggestions,
  // not the chat header. Everything else keeps the thread's title.
  const mobileHome = !wide && !active && messages.length === 0 && !streaming;
  // The board's desktop new chat opens straight into its hero: no header bar
  // above it. A phone keeps its clean "Ask" header; an open thread keeps the
  // thread's title.
  const desktopNew = !mobileHome && !active && messages.length === 0 && !streaming;
  const headingText = mobileHome ? 'Ask' : active ? active.title : 'Something new';
  const headingHref = active?.sourceUrl || '';
  const openSource = headingHref && onOpenArticle ? () => onOpenArticle(headingHref) : null;

  /**
   * The kept conversations, as rows.
   *
   * One list, two places it can stand: the sidebar beside the chat above the
   * breakpoint, the overlay below it. The same cards either way — the thing
   * you click is the conversation, the tools under it are share and delete —
   * so there is one implementation of what a row means, and the two places
   * differ only in where they stand.
   */
  const visibleThreads = chatQuery.trim()
    ? threads.filter(t => t.title.toLowerCase().includes(chatQuery.trim().toLowerCase()))
    : threads;
  const threadList = threads.length === 0 && scheduled.length === 0 ? (
    <div className={styles.listEmpty}>
      <p className={styles.blankLead}>Nothing kept yet</p>
      <p className={styles.blankSub}>
        Ask something and Newt keeps the whole conversation — the questions, the
        answers, and the articles from your own feed that went into them.
      </p>
    </div>
  ) : (
    <div className={styles.threadList}>
      {scheduled.length > 0 && (
        <Fragment>
          <div className={styles.groupLabel}>Scheduled</div>
          {scheduled.map(sc => (
            <div key={sc.id} className={`${styles.convCard} ${sc.enabled ? '' : styles.convMuted}`}>
              <button
                className={styles.convOpen}
                onClick={() => { if (sc.lastThreadId) openThread(sc.lastThreadId); }}
                title={sc.lastThreadId ? 'Open the latest brief' : `Runs at ${sc.timeUtc}`}
              >
                <span className={styles.convTitle}>{sc.question}</span>
                <span className={styles.convMeta}>Every day at {sc.timeUtc}</span>
              </button>
            </div>
          ))}
        </Fragment>
      )}
      {visibleThreads.map((t, i) => {
        const domain = domainOf(t.sourceUrl);
        const shared = t.visibility !== 'private';
        // The board buckets the list by recency; a header appears wherever the
        // bucket changes, so the column reads grouped rather than as one stack.
        const bucket = threadBucket(t.updatedAt);
        const showHeader = i === 0 || bucket !== threadBucket(visibleThreads[i - 1].updatedAt);
        return (
          <Fragment key={t.id}>
          {showHeader && <div className={styles.groupLabel}>{BUCKET_LABEL[bucket]}</div>}
          <div
            className={`${styles.convCard} ${t.id === activeId ? styles.convActive : ''}`}
          >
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
                  {domain && (
                    <img
                      className={styles.convFavicon}
                      src={faviconUrl(domain)}
                      alt=""
                      onError={hideBroken}
                    />
                  )}
                  {domain && <span className={styles.convSource}>{domain}</span>}
                  {domain && <span className={styles.cardDot}>·</span>}
                  {relTime(t.updatedAt)}
                </span>
              </button>
            )}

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
          </div>
          </Fragment>
        );
      })}
    </div>
  );

  const composerArea = (
    <>
          {/* The /reference picker, over the composer that is driving it.
              Typing the command is the only way in — the button beside the
              input types it for you rather than opening a second kind of
              search, so there is one code path and the command gets taught in
              passing. */}
          {refTerm !== null && (
            <div className={styles.picker}>
              <span className={styles.pickerLabel}>
                {refs.length >= MAX_REFS
                  ? `That's ${MAX_REFS} articles — remove one to attach another`
                  : 'Attach something you have saved, written or subscribed to'}
              </span>
              {refs.length < MAX_REFS && refSuggestions.map(s => (
                <button key={s.url} className={styles.pickerRow} onClick={() => attachRef(s)}>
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

          {/* The slash-command popover, while a bare command is being typed.
              It lists what the composer understands and sets the scope or the
              reference command on a press; the two the server has no meaning
              for yet are shown disabled with their reason. */}
          {slashCmd !== null && (
            <div className={styles.slashPop} role="menu" aria-label="Slash commands">
              {SLASH_COMMANDS.map(c => (
                <button
                  key={c.cmd}
                  type="button"
                  role="menuitem"
                  className={styles.slashRow}
                  disabled={c.disabled}
                  title={c.title || undefined}
                  onClick={() => {
                    if (c.cmd === '/reference') { setDraft('/reference '); inputRef.current?.focus(); }
                    else if (c.cmd === '/saved') { setScope('saved'); setDraft(''); }
                    else if (c.cmd === '/today') { setScope('today'); setDraft(''); }
                    else if (c.cmd === '/folder') { setScopeOpen(true); }
                    else if (c.cmd === '/schedule') {
                      if (draft.trim()) {
                        createScheduled(draft.trim(), scope, depth === 'brief' ? 'brief' : 'thorough', '07:00')
                          .then(() => { refreshScheduled(); setDraft(''); })
                          .catch(() => {});
                      }
                    }
                  }}
                >
                  <code className={styles.slashCmd}>{c.cmd}</code>
                  <span className={styles.slashDesc}>{c.desc}</span>
                </button>
              ))}
            </div>
          )}

          <AttachedRefs refs={refs} onRemove={detachRef} />

          <form className={styles.composer} onSubmit={handleSubmit}>
            <div className={styles.inputWrap}>
              {/* The field's height comes from this wrapper's ::after, which
                  holds the same text with the same metrics — see .grow in the
                  stylesheet. `data-value` is the whole mechanism: React keeps
                  it in step with the textarea, and CSS does the rest. */}
              <div className={styles.grow} data-value={draft}>
                <textarea
                  ref={inputRef}
                  className={styles.input}
                  value={draft}
                  onChange={e => setDraft(e.target.value)}
                  onKeyDown={handleKeyDown}
                  rows={1}
                  placeholder={active ? 'Ask a follow-up…' : 'Ask anything about your feeds'}
                  disabled={busy}
                />
              </div>
              <button
                type="button"
                className={styles.attachBtn}
                // Appended, not assigned: the button types the command for
                // you, and typing it should no more discard a half-written
                // question than typing it yourself would.
                onClick={() => {
                  setDraft(prev => (prev.trim() ? `${prev.trimEnd()} /reference ` : '/reference '));
                  inputRef.current?.focus();
                }}
                disabled={busy || refs.length >= MAX_REFS}
                title="Reference an article (/reference)"
                aria-label="Reference an article"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                </svg>
              </button>
            </div>
            <div className={styles.composerFoot}>
              <div className={styles.footLeft}>
                <ScopeChip scope={scope} onScope={setScope} folders={folders} open={scopeOpen} setOpen={setScopeOpen} />
                <button
                  type="button"
                  className={styles.addArticle}
                  onClick={() => { setDraft(prev => (prev.trim() ? `${prev.trimEnd()} /reference ` : '/reference ')); inputRef.current?.focus(); }}
                  disabled={busy || refs.length >= MAX_REFS}
                  title="Attach a saved article (/reference)"
                >
                  Add article
                </button>
              </div>
              {/* Quick / Deep: the two ends of the server's depth dial, beside
                  the send rather than in a settings page. */}
              <div className={styles.depthToggle} role="group" aria-label="Answer depth">
                <button
                  type="button"
                  className={depth === 'brief' ? styles.depthOn : styles.depthOff}
                  onClick={() => setDepth('brief')}
                  aria-pressed={depth === 'brief'}
                >
                  Quick
                </button>
                <button
                  type="button"
                  className={depth === 'thorough' ? styles.depthOn : styles.depthOff}
                  onClick={() => setDepth('thorough')}
                  aria-pressed={depth === 'thorough'}
                >
                  Deep
                </button>
              </div>
              {streaming ? (
                <button
                  type="button"
                  className={styles.stopBtn}
                  onClick={() => { cancelRef.current?.(); cancelRef.current = null; setStreaming(null); }}
                >
                  Stop
                </button>
              ) : (
                <button
                  type="submit"
                  className={styles.sendRound}
                  disabled={busy || !draft.trim()}
                  aria-label={refTerm === null ? 'Ask' : 'Attach'}
                  title={refTerm === null ? 'Ask' : 'Attach'}
                >
                  <SendGlyph />
                </button>
              )}
            </div>
          </form>

          {/* The scheduled brief, said plainly where the composer is: when it
              runs, and the door to change it. Only when there is one to say. */}
          {scheduled.length > 0 && (
            <div className={styles.schedLine}>
              <ClockGlyph />
              <span>Morning brief runs every day at {scheduled[0].timeUtc}</span>
              {editOpen ? (
                <>
                  <input
                    className={styles.schedTime}
                    type="time"
                    value={editTime}
                    onChange={e => setEditTime(e.target.value)}
                  />
                  <button type="button" className={styles.schedSave} onClick={saveEditTime}>Save</button>
                  <button type="button" className={styles.schedCancel} onClick={() => setEditOpen(false)}>Cancel</button>
                </>
              ) : (
                <button
                  type="button"
                  className={styles.schedEdit}
                  onClick={() => { setEditTime(scheduled[0].timeUtc); setEditOpen(true); }}
                >
                  Edit
                </button>
              )}
            </div>
          )}
    </>
  );

  return (
    <div className={styles.wrap}>
      {/* ── Previous asks, beside the chat ──
          The bookmarks rail's own width and glass, because it is the same
          kind of thing: a list of places, standing beside the page, that
          stays put wherever the reading goes. Above the breakpoint it stands;
          below it, the chat header's button raises the same list over the
          conversation instead. */}
      {wide && (
        <aside className={styles.sidebar} aria-label="Previous asks">
          <header className={styles.sidebarHead}>
            <div className={styles.sidebarHeadRow}>
              <h2 className={styles.sidebarTitle}>Chats</h2>
              <div className={styles.sidebarHeadActions}>
                {chatSearchOpen ? (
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
                    className={styles.chatSearchBtn}
                    onClick={() => setChatSearchOpen(true)}
                    aria-label="Search chats"
                    title="Search chats"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" />
                    </svg>
                  </button>
                )}
                <button className={styles.chatNewBtn} onClick={newThread} aria-label="New ask" title="New ask">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    strokeWidth="2.4" strokeLinecap="round" aria-hidden>
                    <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                </button>
              </div>
            </div>
          </header>
          {threadList}
        </aside>
      )}

      {/* ── The chat window ──
          The page itself: header, transcript, composer, filling the room
          under the shell bar. The transcript is the only part that scrolls —
          a conversation is read top to bottom and typed into at the foot,
          and neither end of it should be able to leave the window. */}
      <section
        className={styles.chat}
        aria-label={active ? active.title : 'New ask'}
      >
        {!desktopNew && (
      <header className={styles.head}>
          {/* The list's way in below the breakpoint, where the sidebar has no
              column to stand in. Above it this button does not exist — the
              list is already beside the chat, and a button that opens what is
              already on screen is a button nobody presses twice. */}
          {!wide && !mobileHome && (
            <button
              type="button"
              className={styles.listBtn}
              onClick={raiseList}
              aria-haspopup="dialog"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" aria-hidden>
                <line x1="4" y1="6" x2="20" y2="6" />
                <line x1="4" y1="12" x2="20" y2="12" />
                <line x1="4" y1="18" x2="14" y2="18" />
              </svg>
              Previous asks
            </button>
          )}
          <div className={styles.headText}>
            {mobileHome && <NewtMark className={styles.headMark} />}
            {/* The heading is the article, where there is one. */}
            <h1 className={styles.heading}>
              {openSource ? (
                <button className={styles.headingLink} onClick={openSource} title={`Read ${headingText}`}>
                  {headingText}
                </button>
              ) : headingHref ? (
                <a
                  className={styles.headingLink}
                  href={headingHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`Read ${headingText}`}
                >
                  {headingText}
                </a>
              ) : headingText}
            </h1>
            {/* Publisher only — the article's own name is the thread title
                above, and the card below is where the rest of it is. */}
            {headingHref && (
              <a className={styles.sourceLink} href={headingHref} target="_blank" rel="noopener noreferrer">
                <img
                  className={styles.sourceLinkIcon}
                  src={faviconUrl(domainOf(headingHref))}
                  alt=""
                  onError={hideBroken}
                />
                {domainOf(headingHref) || active?.sourceTitle}
              </a>
            )}
          </div>

          {/* Only once there is an answer to share. An empty thread has
              nothing in it, and the server refuses to widen one anyway. */}
          {active && canShare && (
            <button
              className={active.visibility === 'private' ? styles.shareBtn : styles.sharedBtn}
              onClick={() => setSharing(true)}
              title={active.visibility === 'private'
                ? 'Choose who can see this conversation'
                : 'Shared — change who can see it, or copy the link'}
            >
              {active.visibility === 'private'
                ? <ShareIcon />
                : VIS_META[active.visibility].icon}
            </button>
          )}
          {canCondense && (
            <button className={styles.primaryBtn} onClick={handleCondense} disabled={condensing}>
              {condensing ? 'Condensing…' : 'Make a post'}
            </button>
          )}
          {/* A new conversation, from inside one. The stack this replaced had
              a close button here, because putting the card down was the only
              way back to the index; the way back now is this — the chat
              empties, and the thread it leaves stays in the list. */}

        </header>
      )}

        {error && <div className={styles.error}>{error}</div>}

        <div className={styles.transcript} ref={scrollRef}>
          <div className={styles.transcriptInner} ref={scrollInnerRef}>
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

            {messages.length === 0 && !streaming && (
              <div className={styles.blank}>
                <div className={styles.blankHero}>
                  <NewtMark className={styles.blankMark} />
                  <p className={styles.blankLead}>What are you looking into?</p>
                  <p className={styles.blankSub}>
                    Newt answers from your feeds and reading list, and shows what it read.
                  </p>
                </div>
                <div className={styles.blankRow}>
                <div className={styles.blankMain}>
                {composerArea}
                {briefReady && (
                  <button className={styles.briefCard} onClick={() => openThread(briefReady.lastThreadId!)}>
                    <span className={styles.briefIcon} aria-hidden><ClockGlyph /></span>
                    <span className={styles.briefText}>
                      <span className={styles.briefTitle}>Morning brief is ready</span>
                      <span className={styles.briefMeta}>Today at {briefReady.timeUtc}</span>
                    </span>
                    <span className={styles.briefArrow} aria-hidden>→</span>
                  </button>
                )}
                </div>
                <div className={styles.blankSide}>
                <div className={styles.suggestCards}>
                  <button className={styles.suggestCard} onClick={() => ask('What happened across my feeds today?', { refs })}>
                    <span className={styles.suggestKicker}>Catch up</span>
                    <span className={styles.suggestText}>What happened across my feeds today?</span>
                  </button>
                  <button className={styles.suggestCard} onClick={() => ask('What is worth my next 15 minutes?', { refs })}>
                    <span className={styles.suggestKicker}>Reading list</span>
                    <span className={styles.suggestText}>What is worth my next 15 minutes?</span>
                  </button>
                </div>
                </div>
                </div>
                {/* The board's phone home lists recent chats beneath the
                    suggestions; here the sidebar has no column, and a drawer
                    one tap deep is too deep for the thing people return to. */}
                {!wide && threads.length > 0 && (
                  <div className={styles.recentWrap}>
                    <div className={styles.recentLabel}>Recent chats</div>
                    {threadList}
                  </div>
                )}
              </div>
            )}

            {messages.map(m => (
              <article key={m.id} className={m.role === 'user' ? styles.turnUser : styles.turnAssistant}>
                <div className={styles.turnRole}>
                  <NewtMark className={styles.roleMarkIcon} />
                  Newt
                </div>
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
                {/* What you do with an answer once you have it: take the words,
                    or turn the conversation into a post. Save-as-note rides the
                    notes console's own pipeline and lands in a later piece. */}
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
                      title="Copy the answer"
                    >
                      <CopyGlyph />
                      <span className={styles.actionLabel}>{copiedId === m.id ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      className={styles.answerAction}
                      onClick={handleCondense}
                      disabled={condensing}
                      title="Make a post from this conversation"
                    >
                      <PostGlyph />
                      <span className={styles.actionLabel}>Make a post</span>
                    </button>
                    {onSaveNote && (
                      <button
                        type="button"
                        className={styles.answerAction}
                        onClick={() => {
                          onSaveNote(m.body, active?.title ?? 'Ask answer');
                          setNoteSavedId(m.id);
                          window.setTimeout(() => setNoteSavedId(c => (c === m.id ? null : c)), 1600);
                        }}
                        title="Save the answer as a note"
                      >
                        <NoteGlyph />
                        <span className={styles.actionLabel}>{noteSavedId === m.id ? 'Saved' : 'Save as note'}</span>
                      </button>
                    )}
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

            {streaming && (
              <article className={styles.turnAssistant}>
                <div className={styles.turnRole}>
                  <NewtMark className={styles.roleMarkIcon} />
                  Newt
                  <span className={styles.writingTag}>Writing</span>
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
                    ? renderAnswer(streaming.text, streaming.sources)
                    : (
                      <p className={styles.thinking}>
                        <span className={styles.dots} aria-hidden>
                          <span className={styles.dot} />
                          <span className={styles.dot} />
                          <span className={styles.dot} />
                        </span>
                        Thinking…
                      </p>
                    )}
                  {streaming.error && <div className={styles.error}>{streaming.error}</div>}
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

        {/* Follow-ups and the composer travel together, along the foot of the
            window. Apart, the chips sat in flow beneath a sticky composer —
            which put them off the bottom of the page until you scrolled all
            the way down, and half-covered on the way there. */}
        <div className={styles.dock}>
          {/* The follow-up directions from the last answer: the model's own
              suggestions for where to take it next. They send on click rather
              than filling the composer — they are already whole questions, and
              a chip you have to click and then confirm is two clicks for the
              thing the page is for. What is in the composer is left alone, so
              a half-typed question of your own survives the detour. */}
          {latestSuggestions.length > 0 && refTerm === null && (
            <div className={styles.suggestions}>

              {latestSuggestions.map((s, i) => (
                <button key={i} className={styles.suggestion} onClick={() => ask(s, { refs })}>
                  {s}
                  <svg className={styles.suggestionArrow} width="11" height="11" viewBox="0 0 24 24"
                    fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
                    strokeLinejoin="round" aria-hidden>
                    <line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" />
                  </svg>
                </button>
              ))}
            </div>
          )}

          {(active || messages.length > 0 || streaming) && composerArea}
        </div>
      </section>

      {/* ── The sources of this conversation, beside it ──
          The board's right rail: every article the answers leaned on, numbered
          to match the citations, each one savable on its own and the whole set
          in one press. */}
      {wide && railSources.length > 0 && (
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
                    aria-label={savedSources.has(s.url) ? 'Already in your reading list' : 'Save to reading list'}
                    title={savedSources.has(s.url) ? 'Already saved' : 'Save to reading list'}
                  >
                    <BookmarkGlyph filled={savedSources.has(s.url)} />
                  </button>
                )}
              </li>
            ))}
          </ol>
          {onSaveSource && (
            <button type="button" className={styles.railSaveAll} onClick={() => railSources.forEach(saveCitedSource)}>
              <BookmarkGlyph />
              Save all to reading list
            </button>
          )}
        </aside>
      )}

      {/* ── Previous asks, over the chat ──
          The narrow widths' list: raised by the header's button, put down by
          picking an ask, tapping off it, or Escape. Below FULLSCREEN it goes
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
          <div
            className={styles.drawer}
            role="dialog"
            aria-modal="true"
            aria-label="Previous asks"
          >
            <header className={styles.drawerHead}>
              <h2 className={styles.drawerTitle}>Previous asks</h2>
              <CloseButton onClick={closeList} label="Close" />
            </header>
            {threadList}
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
