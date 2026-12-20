import { useMemo, useState } from 'react';
import type { FeedFolder, FeedSubscription } from '../types';
import { faviconUrl } from '../utils/color';
import { siteAddress, siteName } from '../utils/site';
import styles from './SourcesPage.module.css';

/*
 * ── Sources: everything you follow, in one place ──
 *
 * The board gave this a screen of its own (§4.5) and the phone tab bar's
 * second door now lands here instead of opening a dialog: a search over names
 * and folders, the favorites lifted out on top with their live unread counts,
 * then the folders themselves - collapsed until wanted, because the first job
 * of a list this size is not to show all of it at once.
 *
 * Filing lives in two places by design and never overlaps: a starred source
 * appears under Favorites only (it has already told you where it wants to be
 * seen), everything else appears under exactly one folder, or Uncategorised.
 * The manager dialog stays one press away for adding and curating; this page
 * is for reaching, not reshaping.
 */

interface Props {
  subscriptions: FeedSubscription[];
  folders: FeedFolder[];
  /** The subscription fetch has answered - loading and failure read differently. */
  loaded: boolean;
  failed?: boolean;
  onRetryFeeds?: () => void;
  onOpenSite: (domain: string) => void;
  /** Star/unstar one source - the same write the sidebar's star performs. */
  onToggleFavorite: (subscriptionId: string, favorite: boolean) => Promise<void> | void;
  /** Opens the manager behind "+ Add a source". */
  onAddSource: () => void;
  /** Opens the OPML importer - the door the sidebar's foot used to carry. */
  onImportOpml: () => void;
}

/** 100 becomes 99+, like every other counter in the app. */
function fmtCount(n: number | undefined): string {
  if (n == null) return '';
  return n > 99 ? '99+' : String(n);
}

function StarGlyph({ filled }: { filled: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 2l3 7 7 .6-5.3 4.7 1.6 7.2L12 17.6 5.7 21.5l1.6-7.2L2 9.6 9 9z" />
    </svg>
  );
}

function SiteRow({ s, onOpen, onToggleFavorite }: {
  s: FeedSubscription;
  onOpen: (domain: string) => void;
  onToggleFavorite: (id: string, favorite: boolean) => Promise<void> | void;
}) {
  const name = siteName(s);
  return (
    <div className={styles.row}>
      {/* The row is a link to the publisher's page in the app (/s/<domain>) -
          the same destination the rail's tiles reach - so the whole strip is
          pressable, and the star rides above it rather than inside it. */}
      <button type="button" className={styles.rowMain} onClick={() => onOpen(siteAddress(s))}>
        <img
          className={styles.tile}
          src={faviconUrl(siteAddress(s))}
          alt=""
          loading="lazy"
          onError={e => { e.currentTarget.style.visibility = 'hidden'; }}
        />
        <span className={styles.rowName}>{name}</span>
        {s.unreadCount != null && s.unreadCount > 0 && (
          <span className={styles.rowUnread}>{fmtCount(s.unreadCount)}</span>
        )}
      </button>
      <button
        type="button"
        className={`${styles.star} ${s.favorite ? styles.starOn : ''}`}
        aria-pressed={!!s.favorite}
        title={s.favorite ? `Unstar ${name}` : `Star ${name}`}
        aria-label={s.favorite ? `Unstar ${name}` : `Star ${name}`}
        onClick={() => onToggleFavorite(s.id, !s.favorite)}
      >
        <StarGlyph filled={!!s.favorite} />
      </button>
    </div>
  );
}

