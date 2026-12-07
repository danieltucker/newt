import { useState, useMemo, useRef, useEffect } from 'react';
import styles from './SearchBar.module.css';
import { bookmarkHref, faviconUrl } from '../utils/color';
import { noteText, noteSnippet } from '../utils/noteText';
import { blogAuthorOfUrl } from '../utils/blogUrl';
import { useFeedSearch } from '../hooks/useFeedSearch';
import { referenceQuery } from '../utils/referenceCommand';
import { webSearchUrl, webEngine } from '../utils/webSearch';

// Rotating placeholder hints - cycled with a per-letter flip animation
//
// The first line changed when a plain query stopped going to a search engine.
// Telling someone to "search the web" in the box that no longer does that by
// default is the kind of small lie that costs a reader one confused search.
const HINTS = [
  'Search Newt - articles, posts, Ask threads, your saves and notes',
  'Ask Claude anything with /c your question',
  'Press Enter to search everything here - try #tag',
  'The web is a keystroke away: /g Google · /d DuckDuckGo · /b Bing · /br Brave',
  'Paste a URL to go straight there',
];

// Shown in place of the /c line once the reader has connected their own model:
// /ask answers here, in Newt, against what you are reading.
const ASK_HINT = 'Ask your own model with /ask - or attach an article with /reference';
const HINT_INTERVAL_MS = 6000;
const HINT_FLIP_MS = 340;

// Slash shortcuts: /g → Google, /d → DuckDuckGo, /b → Bing, /br → Brave, /c → Claude
// Longer prefixes listed first so /br is matched before /b
const SHORTCUTS = [
  { prefix: '/br', engine: 'Brave',      verb: 'Search', url: (q: string) => webSearchUrl('brave', q) },
  { prefix: '/g',  engine: 'Google',     verb: 'Search', url: (q: string) => webSearchUrl('google', q) },
  { prefix: '/d',  engine: 'DuckDuckGo', verb: 'Search', url: (q: string) => webSearchUrl('duckduckgo', q) },
  { prefix: '/b',  engine: 'Bing',       verb: 'Search', url: (q: string) => webSearchUrl('bing', q) },
  // Claude is not in utils/webSearch: that table is the engines a reader can
  // pick as their default, and this one answers rather than searches.
  { prefix: '/c',  engine: 'Claude',     verb: 'Ask',    url: (q: string) => `https://claude.ai/new?q=${encodeURIComponent(q)}` },
];

// /reference is deliberately not in SHORTCUTS above: every entry there resolves
// to a URL to navigate to, and this one resolves to an article to attach. See
// utils/referenceCommand, which Explore's composer parses with too.

function isUrl(s: string): boolean {
  const trimmed = s.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return true;
  const noProto = trimmed.replace(/^www\./, '');
  return /^[a-z0-9-]+\.[a-z]{2,}(\/|$)/i.test(noProto);
}

/** A site you follow: `domain` is its address (host plus any path), as utils/site gives it. */
interface FollowedSiteHint {
  id: string;
  domain: string;
  name: string;
}

interface ArticleHint {
  id: string;
  url: string;
  title: string;
  source: string;
  tag?: string;          // reading list: comma-separated tags
  categories?: string[]; // feed articles
}

// All tag-like labels on an item, normalised. Structural rather than typed to
// ArticleHint so it also serves the server's feed hits, which carry categories
// but no reading-list tag string.
function tagsOf(a: { tag?: string; categories?: string[] }): string[] {
  const fromTag = a.tag ? a.tag.split(',').map(t => t.trim()).filter(Boolean) : [];
  return [...fromTag, ...(a.categories ?? [])];
}

interface NoteHint {
  id: string;
  title: string;
  body: string;   // editor HTML - searched as plain text
}

type Suggestion =
  | { kind: 'ask';      text: string }
  | { kind: 'reference'; id: string; title: string; source: string; url: string }
  | { kind: 'note';     id: string; title: string; snippet: string }
  | { kind: 'followed'; id: string; name: string; domain: string }
  | { kind: 'article';  id: string; title: string; source: string; url: string; matchedTag?: string }
  | { kind: 'site';     text: string }
  | { kind: 'search';   text: string; url: string }
  | { kind: 'url';      text: string; url: string }
  | { kind: 'shortcut'; text: string; url: string; engine: string; verb: string };

