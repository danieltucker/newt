import { useEffect, useState } from 'react';
import styles from './FavoritesBand.module.css';
import { FeedArticle, FeedSubscription } from '../types';
import { apiGet, apiPost } from '../services/api';
import { favoriteSites, siteColor, siteFavicon, siteName } from '../utils/site';
import { relTime } from '../utils/notifications';
import { track, hostOf } from '../utils/analytics';

// The top of Today: what's new from the sites you favorited, as big cover
// cards, above the river. Favorites get more of the page (v2 plan, Phase 2);
// this is the most direct way of giving it to them.
//
// Unread only, and it shrinks as you read: opening a card marks it read and
// takes it out, so the band is "what you haven't seen from the sites you care
// most about" and empties itself rather than going stale. With no favorites,
// or nothing unread from them, it renders nothing at all. The sidebar is
// where favoriting is explained, and an empty band would just push the river
// down.
//
// It reads the same endpoint as the river, scoped with favorites=1, so the
// two can't disagree about what counts as a favorite's article.

const SHOWN = 6;
// Asked for generously, since read articles come back too and are dropped here.
const FETCHED = 24;

interface Props {
  sites: FeedSubscription[];
  /** Bumped when the river reloads, so the band follows it. */
  refreshKey: number;
  /** New sidebar badge counts after a card is opened. */
  onUnreadCountsChange: (updates: { id: string; unreadCount: number }[]) => void;
}

export default function FavoritesBand({ sites, refreshKey, onUnreadCountsChange }: Props) {
  const favorites = favoriteSites(sites);
  const favoriteKey = favorites.map(s => s.id).join(',');
  const [articles, setArticles] = useState<FeedArticle[]>([]);

  useEffect(() => {
    if (!favoriteKey) { setArticles([]); return; }
    let cancelled = false;
    apiGet<{ articles: FeedArticle[] }>(`/api/v1/feeds/articles?favorites=1&limit=${FETCHED}`)
      .then(d => {
        if (cancelled) return;
        const shown = d.articles.filter(a => !a.read).slice(0, SHOWN);
        setArticles(shown);
        // The band's click-through denominator. It has one layout of its own,
        // so none is named.
        if (shown.length > 0) track('cards_shown', { surface: 'favorites', count: shown.length });
      })
      .catch(() => { if (!cancelled) setArticles([]); });
    return () => { cancelled = true; };
  }, [favoriteKey, refreshKey]);

  if (articles.length === 0) return null;

  const siteFor = (a: FeedArticle) => favorites.find(s => s.id === a.subscriptionId);

  function opened(a: FeedArticle) {
    track('article_click', { surface: 'favorites', domain: hostOf(a.link), feedItemId: a.id });
    setArticles(prev => prev.filter(x => x.id !== a.id));
    apiPost<{ sites?: { id: string; unreadCount: number }[] }>('/api/v1/feeds/articles/read', { itemIds: [a.id] })
      .then(r => onUnreadCountsChange(r.sites ?? []))
      .catch(() => { /* the river's own read sweep will catch it */ });
  }

  return (
    <section className={styles.band} aria-label="New from your favorites">
      <h2 className={styles.heading}>
        <span className={styles.star} aria-hidden>★</span>
        New from your favorites
      </h2>
      <div className={styles.grid}>
        {articles.map(a => {
          const site = siteFor(a);
          const tint = site ? siteColor(site) : 'var(--fav)';
          return (
            <a
              key={a.id}
              className={styles.card}
              href={a.link}
              target="_blank"
              rel="noopener noreferrer"
              style={{ '--tile-tint': tint } as React.CSSProperties}
              onClick={() => opened(a)}
              onAuxClick={e => { if (e.button === 1) opened(a); }}
            >
              {a.imageUrl
                ? <img className={styles.cover} src={a.imageUrl} alt="" loading="lazy" />
                : (
                  // No artwork: the site's own colour and icon, so the card is
                  // still recognisably that site rather than a grey box.
                  <span className={styles.coverBlank} aria-hidden>
                    {site && <img className={styles.coverIcon} src={siteFavicon(site)} alt="" />}
                  </span>
                )}
              <span className={styles.body}>
                <span className={styles.title}>{a.title}</span>
                <span className={styles.meta}>
                  {site ? siteName(site) : a.source}
                  {a.pubDate && <> · {relTime(a.pubDate)}</>}
                </span>
              </span>
            </a>
          );
        })}
      </div>
    </section>
  );
}