export default function SourcesPage({
  subscriptions, folders, loaded, failed, onRetryFeeds, onOpenSite, onToggleFavorite, onAddSource, onImportOpml,
}: Props) {
  const [query, setQuery] = useState('');
  // Which folder groups are open. Collapsed by default - the board shows the
  // names, not the contents - except while searching, where a group either
  // matches by name or opens to show what matched inside it.
  const [openFolders, setOpenFolders] = useState<ReadonlySet<string>>(new Set());

  const q = query.trim().toLowerCase();

  const view = useMemo(() => {
    const matchesText = (s: FeedSubscription) =>
      !q || siteName(s).toLowerCase().includes(q)
        || (s.title ?? '').toLowerCase().includes(q)
        || s.url.toLowerCase().includes(q);

    const favorites = subscriptions.filter(s => s.favorite && matchesText(s));

    const rest = subscriptions.filter(s => !s.favorite && matchesText(s));
    const grouped = folders.map(folder => ({
      folder,
      members: rest.filter(s => s.feedFolderId === folder.id),
      // A group whose own name matched shows itself even when empty of member
      // matches; a group that merely contains matches opens around them.
      relevant: !q || folder.name.toLowerCase().includes(q) || rest.some(s => s.feedFolderId === folder.id),
    })).filter(g => g.relevant && (g.members.length > 0 || q !== ''));

    const knownIds = new Set(folders.map(f => f.id));
    const uncategorised = rest.filter(s => !s.feedFolderId || !knownIds.has(s.feedFolderId));

    return { favorites, grouped, uncategorised };
  }, [subscriptions, folders, q]);

  const total = subscriptions.length;

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <div className={styles.eyebrow}>SOURCES{loaded && total > 0 ? ` · ${total} FOLLOWED` : ''}</div>
        <h1 className={styles.title}>Sources</h1>
        <input
          className={styles.search}
          type="search"
          placeholder="Search sources and folders"
          value={query}
          onChange={e => setQuery(e.target.value)}
          aria-label="Search sources and folders"
        />
      </header>

      {!loaded ? (
        <div className={styles.centered}>Loading…</div>
      ) : failed && total === 0 ? (
        <div className={styles.centered}>
          <div>The sites you follow couldn't be fetched. That's this connection or this server — not your sources going missing.</div>
          {onRetryFeeds && (
            <button type="button" className={styles.addBtn} onClick={onRetryFeeds}>Try again</button>
          )}
        </div>
      ) : (
        <>
          {view.favorites.length > 0 && (
            <section className={styles.section}>
              <h2 className={styles.zoneLabel}>Favorites</h2>
              {view.favorites.map(s => (
                <SiteRow key={s.id} s={s} onOpen={onOpenSite} onToggleFavorite={onToggleFavorite} />
              ))}
            </section>
          )}

          {view.grouped.map(({ folder, members }) => {
            const open = q !== '' || openFolders.has(folder.id);
            return (
              <section key={folder.id} className={styles.section}>
                <button
                  type="button"
                  className={styles.folderHead}
                  aria-expanded={open}
                  onClick={() => setOpenFolders(prev => {
                    const next = new Set(prev);
                    if (next.has(folder.id)) next.delete(folder.id); else next.add(folder.id);
                    return next;
                  })}
                >
                  <span className={styles.dot} style={{ background: folder.color || 'var(--accent)' }} aria-hidden />
                  <span className={styles.folderName}>{folder.name}</span>
                  <span className={styles.folderCount}>{members.length}</span>
                  <svg
                    className={styles.caret}
                    width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden
                    style={{ transform: open ? 'rotate(180deg)' : undefined }}
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
                {open && members.map(s => (
                  <SiteRow key={s.id} s={s} onOpen={onOpenSite} onToggleFavorite={onToggleFavorite} />
                ))}
                {open && members.length === 0 && (
                  <div className={styles.emptyGroup}>Nothing filed here yet.</div>
                )}
              </section>
            );
          })}

          {view.uncategorised.length > 0 && (
            <section className={styles.section}>
              <h2 className={styles.zoneLabel}>Uncategorised</h2>
              {view.uncategorised.map(s => (
                <SiteRow key={s.id} s={s} onOpen={onOpenSite} onToggleFavorite={onToggleFavorite} />
              ))}
            </section>
          )}

          {loaded && total === 0 && (
            <div className={styles.centered}>
              <div>You're not following anything yet.</div>
              <div className={styles.muted}>Add a feed and it lands here — organised, counted, and always one tap away.</div>
            </div>
          )}

          {loaded && q !== '' && total > 0 && view.favorites.length === 0
            && view.grouped.every(g => g.members.length === 0) && view.uncategorised.length === 0 && (
            <div className={styles.centered}>
              <div>Nothing matches “{query}”.</div>
            </div>
          )}
        </>
      )}

      <div className={styles.actionsRow}>
        <button type="button" className={styles.addBtn} onClick={onAddSource}>
          + Add a source
        </button>
        <button type="button" className={styles.importBtn} onClick={onImportOpml}>
          Import OPML
        </button>
      </div>
    </div>
  );
}