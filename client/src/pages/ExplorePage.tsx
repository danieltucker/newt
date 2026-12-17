import { useEffect, useMemo, useState } from 'react';
import styles from './ExplorePage.module.css';
import { FeedSubscription, SuggestedFeed } from '../types';
import { apiGet } from '../services/api';
import { explorePathFor } from '../utils/exploreUrl';
import { profilePathFor } from '../utils/profileUrl';
import { relTime } from '../utils/notifications';
import { faviconUrl } from '../utils/color';
import { accessBadge } from '../utils/feedAccess';
import {
  DiscoverHit, DiscoverArticle, DiscoverPost, tierSections,
  followedFeedKeys, isFollowedFeed, authorName,
} from '../utils/discover';
import FollowBlogButton from '../components/FollowBlogButton';
import SitePreviewModal from '../components/SitePreviewModal';

// Explore: discovery for every account. A search over the whole instance (see
// server/src/lib/discover for what that means and in what order), and when
// nothing is typed, the suggested directory by category.
//
// Until v2.0 this address was the AI threads, which are Ask now. That feature
// needs a model; this one needs nothing, which is why it is in everyone's rail.
//
// Following is the point of the page, so it is on every result that can be
// followed: Follow site on an article opens Follow a site already filled in
// (the same dialog as anywhere else, so filing and favoriting work the same
// way), and a post carries its author's follow button.

const PAGE = 20;
const MIN_LEN = 2;

interface Props {
  query: string;
  category: string | null;
  navigate: (to: string, replace?: boolean) => void;
  /** The reader's sites, so a result flips to Following the moment it is followed. */
  subscriptions: FeedSubscription[];
  /** Opens Follow a site with this address filled in. */
  onFollowSite: (feedUrl: string) => void;
  /** Opens an article in the reader, the way a search result does. */
  onOpenArticle: (url: string) => void;
}

interface Categories { name: string; color: string }

export default function ExplorePage({ query, category, navigate, subscriptions, onFollowSite, onOpenArticle }: Props) {
  const [draft, setDraft] = useState(query);
  // The box follows the address: Back to an earlier search shows that search.
  useEffect(() => { setDraft(query); }, [query]);

  const followed = useMemo(() => followedFeedKeys(subscriptions), [subscriptions]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    navigate(explorePathFor({ query: draft, category: category ?? undefined }));
  }

  return (
    <div className={styles.wrap}>
      <header className={styles.header}>
        <h1 className={styles.title}>Explore</h1>
        <p className={styles.lede}>
          Search every site and every writer on this Newt, or browse the directory.
        </p>
        <form className={styles.searchForm} role="search" onSubmit={submit}>
          <svg className={styles.searchIcon} width="15" height="15" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
          </svg>
          <input
            className={styles.searchInput}
            type="search"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            placeholder="Search articles and posts"
            aria-label="Search articles and posts"
            // Arriving at an empty Explore is arriving to search.
            autoFocus={!query}
          />
          {query && (
            <button type="button" className={styles.clear} onClick={() => navigate(explorePathFor())}>
              Browse instead
            </button>
          )}
        </form>
      </header>

      {query
        ? (
          <Results
            query={query}
            followed={followed}
            navigate={navigate}
            onFollowSite={onFollowSite}
            onOpenArticle={onOpenArticle}
          />
        )
        : (
          <Directory
            category={category}
            followed={followed}
            navigate={navigate}
            onFollowSite={onFollowSite}
            onOpenArticle={onOpenArticle}
          />
        )}
    </div>
  );
}

// ── Search ──

