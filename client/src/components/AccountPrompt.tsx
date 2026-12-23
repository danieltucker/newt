import { useEffect, useRef, useState } from 'react';
import CloseButton from './CloseButton';
import { BookmarkIcon } from './TodayViews';
import { FeedArticle } from '../types';
import { createAccount } from '../utils/signup';
import { track } from '../utils/analytics';
import styles from './AccountPrompt.module.css';

// What a signed-out visitor gets for pressing something that needs an account:
// Save on a story, or "Save this feed". The front page's controls are all real,
// because a mock-up with the buttons missing doesn't show what you would be
// signing up for, and this is their answer: the thing you just pressed, held
// up, and the shortest way to keep it.
//
// It creates the account here rather than sending the visitor to /signup. The
// page they were reading is still behind it, and a form that arrives with the
// article in it is a smaller thing to finish than one that replaced it.
//
// ── A username, where the board drew an email ──
// Accounts here are a username and a password. There is no mail server, so an
// email address could confirm nothing and recover nothing, and asking for one
// would be collecting it for its own sake.
//
// Two steps, one field at a time, in one form: password managers need both
// fields together to offer to save them.
//
// Small and dismissable. It is the answer to a click, not a wall.

export type AccountAction =
  | { kind: 'save'; article: FeedArticle }
  | { kind: 'feed'; siteCount: number };

interface Props {
  action: AccountAction;
  /** The topics that are on, named ("Tech and AI"), or '' for everything. */
  topics: string;
  onRegister: (username: string, password: string) => Promise<void>;
  /** Leaving for an account: hand over the edition and the article first. */
  onCarry: () => void;
  navigate: (to: string) => void;
  onClose: () => void;
}

/** What comes along. Only what actually does; see onCarry in FrontPage. */
function promise(action: AccountAction, topics: string): string {
  const picks = topics ? `Your ${topics} picks` : '';
  if (action.kind === 'feed') {
    return picks ? `${picks} come with you. Change them any time.` : 'Next, you pick the sites. Change them any time.';
  }
  return picks ? `${picks} and this article come with you.` : 'This article comes with you.';
}

export default function AccountPrompt({ action, topics, onRegister, onCarry, navigate, onClose }: Props) {
  const [step, setStep] = useState<'username' | 'password'>('username');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);

  // The top of the signup funnel. Once per opening.
  useEffect(() => { track('signup_prompt', { surface: 'front' }); }, []);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    // A phone answers a focused field with a keyboard over half the sheet,
    // before the visitor has read what it is. There the dialog takes the focus.
    if (window.matchMedia('(hover: none)').matches) cardRef.current?.focus();
    else userRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      opener?.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab') return;
      // aria-modal says the page behind is out of reach; this makes it true.
      const stops = [...cardRef.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), input') ?? []];
      const first = stops[0];
      const last = stops[stops.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === cardRef.current)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => { if (step === 'password') passRef.current?.focus(); }, [step]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (step === 'username') {
      track('signup_start');
      setStep('password');
      return;
    }
    setBusy(true);
    onCarry();
    try {
      // On success the app swaps to the signed-in shell and this unmounts.
      await createAccount(onRegister, username.trim(), password);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Something went wrong';
      setError(message);
      setBusy(false);
      if (/username/i.test(message)) userRef.current?.focus();
    }
  }

  const signIn = (e: React.MouseEvent) => {
    e.preventDefault();
    onCarry();
    navigate('/signin');
  };

  return (
    <div className={styles.backdrop} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className={styles.card}
        ref={cardRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-prompt-title"
      >
        <span className={styles.handle} aria-hidden />
        <CloseButton onClick={onClose} label="Not now" className={styles.close} />
        <div className={styles.eyebrow}>
          <BookmarkIcon />
          {action.kind === 'save' ? 'Save for later' : 'Save this feed'}
        </div>
        <h2 className={styles.title} id="account-prompt-title">Create a Newt to keep this.</h2>

        <div className={styles.item}>
          {action.kind === 'save' && action.article.imageUrl && (
            <img
              className={styles.itemArt}
              src={action.article.imageUrl}
              alt=""
              referrerPolicy="no-referrer"
              onError={e => { e.currentTarget.style.display = 'none'; }}
            />
          )}
          <div className={styles.itemText}>
            <div className={styles.itemTitle}>
              {action.kind === 'save' ? action.article.title : topics || 'Your own edition'}
            </div>
            <div className={styles.itemMeta}>
              {action.kind === 'save'
                ? `${action.article.source} · goes on your reading list`
                : topics
                  ? `${action.siteCount} ${action.siteCount === 1 ? 'site' : 'sites'} · ready to follow`
                  : 'From the sites you choose'}
            </div>
          </div>
        </div>

        <form onSubmit={submit}>
          <label className={styles.label} htmlFor="account-prompt-username">Pick a username</label>
          <input
            id="account-prompt-username"
            ref={userRef}
            className={styles.input}
            value={username}
            onChange={e => setUsername(e.target.value)}
            placeholder="yourname"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            minLength={3}
            required
          />
          {step === 'password' && (
            <>
              <label className={styles.label} htmlFor="account-prompt-password">Password</label>
              <input
                id="account-prompt-password"
                ref={passRef}
                className={styles.input}
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                autoComplete="new-password"
                minLength={8}
                required
              />
            </>
          )}
          {error && <div className={styles.error} role="alert">{error}</div>}
          <button className={styles.primary} type="submit" disabled={busy}>
            {busy ? 'Creating…' : step === 'username' ? 'Continue' : 'Create your Newt'}
          </button>
        </form>

        <p className={styles.promise}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <polyline points="20 6 9 17 4 12" />
          </svg>
          {promise(action, topics)}
        </p>

        <div className={styles.foot}>
          <span>Already have one? <a className={styles.signIn} href="/signin" onClick={signIn}>Sign in</a></span>
          <button type="button" className={styles.notNow} onClick={onClose}>Not now</button>
        </div>
      </div>
    </div>
  );
}
