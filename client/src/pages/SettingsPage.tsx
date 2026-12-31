import { useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import styles from './SettingsPage.module.css';
import { UserSettings } from '../hooks/useSettings';
import { useKeepActiveVisible } from '../hooks/useRailMarker';
import { tagKey, hasFavorite } from '../utils/favoriteTags';
import { apiFetch, apiGet, apiPatch, apiPost } from '../services/api';
import { COVER_AUTO, COVER_THEMES, coverStyle } from '../utils/coverGradient';
import {
  LINK_PLATFORMS, MAX_PROFILE_LINKS, WEBSITE_PLATFORM,
  guessPlatform, linkIcon, linkLabel, normalizeLinkUrl,
  type ProfileLink,
} from '../utils/profileLinks';
import { uploadImage, ACCEPTED_IMAGE_TYPES } from '../utils/imageUpload';
import AiSettingsPanel, { type LlmBinding } from '../components/AiSettingsPanel';
import NewtMark from '../components/NewtMark';
import { REPO_URL } from '../utils/repo';
import {
  SETTINGS_SECTIONS, SETTINGS_GROUPS, groupForSection,
  settingsPathFor, type SettingsSection, type SettingsGroup,
} from '../utils/settingsUrl';
import {
  prefersReducedMotion, ACCENTS, accentLabel, TEXT_SIZES, appearanceCaption, resolveAppearance,
} from '../utils/appearance';
import { draftOf, profilePatch, isDirty, moveLink, type ProfileDraft } from '../utils/profileDraft';
import { FEED_STYLES, FEED_STYLE_META, resolveFeedStyle, type FeedStyle } from '../utils/feedStyle';
import { STYLE_OPTIONS } from '../components/FeedPanel';

export interface UserProfile {
  username: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  avatar: string | null;
  // The profile banner: an uploaded image path, a named gradient, or neither -
  // see utils/coverGradient.
  coverImage: string | null;
  coverTheme: string | null;
  profileLinks: ProfileLink[];
}

interface Props {
  settings: UserSettings;
  onUpdate: (patch: Partial<UserSettings>) => Promise<void>;
  onImport?: () => void;
  /**
   * The section the address names, or null for the bare /settings index.
   *
   * The URL is the only copy of this - there is no local "which tab" state to
   * disagree with it - so Back between sections works, and every section is a
   * link somebody can send.
   */
  section: SettingsSection | null;
  /** The one setting the address points at, from the #hash. */
  anchor?: string | null;
  navigate: (to: string, replace?: boolean) => void;
  onProfileChange?: (profile: UserProfile) => void;
  // Passed in rather than hooked up here, so the shell and this screen read the
  // same list: connecting a model has to make the Explore button appear
  // immediately, and two independent copies of that state would disagree.
  llm?: LlmBinding;
}

// Re-exported so callers that only want the union don't have to know it is the
// URL helper that owns it. The list lives there because App has to match a path
// against it before this page is loaded at all.
export type Section = SettingsSection;

// Downscale the chosen image to a small square data URL client-side -
// keeps uploads tiny and avoids any server-side image processing.
const AVATAR_SIZE = 128;
function fileToAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement('canvas');
      canvas.width = AVATAR_SIZE;
      canvas.height = AVATAR_SIZE;
      const ctx = canvas.getContext('2d');
      if (!ctx) { reject(new Error('canvas unavailable')); return; }
      // cover-crop to a square from the centre
      const side = Math.min(img.width, img.height);
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('could not read image')); };
    img.src = url;
  });
}

const ENGINES = [
  { id: 'google',     label: 'Google',     url: 'google.com' },
  { id: 'duckduckgo', label: 'DuckDuckGo', url: 'duckduckgo.com' },
  { id: 'bing',       label: 'Bing',        url: 'bing.com' },
  { id: 'brave',      label: 'Brave',       url: 'search.brave.com' },
] as const;

// The side nav's marks: thin line icons in the board's weight, one per group.
// Text glyphs (◍ ⌕ ✦) stood in for these while the nav was a row of pills, and
// rendered at a different size and weight in every font that drew them.
function NavIcon({ children }: { children: ReactNode }) {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor"
      strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
}

const GROUP_ICONS: Record<SettingsGroup, ReactNode> = {
  account: <NavIcon><circle cx="8" cy="5.5" r="2.6" /><path d="M2.8 13.5c.7-2.6 2.8-4 5.2-4s4.5 1.4 5.2 4" /></NavIcon>,
  appearance: <NavIcon><circle cx="8" cy="8" r="5.7" /><path d="M8 2.3v11.4" /><path d="M8 2.3a5.7 5.7 0 0 1 0 11.4Z" fill="currentColor" stroke="none" opacity="0.35" /></NavIcon>,
  reading: <NavIcon><path d="M8 13.5C6.5 13 4 12.5 2 13V3.5C4 3 6.5 3.5 8 4.5" /><path d="M8 13.5C9.5 13 12 12.5 14 13V3.5C12 3 9.5 3.5 8 4.5" /><path d="M8 4.5v9" /></NavIcon>,
  search: <NavIcon><circle cx="7" cy="7" r="4.3" /><path d="m13.5 13.5-3.4-3.4" /></NavIcon>,
  ai: <NavIcon><path d="M8 2v3M8 11v3M2 8h3M11 8h3M4 4l1.6 1.6M10.4 10.4 12 12M12 4l-1.6 1.6M5.6 10.4 4 12" /></NavIcon>,
  advanced: <NavIcon><circle cx="8" cy="8" r="2.2" /><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1" /></NavIcon>,
};

// What each section is called, in a document title and anywhere else the app
// has to name one.
const SECTION_LABEL: Record<Section, string> = {
  account: 'Account',
  search: 'Search',
  appearance: 'Appearance',
  reading: 'Reading',
  ai: 'AI',
  advanced: 'Advanced',
};

const sectionLabel = (id: Section) => SECTION_LABEL[id] ?? '';

// The `data-setting` attributes on the blocks below outlived the search field
// that used to read them, and deliberately: the #anchor is a *URL* feature, not
// a search feature. /settings/reading#comments-sort still lands on the switch it
// names rather than on the section that happens to contain it - which for
// Reading is a long scroll - and that address is parsed in App, carried in the
// `anchor` prop, and answered by the effect below. See utils/settingsUrl.
//
// What went with the search field was the index it matched against: a table of
// every anchor with the words people type looking for it ("2fa" for the
// authenticator, "opml" for the feeds). Nothing else read it.

function BookmarkletRow({ label, href }: { label: string; href: string }) {
  const [copied, setCopied] = useState(false);
  async function handleCopy() {
    try { await navigator.clipboard.writeText(href); } catch {}
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <div className={styles.bookmarkletRow}>
      {/* eslint-disable-next-line react/jsx-no-script-url */}
      <a href={href} className={styles.bookmarkletLink} onClick={e => e.preventDefault()} draggable>
        {label}
      </a>
      <button className={styles.copyBtn} onClick={handleCopy}>
        {copied ? 'Copied!' : 'Copy URL'}
      </button>
    </div>
  );
}

/**
 * The two drag-to-your-toolbar links.
 *
 * The origin is asked of the server rather than read off `window.location`,
 * because a bookmarklet outlives the page it was dragged from. Whoever is
 * looking at Settings may be on the dev server, a LAN address or a forwarded
 * port — all of which work perfectly right now and none of which resolve from
 * the laptop where the bookmark will actually be clicked. PUBLIC_ORIGIN is the
 * address that does.
 *
 * `window.location.origin` is still the fallback: an instance whose operator
 * never set PUBLIC_ORIGIN or CLIENT_ORIGIN is better served by a bookmarklet
 * that works from the current domain than by no bookmarklet at all.
 */