interface Props {
  searchEngine?: string;
  searchNewTab?: boolean;
  /** The sites you follow, offered by name or address and opened directly. */
  sites?: FollowedSiteHint[];
  readingItems?: ArticleHint[];
  notes?: NoteHint[];
  onOpenNote?: (id: string, query: string) => void;
  /**
   * Opens an article or post inside Newt — the reader and its comments, or the
   * post's own page — rather than sending the browser to the publisher.
   *
   * Without it, article results fall back to leaving for the source URL, which
   * is what a standalone SearchBar (one with no shell around it to open a reader
   * in) can honestly do.
   */
  onOpenArticle?: (url: string) => void;
  /**
   * Hands a question to the reader's own model. Undefined when none is
   * connected, in which case /ask isn't offered and /c still sends the question
   * out to claude.ai — which is what it always did, and remains the right
   * answer for someone with no key.
   */
  onAsk?: (question: string) => void;
  /**
   * Attaches an article to whatever gets asked next, in Explore. Undefined
   * alongside onAsk — with no model connected there is nothing to attach it to,
   * and /reference is not offered.
   */
  onReference?: (url: string) => void;
  /**
   * Opens the search page for a plain query — the box's default on Enter.
   *
   * This is the one change that alters what the box has always done: a query
   * with no slash prefix used to be handed straight to a search engine, and now
   * it stops here first, at everything on this instance about that subject. The
   * web is not lost — /g, /d, /b and /br still go out, the results page offers
   * the reader's chosen engine in a click, and a typed address still resolves
   * as an address rather than a search.
   *
   * Undefined for a bar with no page to open — a standalone one, with no shell
   * around it to draw results in. There the old behaviour is still the right
   * one, and Enter goes to the search engine as before.
   */
  onSearch?: (query: string) => void;
}

