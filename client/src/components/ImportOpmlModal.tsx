import { useState } from 'react';
import styles from './SiteDialog.module.css';
import ownStyles from './ImportOpmlModal.module.css';
import { FeedFolder, FeedSubscription } from '../types';
import { parseOpml, buildOpml, OpmlFeed } from '../utils/opml';
import { apiErrorText } from '../services/api';
import CloseButton from './CloseButton';

// Bring your sites from another reader, or take them with you. OPML in and out.
//
// The import goes through the same batch endpoint as the first-run picker, so
// every feed in the file is resolved by the server and anything that isn't a
// real feed is reported rather than added. The batch endpoint takes 50 at a
// time; a bigger file goes in 50s with progress shown, because resolving a
// long list takes a while and a dialog that sits silent looks hung.

const BATCH = 50;

type Result = { added: number; skipped: { url: string; reason: string }[] };

interface Props {
  sites: FeedSubscription[];
  folders: FeedFolder[];
  onImport: (feeds: { url: string; name?: string; category?: string; siteUrl?: string }[]) =>
    Promise<{ added: unknown[]; skipped: { url: string; reason: string }[] }>;
  onClose: () => void;
}

export default function ImportOpmlModal({ sites, folders, onImport, onClose }: Props) {
  const [feeds, setFeeds] = useState<OpmlFeed[] | null>(null);
  const [fileError, setFileError] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');

  async function readFile(file: File) {
    setFeeds(null); setResult(null); setError(''); setFileError('');
    try {
      const parsed = parseOpml(await file.text());
      if (parsed.length === 0) setFileError('That file has no feeds in it.');
      else setFeeds(parsed);
    } catch {
      setFileError("That doesn't look like an OPML file. Most readers export one from their settings.");
    }
  }

  async function runImport() {
    if (!feeds) return;
    const total = feeds.length;
    const tally: Result = { added: 0, skipped: [] };
    setError('');
    setProgress({ done: 0, total });
    try {
      for (let i = 0; i < total; i += BATCH) {
        const chunk = feeds.slice(i, i + BATCH).map(f => ({
          url: f.url,
          ...(f.title ? { name: f.title } : {}),
          ...(f.folder ? { category: f.folder } : {}),
          ...(f.siteUrl ? { siteUrl: f.siteUrl } : {}),
        }));
        const res = await onImport(chunk);
        tally.added += res.added.length;
        tally.skipped.push(...res.skipped);
        setProgress({ done: Math.min(i + BATCH, total), total });
      }
      setResult(tally);
    } catch (e) {
      // What got in before the failure stays in; say how far it got.
      setResult(tally);
      setError(apiErrorText(e, 'The import stopped partway. Running it again skips what already got in.'));
    } finally {
      setProgress(null);
    }
  }

  function download() {
    const blob = new Blob([buildOpml(sites, folders)], { type: 'text/x-opml' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'newt-sites.opml';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const folderCount = feeds ? new Set(feeds.map(f => f.folder).filter(Boolean)).size : 0;

  return (
    <div className={styles.backdrop} onClick={e => { if (e.target === e.currentTarget && !progress) onClose(); }}>
      <div className={styles.card} onClick={e => e.stopPropagation()} role="dialog" aria-label="Import or export sites">
        <div className={styles.header}>
          <span className={styles.title}>Import from another reader</span>
          <CloseButton onClick={onClose} />
        </div>

        {!result && (
          <div className={styles.field}>
            <label className={styles.label} htmlFor="opml-file">OPML file</label>
            <input
              id="opml-file"
              className={ownStyles.file}
              type="file"
              accept=".opml,.xml,text/xml,text/x-opml,application/xml"
              disabled={!!progress}
              onChange={e => { const f = e.target.files?.[0]; if (f) void readFile(f); }}
            />
            {fileError
              ? <div className={styles.saveError} role="alert">{fileError}</div>
              : <div className={styles.helper}>Feedly, Inoreader, NetNewsWire and most other readers can export one.</div>}
          </div>
        )}

        {feeds && !result && (
          <p className={ownStyles.summary}>
            {feeds.length} {feeds.length === 1 ? 'site' : 'sites'}
            {folderCount > 0 && <> in {folderCount} {folderCount === 1 ? 'folder' : 'folders'}</>}.
            {' '}Each one is checked for a working feed, and folders are created by name.
          </p>
        )}

        {progress && (
          <p className={ownStyles.summary} role="status">
            Checking feeds… {progress.done} of {progress.total}
          </p>
        )}

        {result && (
          <div className={ownStyles.result} role="status">
            <p className={ownStyles.summary}>
              <strong>{result.added}</strong> {result.added === 1 ? 'site' : 'sites'} added
              {result.skipped.length > 0 && <>, {result.skipped.length} skipped</>}.
            </p>
            {result.skipped.length > 0 && (
              <ul className={ownStyles.skipped}>
                {result.skipped.map(s => (
                  <li key={s.url}><span className={ownStyles.skippedUrl}>{s.url}</span> {s.reason}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {error && <div className={styles.saveError} role="alert">{error}</div>}

        <div className={styles.actions}>
          {sites.length > 0 && !progress && (
            <button className={`${styles.cancelBtn} ${ownStyles.export}`} onClick={download}>
              Export your {sites.length} {sites.length === 1 ? 'site' : 'sites'}
            </button>
          )}
          {result
            ? <button className={styles.addBtn} onClick={onClose}>Done</button>
            : (
              <button className={styles.addBtn} onClick={runImport} disabled={!feeds || !!progress}>
                {progress ? 'Importing…' : 'Import'}
              </button>
            )}
        </div>
      </div>
    </div>
  );
}
