import { useState, useEffect, useRef } from 'react';
import styles from './SiteDialog.module.css';
import { FeedFolder } from '../types';
import { parseDomain, deriveName, deriveColor, faviconUrl, PALETTE } from '../utils/color';
import { apiErrorText } from '../services/api';
import CloseButton from './CloseButton';

// Follow a site. Replaced "Add a link" in v2, when bookmarks became sites.
//
// The one rule a site has is that it publishes a feed, and the server is the
// judge of that: it resolves whatever is typed (a front page, a bare host, the
// feed itself) and says plainly when there's nothing to follow, which this
// dialog shows as it comes. So there is no separate "check" step; pressing
// Follow is the check, and nothing is saved when it fails.

interface Props {
  folders: FeedFolder[];
  /** Pre-filled address: the bookmarklet, or the console's `add <url>`. */
  defaultUrl?: string;
  defaultFolderId?: string | null;
  onAdd: (url: string, opts: { name?: string; feedFolderId: string | null; favorite: boolean }) => Promise<unknown>;
  /** Resolves to the new folder so the site being added can be filed into it. */
  onCreateFolder: (name: string, color: string) => Promise<FeedFolder>;
  onClose: () => void;
}

export default function AddSiteModal({ folders, defaultUrl, defaultFolderId = null, onAdd, onCreateFolder, onClose }: Props) {
  const [url, setUrl] = useState(defaultUrl ?? '');
  const [nameOverride, setNameOverride] = useState('');
  const [nameEdited, setNameEdited] = useState(false);
  // null is Unfiled, a real choice and the default when nothing else is asked for.
  const [folderId, setFolderId] = useState<string | null>(defaultFolderId);
  const [favorite, setFavorite] = useState(false);
  const [faviconFailed, setFaviconFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [folderColor, setFolderColor] = useState(PALETTE[0]);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderError, setFolderError] = useState('');

  const prevHostRef = useRef<string | null>(null);

  const host = parseDomain(url);
  const derivedName = host ? deriveName(host) : null;
  const color = host ? deriveColor(host) : null;
  const favicon = host ? faviconUrl(host) : null;

  // Follow the address with a suggested name until the person types their own.
  useEffect(() => {
    setFaviconFailed(false);
    setError('');
    if (!host) return;
    if (!nameEdited && host !== prevHostRef.current && derivedName) {
      setNameOverride(derivedName);
      prevHostRef.current = host;
    }
  }, [host]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleAdd() {
    if (!host || loading) return;
    setLoading(true);
    setError('');
    try {
      // The name is only sent when someone changed it. Otherwise the server
      // leaves it blank, and the publisher's own title shows instead, which is
      // usually better than a name made from the host.
      await onAdd(url.trim(), {
        name: nameEdited ? nameOverride.trim() : undefined,
        feedFolderId: folderId,
        favorite,
      });
      onClose();
    } catch (e) {
      setError(apiErrorText(e, "Couldn't follow that site"));
    } finally {
      setLoading(false);
    }
  }

  function openNewFolder() {
    const used = new Set(folders.map(f => f.color.toLowerCase()));
    setFolderColor(PALETTE.find(c => !used.has(c.toLowerCase())) ?? PALETTE[0]);
    setFolderName('');
    setFolderError('');
    setNewFolderOpen(true);
  }

  async function handleCreateFolder() {
    const name = folderName.trim();
    if (!name || creatingFolder) return;
    setCreatingFolder(true);
    setFolderError('');
    try {
      const folder = await onCreateFolder(name, folderColor);
      setFolderId(folder.id);
      setNewFolderOpen(false);
      setFolderName('');
    } catch {
      setFolderError("Couldn't create that folder");
    } finally {
      setCreatingFolder(false);
    }
  }

  const previewBg = color ? `color-mix(in oklab, ${color} 15%, var(--surface2))` : 'var(--surface2)';
  const previewBorder = color ? `color-mix(in oklab, ${color} 28%, transparent)` : 'var(--border)';
  const displayName = nameOverride || derivedName || '';

  const chip = (id: string | null, label: string, dot: string) => {
    const on = id === folderId;
    return (
      <button
        key={id ?? 'unfiled'}
        className={`${styles.chip} ${on ? styles.selected : ''}`}
        style={on ? { background: `color-mix(in oklab, ${dot} 20%, var(--surface))`, borderColor: dot } : {}}
        onClick={() => setFolderId(id)}
        aria-pressed={on}
      >
        <span className={styles.colorDot} style={{ background: dot }} />
        {label}
      </button>
    );
  };

  return (
    <div className={styles.backdrop} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={styles.card} onClick={e => e.stopPropagation()} role="dialog" aria-label="Follow a site">
        <div className={styles.header}>
          <span className={styles.title}>Follow a site</span>
          <CloseButton onClick={onClose} />
        </div>

        <div className={styles.preview} style={{ background: previewBg, border: `1px solid ${previewBorder}` }}>
          <div className={styles.previewChip}>
            {host ? (
              <>
                <span className={styles.previewMonogram} style={{ color: color! }}>
                  {displayName.charAt(0).toUpperCase() || host.charAt(0).toUpperCase()}
                </span>
                {!faviconFailed && favicon && (
                  <img className={styles.previewFavicon} src={favicon} alt="" onError={() => setFaviconFailed(true)} />
                )}
              </>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
              </svg>
            )}
          </div>
          {host ? (
            <div className={styles.previewText}>
              <div className={styles.previewName}>{displayName}</div>
              <div className={styles.previewDomain}>{host}</div>
            </div>
          ) : (
            <span className={styles.previewEmpty}>Preview appears here</span>
          )}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="add-site-url">Site or feed address</label>
          {/* type="url" so a phone doesn't capitalise and autocorrect an address. */}
          <input
            id="add-site-url"
            className={styles.urlInput}
            type="url"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="theverge.com"
            value={url}
            onChange={e => setUrl(e.target.value)}
            autoFocus
            onKeyDown={e => { if (e.key === 'Enter') handleAdd(); if (e.key === 'Escape') onClose(); }}
          />
          <div className={styles.helper}>Newt finds the site's RSS feed. Sites without one can't be followed.</div>
        </div>

        {host && (
          <div className={styles.field}>
            <label className={styles.label} htmlFor="add-site-name">Name</label>
            <input
              id="add-site-name"
              className={styles.urlInput}
              type="text"
              placeholder={derivedName || host}
              value={nameOverride}
              onChange={e => { setNameOverride(e.target.value); setNameEdited(true); }}
              onKeyDown={e => { if (e.key === 'Enter') handleAdd(); if (e.key === 'Escape') onClose(); }}
            />
          </div>
        )}

        <div className={styles.field}>
          <label className={styles.label}>Folder</label>
          <div className={styles.folderChips}>
            {chip(null, 'Unfiled', 'var(--muted)')}
            {folders.map(f => chip(f.id, f.name, f.color))}
            {!newFolderOpen && (
              <button className={styles.newFolderChip} onClick={openNewFolder}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden>
                  <path d="M12 5v14M5 12h14" />
                </svg>
                New folder
              </button>
            )}
          </div>

          {newFolderOpen && (
            <div className={styles.newFolder}>
              <input
                className={styles.newFolderInput}
                type="text"
                placeholder="Folder name"
                maxLength={100}
                value={folderName}
                onChange={e => setFolderName(e.target.value)}
                autoFocus
                onKeyDown={e => {
                  if (e.key === 'Enter') { e.preventDefault(); handleCreateFolder(); }
                  if (e.key === 'Escape') { e.stopPropagation(); setNewFolderOpen(false); }
                }}
              />
              <div className={styles.swatchRow}>
                {PALETTE.map(c => (
                  <button
                    key={c}
                    className={`${styles.swatch} ${c === folderColor ? styles.swatchSelected : ''}`}
                    style={{ background: c }}
                    aria-label={`Color ${c}`}
                    aria-pressed={c === folderColor}
                    onClick={() => setFolderColor(c)}
                  />
                ))}
              </div>
              {folderError && <div className={styles.folderError}>{folderError}</div>}
              <div className={styles.newFolderActions}>
                <button className={styles.newFolderCancel} onClick={() => setNewFolderOpen(false)}>Cancel</button>
                <button className={styles.newFolderCreate} onClick={handleCreateFolder} disabled={!folderName.trim() || creatingFolder}>
                  {creatingFolder ? 'Creating…' : 'Create folder'}
                </button>
              </div>
            </div>
          )}
        </div>

        <label className={styles.favoriteToggle}>
          <input type="checkbox" checked={favorite} onChange={e => setFavorite(e.target.checked)} />
          Add to favorites
        </label>

        {error && <div className={styles.saveError} role="alert">{error}</div>}

        <div className={styles.actions}>
          <button className={styles.cancelBtn} onClick={onClose}>Cancel</button>
          <button className={styles.addBtn} onClick={handleAdd} disabled={!host || loading}>
            {loading ? 'Looking for a feed…' : 'Follow'}
          </button>
        </div>
      </div>
    </div>
  );
}
