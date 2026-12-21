import { useEffect, useMemo, useState } from 'react';
import styles from './ExplorePage.module.css';
import { FeedSubscription, SuggestedFeed } from '../types';
import { apiFetch, apiGet, apiPost } from '../services/api';
import { explorePathFor, type ExploreTab } from '../utils/exploreUrl';
import { profilePathFor } from '../utils/profileUrl';
import { sitePathFor } from '../utils/siteUrl';
import { relTime } from '../utils/notifications';
import { faviconUrl } from '../utils/color';
import { accessBadge } from '../utils/feedAccess';
import {
  DiscoverHit, DiscoverArticle, DiscoverPost, tierSections,
  followedFeedKeys, isFollowedFeed, authorName,
} from '../utils/discover';
import FollowBlogButton from '../components/FollowBlogButton';
import {
  suggestFor, becauseLine, rateLabel, packRate, searchDirectory,
} from '../utils/exploreSuggest';
import { directoryFollowCheck } from '../utils/directoryFollow';

// Explore: discovery for every account. When nothing is typed it is a front
// page for following things (v2.7.0, the board's): starter packs, suggestions
// from the shelves you already read, the full directory, and beside them the
// sites followed most this week and the people writing here. A search looks
// through one of three things, picked in the box: the directory's Sites, the
// Writers here, or Articles and posts across the instance (server/src/lib/
// discover for what that means and in what order).
//
// Until v2.0 this address was the AI threads, which are Ask now. That feature
// needs a model; this one needs nothing, which is why it is in everyone's rail.
//
// Following is the point of the page, so it is on every result that can be
// followed: Follow site on an article opens Follow a site already filled in
// (the same dialog as anywhere else, so filing and favoriting work the same
// way), and a post carries its author's follow button. A directory tile or a
// result's byline goes to the site's own page (/s/<domain>) rather than a
// dialog of this page's own — read the sample, decide, come back; the decision
// deserves a place you can return to.

const PAGE = 20;
const MIN_LEN = 2;

interface Props {
  query: string;
  category: string | null;
  tab: ExploreTab;
  navigate: (to: string, replace?: boolean) => void;
  /** The reader's sites, so a result flips to Following the moment it is followed. */
  subscriptions: FeedSubscription[];
  /** Opens Follow a site with this address filled in. Empty opens it blank. */
  onFollowSite: (feedUrl: string) => void;
  /** Follows several directory sites at once - a starter pack's Follow all. */
  onFollowMany: (feeds: { url: string; name: string; siteUrl: string }[]) => Promise<unknown>;
  /** Following a writer happens here, not in the shell; this tells the shell to re-read the sites. */
  onSitesChanged: () => void;
  /** Opens an article in the reader, the way a search result does. */
  onOpenArticle: (url: string) => void;
}

interface Categories { name: string; color: string }

interface Writer {
  username: string;
  displayName: string;
  avatar: string | null;
  posts: number;
  topTag: string | null;
  following: boolean;
}

interface Home {
  packs: { id: string; title: string; feeds: SuggestedFeed[] }[];
  rates: Record<string, number>;
  popular: { feed: SuggestedFeed; newFollowers: number }[];
  writers: Writer[];
}

const TAB_LABEL: Record<ExploreTab, string> = { sites: 'Sites', writers: 'Writers', articles: 'Articles' };
const TAB_PLACEHOLDER: Record<ExploreTab, string> = {
  sites: 'Search sites, writers and articles',
  writers: 'Search the people writing here',
  articles: 'Search articles and posts',
};

