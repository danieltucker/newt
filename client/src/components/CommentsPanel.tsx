import { useState, useEffect, useLayoutEffect, useRef, useCallback, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { apiGet, apiPost, apiPatch, apiDelete } from '../services/api';
import { ArticleComment, CommentPrefs, CommentVisibility, CommentHistory } from '../types';
import RichEditor from './RichEditor';
import ReportModal from './ReportModal';
import { uploadImage } from '../utils/imageUpload';
import { fetchPageMeta } from '../utils/pageMeta';
import { VIS_ORDER, VIS_META } from './VisibilityMeta';
import SplitMenuButton, { MenuItem } from './SplitMenuButton';
import PersonaCommentControl from './PersonaCommentControl';
import { opensUp, visibleBand } from '../utils/menuSide';
import { copyShareLink, COPIED_OK } from '../utils/shareLink';
import { mountYouTubePlayers } from '../utils/youtube';
import styles from './CommentsPanel.module.css';

// The comment thread, always open. It lives at the foot of the article reader
// modal, where there is room to actually read and write; cards carry only the
// compact CommentBar below, which opens that modal.
//
// Threads are keyed server-side by the article's canonical URL, so the same
// conversation appears whether the article came from the feed or the reading
// list.

interface Props {
  articleUrl: string;
  articleTitle: string;
  prefs: CommentPrefs;
  onCountChange?: (url: string, next: number) => void;
  // Reading-list items saved before comments existed carry a single plain-text
  // note, folded into the thread as a private comment the first time it loads.
  legacyNote?: string;
  onLegacyNoteMigrated?: () => void;
  // Open a comment author's public profile (/u/<username>). Absent when there's
  // nowhere to route to (e.g. rendered outside the app shell).
  onViewProfile?: (username: string) => void;
  // Logged-out viewers can read a public thread but not post/reply/edit/delete.
  readOnly?: boolean;
  // One comment to scroll to and flash once the thread has loaded - set when
  // the reader was opened *from* a specific comment (a card on a profile).
  // A thread can be long, and landing at the top of one leaves you hunting for
  // the comment you clicked.
  focusCommentId?: string | null;
  // The reading page's reader docks its own "Add a comment" at the foot of the
  // screen, and a second resting field up here would be the same door twice.
  // That dock opens the composer by bumping this tick; the thread scrolls into
  // view and the caret lands in the body.
  composeTick?: number;
  hidePrompt?: boolean;
  // One extra row at the foot of the top-level composer, under the send -
  // the reading page's "Mark as done when I send" check. The panel knows nothing
  // of what it toggles; it only gives it a place to sit.
  composerExtra?: ReactNode;
  // Fires after a top-level comment has been posted and the thread reread.
  // Replies and edits do not count: the reading page uses it to mark the
  // article done, and answering somebody is not finishing the article.
  onPosted?: () => void;
}

function countTree(nodes: ArticleComment[]): number {
  return nodes.reduce((n, c) => n + 1 + countTree(c.replies), 0);
}

function commentDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const mins = Math.floor((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' });
}

// Mirrors the server's blank check so Post can't offer to submit an empty
// editor (which still emits markup like "<p><br></p>").
function htmlIsBlank(html: string): boolean {
  if (/<(hr|table|img)\b/i.test(html)) return false;
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim().length === 0;
}

// Keep in step with MAX_COMMENT_TEXT in server/src/lib/comments.ts. Enforced
// server-side; this just gives the composer a live counter and blocks Post so
// the user isn't surprised by a rejection.
const MAX_COMMENT_TEXT = 5000;
function commentTextLength(html: string): number {
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().length;
}

// The posting chord is Ctrl on a PC and the symbol on an Apple keyboard. The
// footer's hint says whichever one the reader is holding.
const MAC_PLATFORM = typeof navigator !== 'undefined'
  && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function textToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map(p => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

function initialOf(name: string): string {
  return (name.trim()[0] ?? '?').toUpperCase();
}

// ── Who is writing ─────────────────────────────────────────────────────────
// The resting field wears the reader's own face, so the panel asks the account
// endpoint for it - once per session, cached at module level the way the
// reading-activity ranges are. A failed fetch is not an error state: the field
// falls back to a quiet glyph, because an avatar is decoration, not a gate.
interface Viewer { avatar: string | null; name: string; }
let viewerCache: Viewer | null = null;
let viewerPending: Promise<Viewer | null> | null = null;

function fetchViewer(): Promise<Viewer | null> {
  if (viewerCache) return Promise.resolve(viewerCache);
  if (viewerPending) return viewerPending;
  viewerPending = apiGet<{ avatar?: string | null; username: string; firstName?: string | null }>('/api/v1/account/')
    .then(a => {
      const name = (a.firstName ?? '').trim() || a.username;
      viewerCache = { avatar: a.avatar ?? null, name };
      viewerPending = null;
      return viewerCache;
    })
    .catch(() => { viewerPending = null; return null; });
  return viewerPending;
}

function useViewer(active: boolean): Viewer | null {
  const [viewer, setViewer] = useState<Viewer | null>(viewerCache);
  useEffect(() => {
    if (!active || viewerCache) return;
    let live = true;
    fetchViewer().then(v => { if (live) setViewer(v); });
    return () => { live = false; };
  }, [active]);
  return viewer;
}

// ── The panel's two small menus ────────────────────────────────────────────
// The visibility chip and the comment's overflow. Both obey the same rules -
// a click outside or Escape closes them - and both are simple because neither
// is a split pill: the whole chip is the door. SplitMenuButton owns the
// split-pill shell (a label that commits, a caret that opens); these carry
// their own lighter one rather than borrow a shape they do not have.
function useDismiss(open: boolean, wrapRef: RefObject<HTMLDivElement | null>, onClose: () => void) {
  // Through a ref: callers pass this inline, and a dependency on the function
  // itself would re-register the listeners on every render the menu is open.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) closeRef.current();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') closeRef.current();
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, wrapRef]);
}

// Both hang off something that is often the last thing on the screen - a
// comment's own row, the foot of the composer - where opening downward puts
// the rows out of sight. Measured from the menu itself, before it paints, so
// it knows its real height and never shows on the wrong side first.
function useOpensUp(
  open: boolean, wrapRef: RefObject<HTMLDivElement | null>, popRef: RefObject<HTMLDivElement | null>,
): boolean {
  const [up, setUp] = useState(false);
  useLayoutEffect(() => {
    if (!open || !wrapRef.current || !popRef.current) return;
    setUp(opensUp(
      wrapRef.current.getBoundingClientRect(),
      popRef.current.offsetHeight,
      visibleBand(wrapRef.current),
    ));
  }, [open, wrapRef, popRef]);
  return up;
}

/** One menu, three tiers. The chip names the current one; the list explains
    all three - the three radio buttons this replaced asked the reader to know
    the vocabulary before choosing it. */
function VisMenu({ value, onChange }: { value: CommentVisibility; onChange: (v: CommentVisibility) => void }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const up = useOpensUp(open, wrapRef, popRef);
  useDismiss(open, wrapRef, () => setOpen(false));

  return (
    <div className={styles.visMenu} ref={wrapRef}>
      <button
        type="button"
        className={`${styles.visChip} ${open ? styles.visChipOpen : ''}`}
        onClick={() => setOpen(o => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Who can see this comment"
      >
        <span className={styles.visChipIcon} aria-hidden>{VIS_META[value].icon}</span>
        {VIS_META[value].label}
        <ChevronIcon />
      </button>
      {open && (
        <div
          ref={popRef}
          className={`${styles.visPop} ${up ? styles.visPopUp : ''}`}
          role="menu"
          aria-label="Who can see this comment"
        >
          {VIS_ORDER.map(v => (
            <button
              key={v}
              type="button"
              role="menuitemradio"
              aria-checked={value === v}
              className={`${styles.visRow} ${value === v ? styles.visRowOn : ''}`}
              onClick={() => { onChange(v); setOpen(false); }}
            >
              <span className={styles.visRowIcon} aria-hidden>{VIS_META[v].icon}</span>
              <span className={styles.visRowText}>
                <span className={styles.visRowLabel}>{VIS_META[v].label}</span>
                <span className={styles.visRowHint}>{VIS_META[v].hint}</span>
              </span>
              {value === v && <span className={styles.visRowCheck} aria-hidden><CheckIcon /></span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface ItemAction { label: string; icon?: ReactNode; danger?: boolean; onClick: () => void; }

/** Everything a comment has but Reply, behind one glyph. The flat row this
    replaced set Report and Delete - and a moderator's Remove - level with
    Reply, and a destructive action one mis-click from a friendly one is how
    threads get hurt. */
function OverflowMenu({ actions }: { actions: ItemAction[] }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const up = useOpensUp(open, wrapRef, popRef);
  useDismiss(open, wrapRef, () => setOpen(false));
  if (actions.length === 0) return null;
  return (
    <div className={styles.overflowWrap} ref={wrapRef}>
      <button
        type="button"
        className={styles.overflowBtn}
        onClick={() => setOpen(o => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="More actions on this comment"
      >
        <MoreIcon />
      </button>
      {open && (
        <div ref={popRef} className={`${styles.overflowPop} ${up ? styles.overflowPopUp : ''}`} role="menu">
          {actions.map((a, i) => (
            <button
              key={i}
              type="button"
              role="menuitem"
              className={`${styles.overflowRow} ${a.danger ? styles.overflowDanger : ''}`}
              onClick={() => { setOpen(false); a.onClick(); }}
            >
              {a.icon && <span className={styles.overflowIcon} aria-hidden>{a.icon}</span>}
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// The three visibility tiers live in VisibilityMeta so the blog composer shows
// the identical set - they write the same `visibility` values and are read
// through the same friendship rules.

// ── The compact strip that sits on a card ────────────────────────────────
//
// A split pill, matching the Save button beside it: the label opens the reader,
// and the caret carries the other two things you do with an article once you
// have read it. Explore and Repost were only ever inside the reader, at the
// foot of the text - which is the right place to *find* them and the wrong
// place to reach them from a feed you are scanning. Neither is a decision that
// needs the article open: you know from the card whether you want to quote it
// or go deeper on it.
//
// It stays a plain pill when there is nothing behind the caret - a signed-out
// reader, or an account with no model connected on a surface that offers no
// repost either. A caret over an empty menu is worse than no caret.
export function CommentBar({ count, onClick, onAsk, onRepost, shareUrl }: {
  count: number;
  onClick: () => void;
  /** Opens an Explore thread on this article. Absent with no model connected. */
  onAsk?: () => void;
  /** Opens the composer on a post quoting this article. */
  onRepost?: () => void;
  /**
   * The article's own address. Given one, the menu offers Share, which puts
   * this instance's page *for* that address on the clipboard - not the
   * publisher's URL. The two are different links and the difference is the
   * point: the Newt page carries the conversation, so a shared link arrives
   * somewhere with comments on it rather than at the bare source.
   *
   * Which page that is depends on whether the address is a post written here;
   * see shareLinkFor. The copy happens there rather than in each caller so
   * every surface showing this pill shares the same link in the same form.
   */
  shareUrl?: string;
}) {
  // Split in two so a narrow card can drop the noun and keep the number - the
  // count is the only part of this label that is data. See the collapse note in
  // SplitMenuButton.module.css.
  //
  // "In the discussion" rather than "comments", because the number is no longer
  // only replies: it counts the posts written about the article and the explore
  // threads shared about it too (see lib/exploredPaths). A card that said "2
  // comments" about an article somebody had written a whole post on was
  // undercounting the thing it exists to advertise.
  const label = count > 0 ? String(count) : 'Discuss';
  const labelExtra = count > 0 ? 'in the discussion' : undefined;
  const title = count > 0
    ? 'Read the article, the comments, and what people made of it'
    : 'Read the article and join the discussion';

  // What the Share row currently says. Empty means "Share" - it only ever holds
  // the outcome of a copy that has just happened.
  const [copied, setCopied] = useState('');

  function copyLink(close: () => void) {
    // The menu stays open long enough to read the outcome - longer when the
    // copy failed, which is the case worth reading. See copyShareLink.
    copyShareLink(shareUrl!).then(({ text, holdMs }) => {
      setCopied(text);
      setTimeout(close, holdMs);
    });
  }

  if (!onAsk && !onRepost && !shareUrl) {
    return (
      <button
        className={styles.bar}
        onClick={onClick}
        title={title}
        aria-label={labelExtra ? `${label} ${labelExtra}` : label}
      >
        <CommentIcon />
        <span className={styles.barLabel} aria-hidden>
          {label}
          {labelExtra && <span className={styles.barWord}> {labelExtra}</span>}
        </span>
      </button>
    );
  }

  return (
    <SplitMenuButton
      label={label}
      labelExtra={labelExtra}
      icon={<CommentIcon />}
      onPrimary={onClick}
      primaryTitle={title}
      menuLabel="Take it further"
      onOpenChange={open => { if (!open) setCopied(''); }}
      menu={close => (
        <>
          {onAsk && (
            <MenuItem
              label="Ask"
              icon={<AskIcon />}
              onClick={() => { close(); onAsk(); }}
            />
          )}
          {onRepost && (
            <MenuItem
              label="Repost"
              icon={<RepostIcon />}
              onClick={() => { close(); onRepost(); }}
            />
          )}
          {shareUrl && (
            /* Does not close on click, unlike the two above. Copying produces
               nothing to look at - no navigation, no new screen - so closing
               immediately would leave the reader unsure whether anything
               happened. The row reports what it did and the menu shuts itself
               a moment later. */
            <MenuItem
              label={copied || 'Share'}
              icon={<ShareIcon />}
              current={copied === COPIED_OK}
              onClick={() => copyLink(close)}
            />
          )}
        </>
      )}
    />
  );
}

// Comment images are capped at 320px tall so one screenshot can't push the rest
// of the thread off-screen. Clicking opens the full size in a new tab - cheaper
// than a lightbox, and it works for remote images too.
function openImageAt(e: React.MouseEvent) {
  const img = (e.target as HTMLElement).closest('img');
  if (!img) return;
  const src = img.getAttribute('src');
  if (src) window.open(src, '_blank', 'noopener,noreferrer');
}

// ── Composer ──────────────────────────────────────────────────────────────
// One component for new comments, replies and edits, and it grows only when
// you need it: one line to start, the six everyday tools along its foot, Aa
// for the rest. The body lives in a ref rather than state: RichEditor is
// uncontrolled, and re-rendering it on every keystroke buys nothing. Only the
// empty/non-empty flip needs a render, to enable the Post button.

/**
 * The phone's width for the docked reply. Matches the 560px the footer's phone
 * pass already uses in the stylesheet - the two have to agree, or the round
 * send would appear in a composer still standing in the thread.
 */
const DOCK_QUERY = '(max-width: 560px)';

function Composer({
  allowTitle, initialTitle = '', initialBody = '', defaultVisibility, submitLabel,
  autoFocusBody, busy, contextLabel, extra, placeholder, dockOnPhone = false, onSubmit, onCancel,
}: {
  allowTitle: boolean;
  initialTitle?: string;
  initialBody?: string;
  defaultVisibility: CommentVisibility;
  submitLabel: string;
  // The body, not the title: the title is optional and the reader opened this
  // to write a comment, so that is where the caret belongs.
  autoFocusBody?: boolean;
  busy: boolean;
  // Names whose words this continues, when it continues them - the board's
  // "Replying to …" row. Absent for a top-level comment, which needs no
  // introduction.
  contextLabel?: ReactNode;
  // A caller's own row at the card's foot, under the send; see Props.composerExtra.
  extra?: ReactNode;
  /** What the empty body says - "Write a reply…", "Add a comment…". */
  placeholder?: string;
  /**
   * On a phone, stand at the foot of the screen above the keyboard instead of
   * in the thread - the board's mobile reply. A reply nested three deep is a
   * column a few words wide on a phone, and the keyboard covers whatever the
   * thread scrolled it to; docked, it is the screen's full width and always in
   * view, with the comment it answers still readable above it.
   */
  dockOnPhone?: boolean;
  onSubmit: (v: { title: string; body: string; visibility: CommentVisibility }) => void;
  onCancel?: () => void;
}) {
  const phone = useMediaQuery(DOCK_QUERY);
  const docked = dockOnPhone && phone;
  // Docked, the sheet covers the bottom third of the screen and the keyboard
  // most of the rest, so the comment being answered is brought up to sit just
  // above where the note marks the reply - readable while you write to it.
  const noteRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (docked) noteRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [docked]);
  const bodyRef = useRef(initialBody);
  const [empty, setEmpty] = useState(htmlIsBlank(initialBody));
  const [textLen, setTextLen] = useState(() => commentTextLength(initialBody));
  const [title, setTitle] = useState(initialTitle);
  const [visibility, setVisibility] = useState<CommentVisibility>(defaultVisibility);
  const tooLong = textLen > MAX_COMMENT_TEXT;
  // The context row's chip wears the reader's own face. The module-level cache
  // makes this free for every composer on the page, and a failed fetch leaves
  // the chip out rather than guessing at a name.
  const viewer = useViewer(true);

  // Ctrl/Cmd+Enter posts, the way the footer's hint says it does. The editor
  // itself never claims that chord - Enter there makes paragraphs - so the
  // wrapper around it is where the shortcut lives.
  function onEditorKeyDown(e: React.KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !empty && !busy && !tooLong) {
      e.preventDefault();
      onSubmit({ title: title.trim(), body: bodyRef.current, visibility });
    }
  }

  const handleChange = useCallback((html: string) => {
    bodyRef.current = html;
    const blank = htmlIsBlank(html);
    setEmpty(prev => (prev === blank ? prev : blank));
    setTextLen(commentTextLength(html));
  }, []);

  const composer = (
    <div className={`${styles.composer} ${docked ? styles.composerDocked : ''}`}>
      {/* Whose words this continues, and the door back out. The board puts the
          reply's target up here rather than in the footer, where it would read
          as metadata about the button instead of about the writing. */}
      {contextLabel && (
        <div className={styles.contextRow}>
          <span className={styles.contextText}>
            <span className={styles.contextIcon} aria-hidden><ReplyIcon /></span>
            <span className={styles.contextLabel}>{contextLabel}</span>
          </span>
          {/* Docked, the row's right end is the way back out: there is no
              Cancel in a phone's footer, and the dock covers the thread's own
              controls. In the thread it is whose words these are. */}
          {docked && onCancel ? (
            <button
              type="button"
              className={styles.contextClose}
              onClick={onCancel}
              aria-label="Close the composer"
              title="Close"
            >
              <CloseIcon />
            </button>
          ) : viewer ? (
            /* Whose words these are, the way the board carries it: your face
               and your name at the row's right, so a reply never reads as
               belonging to somebody else. The close lives in the bar now. */
            <span className={styles.contextChip} title={`Posting as ${viewer.name}`}>
              {viewer.avatar
                ? <img className={styles.contextChipAvatar} src={viewer.avatar} alt="" />
                : <span className={styles.contextChipFallback}>{initialOf(viewer.name)}</span>}
              <span className={styles.contextChipName}>{viewer.name}</span>
            </span>
          ) : onCancel && (
            <button
              type="button"
              className={styles.contextClose}
              onClick={onCancel}
              aria-label="Close the composer"
              title="Close"
            >
              <CloseIcon />
            </button>
          )}
        </div>
      )}
      {allowTitle && (
        <input
          className={styles.titleInput}
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="Add a title (optional)"
          maxLength={200}
        />
      )}
      {/* One band at the foot of the writing: the formatting bar and the
          posting controls together, the way the board draws it. The bar pins
          to the shell's bottom by flex order (see .editorShellBelow), so the
          controls riding its right end sit on the same line. */}
      <div className={`${styles.editorShell} ${styles.editorShellBelow}`} onKeyDown={onEditorKeyDown}>
        <RichEditor
          // What has been written so far, not what the composer opened with:
          // the editor reads this once, on mount, and docking or undocking (a
          // phone turned on its side) mounts it afresh in its new place. Seeded
          // from the ref, the draft goes with it.
          initialHtml={bodyRef.current}
          onChange={handleChange}
          onUploadImage={uploadImage}
          onFetchPageMeta={fetchPageMeta}
          autoFocus={autoFocusBody || docked}
          compactToolbar
          placeholder={placeholder}
          toolbarTrailing={(
            <>
              {/* The chord the editor accepts and the field does not advertise
                  on its own, first in the row as the board draws it. Hidden on
                  a phone, where the chord has no keyboard. */}
              <span className={styles.kbdHint} aria-hidden>
                {MAC_PLATFORM ? '⌘' : 'Ctrl'} + Enter
              </span>
              {textLen > MAX_COMMENT_TEXT * 0.8 && (
                <span className={`${styles.charCount} ${tooLong ? styles.charCountOver : ''}`}>
                  {textLen.toLocaleString()} / {MAX_COMMENT_TEXT.toLocaleString()}
                </span>
              )}
              <VisMenu value={visibility} onChange={setVisibility} />
              {onCancel && (
                <button type="button" className={styles.cancelBtn} onClick={onCancel} disabled={busy}>
                  Cancel
                </button>
              )}
              <button
                type="button"
                className={styles.postBtn}
                disabled={empty || busy || tooLong}
                title={tooLong ? `Comment is too long - keep it under ${MAX_COMMENT_TEXT.toLocaleString()} characters` : undefined}
                onClick={() => onSubmit({ title: title.trim(), body: bodyRef.current, visibility })}
              >
                {/* The label on a wide screen, the glyph on a phone, where the
                    board's composer ends in a round send and the words do not
                    fit. */}
                <span className={styles.postLabel}>{busy ? 'Saving…' : submitLabel}</span>
                <span className={styles.postIcon} aria-hidden><SendIcon /></span>
              </button>
            </>
          )}
        />
      </div>
      {/* Under the bar, not over the writing: what it decides is what sending
          does, so it sits by the send, after there is something to send. */}
      {extra}
    </div>
  );

  // Docked, it goes to <body>: fixed is only fixed to the window while no
  // ancestor carries a transform, and the shell's body grid keeps one from its
  // entrance animation. The thread keeps a quiet note of where the reply is
  // being written, so the comment it answers does not lose its place.
  if (docked) {
    return (
      <>
        <div className={styles.dockedNote} ref={noteRef}>Replying below</div>
        {createPortal(composer, document.body)}
      </>
    );
  }
  return composer;
}

// ── One comment (and its replies) ────────────────────────────────────────
function CommentItem({
  node, depth, prefs, busyId, replyTo, editing,
  onReply, onEdit, onDelete, onModerate, onSubmitReply, onSubmitEdit, onCancel, onViewProfile, readOnly,
}: {
  node: ArticleComment;
  depth: number;
  prefs: CommentPrefs;
  busyId: string | null;
  replyTo: string | null;
  editing: string | null;
  onReply: (id: string) => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  onModerate: (id: string) => void;
  onSubmitReply: (parentId: string, v: { body: string; visibility: CommentVisibility }) => void;
  onSubmitEdit: (id: string, v: { title: string; body: string; visibility: CommentVisibility }) => void;
  onCancel: () => void;
  onViewProfile?: (username: string) => void;
  readOnly?: boolean;
}) {
  const isEditing = editing === node.id;
  const isReplying = replyTo === node.id;
  const wasEdited = node.updatedAt !== node.createdAt;
  const replyCount = countTree(node.replies);

  const [collapsed, setCollapsed] = useState(false);
  const [confirmingMod, setConfirmingMod] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<CommentHistory | null>(null);
  const [histLoading, setHistLoading] = useState(false);
  const [histError, setHistError] = useState(false);

  async function toggleHistory() {
    if (showHistory) { setShowHistory(false); return; }
    setShowHistory(true);
    if (history || histLoading) return;
    setHistLoading(true);
    setHistError(false);
    try {
      setHistory(await apiGet<CommentHistory>(`/api/v1/comments/${node.id}/history`));
    } catch {
      setHistError(true);
    } finally {
      setHistLoading(false);
    }
  }

  return (
    // data-comment-id, not an element id: the same thread can be mounted twice
    // (a reader over a page that already lists it), and duplicate ids would make
    // the focus lookup below pick whichever one happened to be first in the DOM.
    <div className={styles.comment} data-comment-id={node.id}>
      <div className={styles.commentHead}>
        {(() => {
          const avatarEl = node.deleted
            ? <span className={styles.avatarFallback}>–</span>
            : node.author.avatar
              ? <img className={styles.avatar} src={node.author.avatar} alt="" />
              : <span className={styles.avatarFallback}>{initialOf(node.author.displayName)}</span>;
          const canView = !node.deleted && onViewProfile && node.author.username;
          if (!canView) {
            return <>
              {avatarEl}
              <span className={`${styles.authorName} ${node.deleted ? styles.deletedAuthor : ''}`}>{node.author.displayName}</span>
            </>;
          }
          return (
            <button
              type="button"
              className={styles.authorLink}
              onClick={() => onViewProfile!(node.author.username)}
              title={`View @${node.author.username}`}
            >
              {avatarEl}
              <span className={styles.authorName}>{node.author.displayName}</span>
            </button>
          );
        })()}
        {!node.deleted && node.mine && <span className={styles.youTag}>you</span>}
        <span className={styles.dot}>·</span>
        <time className={styles.date} dateTime={node.createdAt} title={new Date(node.createdAt).toLocaleString()}>
          {commentDate(node.createdAt)}
        </time>
        {!node.deleted && wasEdited && (
          <button
            type="button"
            className={`${styles.edited} ${showHistory ? styles.editedActive : ''}`}
            onClick={toggleHistory}
            title={`Edited ${new Date(node.updatedAt).toLocaleString()} - click to view history`}
          >
            edited {commentDate(node.updatedAt)}
          </button>
        )}
        {/* The handle beside the name, the way the board draws every comment's
            byline - and it is what a moderator acts on, which is the only
            reason it was here before, for moderators alone. */}
        {!node.deleted && node.author.username && (
          <span className={styles.authorHandle}>@{node.author.username}</span>
        )}
        {/* Who can read it, as the board draws it: the tier's glyph beside the
            byline, quiet for public and explained by its tooltip. The text
            chips this replaced spent a word per comment to say what an icon
            says, and the glyph is what a moderator's eye scans a thread by. */}
        {!node.deleted && (
          <span
            className={`${styles.visIcon} ${styles[`visIcon_${node.visibility}`]}`}
            title={`${VIS_META[node.visibility].label} · ${VIS_META[node.visibility].hint}`}
            aria-label={VIS_META[node.visibility].label}
          >
            {VIS_META[node.visibility].icon}
          </span>
        )}
      </div>

      {node.deleted ? (
        <div className={styles.deletedBody}>This comment was deleted.</div>
      ) : isEditing ? (
        <Composer
          allowTitle={node.parentId === null}
          initialTitle={node.title ?? ''}
          initialBody={node.body}
          defaultVisibility={node.visibility}
          submitLabel="Save"
          busy={busyId === node.id}
          onSubmit={v => onSubmitEdit(node.id, v)}
          onCancel={onCancel}
        />
      ) : (
        <>
          {node.title && <div className={styles.commentTitle}>{node.title}</div>}
          {/* Sanitized server-side on write - see server/src/lib/comments.ts */}
          {/* A comment can carry a reference card if one is pasted in - there
              is no /reference command here, but the allowlist permits the
              markup, so the themed skin has to be on. */}
          <div
            ref={el => { if (el) mountYouTubePlayers(el); }}
            className={`${styles.body} note-embed-read`}
            onClick={openImageAt}
            dangerouslySetInnerHTML={{ __html: node.body }}
          />
          {!readOnly && (
            <div className={styles.actions}>
              <button className={styles.actionBtn} onClick={() => onReply(node.id)}>
                <ReplyIcon />
                Reply
              </button>
              {/* Everything else lives behind the glyph: Edit and Delete for
                  your own words, Report for somebody else's, Remove for a
                  moderator's. Picking a row closes the menu; the moderator's
                  Remove keeps its two-step by opening the confirm in this row
                  rather than confirming inside the menu, where a stray tap
                  would act on somebody else's words. */}
              <OverflowMenu
                actions={[
                  ...(node.mine
                    ? [{ label: 'Edit', icon: <EditIcon />, onClick: () => onEdit(node.id) }]
                    : [{ label: 'Report', icon: <FlagIcon />, onClick: () => setReporting(true) }]),
                  ...(node.mine
                    ? [{ label: 'Delete', icon: <TrashIcon />, danger: true, onClick: () => onDelete(node.id) }]
                    : []),
                  ...(node.canModerate
                    ? [{ label: 'Remove', icon: <ShieldIcon />, danger: true, onClick: () => setConfirmingMod(true) }]
                    : []),
                ]}
              />
              {confirmingMod && (
                <span className={styles.modConfirm}>
                  <span className={styles.modConfirmText}>
                    {replyCount > 0
                      ? `Remove the text? The ${replyCount} ${replyCount === 1 ? 'reply' : 'replies'} below stay.`
                      : 'Remove this comment permanently?'}
                  </span>
                  <button
                    className={styles.modConfirmBtn}
                    onClick={() => { setConfirmingMod(false); onModerate(node.id); }}
                    disabled={busyId === node.id}
                  >
                    {busyId === node.id ? 'Removing…' : 'Remove'}
                  </button>
                  <button className={styles.actionBtn} onClick={() => setConfirmingMod(false)}>
                    Cancel
                  </button>
                </span>
              )}
            </div>
          )}
          {showHistory && (
            <CommentHistoryPanel loading={histLoading} error={histError} history={history} />
          )}
          {reporting && (
            <ReportModal
              targetType="comment"
              targetId={node.id}
              subjectName={node.author.displayName}
              onClose={() => setReporting(false)}
            />
          )}
        </>
      )}

      {isReplying && (
        <Composer
          allowTitle={false}
          autoFocusBody
          contextLabel={<>Replying to <b className={styles.contextName}>{node.author.displayName}</b></>}
          placeholder="Write a reply…"
          dockOnPhone
          defaultVisibility={prefs.defaultVisibility}
          submitLabel="Reply"
          busy={busyId === node.id}
          onSubmit={v => onSubmitReply(node.id, { body: v.body, visibility: v.visibility })}
          onCancel={onCancel}
        />
      )}

      {node.replies.length > 0 && (
        <div className={styles.replies}>
          {/* Clicking the rail folds the whole subtree - the pressure valve for
              deep threads, since replies now keep indenting at every level. */}
          <button
            className={styles.collapseRail}
            onClick={() => setCollapsed(c => !c)}
            aria-expanded={!collapsed}
            aria-label={collapsed ? `Show ${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}` : 'Collapse replies'}
            title={collapsed ? 'Expand' : 'Collapse'}
          />
          <div className={styles.repliesBody}>
            {collapsed ? (
              <button className={styles.showReplies} onClick={() => setCollapsed(false)}>
                Show {replyCount} {replyCount === 1 ? 'reply' : 'replies'}
              </button>
            ) : (
              node.replies.map(r => (
                <CommentItem
                  key={r.id}
                  node={r}
                  depth={depth + 1}
                  prefs={prefs}
                  busyId={busyId}
                  replyTo={replyTo}
                  editing={editing}
                  onReply={onReply}
                  onEdit={onEdit}
                  onDelete={onDelete}
                  onModerate={onModerate}
                  onSubmitReply={onSubmitReply}
                  onSubmitEdit={onSubmitEdit}
                  onCancel={onCancel}
                  onViewProfile={onViewProfile}
                  readOnly={readOnly}
                />
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Inline edit history for one comment ──────────────────────────────────────
function CommentHistoryPanel({ loading, error, history }: {
  loading: boolean; error: boolean; history: CommentHistory | null;
}) {
  if (loading) return <div className={styles.history}><div className={styles.historyEmpty}>Loading history…</div></div>;
  if (error) return <div className={styles.history}><div className={styles.historyEmpty}>Couldn’t load history.</div></div>;
  if (!history) return null;

  // Nothing to compare against - the comment was edited before history tracking
  if (history.revisions.length === 0) {
    return (
      <div className={styles.history}>
        <div className={styles.historyEmpty}>
          This comment was edited before history was recorded, so earlier versions aren’t available.
        </div>
      </div>
    );
  }

  const versions = [
    { ...history.current, label: 'Current version' },
    ...history.revisions.map(r => ({ ...r, label: 'Earlier version' })),
  ];

  return (
    <div className={styles.history}>
      <div className={styles.historyTitle}>Edit history</div>
      <ol className={styles.historyList}>
        {versions.map((v, i) => (
          <li key={i} className={styles.historyItem}>
            <div className={styles.historyMeta}>
              <span className={styles.historyLabel}>{v.label}</span>
              <span className={styles.historyTime}>
                {i === 0 ? `edited ${commentDate(v.editedAt)}` : commentDate(v.editedAt)}
              </span>
              <span className={`${styles.visTag} ${styles[`visTag_${v.visibility}`]}`}>
                {VIS_META[v.visibility].tag}
              </span>
            </div>
            {v.title && <div className={styles.commentTitle}>{v.title}</div>}
            {/* Sanitized server-side on write, same as live comment bodies */}
            <div className={styles.historyBody} dangerouslySetInnerHTML={{ __html: v.body }} />
          </li>
        ))}
      </ol>
    </div>
  );
}

export default function CommentsPanel({
  articleUrl, articleTitle, prefs, onCountChange, legacyNote, onLegacyNoteMigrated, onViewProfile, readOnly,
  focusCommentId, composeTick, hidePrompt, composerExtra, onPosted,
}: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [comments, setComments] = useState<ArticleComment[]>([]);
  const [composing, setComposing] = useState(false);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // The resting field's face, asked for only where the field is shown.
  const viewer = useViewer(!readOnly);

  const rootRef = useRef<HTMLElement>(null);
  const migratedRef = useRef(false);
  const legacyRef = useRef({ legacyNote, onLegacyNoteMigrated });
  legacyRef.current = { legacyNote, onLegacyNoteMigrated };
  const countRef = useRef(onCountChange);
  countRef.current = onCountChange;

  const publish = useCallback((tree: ArticleComment[]) => {
    setComments(tree);
    countRef.current?.(articleUrl, countTree(tree));
  }, [articleUrl]);

  const fetchThread = useCallback(async (): Promise<ArticleComment[] | null> => {
    try {
      const data = await apiGet<{ comments: ArticleComment[] }>(
        `/api/v1/comments?url=${encodeURIComponent(articleUrl)}`
      );
      return data.comments ?? [];
    } catch {
      return null;
    }
  }, [articleUrl]);

  // Load on mount, folding in any pre-comments note
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    (async () => {
      let tree = await fetchThread();
      if (tree === null) {
        if (!cancelled) { setError('Could not load comments'); setLoading(false); }
        return;
      }
      const { legacyNote: note, onLegacyNoteMigrated: done } = legacyRef.current;
      if (note && note.trim() && !migratedRef.current) {
        migratedRef.current = true;
        try {
          await apiPost('/api/v1/comments', {
            url: articleUrl,
            articleTitle,
            body: textToHtml(note.trim()),
            visibility: 'private',
          });
          const refreshed = await fetchThread();
          if (refreshed) tree = refreshed;
          done?.();
        } catch {
          // Keeping the note on the item is the safe failure - it is not lost
          migratedRef.current = false;
        }
      }
      if (cancelled) return;
      publish(tree);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [articleUrl, articleTitle, fetchThread, publish]);

  // Scroll to the comment the reader was opened from, and flash it so it is
  // obvious which one that was. Runs once the thread has rendered - `comments`
  // is in the deps rather than `loading`, because the nodes don't exist until
  // the tree is on screen. The class is removed on a timer rather than left to
  // an animation end event, so a re-render mid-flash can't strand it.
  //
  // Replies render expanded, so a nested comment needs no unfolding to be found.
  useEffect(() => {
    if (!focusCommentId || comments.length === 0) return;
    const el = rootRef.current?.querySelector<HTMLElement>(`[data-comment-id="${CSS.escape(focusCommentId)}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add(styles.focused);
    const t = setTimeout(() => el.classList.remove(styles.focused), 2400);
    return () => clearTimeout(t);
  }, [focusCommentId, comments]);

  // The dock's "Add a comment": open the composer and bring the thread up to
  // meet it. Keyed on the tick rather than a boolean so a second press after
  // the composer was closed opens it again. Zero and undefined are "never
  // asked", so a reader opened without the request leaves the thread at rest.
  useEffect(() => {
    if (!composeTick || readOnly) return;
    setComposing(true);
    rootRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [composeTick, readOnly]);

  const reload = useCallback(async () => {
    const tree = await fetchThread();
    if (tree) publish(tree);
  }, [fetchThread, publish]);

  const postedRef = useRef(onPosted);
  postedRef.current = onPosted;

  async function submitRoot(v: { title: string; body: string; visibility: CommentVisibility }) {
    setBusyId('new');
    try {
      await apiPost('/api/v1/comments', {
        url: articleUrl, articleTitle,
        title: v.title || undefined, body: v.body, visibility: v.visibility,
      });
      setComposing(false);
      await reload();
      postedRef.current?.();
    } catch {
      setError('Could not post comment');
    } finally {
      setBusyId(null);
    }
  }

  async function submitReply(parentId: string, v: { body: string; visibility: CommentVisibility }) {
    setBusyId(parentId);
    try {
      await apiPost('/api/v1/comments', {
        url: articleUrl, articleTitle, parentId, body: v.body, visibility: v.visibility,
      });
      setReplyTo(null);
      await reload();
    } catch {
      setError('Could not post reply');
    } finally {
      setBusyId(null);
    }
  }

  async function submitEdit(id: string, v: { title: string; body: string; visibility: CommentVisibility }) {
    setBusyId(id);
    try {
      await apiPatch(`/api/v1/comments/${id}`, {
        title: v.title || null, body: v.body, visibility: v.visibility,
      });
      setEditing(null);
      await reload();
    } catch {
      setError('Could not save comment');
    } finally {
      setBusyId(null);
    }
  }

  async function remove(id: string) {
    setBusyId(id);
    try {
      await apiDelete(`/api/v1/comments/${id}`);
      await reload();
    } catch {
      setError('Could not delete comment');
    } finally {
      setBusyId(null);
    }
  }

  // Moderation goes through the admin endpoint, not the author's own delete -
  // that route is what writes the AdminAction row, so removing a comment from
  // here lands in the audit log exactly as it would from the admin panel.
  async function moderate(id: string) {
    setBusyId(id);
    try {
      await apiDelete(`/api/v1/admin/comments/${id}`);
      await reload();
    } catch {
      setError('Could not remove comment');
    } finally {
      setBusyId(null);
    }
  }

  function cancelAll() {
    setReplyTo(null);
    setEditing(null);
  }

  const total = countTree(comments);

  return (
    <section className={styles.panel} ref={rootRef}>
      <div className={styles.panelHead}>
        <h2 className={styles.panelTitle}>
          Comments
          {total > 0 && <span className={styles.panelCount}>{total}</span>}
        </h2>
        {readOnly && <span className={styles.readOnlyHint}>Sign in to join the conversation</span>}
      </div>

      {/* The resting composer: a field with the reader's face beside it, the
          way the board draws it, and the whole row is the door into the
          writing surface. The separate button it replaces was the same door
          wearing a label.

          Stepped aside entirely when the page docks its own composer at the
          bottom of the screen (§4.10): one writing surface per screen,
          whatever its shape. */}
      {!composing && !loading && !readOnly && !hidePrompt && (
        <button type="button" className={styles.promptRow} onClick={() => setComposing(true)}>
          {/* Your face beside the field rather than inside it - the board's
              resting state - with your initial where there is no picture. */}
          {viewer?.avatar
            ? <img className={styles.promptAvatar} src={viewer.avatar} alt="" />
            : (
              <span className={styles.promptAvatarFallback} aria-hidden>
                {viewer ? initialOf(viewer.name) : <CommentIcon />}
              </span>
            )}
          <span className={styles.promptField}>Add a comment</span>
        </button>
      )}

      {/* Below the composer's resting state, above the thread: where an admin
          reads the discussion, the chance to have a persona join it lives.
          Self-hiding for everyone else — see PersonaCommentControl. Gated on
          the same !loading as the composer so the panel does not reshuffle
          itself halfway through its first fetch. */}
      {!readOnly && !loading && (
        <PersonaCommentControl
          articleUrl={articleUrl}
          onWritten={() => {
            // The panel owns the thread's fetching, so the refresh is a reread
            // through the same path the mount uses: what lands is what everyone
            // else will see.
            fetchThread().then(tree => { if (tree) publish(tree); });
          }}
        />
      )}

      {loading && (
        <div className={styles.skeleton}>
          <span className={styles.skelLine} />
          <span className={`${styles.skelLine} ${styles.skelShort}`} />
        </div>
      )}
      {error && <div className={styles.statusError}>{error}</div>}

      {!loading && comments.length === 0 && !composing && (
        <div className={styles.empty}>
          <CommentIcon />
          {/* The invitation to write now lives in the prompt above, so this
              says only what it knows. */}
          <span>No comments yet.</span>
        </div>
      )}

      {composing && (
        <div>
          <Composer
            allowTitle
            autoFocusBody
            placeholder="Add a comment…"
            defaultVisibility={prefs.defaultVisibility}
            submitLabel="Post comment"
            busy={busyId === 'new'}
            extra={composerExtra}
            onSubmit={submitRoot}
            onCancel={() => setComposing(false)}
          />
        </div>
      )}

      {comments.length > 0 && (
        <div className={styles.thread}>
          {comments.map(c => (
            <CommentItem
              key={c.id}
              node={c}
              depth={0}
              prefs={prefs}
              busyId={busyId}
              replyTo={replyTo}
              editing={editing}
              onReply={id => { setEditing(null); setReplyTo(id); }}
              onEdit={id => { setReplyTo(null); setEditing(id); }}
              onDelete={remove}
              onModerate={moderate}
              onSubmitReply={submitReply}
              onSubmitEdit={submitEdit}
              onCancel={cancelAll}
              onViewProfile={onViewProfile}
              readOnly={readOnly}
            />
          ))}
        </div>
      )}
    </section>
  );
}

// Marks an action as moderator-only, so it never reads as an ordinary control
function ShieldIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  );
}

function CommentIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </svg>
  );
}

// The two rows behind the comment pill's caret. Same glyphs as the buttons at
// the foot of the reader, so a reader who has met them there recognises them
// here - they are the same two actions, reached earlier.
//
// Ask's glyph is the rail's sparkle. It was a magnifier while the feature was
// called Explore, which read as search once search was what Explore meant.
function AskIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 5l1.9 5.1 5.1 1.9-5.1 1.9L12 19l-1.9-5.1L5 12l5.1-1.9z" />
    </svg>
  );
}

function RepostIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <polyline points="17 1 21 5 17 9" /><path d="M3 11V9a4 4 0 0 1 4-4h14" />
      <polyline points="7 23 3 19 7 15" /><path d="M21 13v2a4 4 0 0 1-4 4H3" />
    </svg>
  );
}

// A chain link rather than the usual share arrow: what this row does is put a
// URL on the clipboard, not open a share sheet, and the arrow promises the
// second thing.
function ShareIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
      <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
    </svg>
  );
}

// GlobeIcon / LockIcon / FriendsIcon now live in VisibilityMeta alongside the
// tier labels they belong to.

// The actions row, the menus and the composer's send: stroke-based glyphs,
// matching the rest of the app's 24-viewBox set.
function ReplyIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M9 14L4 9l5-5" />
      <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
    </svg>
  );
}

function MoreIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2.5 4.5L6 8l3.5-3.5" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M1.5 6.5L4.5 9.5 10.5 2.5" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M18 6L6 18M6 6l12 12" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M22 2L11 13" /><path d="M22 2l-7 20-4-9-9-4z" />
    </svg>
  );
}

function EditIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 20l4-1L19 8l-3-3L5 16z" /><path d="M15 5l3 3" />
    </svg>
  );
}

function FlagIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 22V4" /><path d="M4 4h12l-2 4 2 4H4" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    </svg>
  );
}
