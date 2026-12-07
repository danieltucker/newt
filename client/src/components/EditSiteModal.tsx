import { useState } from 'react';
import styles from './SiteDialog.module.css';
import ownStyles from './EditSiteModal.module.css';
import { FeedFolder, FeedSubscription } from '../types';
import { PALETTE, deriveColor } from '../utils/color';
import { siteAddress, siteFavicon, siteHost, siteName } from '../utils/site';
import { apiErrorText } from '../services/api';
import CloseButton from './CloseButton';

// Edit a site: what it's called, where it opens, its feed, its colour, its
// folder, and whether it's a favorite. Replaced the bookmark edit dialog in v2.
//
// Only what changed is sent. That matters for the feed address in particular:
// changing it makes the server resolve the new one to a real feed (and refuse
// it if there isn't one), which shouldn't happen just because the name was
// edited.

export type SiteUpdates = {
  name?: string;
  url?: string;
  siteDomain?: string | null;
  color?: string | null;
  feedFolderId?: string | null;
  favorite?: boolean;
};

interface Props {
  site: FeedSubscription;
  folders: FeedFolder[];
  onSave: (id: string, updates: SiteUpdates) => Promise<unknown>;
  onUnfollow: (id: string) => Promise<void>;
  onClose: () => void;
}

export default function EditSiteModal({ site, folders, onSave, onUnfollow, onClose }: Props) {
  const [name, setName] = useState(site.name);
  const [address, setAddress] = useState(siteAddress(site));
  const [feedUrl, setFeedUrl] = useState(site.url);
  const [color, setColor] = useState<string | null>(site.color ?? null);
  const [folderId, setFolderId] = useState<string | null>(site.feedFolderId);
  const [favorite, setFavorite] = useState(!!site.favorite);
  const [faviconFailed, setFaviconFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');

  // Previewed live, from what's in the fields rather than what's saved.
  const draft = { ...site, name, siteDomain: address.trim() || null, url: feedUrl };
  const host = siteHost(draft);
  const autoColor = deriveColor(host);
  const shown = color ?? autoColor;

  async function handleSave() {
    const updates: SiteUpdates = {};
    if (name.trim() !== site.name) updates.name = name.trim();
    if (address.trim() !== siteAddress(site)) updates.siteDomain = address.trim() || null;
    if (feedUrl.trim() !== site.url) updates.url = feedUrl.trim();
    if (color !== (site.color ?? null)) updates.color = color;
    if (folderId !== site.feedFolderId) updates.feedFolderId = folderId;
    if (favorite !== !!site.favorite) updates.favorite = favorite;
    if (Object.keys(updates).length === 0) { onClose(); return; }

    setLoading(true);
    setError('');
    try {
      await onSave(site.id, updates);
      onClose();
    } catch (e) {
      setError(apiErrorText(e, "Couldn't save those changes"));
    } finally {
      setLoading(false);
    }
  }

  async function handleUnfollow() {
    setLoading(true);
    setError('');
    try {
      await onUnfollow(site.id);
      onClose();
    } catch (e) {
      setError(apiErrorText(e, "Couldn't unfollow that site"));
      setLoading(false);
    }
  }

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

  const keys = (e: React.KeyboardEvent) => { if (e.key === 'Enter') handleSave(); if (e.key === 'Escape') onClose(); };

  return (
    <div className={styles.backdrop} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={styles.card} onClick={e => e.stopPropagation()} role="dialog" aria-label={`Edit ${siteName(site)}`}>
        <div className={styles.header}>
          <span className={styles.title}>Edit site</span>
          <CloseButton onClick={onClose} />
        </div>

        <div
          className={styles.preview}
          style={{
            background: `color-mix(in oklab, ${shown} 15%, var(--surface2))`,
            border: `1px solid color-mix(in oklab, ${shown} 28%, transparent)`,
          }}
        >
          <div className={styles.previewChip}>
            <span className={styles.previewMonogram} style={{ color: shown }}>{siteName(draft).charAt(0).toUpperCase()}</span>
            {!faviconFailed && (
              <img className={styles.previewFavicon} src={siteFavicon(draft)} alt="" onError={() => setFaviconFailed(true)} />
            )}
          </div>
          <div className={styles.previewText}>
            <div className={styles.previewName}>{siteName(draft)}</div>
            <div className={styles.previewDomain}>{siteAddress(draft)}</div>
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="edit-site-name">Name</label>
          <input
            id="edit-site-name"
            className={`${styles.urlInput} ${ownStyles.nameInput}`}
            type="text"
            value={name}
            placeholder={site.title || siteName({ ...site, name: '' })}
            onChange={e => setName(e.target.value)}
            onKeyDown={keys}
            autoFocus
          />
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="edit-site-address">Opens</label>
          <input
            id="edit-site-address"
            className={styles.urlInput}
            type="url"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={address}
            onChange={e => setAddress(e.target.value)}
            onKeyDown={keys}
          />
          <div className={styles.helper}>Where clicking the site takes you.</div>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="edit-site-feed">Feed</label>
          <input
            id="edit-site-feed"
            className={styles.urlInput}
            type="url"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={feedUrl}
            onChange={e => setFeedUrl(e.target.value)}
            onKeyDown={keys}
          />
        </div>

        <div className={styles.field}>
          <label className={styles.label}>Color</label>
          <div className={ownStyles.colorRow}>
            <button
              className={`${ownStyles.colorSwatch} ${!color ? ownStyles.colorSwatchAuto : ''}`}
              style={{ background: autoColor }}
              onClick={() => setColor(null)}
              title="Automatic, from the site"
              aria-pressed={!color}
            >
              {!color && <span className={ownStyles.autoCheck}>✓</span>}
            </button>
            {PALETTE.map(c => (
              <button
                key={c}
                className={`${ownStyles.colorSwatch} ${color === c ? ownStyles.colorSwatchSelected : ''}`}
                style={{ background: c }}
                aria-label={`Color ${c}`}
                aria-pressed={color === c}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.label}>Folder</label>
          <div className={styles.folderChips}>
            {chip(null, 'Unfiled', 'var(--muted)')}
            {folders.map(f => chip(f.id, f.name, f.color))}
          </div>
        </div>

        <label className={styles.favoriteToggle}>
          <input type="checkbox" checked={favorite} onChange={e => setFavorite(e.target.checked)} />
          Favorite
        </label>

        {error && <div className={ownStyles.error} role="alert">{error}</div>}

        <div className={ownStyles.actionsRow}>
          {confirming ? (
            <div className={ownStyles.confirmRow}>
              <span className={ownStyles.confirmText}>Unfollow this site?</span>
              <button className={ownStyles.confirmYes} onClick={handleUnfollow} disabled={loading}>Yes, unfollow</button>
              <button className={ownStyles.confirmNo} onClick={() => setConfirming(false)}>Cancel</button>
            </div>
          ) : (
            <button className={ownStyles.deleteBtn} onClick={() => setConfirming(true)}>Unfollow</button>
          )}
          <div className={styles.actions} style={{ margin: 0 }}>
            <button className={styles.cancelBtn} onClick={onClose}>Cancel</button>
            <button className={styles.addBtn} onClick={handleSave} disabled={loading || !feedUrl.trim()}>
              {loading ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
