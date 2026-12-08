import { useEffect, useRef } from 'react';

/**
 * Keeps a view's numbers current without asking the reader to reload: `fn`
 * runs once a minute while the page is visible, and again the moment the page
 * becomes visible or gains focus — the two ways an admin tab actually goes
 * stale, since the panel is the thing left open all morning.
 *
 * `fn` is held in a ref and refreshed after every render, so callers can pass
 * a closure over fresh state without restarting the interval on every render.
 *
 * A hidden page skips its ticks entirely; the visibility and focus handlers
 * are what resume it. A laptop that was shut all night therefore gets one
 * refresh on open, not fifty queued requests, and a background tab costs
 * nothing until somebody looks at it.
 *
 * What updates is values, never the document: callers setState over data they
 * already render, so scroll position, expanded rows and typed search all
 * survive a refresh. Callers whose list has been paged deeper than its first
 * page should skip the refresh — see AdminPage's expanded flags — so a poll
 * can never yank the reader back to page one mid-read.
 */
export function useLiveRefresh(fn: () => void, intervalMs = 60_000): void {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; });

  useEffect(() => {
    const run = () => {
      // The interval fires whether or not anybody is looking; the handlers
      // and this check are the whole of "only while visible".
      if (document.visibilityState === 'visible') ref.current();
    };
    const onAttention = () => {
      if (document.visibilityState === 'visible') ref.current();
    };
    document.addEventListener('visibilitychange', onAttention);
    window.addEventListener('focus', onAttention);
    const timer = setInterval(run, intervalMs);
    return () => {
      document.removeEventListener('visibilitychange', onAttention);
      window.removeEventListener('focus', onAttention);
      clearInterval(timer);
    };
  }, [intervalMs]);
}