export default function SearchBar({
  searchEngine = 'google',
  searchNewTab = true,
  sites = [],
  readingItems = [],
  notes = [],
  onOpenNote,
  onOpenArticle,
  onAsk,
  onReference,
  onSearch,
}: Props) {
  const [value, setValue] = useState('');
  const [open, setOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Feed articles are the one corpus too large to hold in the page: bookmarks,
  // notes and the reading list are the user's own and bounded, but the river is
  // every article from every subscription, going back as far as the database
  // does. So this one is searched where it lives. Ranked and already narrowed to
  // this user's subscriptions by the server - see routes/feeds.ts.
  // Null unless a /reference is being typed, in which case it is the part after
  // the prefix. Computed out here because the feed search below has to be given
  // the bare term: it refuses anything starting with a slash, on the grounds
  // that a command is on its way somewhere else and has no business hitting the
  // database - which is right for /g and exactly wrong for this one.
  const referenceTerm = onReference ? referenceQuery(value.trim()) : null;
  const feedHits = useFeedSearch(referenceTerm ?? value);

  // Rotating hint: flip the current one out, swap text, flip the next one in
  const [hintIdx, setHintIdx] = useState(0);
  const [hintPhase, setHintPhase] = useState<'in' | 'out'>('in');
  useEffect(() => {
    if (value) return; // pause rotation while the user is typing
    const interval = setInterval(() => {
      setHintPhase('out');
      setTimeout(() => {
        setHintIdx(i => (i + 1) % HINTS.length);
        setHintPhase('in');
      }, HINT_FLIP_MS);
    }, HINT_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [value]);

  const suggestions = useMemo<Suggestion[]>(() => {
    const raw = value.trim();
    if (!raw) return [];

    // /ask is checked before the table because it answers *here* rather than
    // navigating, and because it must not be shadowed by any web-search prefix.
    if (onAsk && (raw === '/ask' || raw.startsWith('/ask '))) {
      return [{ kind: 'ask', text: raw.slice(4).trim() }];
    }

    // /reference: articles only, and nothing else in the list. The other
    // corpora are deliberately absent - a bookmark is a site rather than
    // something with text to reason about, and a note is already the reader's
    // own words. Everything offered here is a thing Explore can actually read.
    //
    // Saved articles and the feed archive, both of which are already loaded
    // wherever this bar appears. Explore's own composer has the fuller picker,
    // which reaches your posts as well - this one is the shortcut that carries
    // an article over, not the place the choosing is meant to happen.
    if (referenceTerm !== null) {
      const term = referenceTerm.toLowerCase();
      // The bare prefix, with nothing typed after it yet. A row saying so beats
      // an empty dropdown, which reads as "no such command".
      if (!term) return [{ kind: 'reference', id: 'ref-empty', title: '', source: '', url: '' }];
      const picks: Suggestion[] = [];
      const seen = new Set<string>();
      const add = (id: string, a: { url: string; title: string; source: string }) => {
        if (seen.has(a.url)) return;
        seen.add(a.url);
        picks.push({ kind: 'reference', id, title: a.title, source: a.source, url: a.url });
      };
      // The reading list first: an article deliberately kept is a likelier
      // answer to "which one did I mean?" than one that merely went past.
      readingItems
        .filter(a => a.title.toLowerCase().includes(term) || a.source.toLowerCase().includes(term))
        .slice(0, 4)
        .forEach(a => add(a.id, a));
      feedHits.slice(0, 6).forEach(a => add(`feed-${a.id}`, a));
      return picks.slice(0, 7);
    }

    // Slash shortcut: recognized the moment the bare prefix is typed ("/c"),
    // then again with the query as it's entered ("/c how do…")
    const shortcut = SHORTCUTS.find(s => raw === s.prefix || raw.startsWith(s.prefix + ' '));
    if (shortcut) {
      const query = raw.slice(shortcut.prefix.length).trim();
      return [{
        kind: 'shortcut',
        text: query,
        url: query ? shortcut.url(query) : '',
        engine: shortcut.engine,
        verb: shortcut.verb,
      }];
    }

    // "#query" searches tags only; otherwise tags match alongside title/source
    const tagOnly = raw.startsWith('#');
    const q = (tagOnly ? raw.slice(1) : raw).toLowerCase().trim();
    const results: Suggestion[] = [];
    if (!q) return results;

    const matchTag = (a: ArticleHint) => tagsOf(a).find(t => t.toLowerCase().includes(q));
    const matchText = (a: ArticleHint) =>
      !tagOnly && (a.title.toLowerCase().includes(q) || a.source.toLowerCase().includes(q));

    // Notes lead the list: they're the user's own writing, and unlike the rest
    // of the results they can't be found anywhere else on the page.
    if (!tagOnly && onOpenNote) {
      for (const n of notes) {
        if (results.filter(r => r.kind === 'note').length >= 3) break;
        const text = noteText(n.body);
        const at = text.toLowerCase().indexOf(q);
        const inTitle = n.title.toLowerCase().includes(q);
        if (at < 0 && !inTitle) continue;
        results.push({
          kind: 'note',
          id: n.id,
          title: n.title.trim() || 'Untitled',
          // Body hits show their context; a title-only hit shows the opening line
          snippet: noteSnippet(text, at >= 0 ? q : '', 70),
        });
      }
    }

    if (!tagOnly) {
      sites
        .filter(b => b.name.toLowerCase().includes(q) || b.domain.toLowerCase().includes(q))
        .slice(0, 5)
        .forEach(b => results.push({ kind: 'followed', id: b.id, name: b.name, domain: b.domain }));
    }

    readingItems
      .filter(a => matchText(a) || matchTag(a))
      .slice(0, tagOnly ? 6 : 3)
      .forEach(a => results.push({ kind: 'article', id: a.id, title: a.title, source: a.source, url: a.url, matchedTag: matchTag(a) }));

    // Already filtered and ranked by the server — taken in the order given
    // rather than re-sorted here, since relevance is the thing the client
    // doesn't have the data to judge.
    feedHits
      .slice(0, tagOnly ? 6 : 4)
      .forEach(a => results.push({
        kind: 'article', id: `feed-${a.id}`, title: a.title, source: a.source, url: a.url,
        matchedTag: tagsOf(a).find(t => t.toLowerCase().startsWith(q)),
      }));

    // A tag search gets the page row too. The rows above it are the handful of
    // tagged things this dropdown happens to hold; the page searches the tag
    // across the archive and everyone's posts, which is the same relationship
    // the plain-text case has and should not read differently.
    if (tagOnly) {
      if (onSearch) results.push({ kind: 'site', text: raw });
      return results;
    }

    if (isUrl(raw)) {
      results.push({ kind: 'url', text: raw, url: raw.startsWith('http') ? raw : `https://${raw}` });
    } else {
      // Both, in this order, and the order is the change. The rows above are
      // the handful of things this dropdown can name; the page behind this row
      // is all of them, ranked, including the posts and explores no dropdown
      // ever reached. The web sits underneath it rather than being gone.
      if (onSearch) results.push({ kind: 'site', text: raw });
      results.push({ kind: 'search', text: raw, url: webSearchUrl(searchEngine, raw) });
    }

    return results;
  }, [value, sites, readingItems, feedHits, notes, onOpenNote, onAsk, onSearch, referenceTerm, searchEngine]);

  function navigate(url: string) {
    if (searchNewTab) {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      window.location.href = url;
    }
    setValue('');
    setOpen(false);
    setSelectedIndex(-1);
  }

  function pick(item: Suggestion) {
    if (item.kind === 'ask') {
      // A bare "/ask" with nothing after it has nothing to send yet.
      if (!item.text) return;
      onAsk?.(item.text);
      setValue('');
      setOpen(false);
      setSelectedIndex(-1);
    } else if (item.kind === 'reference') {
      // The "type part of a headline" row - nothing to attach yet.
      if (!item.url) return;
      onReference?.(item.url);
      setValue('');
      setOpen(false);
      setSelectedIndex(-1);
    } else if (item.kind === 'note') {
      onOpenNote?.(item.id, value.trim());
      setValue('');
      setOpen(false);
      setSelectedIndex(-1);
    } else if (item.kind === 'followed') {
      navigate(bookmarkHref(item.domain));
    } else if (item.kind === 'site') {
      onSearch?.(item.text);
      setValue('');
      setOpen(false);
      setSelectedIndex(-1);
    } else if (item.kind === 'article' && onOpenArticle) {
      // Articles and posts stop in Newt first: the reader, its comments and the
      // save controls are all here, and a search result is usually a "was this
      // the one?" rather than a decision to leave. The publisher is one click
      // further on, and still one click, which is the trade being made.
      //
      // Deliberately not routed through navigate(): searchNewTab is a preference
      // about handing a query to a search engine, and honouring it here would
      // open a second Newt tab to show a panel this one can already display.
      onOpenArticle(item.url);
      setValue('');
      setOpen(false);
      setSelectedIndex(-1);
    } else if (item.url) {
      navigate(item.url);
    }
    // Bare shortcut prefix (no query yet) - nothing to open
  }

  function handleSubmit(e?: React.FormEvent) {
    e?.preventDefault();
    if (selectedIndex >= 0 && suggestions[selectedIndex]) {
      pick(suggestions[selectedIndex]);
      return;
    }
    const q = value.trim();
    if (!q) return;
    // Same first check as the suggestion list, for the Enter that arrives with
    // nothing selected — the case the dropdown never sees.
    if (onAsk && (q === '/ask' || q.startsWith('/ask '))) {
      const question = q.slice(4).trim();
      if (!question) return;
      onAsk(question);
      setValue('');
      setOpen(false);
      setSelectedIndex(-1);
      return;
    }
    // /reference resolves to an article, and Enter with nothing highlighted has
    // not chosen one. Returning here rather than falling through is the whole
    // point: without it, "/reference climate" would be handed to Google as a
    // web search, which is the one thing the reader definitely did not ask for.
    if (referenceTerm !== null) return;
    // Check slash shortcuts on submit too (e.g. Enter pressed without selecting a suggestion)
    if (SHORTCUTS.some(s => q === s.prefix)) return; // bare prefix - wait for a query
    const shortcut = SHORTCUTS.find(s => q.startsWith(s.prefix + ' '));
    if (shortcut) {
      const query = q.slice(shortcut.prefix.length).trim();
      if (!query) return;
      navigate(shortcut.url(query));
      return;
    }
    // An address is still an address. Someone who types a hostname means to go
    // there, and sending them to a results page listing what we know about it
    // would be answering a question they didn't ask.
    if (isUrl(q)) {
      navigate(q.startsWith('http') ? q : `https://${q}`);
      return;
    }
    // The default, and the whole point of the page: a plain query is a question
    // about what is here before it is a question for a search engine.
    if (onSearch) {
      onSearch(q);
      setValue('');
      setOpen(false);
      setSelectedIndex(-1);
      return;
    }
    navigate(webSearchUrl(searchEngine, q));
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    // Enter is handled here rather than left to the form's implicit submission,
    // which is what stopped Go/Search doing anything on a phone: this form has
    // one field and no submit button, and that is precisely the shape WebKit
    // declines to submit. Handled before the dropdown guard below, because the
    // dropdown is closed for exactly the query you most want to send.
    if (e.key === 'Enter') {
      // A composing IME uses Enter to accept its candidate - submitting there
      // would search for half a word.
      if ((e.nativeEvent as KeyboardEvent).isComposing) return;
      e.preventDefault();
      handleSubmit();
      return;
    }
    if (!open || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(i => (i + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(i => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (e.key === 'Escape') {
      setOpen(false);
      setSelectedIndex(-1);
    }
  }

  function handleBlur() {
    blurTimer.current = setTimeout(() => { setOpen(false); setSelectedIndex(-1); }, 150);
  }

  function handleMouseDown(item: Suggestion) {
    if (blurTimer.current) clearTimeout(blurTimer.current);
    pick(item);
  }

  const IconDoc = () => (
    <svg className={styles.resultSvg} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
      <polyline points="14 2 14 8 20 8"/>
    </svg>
  );

  const IconNote = () => (
    <svg className={styles.resultSvg} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
      <polyline points="14 2 14 8 20 8"/>
      <path d="M8 13h8"/><path d="M8 17h5"/>
    </svg>
  );

  const IconSearch = () => (
    <svg className={styles.resultSvg} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
    </svg>
  );

  const IconLink = () => (
    <svg className={styles.resultSvg} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
    </svg>
  );

  return (
    <div className={styles.container}>
      <form className={styles.wrap} onSubmit={handleSubmit}>
        {/* A plain magnifier - the mark leads the bar a few pixels to the left,
            and one glyph saying "Newt" per row is enough. */}
        <svg className={styles.icon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.35-4.35" />
        </svg>
        <div className={styles.inputWrap}>
          <input
            className={styles.input}
            type="text"
            value={value}
            onChange={e => { setValue(e.target.value); setOpen(true); setSelectedIndex(-1); }}
            onKeyDown={handleKeyDown}
            onFocus={() => { if (value.trim()) setOpen(true); }}
            onBlur={handleBlur}
            // So the phone's return key says "Go" rather than "return", which
            // is the difference between a key that looks like it submits and
            // one that looks like it inserts a line break.
            enterKeyHint="search"
            aria-label="Search Newt, search the web, or enter an address"
          />
          {!value && (
            <span className={styles.hint} aria-hidden="true">
              {/* The /c line becomes the /ask line once a model is connected:
                  the same "ask a question" slot, pointing at the thing that now
                  answers it in place rather than sending you to a website. */}
              {(onAsk && hintIdx === 1 ? ASK_HINT : HINTS[hintIdx]).split('').map((ch, i) => (
                <span
                  key={`${hintIdx}-${i}`}
                  className={hintPhase === 'in' ? styles.charIn : styles.charOut}
                  style={{ animationDelay: `${i * 9}ms` }}
                >
                  {ch === ' ' ? ' ' : ch}
                </span>
              ))}
            </span>
          )}
        </div>
      </form>

      {open && suggestions.length > 0 && (
        <div className={styles.dropdown}>
          {suggestions.map((item, i) => {
            const sel = i === selectedIndex;
            if (item.kind === 'ask') return (
              <div key="ask" className={`${styles.result} ${sel ? styles.resultSel : ''}`}
                onMouseDown={() => handleMouseDown(item)} onMouseEnter={() => setSelectedIndex(i)}>
                <div className={styles.resultIconWrap}><IconSearch /></div>
                <div className={styles.resultText}>
                  <span className={styles.resultLabel}>
                    {item.text ? <>Ask your model: <strong>{item.text}</strong></> : 'Ask your model'}
                  </span>
                  <span className={styles.resultSub}>
                    {item.text
                      ? 'Opens in Ask, with whatever you have open as context'
                      : 'Type your question…'}
                  </span>
                </div>
                <span className={styles.badge}>Ask</span>
              </div>
            );
            if (item.kind === 'reference') return (
              <div key={item.id} className={`${styles.result} ${sel ? styles.resultSel : ''}`}
                onMouseDown={() => handleMouseDown(item)} onMouseEnter={() => setSelectedIndex(i)}>
                <div className={styles.resultIconWrap}><IconDoc /></div>
                <div className={styles.resultText}>
                  <span className={styles.resultLabel}>
                    {item.title || 'Reference an article'}
                  </span>
                  <span className={styles.resultSub}>
                    {item.url ? item.source : 'Type part of a headline…'}
                  </span>
                </div>
                <span className={styles.badge}>Reference</span>
              </div>
            );
            if (item.kind === 'note') return (
              <div key={item.id} className={`${styles.result} ${sel ? styles.resultSel : ''}`}
                onMouseDown={() => handleMouseDown(item)} onMouseEnter={() => setSelectedIndex(i)}>
                <div className={styles.resultIconWrap}><IconNote /></div>
                <div className={styles.resultText}>
                  <span className={styles.resultLabel}>{item.title}</span>
                  {item.snippet && <span className={styles.resultSub}>{item.snippet}</span>}
                </div>
                <span className={styles.badge}>Note</span>
              </div>
            );
            if (item.kind === 'followed') return (
              <div key={item.id} className={`${styles.result} ${sel ? styles.resultSel : ''}`}
                onMouseDown={() => handleMouseDown(item)} onMouseEnter={() => setSelectedIndex(i)}>
                <img src={faviconUrl(item.domain)} alt="" className={styles.favicon} />
                <div className={styles.resultText}>
                  <span className={styles.resultLabel}>{item.name}</span>
                  <span className={styles.resultSub}>{item.domain}</span>
                </div>
                <span className={styles.badge}>Site</span>
              </div>
            );
            if (item.kind === 'article') return (
              <div key={item.id} className={`${styles.result} ${sel ? styles.resultSel : ''}`}
                onMouseDown={() => handleMouseDown(item)} onMouseEnter={() => setSelectedIndex(i)}>
                <div className={styles.resultIconWrap}><IconDoc /></div>
                <div className={styles.resultText}>
                  <span className={styles.resultLabel}>{item.title}</span>
                  <span className={styles.resultSub}>
                    {item.source}
                    {item.matchedTag && <span className={styles.tagHit}> · #{item.matchedTag}</span>}
                  </span>
                </div>
                {/* Something written here is a Post and opens its own page; an
                    article from anywhere else opens the reader. Both stay in
                    Newt, so the badge is about what you'll land on, not whether
                    you're about to leave. */}
                <span className={styles.badge}>
                  {blogAuthorOfUrl(item.url) ? 'Post' : 'Article'}
                </span>
              </div>
            );
            if (item.kind === 'url') return (
              <div key="url" className={`${styles.result} ${sel ? styles.resultSel : ''}`}
                onMouseDown={() => handleMouseDown(item)} onMouseEnter={() => setSelectedIndex(i)}>
                <div className={styles.resultIconWrap}><IconLink /></div>
                <div className={styles.resultText}>
                  <span className={styles.resultLabel}>Go to <strong>{item.text}</strong></span>
                </div>
              </div>
            );
            if (item.kind === 'shortcut') return (
              <div key="shortcut" className={`${styles.result} ${sel ? styles.resultSel : ''}`}
                onMouseDown={() => handleMouseDown(item)} onMouseEnter={() => setSelectedIndex(i)}>
                <div className={styles.resultIconWrap}><IconSearch /></div>
                <div className={styles.resultText}>
                  <span className={styles.resultLabel}>
                    {item.text
                      ? (item.verb === 'Ask'
                          ? <>Ask <strong>{item.engine}</strong>: <strong>{item.text}</strong></>
                          : <>Search <strong>{item.engine}</strong> for <strong>{item.text}</strong></>)
                      : <>{item.verb} <strong>{item.engine}</strong></>}
                  </span>
                  {!item.text && (
                    <span className={styles.resultSub}>
                      {item.verb === 'Ask' ? 'Type your question…' : 'Type your search…'}
                    </span>
                  )}
                </div>
                <span className={styles.badge}>{item.engine}</span>
              </div>
            );
            if (item.kind === 'site') return (
              <div key="site" className={`${styles.result} ${sel ? styles.resultSel : ''}`}
                onMouseDown={() => handleMouseDown(item)} onMouseEnter={() => setSelectedIndex(i)}>
                <div className={styles.resultIconWrap}><IconSearch /></div>
                <div className={styles.resultText}>
                  <span className={styles.resultLabel}>Search for <strong>{item.text}</strong></span>
                  <span className={styles.resultSub}>
                    Articles, posts, Ask threads, your saves and notes
                  </span>
                </div>
                <span className={styles.badge}>Newt</span>
              </div>
            );
            return (
              <div key="search" className={`${styles.result} ${sel ? styles.resultSel : ''}`}
                onMouseDown={() => handleMouseDown(item)} onMouseEnter={() => setSelectedIndex(i)}>
                <div className={styles.resultIconWrap}><IconSearch /></div>
                <div className={styles.resultText}>
                  {/* Named rather than the bare "Search for …" it used to be.
                      With the row above it there are now two searches on offer,
                      and which one leaves the app has to be the visible part. */}
                  <span className={styles.resultLabel}>
                    Search <strong>{webEngine(searchEngine).label}</strong> for <strong>{item.text}</strong>
                  </span>
                </div>
                <span className={styles.badge}>{webEngine(searchEngine).label}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
