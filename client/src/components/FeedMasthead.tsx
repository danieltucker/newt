import { useEffect, useState } from 'react';
import styles from './FeedMasthead.module.css';

/*
 * ── The feed's face: a greeting and how far through the day you are ──
 *
 * Two pieces of chrome the board puts at the top of Today. The masthead is a
 * date eyebrow and one warm line in Fraunces - the river's front page saying
 * hello the way a paper's front says the date. It scrolls away with the page,
 * which is the whole collapsing-header behaviour the board asks for without
 * building a second title bar to replace it: the shell bar above never left,
 * so there is nothing to shrink into.
 *
 * The progress line is the part that stays: a two-pixel fern rule pinned under
 * the shell bar, filling as the reader moves down through whatever has loaded.
 * Position through the day's items, measured against the document - the feed
 * is the page, so the page's scroll fraction is the reading's position. It
 * costs one rAF-throttled listener and paints nothing when scrollHeight fits
 * the viewport.
 */

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function greetingFor(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

interface Props {
  /** The reader's first name, once the account record has it. */
  name?: string | null;
}

export default function FeedMasthead({ name }: Props) {
  // Read once per mount: the greeting is a fact about when the reader arrived,
  // not a clock to tick. A tab open past midnight keeps its evening until reload.
  const [now] = useState(() => new Date());
  const greeting = `${greetingFor(now.getHours())}${name ? `, ${name}` : ''}`;
  const eyebrow = `${WEEKDAYS[now.getDay()]}, ${now.getDate()} ${MONTHS[now.getMonth()].toUpperCase()}`;

  // How far down the document the reader is, 0..1. The listener rides one
  // frame behind the wheel on purpose - a progress rule repainting on every
  // scroll event is the kind of thing that shows up in battery traces.
  const [pct, setPct] = useState(0);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      setPct(max > 24 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return (
    <>
      <header className={styles.masthead}>
        <div className={styles.eyebrow}>{eyebrow.toUpperCase()}</div>
        <h1 className={styles.greeting}>{greeting}</h1>
      </header>
      {/* aria-hidden: a decorative readout of a position the scrollbar already
          reports, for anyone who wants it semantically. */}
      <div className={styles.progress} aria-hidden="true">
        <span className={styles.progressFill} style={{ width: `${(pct * 100).toFixed(2)}%` }} />
      </div>
    </>
  );
}