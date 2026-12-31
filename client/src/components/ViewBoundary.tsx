import { Component, type ReactNode } from 'react';
import styles from './ViewBoundary.module.css';

/**
 * Keeps one page's failure to that page.
 *
 * Without a boundary React answers a throw anywhere by unmounting everything:
 * the bar, the tabs, the way back - a blank window that nothing on it can fix.
 * The likeliest throw is not a bug in a page at all. The heavier pages load on
 * demand, their files are renamed by every release, and a tab left open on a
 * phone since before one asks for a file that has gone.
 *
 * That case is a reload away from working, so it reloads - once, because if the
 * file is missing for some other reason a second reload would only loop.
 */

const RELOADED = 'newt:reloaded-for-chunk';

function isMissingChunk(err: unknown): boolean {
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /dynamically imported module|Importing a module script failed|error loading dynamically|ChunkLoadError|valid JavaScript MIME type/i.test(text);
}

interface Props {
  /** Where we are. Going somewhere else is a fresh start. */
  resetKey: string;
  children: ReactNode;
}

export default class ViewBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(err: unknown) {
    if (!isMissingChunk(err)) return;
    try {
      const last = Number(sessionStorage.getItem(RELOADED) ?? 0);
      if (Date.now() - last < 60_000) return;
      sessionStorage.setItem(RELOADED, String(Date.now()));
    } catch { return; }
    window.location.reload();
  }

  componentDidUpdate(prev: Props) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className={styles.failed} role="alert">
        <h1 className={styles.title}>This page didn’t load</h1>
        <p className={styles.text}>The rest of Newt is fine. Reloading usually sorts it out.</p>
        <button type="button" className={styles.btn} onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }
}