function Results({ query, followed, navigate, onFollowSite, onOpenArticle }: {
  query: string;
  followed: Set<string>;
  navigate: Props['navigate'];
  onFollowSite: Props['onFollowSite'];
  onOpenArticle: Props['onOpenArticle'];
}) {
  const [hits, setHits] = useState<DiscoverHit[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const short = query.length < MIN_LEN;

  async function load(offset: number) {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams({ q: query, limit: String(PAGE), offset: String(offset) });
      const data = await apiGet<{ results: DiscoverHit[]; more: boolean }>(`/api/v1/discover?${params}`);
      setHits(prev => (offset === 0 ? data.results : [...prev, ...data.results]));
      setMore(data.more);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Search failed. Try again in a moment.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setHits([]); setMore(false);
    if (!short) load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  if (short) return <p className={styles.note}>Searching needs at least two characters.</p>;
  if (error) return <p className={styles.note} role="alert">{error}</p>;
  if (loading && hits.length === 0) return <p className={styles.note}>Searching…</p>;
  if (hits.length === 0) {
    return (
      <p className={styles.note}>
        Nothing on this Newt matches “{query}” yet. Try fewer words, or browse the directory.
      </p>
    );
  }

  return (
    <div className={styles.results}>
      {tierSections(hits).map((section, i) => (
        <section className={styles.section} key={`${section.tier}-${i}`}>
          <h2 className={styles.sectionTitle}>{section.heading}</h2>
          <ul className={styles.list}>
            {section.hits.map(hit => (
              <li key={`${hit.kind}-${hit.id}`}>
                {hit.kind === 'article'
                  ? (
                    <ArticleRow
                      hit={hit}
                      following={isFollowedFeed(hit.feedUrl, followed, hit.following)}
                      onFollowSite={onFollowSite}
                      onOpenArticle={onOpenArticle}
                    />
                  )
                  : <PostRow hit={hit} navigate={navigate} />}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {more && (
        <button type="button" className={styles.more} disabled={loading} onClick={() => load(hits.length)}>
          {loading ? 'Loading…' : 'More results'}
        </button>
      )}
    </div>
  );
}

function ArticleRow({ hit, following, onFollowSite, onOpenArticle }: {
  hit: DiscoverArticle;
  following: boolean;
  onFollowSite: Props['onFollowSite'];
  onOpenArticle: Props['onOpenArticle'];
}) {
  return (
    <article className={styles.row}>
      {hit.imageUrl && (
        <img
          className={styles.thumb}
          src={hit.imageUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          // A dead image in a years-deep archive is ordinary; the row reads
          // fine without one.
          onError={e => { e.currentTarget.style.display = 'none'; }}
        />
      )}
      <div className={styles.rowBody}>
        <a
          className={styles.rowTitle}
          href={hit.url}
          onClick={e => { e.preventDefault(); onOpenArticle(hit.url); }}
        >
          {hit.title}
        </a>
        {hit.snippet && <p className={styles.snippet}>{hit.snippet}</p>}
        <div className={styles.meta}>
          <img className={styles.favicon} src={faviconUrl(hit.feedUrl || hit.url)} alt="" onError={hideBroken} />
          <span className={styles.source}>{hit.source}</span>
          {hit.pubDate && <span className={styles.date}>· {relTime(hit.pubDate)}</span>}
          <span className={styles.spacer} />
          {following
            ? <span className={styles.followingTag}>Following</span>
            : hit.feedUrl && (
              <button type="button" className={styles.followBtn} onClick={() => onFollowSite(hit.feedUrl)}>
                Follow site
              </button>
            )}
        </div>
      </div>
    </article>
  );
}

function PostRow({ hit, navigate }: { hit: DiscoverPost; navigate: Props['navigate'] }) {
  const author = hit.author;
  return (
    <article className={styles.row}>
      {hit.imageUrl && <img className={styles.thumb} src={hit.imageUrl} alt="" loading="lazy" />}
      <div className={styles.rowBody}>
        <a
          className={styles.rowTitle}
          href={hit.href}
          onClick={e => { e.preventDefault(); navigate(hit.href); }}
        >
          {hit.title}
        </a>
        {hit.snippet && <p className={styles.snippet}>{hit.snippet}</p>}
        <div className={styles.meta}>
          {author && (
            <a
              className={styles.author}
              href={profilePathFor(author.username)}
              onClick={e => { e.preventDefault(); navigate(profilePathFor(author.username)); }}
            >
              {author.avatar
                ? <img className={styles.avatar} src={author.avatar} alt="" />
                : <span className={styles.avatarBlank} aria-hidden>{author.username.slice(0, 1).toUpperCase()}</span>}
              {authorName(author)}
            </a>
          )}
          {hit.visibility === 'friends' && <span className={styles.badge}>Friends</span>}
          {hit.at && <span className={styles.date}>· {relTime(hit.at)}</span>}
          <span className={styles.spacer} />
          {author && <FollowBlogButton username={author.username} />}
        </div>
      </div>
    </article>
  );
}

// ── Browse ──

function Directory({ category, followed, navigate, onFollowSite, onOpenArticle }: {
  category: string | null;
  followed: Set<string>;
  navigate: Props['navigate'];
  onFollowSite: Props['onFollowSite'];
  onOpenArticle: Props['onOpenArticle'];
}) {
  const [categories, setCategories] = useState<Categories[]>([]);
  const [feeds, setFeeds] = useState<SuggestedFeed[]>([]);
  const [loaded, setLoaded] = useState(false);
  // Which tile is open as a preview. Held here rather than in the modal so
  // closing over the Follow dialog - which opens on top - leaves nothing
  // stacked underneath it.
  const [preview, setPreview] = useState<SuggestedFeed | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiGet<{ categories: Categories[]; feeds: SuggestedFeed[] }>('/api/v1/feeds/suggested')
      .then(d => { if (!cancelled) { setCategories(d.categories); setFeeds(d.feeds); } })
      .catch(() => { /* an empty directory says the same thing a broken one would */ })
      .finally(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
  }, []);

  // An unknown category in a hand-edited address shows everything rather
  // than an empty shelf that looks like a broken page.
  const active = categories.some(c => c.name === category) ? category : null;
  const shown = active ? feeds.filter(f => f.category === active) : feeds;
  // Only categories with something left in them. The endpoint leaves out what
  // the reader already follows, so a shelf they have emptied disappears.
  const withFeeds = categories.filter(c => feeds.some(f => f.category === c.name));

  if (!loaded) return null;
  if (feeds.length === 0) {
    return <p className={styles.note}>You already follow everything in the directory. Search above to find more.</p>;
  }

  return (
    <section className={styles.section}>
      <h2 className={styles.sectionTitle}>Browse sites</h2>
      <div className={styles.chips} role="group" aria-label="Category">
        <button
          type="button"
          className={`${styles.chip} ${!active ? styles.chipOn : ''}`}
          aria-pressed={!active}
          onClick={() => navigate(explorePathFor(), true)}
        >
          All
        </button>
        {withFeeds.map(c => (
          <button
            key={c.name}
            type="button"
            className={`${styles.chip} ${active === c.name ? styles.chipOn : ''}`}
            style={{ '--chip-tint': c.color } as React.CSSProperties}
            aria-pressed={active === c.name}
            onClick={() => navigate(explorePathFor({ category: c.name }), true)}
          >
            {c.name}
          </button>
        ))}
      </div>
      <ul className={styles.directory}>
        {shown.map(f => {
          const isFollowed = isFollowedFeed(f.url, followed);
          const tint = categories.find(c => c.name === f.category)?.color;
          const paywall = accessBadge(f.access);
          return (
            <li
              key={f.url}
              className={styles.site}
              style={tint ? { '--tile-tint': tint } as React.CSSProperties : undefined}
            >
              {/* The tile opens a preview of the site's newest stories. This is
                  the point of the page: following should follow from having read
                  something, not from having read a blurb. A button rather than a
                  click-handler on the card, so it is reachable by keyboard like
                  every other way into content here - and the Follow button stays
                  its own sibling, never nested inside one. */}
              <button
                type="button"
                className={styles.siteOpen}
                onClick={() => setPreview(f)}
                aria-label={`Preview ${f.name}`}
              >
                <div className={styles.siteHead}>
                  <img className={styles.siteIcon} src={faviconUrl(f.site)} alt="" onError={hideBroken} />
                  <div className={styles.siteNames}>
                    <span className={styles.siteName}>{f.name}</span>
                    <span className={styles.siteHost}>{hostOf(f.site)}</span>
                  </div>
                </div>
                <p className={styles.blurb}>{f.blurb}</p>
              </button>
              <div className={styles.siteFoot}>
                <span className={styles.siteCategory}>
                  {f.category}
                  {paywall && <span title={paywall.title}> · {paywall.label}</span>}
                </span>
                {isFollowed
                  ? <span className={styles.followingTag}>Following</span>
                  : (
                    <button type="button" className={styles.followBtn} onClick={() => onFollowSite(f.url)}>
                      Follow
                    </button>
                  )}
              </div>
            </li>
          );
        })}
      </ul>

      {preview && (
        <SitePreviewModal
          feed={preview}
          followed={isFollowedFeed(preview.url, followed)}
          onClose={() => setPreview(null)}
          // Following closes the preview: the dialog that opens asks what filing
          // and favoriting need, and two stacked modals would answer twice.
          onFollowSite={url => { setPreview(null); onFollowSite(url); }}
          onOpenArticle={onOpenArticle}
        />
      )}
    </section>
  );
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

// A site with no icon the favicon service can find is ordinary. Without this the
// image keeps its box and leaves a blank square beside the name.
function hideBroken(e: React.SyntheticEvent<HTMLImageElement>) {
  e.currentTarget.style.display = 'none';
}