export default function ExplorePage({
  query, category, tab, navigate, subscriptions, onFollowSite, onFollowMany, onSitesChanged, onOpenArticle,
}: Props) {
  const [draft, setDraft] = useState(query);
  // The box follows the address: Back to an earlier search shows that search.
  useEffect(() => { setDraft(query); }, [query]);

  const followed = useMemo(() => followedFeedKeys(subscriptions), [subscriptions]);

  // The directory and the front page's layer over it, each fetched once for
  // the page's life. Either failing leaves its sections out rather than the
  // page: an empty shelf says the same thing a broken one would.
  const [categories, setCategories] = useState<Categories[]>([]);
  const [directory, setDirectory] = useState<SuggestedFeed[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [home, setHome] = useState<Home | null>(null);
  useEffect(() => {
    let cancelled = false;
    apiGet<{ categories: Categories[]; feeds: SuggestedFeed[] }>('/api/v1/feeds/suggested')
      .then(d => { if (!cancelled) { setCategories(d.categories); setDirectory(d.feeds); } })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoaded(true); });
    apiGet<Home>('/api/v1/discover/home')
      .then(d => { if (!cancelled) setHome(d); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Read off the live subscription list rather than the directory's own
  // `subscribed` flag, which is as old as the page: following or unfollowing
  // from the sidebar shows here at once. And by site as well as by feed - see
  // utils/directoryFollow for the Ars Technica that was never recognised.
  const isFollowedSite = useMemo(
    () => directoryFollowCheck(directory, subscriptions),
    [directory, subscriptions],
  );

  const rates = home?.rates ?? {};
  const tintOf = (name: string) => categories.find(c => c.name === name)?.color;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    navigate(explorePathFor({ query: draft, category: category ?? undefined, tab }));
  }

  function pickTab(next: ExploreTab) {
    // A tab is a different question about the same words, so it replaces the
    // entry rather than stacking one per click.
    navigate(explorePathFor({ query: draft || query, category: category ?? undefined, tab: next }), true);
  }

  // An unknown category in a hand-edited address shows everything rather
  // than an empty shelf that looks like a broken page.
  const active = categories.some(c => c.name === category) ? category : null;
  const shelves = categories.filter(c => directory.some(f => f.category === c.name));

  const card = (f: SuggestedFeed) => (
    <SiteCard
      key={f.url}
      feed={f}
      following={isFollowedSite(f)}
      rate={rateLabel(rates[f.url])}
      tint={tintOf(f.category)}
      navigate={navigate}
      onFollowSite={onFollowSite}
    />
  );

  return (
    <div className={styles.wrap}>
      <header className={styles.header}>
        <div className={styles.headText}>
          <h1 className={styles.title}>Explore</h1>
          <p className={styles.lede}>Find sites and writers worth following.</p>
        </div>
        <button type="button" className={styles.addUrl} onClick={() => onFollowSite('')}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M6.5 9.5a3 3 0 0 0 4.2 0l2.2-2.2a3 3 0 0 0-4.2-4.2l-.9.9" />
            <path d="M9.5 6.5a3 3 0 0 0-4.2 0L3.1 8.7a3 3 0 0 0 4.2 4.2l.9-.9" />
          </svg>
          Add by URL
        </button>
      </header>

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
          placeholder={TAB_PLACEHOLDER[tab]}
          aria-label={`Search ${TAB_LABEL[tab].toLowerCase()}`}
          // Arriving at an empty Explore is arriving to search.
          autoFocus={!query}
        />
        {/* Which of the three a search looks through. In the box, as the board
            draws it, because it is part of the question rather than a filter
            on the answer. */}
        <div className={styles.tabs} role="radiogroup" aria-label="Search in">
          {(['sites', 'writers', 'articles'] as const).map(t => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={tab === t}
              className={`${styles.tab} ${tab === t ? styles.tabOn : ''}`}
              onClick={() => pickTab(t)}
            >
              {TAB_LABEL[t]}
            </button>
          ))}
        </div>
      </form>

      {query && (
        <p className={styles.searching}>
          {TAB_LABEL[tab]} matching “{query}”
          {' · '}
          <button type="button" className={styles.clear} onClick={() => navigate(explorePathFor())}>
            Browse instead
          </button>
        </p>
      )}

      {query
        ? tab === 'articles'
          ? (
            <Results
              query={query}
              followed={followed}
              navigate={navigate}
              onFollowSite={onFollowSite}
              onOpenArticle={onOpenArticle}
            />
          )
          : tab === 'writers'
            ? <WriterResults query={query} navigate={navigate} onSitesChanged={onSitesChanged} />
            : loaded && <SiteResults hits={searchDirectory(directory, query)} query={query} render={card} />
        : tab === 'writers'
          ? <WriterResults query="" navigate={navigate} onSitesChanged={onSitesChanged} />
          : loaded && (
            <>
              <div className={styles.chips} role="group" aria-label="Category">
                <button
                  type="button"
                  className={`${styles.chip} ${!active ? styles.chipOn : ''}`}
                  aria-pressed={!active}
                  onClick={() => navigate(explorePathFor(), true)}
                >
                  All
                </button>
                {shelves.map(c => (
                  <button
                    key={c.name}
                    type="button"
                    className={`${styles.chip} ${active === c.name ? styles.chipOn : ''}`}
                    aria-pressed={active === c.name}
                    onClick={() => navigate(explorePathFor({ category: c.name }), true)}
                  >
                    {c.name}
                  </button>
                ))}
              </div>

              {active
                ? (
                  <section className={styles.section}>
                    <h2 className={styles.eyebrow}>{active}</h2>
                    <ul className={styles.grid}>{directory.filter(f => f.category === active).map(card)}</ul>
                  </section>
                )
                : (
                  <FrontPage
                    directory={directory}
                    isFollowed={isFollowedSite}
                    home={home}
                    card={card}
                    navigate={navigate}
                    onFollowMany={onFollowMany}
                    onSitesChanged={onSitesChanged}
                  />
                )}
            </>
          )}
    </div>
  );
}

// ── The front page ──

function FrontPage({ directory, isFollowed, home, card, navigate, onFollowMany, onSitesChanged }: {
  directory: SuggestedFeed[];
  isFollowed: (f: SuggestedFeed) => boolean;
  home: Home | null;
  card: (f: SuggestedFeed) => React.ReactNode;
  navigate: Props['navigate'];
  onFollowMany: Props['onFollowMany'];
  onSitesChanged: Props['onSitesChanged'];
}) {
  const suggestions = useMemo(() => suggestFor(directory, isFollowed), [directory, isFollowed]);
  const packs = home?.packs ?? [];
  const popular = home?.popular ?? [];
  const writers = home?.writers ?? [];

  return (
    // Three parts rather than two columns: beside the main column on a wide
    // screen, the side list spans both of its parts; on a narrow one it comes
    // between them, after the packs and suggestions and before the 150-site
    // directory, which would otherwise bury it at the foot of the page.
    <div className={`${styles.front} ${popular.length || writers.length ? styles.frontAside : ''}`}>
      <div className={`${styles.frontMain} ${styles.frontTop}`}>
        {packs.length > 0 && (
          <section className={styles.section}>
            <h2 className={styles.eyebrow}>Starter packs</h2>
            {/* A row that scrolls sideways on a narrow screen, a grid on a
                wide one: three packs read at a glance, five would be a wall. */}
            <ul className={styles.packs}>
              {packs.map(p => (
                <PackCard
                  key={p.id}
                  pack={p}
                  rate={packRate(p.feeds, home?.rates ?? {})}
                  isFollowed={isFollowed}
                  onFollowMany={onFollowMany}
                />
              ))}
            </ul>
          </section>
        )}

        {suggestions.feeds.length > 0 && (
          <section className={styles.section}>
            <div>
              <h2 className={styles.eyebrow}>Suggested for you</h2>
              <p className={styles.because}>{becauseLine(suggestions.because)}</p>
            </div>
            <ul className={styles.grid}>{suggestions.feeds.map(card)}</ul>
          </section>
        )}

      </div>

      {(popular.length > 0 || writers.length > 0) && (
        <aside className={styles.frontSide}>
          {popular.length > 0 && (
            <section className={styles.section}>
              <h2 className={styles.eyebrow}>Popular this week</h2>
              <ol className={styles.popular}>
                {popular.map((p, i) => (
                  <li key={p.feed.url} className={styles.popularRow}>
                    <span className={styles.popularRank}>{i + 1}</span>
                    <SiteIcon feed={p.feed} />
                    <button
                      type="button"
                      className={styles.popularText}
                      onClick={() => navigate(sitePathFor(p.feed.site))}
                    >
                      <span className={styles.popularName}>{p.feed.name}</span>
                      <span className={styles.popularMeta}>
                        {p.newFollowers} new follower{p.newFollowers === 1 ? '' : 's'}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {writers.length > 0 && (
            <section className={styles.section}>
              <h2 className={styles.eyebrow}>Writers on Newt</h2>
              <ul className={styles.writers}>
                {writers.map(w => (
                  <WriterRow key={w.username} writer={w} navigate={navigate} onSitesChanged={onSitesChanged} />
                ))}
              </ul>
            </section>
          )}
        </aside>
      )}

      <div className={`${styles.frontMain} ${styles.frontRest}`}>
        <section className={styles.section}>
          <h2 className={styles.eyebrow}>Every site in the directory</h2>
          <ul className={styles.grid}>{directory.map(card)}</ul>
        </section>
      </div>
    </div>
  );
}

function SiteIcon({ feed, tint }: { feed: SuggestedFeed; tint?: string }) {
  // A tile, as the board draws them: the favicon on a white square, or the
  // first letter on the shelf's colour when there is no favicon to draw.
  const [broken, setBroken] = useState(false);
  return (
    <span
      className={styles.siteTile}
      style={tint ? { '--tile-tint': tint } as React.CSSProperties : undefined}
      aria-hidden
    >
      {broken
        ? <span className={styles.siteLetter}>{feed.name.replace(/^the\s+/i, '').charAt(0).toUpperCase()}</span>
        : <img src={faviconUrl(feed.site)} alt="" loading="lazy" onError={() => setBroken(true)} />}
    </span>
  );
}

function SiteCard({ feed: f, following, rate, tint, navigate, onFollowSite }: {
  feed: SuggestedFeed;
  following: boolean;
  rate?: string;
  tint?: string;
  navigate: Props['navigate'];
  onFollowSite: Props['onFollowSite'];
}) {
  const paywall = accessBadge(f.access);
  return (
    <li className={styles.site}>
      {/* The card opens the site's own page - /s/<domain> - which is the whole
          app's answer to "what is this place": its newest stories, what you
          already have from it, and the follow decision in its header. A button
          rather than a click-handler on the card, so it stays reachable by
          keyboard, and the Follow button remains its own sibling, never
          nested inside one. */}
      <button
        type="button"
        className={styles.siteOpen}
        onClick={() => navigate(sitePathFor(f.site))}
        aria-label={`Open ${f.name}'s site page`}
      >
        <span className={styles.siteHead}>
          <SiteIcon feed={f} tint={tint} />
          <span className={styles.siteNames}>
            <span className={styles.siteName}>{f.name}</span>
            <span className={styles.siteHost}>{hostOf(`https://${f.site}`)}</span>
          </span>
        </span>
        <span className={styles.blurb}>{f.blurb}</span>
        <span className={styles.siteMeta}>
          {f.category}
          {paywall && <span title={paywall.title}> · {paywall.label}</span>}
          {rate && <> · {rate}</>}
        </span>
      </button>
      <span className={styles.siteAction}>
        {following
          ? <span className={styles.followingTag}>Following</span>
          : (
            // The same Follow a site dialog as everywhere else, filled in, so
            // filing and favoriting work the way they do for a typed address.
            <button type="button" className={styles.followBtn} onClick={() => onFollowSite(f.url)}>
              Follow
            </button>
          )}
      </span>
    </li>
  );
}

function PackCard({ pack, rate, isFollowed, onFollowMany }: {
  pack: Home['packs'][number];
  rate?: string;
  isFollowed: (f: SuggestedFeed) => boolean;
  onFollowMany: Props['onFollowMany'];
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const left = pack.feeds.filter(f => !isFollowed(f));

  async function followAll() {
    setBusy(true); setErr('');
    try {
      // Straight into the sites, unfiled: a pack is a handful of sites, and a
      // folder per pack would be a folder nobody asked for. They can be filed
      // from the sidebar like any other.
      await onFollowMany(left.map(f => ({ url: f.url, name: f.name, siteUrl: `https://${f.site}` })));
    } catch {
      setErr('Couldn’t follow them. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={styles.pack}>
      <span className={styles.packIcons} aria-hidden>
        {pack.feeds.slice(0, 4).map(f => <SiteIcon key={f.url} feed={f} />)}
      </span>
      <span className={styles.packTitle}>{pack.title}</span>
      <span className={styles.packMeta} title={pack.feeds.map(f => f.name).join(', ')}>
        {pack.feeds.length} sites{rate && ` · ${rate}`}
      </span>
      <button
        type="button"
        className={styles.packBtn}
        disabled={busy || left.length === 0}
        onClick={followAll}
      >
        {left.length === 0 ? 'Following all' : busy ? 'Following…'
          : left.length < pack.feeds.length ? `Follow the other ${left.length}` : 'Follow all'}
      </button>
      {err && <span className={styles.packErr} role="alert">{err}</span>}
    </li>
  );
}

// ── Writers ──

function WriterRow({ writer, navigate, onSitesChanged }: {
  writer: Writer;
  navigate: Props['navigate'];
  onSitesChanged: Props['onSitesChanged'];
}) {
  const [following, setFollowing] = useState(writer.following);
  const [busy, setBusy] = useState(false);
  const meta = [`${writer.posts} post${writer.posts === 1 ? '' : 's'}`, writer.topTag].filter(Boolean).join(' · ');

  // One press, unfiled, rather than FollowBlogButton's inline folder picker:
  // that picker is a row of folder names, which has nowhere to go in a 220px
  // column. Filing happens in the sidebar, as for a pack.
  async function toggle() {
    setBusy(true);
    try {
      const path = `/api/v1/blogs/${encodeURIComponent(writer.username)}/follow`;
      if (following) await apiFetch(path, { method: 'DELETE' });
      else await apiPost(path, { feedFolderId: null });
      setFollowing(!following);
      onSitesChanged();
    } catch { /* the button keeps saying what is true */ } finally {
      setBusy(false);
    }
  }

  return (
    <li className={styles.writer}>
      <button
        type="button"
        className={styles.writerOpen}
        onClick={() => navigate(profilePathFor(writer.username))}
      >
        {writer.avatar
          ? <img className={styles.writerAvatar} src={writer.avatar} alt="" />
          : <span className={`${styles.writerAvatar} ${styles.writerInitial}`} aria-hidden>
              {writer.displayName.charAt(0).toUpperCase()}
            </span>}
        <span className={styles.writerText}>
          <span className={styles.writerName}>{writer.displayName}</span>
          <span className={styles.writerMeta}>{meta}</span>
        </span>
      </button>
      <button
        type="button"
        className={following ? styles.followingBtn : styles.followBtn}
        disabled={busy}
        aria-pressed={following}
        aria-label={`${following ? 'Unfollow' : 'Follow'} ${writer.displayName}`}
        onClick={toggle}
      >
        {following ? 'Following' : 'Follow'}
      </button>
    </li>
  );
}

function WriterResults({ query, navigate, onSitesChanged }: {
  query: string;
  navigate: Props['navigate'];
  onSitesChanged: Props['onSitesChanged'];
}) {
  const [writers, setWriters] = useState<Writer[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    setWriters(null); setError('');
    apiGet<{ writers: Writer[] }>(`/api/v1/discover/writers?${new URLSearchParams({ q: query })}`)
      .then(d => { if (!cancelled) setWriters(d.writers); })
      .catch(() => { if (!cancelled) setError('Couldn’t load writers. Try again in a moment.'); });
    return () => { cancelled = true; };
  }, [query]);

  if (error) return <p className={styles.note} role="alert">{error}</p>;
  if (!writers) return <p className={styles.note}>Looking…</p>;
  if (writers.length === 0) {
    return (
      <p className={styles.note}>
        {query
          ? `Nobody writing here matches “${query}”.`
          // Said plainly, because the bar is real: lib/recent.
          : 'Nobody is listed yet. Writers appear here once they have two public posts and two-factor sign-in turned on.'}
      </p>
    );
  }
  return (
    <ul className={`${styles.writers} ${styles.writerGrid}`}>
      {writers.map(w => <WriterRow key={w.username} writer={w} navigate={navigate} onSitesChanged={onSitesChanged} />)}
    </ul>
  );
}

function SiteResults({ hits, query, render }: {
  hits: SuggestedFeed[];
  query: string;
  render: (f: SuggestedFeed) => React.ReactNode;
}) {
  if (query.length < MIN_LEN) return <p className={styles.note}>Searching needs at least two characters.</p>;
  if (hits.length === 0) {
    return (
      <p className={styles.note}>
        No site in the directory matches “{query}”. Try Articles, or add it by its address.
      </p>
    );
  }
  return <ul className={styles.grid}>{hits.map(render)}</ul>;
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
                      navigate={navigate}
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

function ArticleRow({ hit, following, navigate, onFollowSite, onOpenArticle }: {
  hit: DiscoverArticle;
  following: boolean;
  navigate: Props['navigate'];
  onFollowSite: Props['onFollowSite'];
  onOpenArticle: Props['onOpenArticle'];
}) {
  // The byline goes where every other printed hostname in the app goes: the
  // site's own page. The article opens the story; this opens the place.
  const siteDomain = hostOf(hit.feedUrl || hit.url);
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
          {siteDomain
            ? (
              <button
                type="button"
                className={styles.source}
                onClick={() => navigate(sitePathFor(siteDomain))}
              >
                {hit.source || siteDomain}
              </button>
            )
            : <span className={styles.source}>{hit.source}</span>}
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

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

// A site with no icon the favicon service can find is ordinary. Without this the
// image keeps its box and leaves a blank square beside the name.
function hideBroken(e: React.SyntheticEvent<HTMLImageElement>) {
  e.currentTarget.style.display = 'none';
}
