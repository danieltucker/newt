import { useEffect, useState } from 'react';
import styles from './SitePreviewModal.module.css';
import { SuggestedFeed } from '../types';
import { apiGet } from '../services/api';
import { faviconUrl } from '../utils/color';
import { relTime } from '../utils/notifications';
import { accessBadge } from '../utils/feedAccess';
import CloseButton from './CloseButton';

// What a directory tile opens: the site's newest stories, so the follow
// decision is made after reading a sample rather than after reading a blurb.
// This is Explore doing its job - finding new and interesting sites - and the
// whole difference between a directory and a shelf of logos is being able to
// see what you'd actually get.
//
// The stories come from GET /api/v1/feeds/suggested/articles, which answers
// only for addresses in the suggested directory and only from rows this
// instance has already fetched. Nothing here can make the server fetch an URL
// of the reader's choosing.

/** One story in the preview. Field-for-field what the endpoint sends. */
export interface PreviewArticle {
  id: string;
  title: string;
  link: string;
  pubDate: string | null;
  fetchedAt: string;
  readTime: number | null;
  snippet: string | null;
  imageUrl: string | null;
}

interface Props {
  /** The directory entry whose stories these are. */
  feed: SuggestedFeed;
  /** Whether the reader follows it - keeps the footer honest mid-session. */
  followed: boolean;
  onClose: () => void;
  /** Opens Follow a site with this address filled in, the same dialog as elsewhere. */
  onFollowSite: (feedUrl: string) => void;
  /** Opens a story in the reader, the way every other result here does. */
  onOpenArticle: (url: string) => void;
}

export default function SitePreviewModal({ feed, followed, onClose, onFollowSite, onOpenArticle }: Props) {
  const [articles, setArticles] = useState<PreviewArticle[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // The address travels as a query parameter and comes back only as stories -
  // the server matches it against the directory and never fetches it otherwise.
  useEffect(() => {
    let cancelled = false;
    setArticles(null); setError('');
    apiGet<{ articles: PreviewArticle[] }>(
      `/api/v1/feeds/suggested/articles?url=${encodeURIComponent(feed.url)}`,
    ).then(d => { if (!cancelled) setArticles(d.articles); })
      .catch(err => {
        if (!cancelled) setError(err instanceof Error && err.message ? err.message : 'Could not load the preview.');
      });
    return () => { cancelled = true; };
  }, [feed.url]);

  const paywall = accessBadge(feed.access);

  return (
    <div className={styles.backdrop} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={styles.card} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`${feed.name} preview`}>
        {/* The site itself, always: even while the stories load or fail, this is
            what was clicked, and it is enough to decide on. */}
        <header className={styles.head}>
          <img className={styles.icon} src={faviconUrl(feed.site)} alt="" onError={hideBroken} />
          <div className={styles.headText}>
            <div className={styles.titleRow}>
              <span className={styles.name}>{feed.name}</span>
              {paywall && <span className={styles.paywall} title={paywall.title}>{paywall.label}</span>}
            </div>
            <div className={styles.host}>{feed.site} · {feed.category}</div>
          </div>
          <CloseButton onClick={onClose} />
        </header>

        <p className={styles.blurb}>{feed.blurb}</p>

        <div className={styles.body}>
          {error && <p className={styles.note} role="alert">{error}</p>}
          {!error && articles === null && <p className={styles.note}>Loading the newest posts…</p>}
          {!error && articles?.length === 0 && (
            <p className={styles.note}>
              Newt hasn’t picked anything up from {feed.name} yet - on a fresh
              instance it takes a moment for a feed to arrive. Following it starts
              the fetch.
            </p>
          )}
          {articles?.map(a => (
            <article className={styles.item} key={a.id}>
              {a.imageUrl && (
                <img
                  className={styles.thumb}
                  src={a.imageUrl}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  // Same rule as everywhere else here: a dead image in someone
                  // else's feed is ordinary; the row reads fine without one.
                  onError={hideBroken}
                />
              )}
              <div className={styles.itemBody}>
                <button
                  type="button"
                  className={styles.itemTitle}
                  onClick={() => { onOpenArticle(a.link); onClose(); }}
                >
                  {a.title}
                </button>
                {a.snippet && <p className={styles.snippet}>{a.snippet}</p>}
                <div className={styles.meta}>
                  {(a.pubDate ?? a.fetchedAt) && <span>{relTime(a.pubDate ?? a.fetchedAt)}</span>}
                  {a.readTime != null && <span>· {a.readTime} min read</span>}
                </div>
              </div>
            </article>
          ))}
        </div>

        <footer className={styles.foot}>
          <span className={styles.footNote}>
            {followed ? 'You follow this site.' : 'Read a few above, then decide.'}
          </span>
          {followed
            ? <span className={styles.followingTag}>Following</span>
            : (
              <button
                type="button"
                className={styles.followBtn}
                onClick={() => { onFollowSite(feed.url); onClose(); }}
              >
                Follow site
              </button>
            )}
        </footer>
      </div>
    </div>
  );
}

// A site with no icon the favicon service can find is ordinary. Without this the
// image keeps its box and leaves a blank square beside the name.
function hideBroken(e: React.SyntheticEvent<HTMLImageElement>) {
  e.currentTarget.style.display = 'none';
}