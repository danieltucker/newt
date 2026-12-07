import { useEffect, useRef } from 'react';
import CloseButton from './CloseButton';
import NewtMark from './NewtMark';
import { SECTIONS } from '../marketing/sections';
import { track } from '../utils/analytics';
import styles from './AboutModal.module.css';

// "What is Newt?", over the public feed.
//
// The landing page used to be the first thing a visitor saw: a long argument,
// with screenshots of the product standing in for the product. The front page
// now shows the product itself (a real feed, real cards), and this box is the
// argument, cut to what fits on one screen. It opens by itself on a first visit
// (see utils/welcome) and from the header after that. The full page is still
// at /about, linked at the bottom, for anyone who wants all of it.

interface Props {
  navigate: (to: string) => void;
  onClose: () => void;
  /** Opened by itself on a first visit, or from the header button. */
  how: 'auto' | 'header';
}

// The landing page's three-part argument, shortened. Keep the two in step:
// CREED in pages/LandingPage says the same things at length.
const POINTS: [string, string][] = [
  ['You choose the sites.', 'Everything in your feed comes from a site you followed. Nothing turns up on its own.'],
  ['Newest first. That’s all.', 'No model decides which of your sites has earned the top of the page.'],
  ['It points outward.', 'Headlines open the site that wrote them, so the traffic goes where the work was done.'],
];

export default function AboutModal({ navigate, onClose, how }: Props) {
  const card = useRef<HTMLDivElement>(null);

  // The top of the signup funnel. Once per opening.
  useEffect(() => { track('about_open', { surface: how }); }, [how]);

  useEffect(() => {
    card.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const go = (to: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    navigate(to);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className={styles.backdrop} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className={styles.card}
        ref={card}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
      >
        <CloseButton onClick={onClose} label="Close and read the feed" className={styles.close} />

        <div className={styles.head}>
          <NewtMark className={styles.mark} />
          <h2 className={styles.title} id="about-title">What is Newt?</h2>
          <p className={styles.lede}>
            A visual RSS reader. Follow the sites you like, and read everything they publish
            in one feed that looks like a magazine. The feed behind this box is a sample,
            from sites anyone can follow.
          </p>
        </div>

        <ul className={styles.points}>
          {POINTS.map(([title, body]) => (
            <li key={title}>
              <strong>{title}</strong> {body}
            </li>
          ))}
        </ul>

        <h3 className={styles.subhead}>What comes with an account</h3>
        <div className={styles.sections}>
          {SECTIONS.map(s => (
            <a
              key={s.slug}
              className={styles.section}
              style={{ ['--tint' as string]: s.tint }}
              href={`/features/${s.slug}`}
              onClick={go(`/features/${s.slug}`)}
            >
              <span className={styles.sectionName}>
                <span className={styles.dot} aria-hidden />
                {s.nav}
              </span>
              <span className={styles.sectionBlurb}>{s.blurb}</span>
            </a>
          ))}
        </div>

        <div className={styles.actions}>
          <a className={styles.primary} href="/signup" onClick={go('/signup')}>Create account</a>
          <button type="button" className={styles.secondary} onClick={onClose}>Read the feed</button>
        </div>
        <a className={styles.tour} href="/about" onClick={go('/about')}>The full tour →</a>
      </div>
    </div>
  );
}
