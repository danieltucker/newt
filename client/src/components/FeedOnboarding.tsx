import { useState, useMemo, useEffect, useRef } from 'react';
import { SuggestedFeed } from '../types';
import { accessBadge } from '../utils/feedAccess';
import { preselectedFeeds } from '../utils/welcome';
import { track } from '../utils/analytics';
import styles from './FeedOnboarding.module.css';

interface Props {
  suggested: SuggestedFeed[];
  onFollow: (feeds: Array<{ url: string; name?: string; category?: string; siteUrl?: string }>) => Promise<unknown>;
  /** Records that this has been seen, whether or not anything was picked. */
  onDone: () => void;
  /**
   * The account was created a moment ago, in this tab. The picker then says
   * it is the second step of signing up, which is what it is, rather than
   * arriving as a pop-up on the first page load.
   */
  afterSignup?: boolean;
  /** Feeds to tick in advance: the sites behind the edition they signed up from. */
  preselect?: string[];
}

const CheckIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

/**
 * Shown once, on the first visit after signing up: step two of signing up.
 * (Step one is the form; see AuthPage.)
 *
 * A reader with nothing in it is a reader that looks broken, and "go and find
 * some RSS URLs" is not a first task anyone wants. So the app opens by offering
 * a handful of publications worth following - but nothing is subscribed until
 * it's picked, and skipping is a first-class option rather than fine print.
 */
export default function FeedOnboarding({ suggested, onFollow, onDone, afterSignup = false, preselect = [] }: Props) {
  const [picked, setPicked] = useState<Set<string>>(new Set());

  // The directory arrives after the first render, so the advance ticks are
  // applied when it does, once. Later changes to the list must not re-tick
  // something the visitor has since unticked.
  const preselected = useRef(false);
  const [preTicked, setPreTicked] = useState(0);
  useEffect(() => {
    if (preselected.current || suggested.length === 0) return;
    preselected.current = true;
    const urls = preselectedFeeds(suggested.map(s => s.url), preselect);
    if (urls.length > 0) { setPicked(new Set(urls)); setPreTicked(urls.length); }
  }, [suggested, preselect]);

  // The list is long and grouped by category, so a pre-ticked site is usually
  // below the fold. Bring the first into view, or "already ticked" points at
  // something the reader cannot see.
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (preTicked === 0) return;
    bodyRef.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'center' });
  }, [preTicked]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // The whole directory, grouped under its categories in the order the server
  // sends them. This screen used to show a short "starter" subset, which made
  // each heading look like it held two publications and hid the rest from the
  // one person who has never seen the list. Per-category "Select all" and a
  // scroll are a better answer than a shorter list.
  const byCategory = useMemo(() => {
    const map = new Map<string, SuggestedFeed[]>();
    for (const s of suggested) {
      const list = map.get(s.category);
      if (list) list.push(s); else map.set(s.category, [s]);
    }
    return [...map.entries()];
  }, [suggested]);

  function toggle(url: string) {
    setPicked(prev => {
      const next = new Set(prev);
      if (next.has(url)) next.delete(url); else next.add(url);
      return next;
    });
  }

  function toggleCategory(feeds: SuggestedFeed[]) {
    const all = feeds.every(f => picked.has(f.url));
    setPicked(prev => {
      const next = new Set(prev);
      for (const f of feeds) {
        if (all) next.delete(f.url); else next.add(f.url);
      }
      return next;
    });
  }

  // The last step of the signup funnel. Skipping counts too, with nothing
  // picked: it is still the funnel finished, and the count says how.
  const finish = (count: number) => {
    track('onboarding_complete', { surface: 'onboarding', count });
    onDone();
  };

  async function handleFollow() {
    if (picked.size === 0) { finish(0); return; }
    setBusy(true);
    setError('');
    try {
      await onFollow(
        suggested.filter(s => picked.has(s.url))
          // The directory knows each entry's site, which a feed address often
          // doesn't say (feeds.arstechnica.com is Ars Technica). Passing it
          // gives the tile the right icon and tint, and analytics the right host.
          .map(s => ({ url: s.url, name: s.name, category: s.category, siteUrl: `https://${s.site}` }))
      );
      finish(picked.size);
    } catch {
      // Nothing here is worth trapping someone on a first-run screen for.
      setError("Couldn't add those just now. You can follow sites any time from Explore.");
      setBusy(false);
    }
  }

  return (
    <div className={styles.backdrop}>
      <div className={styles.card} role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
        <div className={styles.head}>
          <div className={styles.eyebrow}>{afterSignup ? 'Step 2 of 2' : 'Welcome'}</div>
          <h1 className={styles.title} id="onboarding-title">Pick a few sites to start with</h1>
          <p className={styles.sub}>
            New articles from every site you follow land in your feed. Pick as many
            or as few as you like. You can change all of this later.
            {preTicked > 0 && ' The ones from your sample edition are already ticked.'}
          </p>
        </div>

        <div className={styles.body} ref={bodyRef}>
          {byCategory.map(([category, feeds]) => {
            const allOn = feeds.every(f => picked.has(f.url));
            return (
              <div key={category} className={styles.group}>
                <div className={styles.groupHead}>
                  <span className={styles.groupName}>{category}</span>
                  <button className={styles.groupToggle} onClick={() => toggleCategory(feeds)}>
                    {allOn ? 'Clear' : 'Select all'}
                  </button>
                </div>
                <div className={styles.grid}>
                  {feeds.map(s => {
                    const on = picked.has(s.url);
                    const badge = accessBadge(s.access);
                    return (
                      <button
                        key={s.url}
                        className={`${styles.pick} ${on ? styles.pickOn : ''}`}
                        onClick={() => toggle(s.url)}
                        aria-pressed={on}
                      >
                        <span className={styles.pickCheck}>{on ? <CheckIcon /> : null}</span>
                        <span className={styles.pickMain}>
                          <span className={styles.pickName}>
                            {s.name}
                            {badge && (
                              <span className={styles.accessBadge} title={badge.title}>{badge.label}</span>
                            )}
                          </span>
                          <span className={styles.pickBlurb}>{s.blurb}</span>
                          <span className={styles.pickSite}>{s.site}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {suggested.length === 0 && (
            <div className={styles.noneLeft}>
              Nothing to suggest right now. You can follow sites from Explore
              whenever you like.
            </div>
          )}
        </div>

        {error && <div className={styles.error}>{error}</div>}

        <div className={styles.foot}>
          <button className={styles.skipBtn} onClick={() => finish(0)} disabled={busy}>
            Skip for now
          </button>
          <button className={styles.followBtn} onClick={handleFollow} disabled={busy}>
            {busy
              ? 'Setting up…'
              : picked.size === 0
                ? 'Continue'
                : `Follow ${picked.size} site${picked.size === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
}
