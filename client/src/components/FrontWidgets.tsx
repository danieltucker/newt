import { useMemo, useState } from 'react';
import { FeedArticle } from '../types';
import { buildQueue, QUEUE_CAPACITIES } from '../utils/readingQueue';
import { shortTitle } from '../utils/frontEdition';
import { Out, type TodayKit } from './TodayViews';
import styles from './FrontWidgets.module.css';

/*
 * ── What Newt does with it: three small demonstrations ──
 *
 * The reading list, Ask and reading activity, each shown working on the edition
 * the visitor is already reading. The reading list's is the real packing
 * (utils/readingQueue) over these stories, so its numbers are true. The other
 * two need an account's history to say anything, so they are examples, and the
 * card says so: a visitor who takes a drawing for a reading has been misled.
 */

const WINDOWS = QUEUE_CAPACITIES.filter(c => c.minutes !== Infinity);

function ReadingCard({ articles }: { articles: FeedArticle[] }) {
  const [win, setWin] = useState('15');
  const queue = useMemo(
    () => buildQueue(articles.map(a => ({ readTime: a.readTime ? String(a.readTime) : '' })), win),
    [articles, win],
  );
  const n = queue.items.length;
  return (
    <article className={styles.card}>
      <div className={styles.eyebrow}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
        </svg>
        Reading list
      </div>
      <h3 className={styles.title}>How long have you got?</h3>
      <div className={styles.windows} role="group" aria-label="Time to read">
        {WINDOWS.map(c => (
          <button
            key={c.key}
            type="button"
            className={`${styles.window} ${win === c.key ? styles.windowOn : ''}`}
            aria-pressed={win === c.key}
            onClick={() => setWin(c.key)}
          >
            {c.label}
          </button>
        ))}
      </div>
      <p className={styles.result} role="status">
        <span className={styles.tick} aria-hidden>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
        </span>
        {n > 0
          ? `${n} ${n === 1 ? 'article' : 'articles'} done in ${queue.usedMinutes} ${queue.usedMinutes === 1 ? 'minute' : 'minutes'}`
          : 'Nothing here is that short today'}
      </p>
      <p className={styles.note}>Save anything, then clear it in the time you have.</p>
    </article>
  );
}

function AskCard({ stories, topics, kit }: { stories: FeedArticle[]; topics: string; kit: TodayKit }) {
  const [first, second] = stories;
  return (
    <article className={styles.card}>
      <div className={styles.eyebrow}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12 3l1.9 5.6a2 2 0 0 0 1.3 1.3L21 12l-5.8 2.1a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.6a2 2 0 0 0-1.3-1.3L3 12l5.8-2.1a2 2 0 0 0 1.3-1.3z" />
        </svg>
        Ask
        <span className={styles.example}>Example</span>
      </div>
      <h3 className={styles.title}>Ask your feeds a question</h3>
      <p className={styles.question}>What happened today?</p>
      {first && (
        <p className={styles.answer}>
          {topics ? `In ${topics}: ` : 'Today: '}
          {shortTitle(first.title, 48)} <Out a={first} kit={kit} className={styles.cite}>1<span className={styles.srOnly}>: {first.title}</span></Out>
          {second && <> Also, {shortTitle(second.title, 48)} <Out a={second} kit={kit} className={styles.cite}>2<span className={styles.srOnly}>: {second.title}</span></Out></>}
        </p>
      )}
      <p className={styles.note}>Answers cite the sites you follow. Bring your own AI model.</p>
    </article>
  );
}

const WEEKS = 14;

/** A plausible habit, the same one every time: busier lately, weekends light. */
function exampleLevel(week: number, day: number): number {
  const x = Math.sin((week * 7 + day + 1) * 12.9898) * 43758.5453;
  const noise = x - Math.floor(x);
  return Math.max(0, Math.min(4, Math.round(noise * 3.6 + week / 9 - (day === 0 || day === 6 ? 1.2 : 0.3))));
}

function ActivityCard() {
  return (
    <article className={styles.card}>
      <div className={styles.eyebrow}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden>
          <rect x="4" y="4" width="6.5" height="6.5" rx="1" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1" />
          <rect x="4" y="13.5" width="6.5" height="6.5" rx="1" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1" />
        </svg>
        Reading activity
        <span className={styles.example}>Example</span>
      </div>
      <h3 className={styles.title}>See what you actually read</h3>
      <div className={styles.grid} role="img" aria-label="An example reading activity grid: one square a day for fourteen weeks, darker for more read">
        {Array.from({ length: WEEKS * 7 }, (_, i) => (
          <span key={i} style={{ background: `var(--activity-${exampleLevel(Math.floor(i / 7), i % 7)})` }} />
        ))}
      </div>
    </article>
  );
}

export default function FrontWidgets({ articles, stories, topics, kit }: {
  /** Everything loaded, for the reading list to pack. */
  articles: FeedArticle[];
  /** The edition's top stories, for Ask to cite. */
  stories: FeedArticle[];
  topics: string;
  kit: TodayKit;
}) {
  return (
    <>
      <ReadingCard articles={articles} />
      <AskCard stories={stories} topics={topics} kit={kit} />
      <ActivityCard />
    </>
  );
}