function BookmarkletsPanel() {
  const [origin, setOrigin] = useState(() =>
    typeof window !== 'undefined' ? window.location.origin : '');

  useEffect(() => {
    let cancelled = false;
    apiGet<{ origin: string }>('/api/v1/util/instance')
      .then(d => { if (!cancelled && d.origin) setOrigin(d.origin.replace(/\/+$/, '')); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const open = (intent: string, height: number) =>
    `javascript:(function(){var u=encodeURIComponent(location.href),t=encodeURIComponent(document.title);` +
    `window.open('${origin}/?intent=${intent}&url='+u+'&title='+t,'_blank','width=500,height=${height},popup=1');})();`;

  return (
    <div className={styles.sectionBlock} data-setting="bookmarklets">
      <div className={styles.blockTitle}>Browser bookmarklets</div>
      <div className={styles.rowHint} style={{ marginBottom: 18 }}>
        Drag these links to your bookmarks bar for one-click saving from any page.
        Can't drag? Use "Copy URL" then create a bookmark manually and paste into the URL field.
      </div>
      <BookmarkletRow label="Save to Reading List" href={open('save-article', 480)} />
      {/* Still sends 'add-bookmark', so bookmarklets dragged out before v2 keep
          working: the shell reads it as "follow this site". */}
      <BookmarkletRow label="Follow This Site" href={open('add-bookmark', 500)} />
      <div className={styles.rowHint} style={{ marginTop: 12 }}>
        These open <code>{origin}</code>.
      </div>
    </div>
  );
}

// Your personal blog feed: one URL that aggregates your friends' posts,
// including the friends-only ones. Because it carries content narrower than
// public, the URL itself is the credential - hence the warning and the rotate.
function PersonalFeedPanel() {
  const [url, setUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiGet<{ url: string }>('/api/v1/blogs/feed-token')
      .then(d => { if (!cancelled) setUrl(d.url); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  function copy() {
    navigator.clipboard?.writeText(url).then(
      () => { setCopied(true); setTimeout(() => setCopied(false), 1600); },
      () => {},
    );
  }

  async function rotate() {
    setBusy(true);
    try {
      const d = await apiPost<{ url: string }>('/api/v1/blogs/feed-token/rotate', {});
      setUrl(d.url);
    } catch { /* keep the old URL on screen */ }
    setBusy(false);
  }

  if (!url) return null;

  return (
    <div className={styles.sectionBlock} data-setting="personal-feed">
      <div className={styles.blockTitle}>Your friends’ post feed</div>
      <div className={styles.rowHint} style={{ marginBottom: 12 }}>
        A private RSS feed of posts from you and your friends, including
        friends-only posts. Add it to a folder’s feeds, or any RSS reader.
        <br />
        <strong>Treat this link like a password</strong> - anyone who has it can
        read your friends’ friends-only posts. Rotate it to revoke a link you’ve shared.
      </div>
      <div className={styles.row}>
        {/* .textInput, not .input - there is no .input in this stylesheet and
            never was, so this field has been rendering as a bare browser input
            in the middle of a styled block. It reads as more than a typo now
            that Integrations has moved into Advanced and this is no longer
            behind its own nav row. */}
        <input
          className={styles.textInput}
          readOnly
          value={revealed ? url : url.replace(/\/feed\/[^.]+\.xml$/, '/feed/••••••••.xml')}
          onFocus={e => e.currentTarget.select()}
          style={{ flex: 1, minWidth: 0, fontFamily: 'ui-monospace, monospace', fontSize: 11.5 }}
        />
      </div>
      <div className={styles.row} style={{ gap: 8, justifyContent: 'flex-end' }}>
        <button className={styles.enableBtn} onClick={() => setRevealed(r => !r)}>
          {revealed ? 'Hide' : 'Reveal'}
        </button>
        <button className={styles.enableBtn} onClick={copy}>{copied ? 'Copied!' : 'Copy'}</button>
        <button className={styles.enableBtn} disabled={busy} onClick={rotate}>
          {busy ? 'Rotating…' : 'Rotate'}
        </button>
      </div>
    </div>
  );
}

// The favorites list, for review and removal. Adding is possible here but isn't
// the main way in - starring a real tag in the feed or reading list is, since
// that guarantees the stored label is one that actually occurs. This is where
// you come when a favorite turns out to be too broad and is lighting up half
// the feed.
function FavoriteTagsBlock({ favorites, onChange }: {
  favorites: string[];
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState('');

  function add() {
    const tag = draft.trim();
    if (!tag || !tagKey(tag)) { setDraft(''); return; }
    if (hasFavorite(favorites, tag)) { setDraft(''); return; }
    onChange([...favorites, tag]);
    setDraft('');
  }

  return (
    <div className={styles.sectionBlock} data-setting="favorite-tags">
      <div className={styles.rowLabel}>Favorite tags</div>
      <div className={styles.rowHint}>
        Articles tagged with one of these get a marker so they stand out. Matching is
        by whole word, so “Apple” also catches “Apple News” and “apple-tv” - but not
        “Snapple”. Star a tag on any article to add it here.
      </div>

      <div className={styles.favTagList}>
        {favorites.length === 0 && (
          <span className={styles.favTagEmpty}>No favorites yet.</span>
        )}
        {favorites.map(t => (
          <span key={t} className={styles.favTagItem}>
            {t}
            <button
              className={styles.favTagRemove}
              onClick={() => onChange(favorites.filter(f => f !== t))}
              title={`Remove “${t}”`}
              aria-label={`Remove ${t}`}
            >
              <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M1 1l10 10M11 1L1 11" />
              </svg>
            </button>
          </span>
        ))}
      </div>

      <div className={styles.favTagAdd}>
        <input
          className={styles.favTagInput}
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
          placeholder="Add a tag…"
          spellCheck={false}
          aria-label="Add a favorite tag"
        />
        <button className={styles.favTagAddBtn} onClick={add} disabled={!draft.trim()}>
          Add
        </button>
      </div>
    </div>
  );
}

// A link's site mark, with its first letter as the fallback. Same treatment the
// profile page gives it - a favicon through our own proxy, and a letter when the
// site has none - so the row here previews what the profile will actually show.
function LinkFavicon({ link }: { link: ProfileLink }) {
  const [failed, setFailed] = useState(false);
  const icon = linkIcon(link);
  if (!icon || failed) {
    return <span className={styles.linkFallback} aria-hidden>{linkLabel(link).charAt(0).toUpperCase()}</span>;
  }
  return <img className={styles.linkFavicon} src={icon} alt="" onError={() => setFailed(true)} />;
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`${styles.toggle} ${checked ? styles.toggleOn : ''}`}
      onClick={() => onChange(!checked)}
    />
  );
}

const CheckMark = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m3.5 8.5 3 3 6-7" /></svg>
);
const ImageGlyph = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="2" y="3" width="12" height="10" rx="1.5" /><circle cx="5.8" cy="6.5" r="1.1" /><path d="m3 12 3.5-3.5 2.5 2.5 2-2 2 2" />
  </svg>
);
const DragGlyph = () => (
  <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden>
    {[2, 7, 12].flatMap(y => [<circle key={`a${y}`} cx="3" cy={y} r="1.1" />, <circle key={`b${y}`} cx="7" cy={y} r="1.1" />])}
  </svg>
);
const LinkGlyph = () => (
  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M6.5 9.5a3 3 0 0 0 4.2 0l2.2-2.2a3 3 0 0 0-4.2-4.2l-.9.9" /><path d="M9.5 6.5a3 3 0 0 0-4.2 0L3.1 8.7a3 3 0 0 0 4.2 4.2l.9-.9" />
  </svg>
);

/** A page in miniature: a bar, a block, two lines - in whatever theme wraps it. */
const ThemeSketch = () => (
  <span className={styles.sketch}>
    <span className={styles.sketchBar} />
    <span className={styles.sketchBlock} />
  </span>
);

const PREVIEW_STORIES = [
  { title: 'A massive AI data center tests the new permitting law', source: 'The Verge', at: '1h' },
  { title: 'Notes on running a hosting company on solar power', source: 'Ars Technica', at: '3h' },
  { title: 'The quiet return of the personal homepage', source: 'Daring Fireball', at: '5h' },
];

/**
 * Today in miniature, in the chosen view's shape. Not the real views - they
 * need a feed, a kit and a width - but the shape each one is known by: Mosaic's
 * cards, Reader's list beside a story, Headlines' rows, Paper's front page.
 */
function TodayPreview({ view, images, dim }: { view: FeedStyle; images: boolean; dim: boolean }) {
  const [lead, second, third] = PREVIEW_STORIES;
  const meta = (s: typeof lead) => <span className={styles.pvMeta}>{s.source} · {s.at}</span>;
  if (view === 'headlines') {
    return (
      <div className={styles.pvRows}>
        {PREVIEW_STORIES.map((st, i) => (
          <div key={st.title} className={`${styles.pvRow} ${dim && i === 2 ? styles.pvDim : ''}`}>
            {images && <span className={styles.pvThumb} />}
            <span><span className={styles.pvTitleSm}>{st.title}</span>{meta(st)}</span>
          </div>
        ))}
      </div>
    );
  }
  if (view === 'reader') {
    return (
      <div className={styles.pvReader}>
        <div className={styles.pvList}>
          {PREVIEW_STORIES.map((st, i) => (
            <span key={st.title} className={`${styles.pvListItem} ${i === 0 ? styles.pvListOn : ''}`}>{st.title}</span>
          ))}
        </div>
        <div className={styles.pvStory}>
          {images && <span className={styles.pvImage} />}
          <span className={styles.pvTitleSm}>{lead.title}</span>
          <span className={styles.pvLine} /><span className={styles.pvLine} />
        </div>
      </div>
    );
  }
  if (view === 'paper') {
    return (
      <div className={styles.pvPaper}>
        <span className={styles.pvMasthead}>The Daily Newt</span>
        <span className={styles.pvTitle}>{lead.title}</span>
        <div className={styles.pvColumns}>
          <span><span className={styles.pvTitleSm}>{second.title}</span>{meta(second)}</span>
          <span><span className={styles.pvTitleSm}>{third.title}</span>{meta(third)}</span>
        </div>
      </div>
    );
  }
  return (
    <div className={styles.pvCards}>
      <div className={styles.pvCard}>
        {images && <span className={styles.pvImage} />}
        <span className={styles.pvCardBody}><span className={styles.pvTitle}>{lead.title}</span>{meta(lead)}</span>
      </div>
      <div className={`${styles.pvCard} ${dim ? styles.pvDim : ''}`}>
        <span className={styles.pvCardBody}><span className={styles.pvTitle}>{second.title}</span>{meta(second)}</span>
      </div>
    </div>
  );
}

export default function SettingsPage({
  settings, onUpdate, onImport, section: routeSection, anchor, navigate, onProfileChange, llm,
}: Props) {
  // A bare /settings used to mean two different things by width - the section
  // list on a phone, Account on a wide screen - which is why the address was
  // allowed to stay bare. There is one nav at every width now, so there is only
  // one answer: it shows the first section, and an address that showed a
  // section while claiming to show none would make Back out of
  // /settings/account appear to do nothing. Rewriting it (replace, so it adds
  // no history entry) keeps the URL honest about what is being looked at.
  useEffect(() => {
    if (!routeSection) navigate(settingsPathFor(SETTINGS_SECTIONS[0]), true);
  }, [routeSection, navigate]);

  const section: Section = routeSection ?? SETTINGS_SECTIONS[0];
  // Derived, never addressed. See the note on SETTINGS_GROUPS: putting the group
  // in the URL would break every /settings/<section> link that has already been
  // pasted somewhere, for a level of the nav nobody needs to link to.
  const group = groupForSection(section);

  // Says which screen this is, and the half of that which survives the window
  // being one of nine. Reset on unmount the way every other titled page here
  // does.
  useEffect(() => {
    document.title = `${sectionLabel(section)} · Settings · Newt`;
    return () => { document.title = 'Newt'; };
  }, [section]);

  const bodyRef = useRef<HTMLDivElement>(null);
  const groupRefs = useRef(new Map<SettingsGroup, HTMLElement>());

  // On a phone the side nav becomes a row that scrolls, and a lit item off the
  // right-hand edge is a nav that has stopped saying where you are.
  useKeepActiveVisible({
    activeId: group,
    elementFor: id => groupRefs.current.get(id as SettingsGroup) ?? null,
  });

  // Going somewhere in settings is navigation, so every group and every sub-tab
  // is an address rather than a piece of local state.
  //
  // No `target` parameter any more. It existed so a search result could name an
  // anchor as well as a section, alongside a counter that re-fired the scroll
  // when the same result was picked twice — and with the search field gone,
  // nothing inside this page produces an anchored address. A pasted one still
  // lands: that arrives as the `anchor` prop and is answered by the effect
  // below.
  const goTo = useCallback((next: Section) => {
    navigate(settingsPathFor(next));
  }, [navigate]);

  useEffect(() => {
    if (!anchor) return;
    let cancelled = false;
    let found: HTMLElement | null = null;
    let clear: ReturnType<typeof setTimeout> | undefined;

    // A couple of sections fill themselves in from a fetch - the friends' feed
    // panel renders nothing at all until its URL arrives - so the anchor gets a
    // moment to turn up rather than the jump quietly doing nothing. This is
    // also what covers arriving cold on a pasted /settings/ai#ai-models.
    function land(attempt: number) {
      if (cancelled) return;
      found = bodyRef.current?.querySelector<HTMLElement>(`[data-setting="${anchor}"]`) ?? null;
      if (!found) {
        if (attempt < 6) setTimeout(() => land(attempt + 1), 120);
        return;
      }
      const still = prefersReducedMotion();
      found.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
      found.classList.add(styles.flash);
      clear = setTimeout(() => found?.classList.remove(styles.flash), 1500);
    }
    land(0);

    return () => {
      cancelled = true;
      clearTimeout(clear);
      found?.classList.remove(styles.flash);
    };
  }, [anchor, section]);

  // ── Profile: one draft, one save ──────────────────────────────────────────
  // Everything on the account screen that shows on your profile - names,
  // email, photo, cover, links - edits `draft`, and nothing reaches the server
  // until Save changes. See utils/profileDraft for why it stopped saving four
  // different ways.
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileError, setProfileError] = useState('');
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const base = profile ? draftOf(profile) : null;
  const dirty = isDirty(base, draft);

  useEffect(() => {
    if (section !== 'account' || profile) return;
    apiGet<UserProfile>('/api/v1/account').then(p => {
      setProfile(p);
      setDraft(draftOf(p));
    }).catch(() => setProfileError('Could not load profile'));
  }, [section, profile]);

  // Every successful save lands here. Besides the local state and the shell's
  // avatar, it announces on the window - the profile page is one Back away and
  // would otherwise come back showing the old photo, cover and links off
  // whatever it had already fetched.
  const applyProfile = useCallback((p: UserProfile) => {
    setProfile(p);
    setDraft(draftOf(p));
    onProfileChange?.(p);
    window.dispatchEvent(new Event('profile-updated'));
  }, [onProfileChange]);

  const editDraft = useCallback((patch: Partial<ProfileDraft>) => {
    setProfileSaved(false);
    setDraft(d => (d ? { ...d, ...patch } : d));
  }, []);

  async function saveProfile() {
    if (!base || !draft) return;
    setProfileSaving(true); setProfileError('');
    try {
      applyProfile(await apiPatch<UserProfile>('/api/v1/account', profilePatch(base, draft)));
      setProfileSaved(true);
      setTimeout(() => setProfileSaved(false), 2500);
    } catch (e) {
      // apiPatch throws with the raw response body - surface the server's message
      let msg = 'Could not save your changes';
      if (e instanceof Error) { try { msg = JSON.parse(e.message).error ?? msg; } catch { /* not JSON */ } }
      setProfileError(msg);
    } finally {
      setProfileSaving(false);
    }
  }

  function discardProfile() {
    if (profile) setDraft(draftOf(profile));
    setProfileError(''); setLinkError(''); setLinkUrl('');
  }

  // Unsaved changes are worth one question before the tab closes. Moving
  // between settings sections keeps them - the draft lives on this page, not
  // in the Account section - so only leaving the page asks.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // ── First-admin claim (only offered while the instance has no admins) ────────
  const [adminClaimable, setAdminClaimable] = useState(false);
  const [claimToken, setClaimToken] = useState('');
  const [claimError, setClaimError] = useState('');
  const [claimBusy, setClaimBusy] = useState(false);

  useEffect(() => {
    if (section !== 'account') return;
    apiGet<{ claimable: boolean }>('/api/v1/account/admin-claim')
      .then(d => setAdminClaimable(d.claimable))
      .catch(() => {});
  }, [section]);

  async function claimAdmin() {
    setClaimBusy(true); setClaimError('');
    try {
      const r = await apiFetch('/api/v1/account/admin-claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: claimToken.trim() }),
      });
      if (!r.ok) { const e = await r.json(); throw new Error(e.error); }
      // Reload so the refreshed session carries the admin flag (shield button appears)
      window.location.reload();
    } catch (e) {
      setClaimError(e instanceof Error ? e.message : 'Could not claim admin');
      setClaimBusy(false);
    }
  }

  async function handleAvatarFile(file: File | undefined) {
    if (!file) return;
    setProfileError('');
    try { editDraft({ avatar: await fileToAvatar(file) }); } catch { setProfileError('Could not read that image'); }
  }

  // ── Profile cover ─────────────────────────────────────────────────────────
  // The cover goes through the ordinary image upload - downscaled in the
  // browser, stored once, referenced by path - rather than the inline data URL
  // an avatar uses. A banner is far too large to carry inside every copy of the
  // profile payload. Uploading is not publishing: the path goes into the draft,
  // and the profile only shows it after Save changes.
  const [coverBusy, setCoverBusy] = useState(false);
  const coverInputRef = useRef<HTMLInputElement>(null);

  async function handleCoverFile(file: File | undefined) {
    if (!file) return;
    setProfileError('');
    setCoverBusy(true);
    try {
      const { url } = await uploadImage(file);
      editDraft({ coverImage: url });
    } catch (e) {
      setProfileError(e instanceof Error ? e.message : 'Could not upload the picture');
    } finally {
      setCoverBusy(false);
    }
  }

  // ── Profile links ─────────────────────────────────────────────────────────
  const [linkPlatform, setLinkPlatform] = useState<string>(LINK_PLATFORMS[0].id);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkError, setLinkError] = useState('');
  const [dragLink, setDragLink] = useState<number | null>(null);
  const links = draft?.profileLinks ?? [];

  function addLink() {
    const url = normalizeLinkUrl(linkUrl);
    if (!url) { setLinkError('That doesn’t look like a web address'); return; }
    if (links.some(l => l.url === url)) { setLinkError('That link is already on your profile'); return; }
    editDraft({ profileLinks: [...links, { platform: linkPlatform, url }] });
    setLinkUrl('');
    setLinkPlatform(LINK_PLATFORMS[0].id);
  }

  // Typing or pasting a recognised address picks the service for you - the
  // dropdown is then a correction, not a step.
  function onLinkUrlChange(value: string) {
    setLinkUrl(value);
    setLinkError('');
    const url = normalizeLinkUrl(value);
    if (!url) return;
    const guess = guessPlatform(url);
    if (guess !== WEBSITE_PLATFORM) setLinkPlatform(guess);
  }

  // ── Password state ────────────────────────────────────────────────────────────
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState(false);
  const [pwSaving, setPwSaving] = useState(false);

  async function changePassword() {
    setPwError(''); setPwSuccess(false);
    if (newPw.length < 8) { setPwError('New password must be at least 8 characters'); return; }
    if (newPw !== confirmPw) { setPwError('Passwords do not match'); return; }
    setPwSaving(true);
    try {
      const r = await apiFetch('/api/v1/account/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: curPw, newPassword: newPw }),
      });
      if (!r.ok) { const e = await r.json(); throw new Error(e.error); }
      setPwSuccess(true);
      setCurPw(''); setNewPw(''); setConfirmPw('');
    } catch (e) { setPwError(e instanceof Error ? e.message : 'Could not change password'); }
    finally { setPwSaving(false); }
  }

  // ── TOTP state ────────────────────────────────────────────────────────────────
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [totpStep, setTotpStep] = useState<'idle' | 'enrolling' | 'confirming' | 'disabling'>('idle');
  const [enrollData, setEnrollData] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [totpError, setTotpError] = useState('');
  const [totpLoading, setTotpLoading] = useState(false);

  useEffect(() => {
    if (section !== 'account') return;
    apiFetch('/api/v1/totp/status').then(r => r.json()).then(d => setTotpEnabled(d.enabled));
  }, [section]);

  async function handleEnroll() {
    setTotpLoading(true); setTotpError('');
    try {
      const r = await apiFetch('/api/v1/totp/enroll', { method: 'POST' });
      const d = await r.json();
      setEnrollData(d);
      setTotpStep('confirming');
    } catch { setTotpError('Failed to start enrolment'); }
    finally { setTotpLoading(false); }
  }

  async function handleConfirm() {
    if (!enrollData || totpCode.length !== 6) return;
    setTotpLoading(true); setTotpError('');
    try {
      const r = await apiFetch('/api/v1/totp/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: totpCode }),
      });
      if (!r.ok) { const e = await r.json(); throw new Error(e.error); }
      setTotpEnabled(true); setTotpStep('idle'); setEnrollData(null); setTotpCode('');
    } catch (e) { setTotpError(e instanceof Error ? e.message : 'Failed'); }
    finally { setTotpLoading(false); }
  }

  async function handleDisable() {
    if (totpCode.length !== 6) return;
    setTotpLoading(true); setTotpError('');
    try {
      const r = await apiFetch('/api/v1/totp/disable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: totpCode }),
      });
      if (!r.ok) { const e = await r.json(); throw new Error(e.error); }
      setTotpEnabled(false); setTotpStep('idle'); setTotpCode('');
    } catch (e) { setTotpError(e instanceof Error ? e.message : 'Failed'); }
    finally { setTotpLoading(false); }
  }

  function cancelTotp() { setTotpStep('idle'); setTotpCode(''); setTotpError(''); setEnrollData(null); }

  // ── Appearance ──
  const appearance = resolveAppearance(settings);
  const feedView: FeedStyle = resolveFeedStyle({ feedStyle: settings.feedStyle, rssLayout: settings.rssLayout });
  const density = settings.feedDensity === 'compact' ? 'compact' : 'comfortable';
  const [systemDark, setSystemDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const on = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const previewTheme = settings.theme === 'auto' ? (systemDark ? 'dark' : 'light') : settings.theme;

  // The name and letter the profile shows: your name where you have one, your
  // handle where you don't - matching displayNameOf on the server.
  const displayName = [draft?.firstName, draft?.lastName].map(x => x?.trim()).filter(Boolean).join(' ')
    || profile?.username || '';
  const initial = (displayName.trim()[0] ?? '?').toUpperCase();

  // What the side column shows: the draft profile beside Account, a small
  // Today beside Appearance. Nothing beside the rest - a preview of a toggle
  // list would be a second copy of the toggle list.
  const preview = section === 'account' ? 'profile' : section === 'appearance' ? 'today' : null;

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Settings</h1>
      <div className={`${styles.layout} ${preview ? styles.layoutPreview : ''}`}>
        {/* A side list again, as the board draws it. v2.3.0 swapped the old
            seven-row rail for a row of pills because it stood beside the
            shell's rail and argued with it; this one is lighter than the
            shell's rail - no fill but the lit row, no counts, no sections of
            its own - and it sits inside the page under the page's title, so
            it reads as the page's contents rather than as a second app nav. On
            a phone it is a row that scrolls. */}
        <nav className={styles.sideNav} aria-label="Settings sections">
          {SETTINGS_GROUPS.map(g => (
            <button
              key={g.id}
              ref={el => { if (el) groupRefs.current.set(g.id, el); else groupRefs.current.delete(g.id); }}
              className={`${styles.navItem} ${group === g.id ? styles.navItemOn : ''}`}
              aria-current={group === g.id ? 'page' : undefined}
              onClick={() => goTo(g.sections[0])}
            >
              <span className={styles.navIcon}>{GROUP_ICONS[g.id]}</span>
              {g.label}
            </button>
          ))}
        </nav>

        <div className={styles.main}>
          <div className={styles.contentBody} ref={bodyRef}>
            {section === 'search' && (
              <>
                <div className={styles.sectionBlock} data-setting="search-engine">
                  <div className={styles.blockTitle}>Search engine</div>
                  <div className={styles.engineGrid}>
                    {ENGINES.map(e => (
                      <button
                        key={e.id}
                        className={`${styles.engineCard} ${settings.searchEngine === e.id ? styles.engineSelected : ''}`}
                        onClick={() => onUpdate({ searchEngine: e.id })}
                      >
                        <img
                          className={styles.engineFavicon}
                          src={`https://www.google.com/s2/favicons?domain=${e.url}&sz=32`}
                          alt=""
                        />
                        <span className={styles.engineLabel}>{e.label}</span>
                        {settings.searchEngine === e.id && (
                          <span className={styles.engineCheck}>✓</span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                <div className={styles.sectionBlock} data-setting="search-new-tab">
                  <div className={styles.row}>
                    <div>
                      <div className={styles.rowLabel}>Open results in new tab</div>
                      <div className={styles.rowHint}>Search results open in a new browser tab instead of the current one</div>
                    </div>
                    <Toggle
                      checked={settings.searchNewTab}
                      onChange={v => onUpdate({ searchNewTab: v })}
                    />
                  </div>
                </div>
              </>
            )}

            {section === 'appearance' && (
              <>
                <div className={styles.sectionBlock} data-setting="theme">
                  <h2 className={styles.blockTitle}>Theme</h2>
                  <div className={styles.themeCards} role="radiogroup" aria-label="Theme">
                    {([
                      { id: 'auto', label: 'System' },
                      { id: 'light', label: 'Light' },
                      { id: 'dark', label: 'Dark' },
                    ] as const).map(t => {
                      const on = settings.theme === t.id;
                      return (
                        <button
                          key={t.id}
                          role="radio"
                          aria-checked={on}
                          className={`${styles.themeCard} ${on ? styles.themeCardOn : ''}`}
                          onClick={() => onUpdate({ theme: t.id })}
                        >
                          {/* Each sample is drawn in its own theme's tokens, so
                              it is a true picture of the page rather than two
                              hand-picked greys. System is both, split. */}
                          <span className={styles.themeSample} aria-hidden>
                            {t.id === 'auto'
                              ? (
                                <>
                                  <span className={styles.themeHalf} data-theme="light"><ThemeSketch /></span>
                                  <span className={styles.themeHalf} data-theme="dark"><ThemeSketch /></span>
                                </>
                              )
                              : <span className={styles.themeWhole} data-theme={t.id}><ThemeSketch /></span>}
                          </span>
                          <span className={styles.themeName}>
                            {t.label}
                            {on && <CheckMark />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className={styles.inlineRow} data-setting="accent">
                    <span className={styles.inlineLabel}>Accent</span>
                    <div className={styles.pillGroup} role="radiogroup" aria-label="Accent">
                      {ACCENTS.map(a => {
                        const on = appearance.accent === a.id;
                        return (
                          <button
                            key={a.id}
                            role="radio"
                            aria-checked={on}
                            className={`${styles.accentPill} ${on ? styles.accentPillOn : ''}`}
                            onClick={() => onUpdate({ accent: a.id })}
                          >
                            <span className={styles.accentDot} data-accent-dot={a.id} aria-hidden />
                            {accentLabel(a.id, previewTheme)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className={styles.sectionBlock} data-setting="feed-view">
                  <h2 className={styles.blockTitle}>Feed</h2>
                  <p className={styles.blockHint}>How Today reads. You can also switch from the feed header.</p>
                  <div className={styles.viewCards} role="radiogroup" aria-label="Today's view">
                    {FEED_STYLES.map(v => {
                      const on = feedView === v;
                      return (
                        <button
                          key={v}
                          role="radio"
                          aria-checked={on}
                          className={`${styles.viewCard} ${on ? styles.viewCardOn : ''}`}
                          onClick={() => onUpdate({ feedStyle: v })}
                          title={FEED_STYLE_META[v].caption}
                        >
                          <span className={styles.viewIcon} aria-hidden>
                            {STYLE_OPTIONS.find(o => o.value === v)?.icon}
                          </span>
                          {FEED_STYLE_META[v].name}
                        </button>
                      );
                    })}
                  </div>
                  <div className={styles.dialsRow}>
                    <div className={styles.inlineRow} data-setting="feed-density">
                      <span className={styles.inlineLabel}>Density</span>
                      <div className={styles.segmented} role="radiogroup" aria-label="Density">
                        {(['comfortable', 'compact'] as const).map(d => (
                          <button
                            key={d}
                            role="radio"
                            aria-checked={density === d}
                            className={`${styles.segment} ${density === d ? styles.segmentOn : ''}`}
                            onClick={() => onUpdate({ feedDensity: d })}
                          >
                            {d === 'comfortable' ? 'Comfortable' : 'Compact'}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className={styles.inlineRow} data-setting="text-size">
                      <span className={styles.inlineLabel}>Text size</span>
                      <div className={styles.segmented} role="radiogroup" aria-label="Text size">
                        {TEXT_SIZES.map(t => (
                          <button
                            key={t.id}
                            role="radio"
                            aria-checked={appearance.textSize === t.id}
                            aria-label={t.name}
                            title={t.name}
                            className={`${styles.segment} ${styles.segmentShort} ${appearance.textSize === t.id ? styles.segmentOn : ''}`}
                            onClick={() => onUpdate({ textSize: t.id })}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Today's drawing switches, and the motion one. They lived in
                    the feed's "How should it read?" sheet until v2.5.0 settled
                    Today on four views and the sheet went. */}
                <div className={styles.sectionBlock}>
                  <h2 className={styles.blockTitle}>Details</h2>
                  <div className={styles.detailList}>
                    <div className={styles.row} data-setting="feed-dim-read">
                      <div>
                        <div className={styles.rowLabel}>Dim articles I have read</div>
                        <div className={styles.rowHint}>Read stories fade but stay in place</div>
                      </div>
                      <Toggle
                        label="Dim articles I have read"
                        checked={settings.feedDimRead !== false}
                        onChange={v => onUpdate({ feedDimRead: v })}
                      />
                    </div>
                    <div className={styles.row} data-setting="word-of-day">
                      <div>
                        <div className={styles.rowLabel}>Word of the day</div>
                        <div className={styles.rowHint}>A new word at the top of Today, and what it means</div>
                      </div>
                      <Toggle
                        label="Word of the day"
                        checked={settings.wordOfDay !== false}
                        onChange={v => onUpdate({ wordOfDay: v })}
                      />
                    </div>
                    <div className={styles.row} data-setting="feed-images">
                      <div>
                        <div className={styles.rowLabel}>Show images</div>
                        <div className={styles.rowHint}>Draw the stories’ pictures on Today. Off keeps every view to words</div>
                      </div>
                      <Toggle
                        label="Show images"
                        checked={settings.feedShowImages !== false}
                        onChange={v => onUpdate({ feedShowImages: v })}
                      />
                    </div>
                    <div className={styles.row} data-setting="reduce-motion">
                      <div>
                        <div className={styles.rowLabel}>Reduce motion</div>
                        <div className={styles.rowHint}>Turn off the slides, fades and smooth scrolling, whatever your system says</div>
                      </div>
                      <Toggle
                        label="Reduce motion"
                        checked={appearance.reduceMotion}
                        onChange={v => onUpdate({ reduceMotion: v })}
                      />
                    </div>
                    {/* The dark theme's soft glow behind the page. It only
                        draws in dark, so in light it says so rather than
                        looking broken. */}
                    <div className={styles.row} data-setting="background">
                      <div>
                        <div className={styles.rowLabel}>Background glow</div>
                        <div className={styles.rowHint}>A soft light at the top of the page, in the dark theme</div>
                      </div>
                      <Toggle
                        label="Background glow"
                        checked={(settings.backgroundGradient ?? 'default') !== 'none'}
                        onChange={v => onUpdate({ backgroundGradient: v ? 'default' : 'none' })}
                      />
                    </div>
                  </div>
                </div>
              </>
            )}

            {section === 'reading' && (
              <>
                <FavoriteTagsBlock
                  favorites={settings.favoriteTags ?? []}
                  onChange={favoriteTags => onUpdate({ favoriteTags })}
                />

                <div className={styles.sectionBlock} data-setting="rss">
                  <div className={styles.row}>
                    <div>
                      <div className={styles.rowLabel}>RSS feeds</div>
                      <div className={styles.rowHint}>
                        Show the articles from the sites you follow.
                        Turning this off hides all feed content.
                      </div>
                    </div>
                    <Toggle
                      checked={settings.rssEnabled !== false}
                      onChange={v => onUpdate({ rssEnabled: v })}
                    />
                  </div>
                </div>

                <div className={styles.sectionBlock} data-setting="mark-read">
                  <div className={styles.row}>
                    <div>
                      <div className={styles.rowLabel}>Mark articles read as you scroll</div>
                      <div className={styles.rowHint}>
                        Unread articles carry a highlighted outline. Scrolling one past the top of
                        the screen marks it read and takes it off its site’s unread badge. Opening
                        an article always marks it read, whether this is on or not.
                      </div>
                    </div>
                    <Toggle
                      checked={settings.markReadOnScroll !== false}
                      onChange={v => onUpdate({ markReadOnScroll: v })}
                    />
                  </div>
                </div>

                <div className={styles.sectionBlock}>
                  <div className={styles.blockTitle}>Comments</div>
                  <div className={styles.row} data-setting="comments-public">
                    <div>
                      <div className={styles.rowLabel}>Show public comments</div>
                      <div className={styles.rowHint}>
                        Include comments other people have made public in your article threads.
                        Turn this off to see only your own private comments.
                      </div>
                    </div>
                    <Toggle
                      checked={settings.commentsShowPublic !== false}
                      onChange={v => onUpdate({ commentsShowPublic: v })}
                    />
                  </div>
                  <div className={styles.row} data-setting="comments-visibility">
                    <div>
                      <div className={styles.rowLabel}>Default visibility for new comments</div>
                      <div className={styles.rowHint}>
                        What each new comment starts as. You can always change a single
                        comment before posting it.
                      </div>
                    </div>
                  </div>
                  <div className={styles.openModeList}>
                    {([
                      { value: 'public',  label: 'Public',        hint: 'Anyone using this app can read it' },
                      { value: 'friends', label: 'Friends',       hint: 'Only your accepted friends can read it' },
                      { value: 'private', label: 'Personal note', hint: 'Only you can read it - a private note' },
                    ] as const).map(opt => {
                      const cur = settings.commentsDefaultVisibility
                        ?? (settings.commentsDefaultPublic ? 'public' : 'private');
                      const active = cur === opt.value;
                      return (
                        <button
                          key={opt.value}
                          className={`${styles.openModeOption} ${active ? styles.openModeSelected : ''}`}
                          onClick={() => onUpdate({ commentsDefaultVisibility: opt.value })}
                        >
                          <div className={styles.openModeRadio}>
                            <span className={active ? styles.radioFilled : styles.radioEmpty} />
                          </div>
                          <div>
                            <div className={styles.openModeLabel}>{opt.label}</div>
                            <div className={styles.rowHint}>{opt.hint}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <div className={styles.row} data-setting="comments-expand">
                    <div>
                      <div className={styles.rowLabel}>Open threads automatically</div>
                      <div className={styles.rowHint}>
                        Expand the comment thread on every article instead of waiting for a click.
                      </div>
                    </div>
                    <Toggle
                      checked={settings.commentsAutoExpand === true}
                      onChange={v => onUpdate({ commentsAutoExpand: v })}
                    />
                  </div>
                  <div className={styles.openModeList} data-setting="comments-sort">
                    {([
                      { value: 'newest', label: 'Newest first', hint: 'Most recent conversations lead the thread' },
                      { value: 'oldest', label: 'Oldest first',  hint: 'Reads in the order the conversation happened' },
                    ] as const).map(opt => {
                      const active = (settings.commentsSort ?? 'newest') === opt.value;
                      return (
                        <button
                          key={opt.value}
                          className={`${styles.openModeOption} ${active ? styles.openModeSelected : ''}`}
                          onClick={() => onUpdate({ commentsSort: opt.value })}
                        >
                          <div className={styles.openModeRadio}>
                            <span className={active ? styles.radioFilled : styles.radioEmpty} />
                          </div>
                          <div>
                            <div className={styles.openModeLabel}>{opt.label}</div>
                            <div className={styles.rowHint}>{opt.hint}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className={styles.sectionBlock} data-setting="save-article">
                  <div className={styles.blockTitle}>Saving articles</div>
                  <div className={styles.openModeList}>
                    {([
                      { value: 'dialog',  label: 'Review before saving', hint: 'Opens a dialog to edit the title, tags, and read time first' },
                      { value: 'instant', label: 'Save instantly',       hint: 'Saves with the article’s own title and tags - you can edit later from the card' },
                    ] as const).map(opt => {
                      const active = (settings.saveArticleMode ?? 'instant') === opt.value;
                      return (
                        <button
                          key={opt.value}
                          className={`${styles.openModeOption} ${active ? styles.openModeSelected : ''}`}
                          onClick={() => onUpdate({ saveArticleMode: opt.value })}
                        >
                          <div className={styles.openModeRadio}>
                            <span className={active ? styles.radioFilled : styles.radioEmpty} />
                          </div>
                          <div>
                            <div className={styles.openModeLabel}>{opt.label}</div>
                            <div className={styles.rowHint}>{opt.hint}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Reader overlay is gone: nearly every site worth saving answers
                    X-Frame-Options or frame-ancestors, so the overlay bounced to a
                    new tab anyway - the same place "New tab" goes, after an
                    animation that pretends it almost worked. A saved 'reader'
                    (or legacy 'iframe') simply matches neither button below, which
                    reads correctly: the choice it named no longer exists. */}
                <div className={styles.sectionBlock} data-setting="reading-list-open">
                  <div className={styles.blockTitle}>Reading list</div>
                  <div className={styles.openModeList}>
                    {([
                      { value: 'same-tab', label: 'Same tab', hint: 'Opens saved articles in the current tab' },
                      { value: 'new-tab',  label: 'New tab',  hint: 'Opens saved articles in a new browser tab' },
                    ] as const).map(opt => {
                      const cur = settings.readingListOpenMode ?? settings.articleOpenMode;
                      const active = cur === opt.value;
                      return (
                        <button
                          key={opt.value}
                          className={`${styles.openModeOption} ${active ? styles.openModeSelected : ''}`}
                          onClick={() => onUpdate({ readingListOpenMode: opt.value })}
                        >
                          <div className={styles.openModeRadio}>
                            <span className={active ? styles.radioFilled : styles.radioEmpty} />
                          </div>
                          <div>
                            <div className={styles.openModeLabel}>{opt.label}</div>
                            <div className={styles.rowHint}>{opt.hint}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Still stored as bookmarkOpenMode: the setting is the same one,
                    it's what the sidebar opens that changed. */}
                <div className={styles.sectionBlock} data-setting="bookmark-open">
                  <div className={styles.blockTitle}>Sites</div>
                  <div className={styles.openModeList}>
                    {([
                      { value: 'same-tab', label: 'Same tab', hint: 'Clicking a site in the sidebar opens it in this tab' },
                      { value: 'new-tab',  label: 'New tab',  hint: 'Clicking a site in the sidebar opens it in a new tab' },
                    ] as const).map(opt => {
                      const active = (settings.bookmarkOpenMode ?? 'same-tab') === opt.value;
                      return (
                        <button
                          key={opt.value}
                          className={`${styles.openModeOption} ${active ? styles.openModeSelected : ''}`}
                          onClick={() => onUpdate({ bookmarkOpenMode: opt.value })}
                        >
                          <div className={styles.openModeRadio}>
                            <span className={active ? styles.radioFilled : styles.radioEmpty} />
                          </div>
                          <div>
                            <div className={styles.openModeLabel}>{opt.label}</div>
                            <div className={styles.rowHint}>{opt.hint}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* No articles-per-page control. The feed paginates at ten with a
                    Load more button under it, which is the number almost everyone
                    ran at anyway; a reader who set another once still gets it (the
                    value keeps being stored and honoured), there is just no UI to
                    change it - one less thing to compare between two identical
                    feeds. */}
              </>
            )}

            {section === 'account' && (
              <>
                <div className={styles.sectionBlock} data-setting="profile">
                  <h2 className={styles.blockTitle}>Profile</h2>

                  <div className={styles.avatarRow}>
                    {draft?.avatar
                      ? <img src={draft.avatar} alt="" className={styles.avatarPreview} />
                      : <div className={styles.avatarFallback} aria-hidden>{initial}</div>}
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      style={{ display: 'none' }}
                      onChange={e => { handleAvatarFile(e.target.files?.[0]); e.target.value = ''; }}
                    />
                    <button className={styles.softBtn} onClick={() => avatarInputRef.current?.click()} disabled={!draft}>
                      {draft?.avatar ? 'Change photo' : 'Add a photo'}
                    </button>
                    {draft?.avatar && (
                      <button className={styles.textBtn} onClick={() => editDraft({ avatar: null })}>Remove</button>
                    )}
                  </div>

                  <div className={styles.nameGrid}>
                    <label>
                      <span className={styles.fieldLabel}>First name</span>
                      <input className={styles.textInput} type="text" value={draft?.firstName ?? ''} maxLength={100}
                        disabled={!draft} onChange={e => editDraft({ firstName: e.target.value })} autoComplete="given-name" />
                    </label>
                    <label>
                      <span className={styles.fieldLabel}>Last name</span>
                      <input className={styles.textInput} type="text" value={draft?.lastName ?? ''} maxLength={100}
                        disabled={!draft} onChange={e => editDraft({ lastName: e.target.value })} autoComplete="family-name" />
                    </label>
                  </div>
                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>Email</span>
                    <input className={styles.textInput} type="email" value={draft?.email ?? ''} maxLength={254}
                      disabled={!draft} onChange={e => editDraft({ email: e.target.value })}
                      placeholder="you@example.com" autoComplete="email" />
                  </label>
                </div>

                <div className={styles.sectionBlock} data-setting="cover">
                  <h2 className={styles.blockTitle}>Cover</h2>
                  <p className={styles.blockHint}>
                    The banner behind your photo. Pick a gradient or upload a picture.
                    {draft?.coverImage && ' Your picture is showing; the gradient is what returns if you remove it.'}
                  </p>
                  <div className={styles.coverDots} role="radiogroup" aria-label="Cover gradient">
                    {COVER_THEMES.map(t => {
                      const on = (draft?.coverTheme ?? COVER_AUTO) === t.id;
                      return (
                        <button
                          key={t.id}
                          role="radio"
                          aria-checked={on}
                          aria-label={t.label}
                          title={t.label}
                          disabled={!draft}
                          className={`${styles.coverDot} ${on ? styles.coverDotOn : ''}`}
                          style={{ background: t.gradient ?? coverStyle(profile?.username ?? '').background }}
                          onClick={() => editDraft({ coverTheme: t.id === COVER_AUTO ? null : t.id })}
                        />
                      );
                    })}
                  </div>
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept={ACCEPTED_IMAGE_TYPES}
                    style={{ display: 'none' }}
                    onChange={e => { handleCoverFile(e.target.files?.[0]); e.target.value = ''; }}
                  />
                  <div className={styles.btnRow}>
                    <button className={styles.softBtn} disabled={coverBusy || !draft} onClick={() => coverInputRef.current?.click()}>
                      <ImageGlyph />
                      {coverBusy ? 'Uploading…' : draft?.coverImage ? 'Change picture' : 'Upload picture'}
                    </button>
                    {draft?.coverImage && (
                      <button className={styles.textBtn} onClick={() => editDraft({ coverImage: null })}>
                        Remove picture
                      </button>
                    )}
                  </div>
                </div>

                <div className={styles.sectionBlock} data-setting="links">
                  <h2 className={styles.blockTitle}>Links</h2>
                  <p className={styles.blockHint}>Shown under your name on your profile. Up to {MAX_PROFILE_LINKS}.</p>

                  {links.length > 0 && (
                    <ul className={styles.linkList}>
                      {links.map((link, i) => (
                        <li
                          key={link.url}
                          className={`${styles.linkRow} ${dragLink === i ? styles.linkRowDragging : ''}`}
                          draggable
                          onDragStart={e => { setDragLink(i); e.dataTransfer.effectAllowed = 'move'; }}
                          onDragOver={e => {
                            if (dragLink === null || dragLink === i) return;
                            e.preventDefault();
                            editDraft({ profileLinks: moveLink(links, dragLink, i) });
                            setDragLink(i);
                          }}
                          onDragEnd={() => setDragLink(null)}
                        >
                          {/* The handle is also the keyboard's way to reorder:
                              focus it and use the arrow keys. */}
                          <button
                            className={styles.dragHandle}
                            aria-label={`Move ${linkLabel(link)} - use the up and down arrow keys`}
                            title="Drag to reorder"
                            onKeyDown={e => {
                              const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : null;
                              if (to === null || to < 0 || to >= links.length) return;
                              e.preventDefault();
                              editDraft({ profileLinks: moveLink(links, i, to) });
                              const target = e.currentTarget;
                              requestAnimationFrame(() => {
                                const rows = target.closest('ul')?.querySelectorAll<HTMLButtonElement>('button[title="Drag to reorder"]');
                                rows?.[to]?.focus();
                              });
                            }}
                          >
                            <DragGlyph />
                          </button>
                          <LinkFavicon link={link} />
                          <div className={styles.linkText}>
                            <div className={styles.linkName}>{linkLabel(link)}</div>
                            <a className={styles.linkHref} href={link.url} target="_blank" rel="noopener noreferrer">
                              {link.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}
                            </a>
                          </div>
                          <button
                            className={styles.linkRemove}
                            aria-label={`Remove ${linkLabel(link)}`}
                            title="Remove"
                            onClick={() => editDraft({ profileLinks: links.filter(l => l.url !== link.url) })}
                          >
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  {draft && links.length < MAX_PROFILE_LINKS && (
                    <div className={styles.linkAdd}>
                      <select
                        className={styles.linkSelect}
                        value={linkPlatform}
                        onChange={e => setLinkPlatform(e.target.value)}
                        aria-label="Which service"
                      >
                        {LINK_PLATFORMS.map(p => (
                          <option key={p.id} value={p.id}>{p.label}</option>
                        ))}
                      </select>
                      <input
                        className={styles.textInput}
                        type="url"
                        inputMode="url"
                        value={linkUrl}
                        maxLength={300}
                        spellCheck={false}
                        placeholder="Paste a link"
                        onChange={e => onLinkUrlChange(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } }}
                        aria-label="Link address"
                      />
                      <button className={styles.softBtn} onClick={addLink} disabled={!linkUrl.trim()}>
                        Add
                      </button>
                    </div>
                  )}
                  {linkError && <div className={styles.totpError}>{linkError}</div>}
                </div>

                <div className={styles.sectionBlock} data-setting="password">
                  <div className={styles.blockTitle}>Change password</div>
                  <div className={styles.pwForm}>
                    <input className={styles.textInput} type="password" autoComplete="current-password"
                      placeholder="Current password" value={curPw} onChange={e => setCurPw(e.target.value)} />
                    <input className={styles.textInput} type="password" autoComplete="new-password"
                      placeholder="New password (min. 8 characters)" value={newPw} onChange={e => setNewPw(e.target.value)} />
                    <input className={styles.textInput} type="password" autoComplete="new-password"
                      placeholder="Confirm new password" value={confirmPw} onChange={e => setConfirmPw(e.target.value)} />
                  </div>
                  <div className={styles.saveRow}>
                    {pwSuccess && <span className={styles.successMsg}>Password updated - other devices were signed out</span>}
                    <button
                      className={styles.enableBtn}
                      onClick={changePassword}
                      disabled={pwSaving || !curPw || !newPw || !confirmPw}
                    >
                      {pwSaving ? 'Updating…' : 'Update password'}
                    </button>
                  </div>
                  {pwError && <div className={styles.totpError}>{pwError}</div>}
                </div>

                {adminClaimable && (
                  <div className={styles.sectionBlock}>
                    <div className={styles.blockTitle}>Admin setup</div>
                    <div className={styles.rowHint} style={{ marginBottom: 10 }}>
                      This instance has no administrator yet. Enter the setup token from your
                      server configuration (ADMIN_SETUP_TOKEN) to become the first admin.
                    </div>
                    <div className={styles.totpRow}>
                      <input
                        className={styles.textInput}
                        type="password"
                        placeholder="Setup token"
                        value={claimToken}
                        onChange={e => { setClaimToken(e.target.value); setClaimError(''); }}
                        style={{ maxWidth: 280 }}
                      />
                      <button className={styles.enableBtn} onClick={claimAdmin} disabled={claimBusy || !claimToken.trim()}>
                        {claimBusy ? 'Claiming…' : 'Claim admin'}
                      </button>
                    </div>
                    {claimError && <div className={styles.totpError}>{claimError}</div>}
                  </div>
                )}

              <div className={styles.sectionBlock} data-setting="totp">
                <div className={styles.blockTitle}>Two-factor authentication</div>

                {totpStep === 'idle' && (
                  <div className={styles.row}>
                    <div>
                      <div className={styles.rowLabel}>Authenticator app</div>
                      <div className={styles.rowHint}>
                        {totpEnabled
                          ? 'Your account is protected with an authenticator app.'
                          : 'Add a second layer of security using Google Authenticator, Authy, or any TOTP app.'}
                      </div>
                    </div>
                    {totpEnabled
                      ? <button className={styles.dangerBtn} onClick={() => { setTotpStep('disabling'); setTotpError(''); }}>Disable</button>
                      : <button className={styles.enableBtn} onClick={handleEnroll} disabled={totpLoading}>Enable</button>
                    }
                  </div>
                )}

                {totpStep === 'confirming' && enrollData && (
                  <div className={styles.totpEnroll}>
                    <p className={styles.rowHint}>Scan this QR code with your authenticator app, then enter the 6-digit code to confirm.</p>
                    <img src={enrollData.qrDataUrl} alt="QR code" className={styles.qrCode} />
                    <div className={styles.totpSecret}>
                      <span className={styles.rowHint}>Manual entry:&nbsp;</span>
                      <code className={styles.secretCode}>{enrollData.secret}</code>
                    </div>
                    <div className={styles.totpRow}>
                      <input
                        className={`${styles.totpInput}`}
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="000000"
                        value={totpCode}
                        onChange={e => { setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setTotpError(''); }}
                        autoFocus
                      />
                      <button className={styles.enableBtn} onClick={handleConfirm} disabled={totpLoading || totpCode.length !== 6}>
                        {totpLoading ? 'Saving…' : 'Confirm'}
                      </button>
                      <button className={styles.cancelBtn} onClick={cancelTotp}>Cancel</button>
                    </div>
                    {totpError && <div className={styles.totpError}>{totpError}</div>}
                  </div>
                )}

                {totpStep === 'disabling' && (
                  <div className={styles.totpEnroll}>
                    <p className={styles.rowHint}>Enter your current authenticator code to disable 2FA.</p>
                    <div className={styles.totpRow}>
                      <input
                        className={styles.totpInput}
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="000000"
                        value={totpCode}
                        onChange={e => { setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setTotpError(''); }}
                        autoFocus
                      />
                      <button className={styles.dangerBtn} onClick={handleDisable} disabled={totpLoading || totpCode.length !== 6}>
                        {totpLoading ? 'Disabling…' : 'Disable 2FA'}
                      </button>
                      <button className={styles.cancelBtn} onClick={cancelTotp}>Cancel</button>
                    </div>
                    {totpError && <div className={styles.totpError}>{totpError}</div>}
                  </div>
                )}
              </div>
              </>
            )}

            {section === 'ai' && (
              llm
                ? <AiSettingsPanel
                    llm={llm}
                    depth={settings.aiDepth ?? 'balanced'}
                    feedSearch={settings.aiFeedSearch !== false}
                    showCost={settings.aiShowCost !== false}
                    onUpdate={onUpdate}
                  />
                // Only reachable if this page is rendered outside the shell,
                // which nothing does today — but the section is in the nav, so
                // it needs an answer rather than a blank panel.
                : <div className={styles.rowHint}>AI settings aren’t available here.</div>
            )}

            {section === 'advanced' && (
              <>
                <div className={styles.sectionBlock} data-setting="console">
                  <div className={styles.row}>
                    <div>
                      <div className={styles.rowLabel}>Console</div>
                      <div className={styles.rowHint}>Enable the backtick (`) console for power-user commands</div>
                    </div>
                    <Toggle
                      checked={settings.consoleEnabled}
                      onChange={v => onUpdate({ consoleEnabled: v })}
                    />
                  </div>
                </div>
                {onImport && (
                  <div className={styles.sectionBlock} data-setting="import">
                    <div className={styles.row}>
                      <div>
                        <div className={styles.rowLabel}>Import or export sites</div>
                        <div className={styles.rowHint}>Bring your sites from another reader, or take them with you, as an OPML file</div>
                      </div>
                      {/* The importer is still a dialog, and it opens over
                          this page rather than in place of it - so coming out
                          of it leaves the reader where they were. */}
                      <button className={styles.enableBtn} onClick={onImport}>
                        Import
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* What Integrations used to hold. Two blocks that were a whole
                nav row between them, now the tail of the section they always
                belonged to. */}
            {section === 'advanced' && <PersonalFeedPanel />}

            {section === 'advanced' && <BookmarkletsPanel />}

            {/* Where the footer used to say it. The footer came off the app's
                own pages in v2.1.0: on a phone it sat below the feed, and
                scrolling the page background - not a card - brought it into
                view with nothing to read above it. The things it carried (who
                made this, who hosts it, what version is running) belong here
                instead, where they can be looked up rather than scrolled into.
                The marketing pages and the sign-in screens kept theirs; this
                block is for the surfaces that lost it. */}
            {section === 'advanced' && (
              <div className={styles.sectionBlock} data-setting="about">
                <div className={styles.row}>
                  <div className={styles.aboutBrand}>
                    <NewtMark className={styles.aboutMark} />
                    <div>
                      <div className={styles.rowLabel}>About Newt</div>
                      <div className={styles.rowHint}>
                        Designed in <span className={styles.aboutPlace}>Bellingham</span>
                        {' · '}hosted by{' '}
                        <a
                          className={styles.aboutLink}
                          href="https://bellinghamhosting.com"
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          bellinghamhosting.com
                        </a>
                      </div>
                    </div>
                  </div>
                  <a
                    className={styles.aboutVersion}
                    href={REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="View the source on GitHub"
                  >
                    v{__APP_VERSION__}
                  </a>
                </div>
              </div>
            )}

          </div>
        </div>

        {preview === 'profile' && (
          <aside className={styles.preview} aria-label="Profile preview">
            <div className={styles.previewLabel}>Preview</div>
            <div className={styles.profileCard}>
              {/* Keyed on what it shows: coverStyle mixes the background
                  shorthand with background-image, and React updating only the
                  shorthand clears the picture under it. */}
              <div
                key={`${draft?.coverTheme ?? ''}|${draft?.coverImage ?? ''}`}
                className={styles.profileCover}
                style={coverStyle(profile?.username ?? '', draft?.coverTheme, draft?.coverImage)}
              />
              <div className={styles.profileBody}>
                {draft?.avatar
                  ? <img src={draft.avatar} alt="" className={styles.profileAvatar} />
                  : <div className={`${styles.profileAvatar} ${styles.profileInitial}`}>{initial}</div>}
                <div className={styles.profileName}>{displayName}</div>
                <div className={styles.profileHandle}>@{profile?.username ?? ''}</div>
                {links.length > 0 && (
                  <div className={styles.profileLinks}>
                    {links.map(l => (
                      <span key={l.url} className={styles.profileLink}><LinkGlyph />{linkLabel(l)}</span>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <p className={styles.previewNote}>This is what other people see.</p>
          </aside>
        )}

        {preview === 'today' && (
          <aside className={styles.preview} aria-label="Appearance preview">
            <div className={styles.previewLabel}>Preview</div>
            {/* Drawn inside its own data-theme and data-accent, so the tokens
                resolve the way the chosen page would - System shows whichever
                the device is in right now. */}
            <div
              className={`${styles.todayCard} ${density === 'compact' ? styles.todayCompact : ''}`}
              data-theme={previewTheme}
              data-accent={appearance.accent === 'fern' ? undefined : appearance.accent}
              style={{ '--today-text': appearance.textSize === 's' ? 0.92 : appearance.textSize === 'l' ? 1.1 : 1 } as React.CSSProperties}
            >
              <div className={styles.todayHead}>Today</div>
              <TodayPreview view={feedView} images={settings.feedShowImages !== false} dim={settings.feedDimRead !== false} />
            </div>
            <p className={styles.previewNote}>
              {appearanceCaption({ theme: previewTheme, accent: appearance.accent, view: feedView, density })}
            </p>
          </aside>
        )}
      </div>

      {/* The save bar appears only while the draft differs from the profile,
          and stays put while you move between sections, since the draft does. */}
      {(dirty || profileSaved || (profileError && section === 'account')) && (
        <div className={styles.saveBar} role="status">
          <span className={styles.saveState}>
            {profileError
              ? <span className={styles.saveError}>{profileError}</span>
              : dirty
                ? <><span className={styles.saveDot} aria-hidden />You have unsaved changes</>
                : 'Saved'}
          </span>
          {dirty && (
            <>
              <button className={styles.textBtn} onClick={discardProfile} disabled={profileSaving}>Discard</button>
              <button className={styles.saveBtn} onClick={saveProfile} disabled={profileSaving}>
                {profileSaving ? 'Saving…' : 'Save changes'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
