import { useEffect, useRef } from 'react';
import CloseButton from './CloseButton';
import NewtMark from './NewtMark';
import styles from './AccountPrompt.module.css';

// What a signed-out visitor gets for pressing a button that needs an account:
// Save, Follow, Repost. The front page shows the real cards with their real
// controls, because a mock-up with the buttons missing doesn't show what you
// would be signing up for. So every one of those buttons works. It answers with
// this: what an account would have done, and the two ways to get one.
//
// Small and dismissable on purpose. It is the answer to a click, not a wall, and
// the feed behind it stays readable whatever the visitor decides.

export type AccountAction =
  | { kind: 'save' }
  | { kind: 'repost' }
  | { kind: 'follow'; siteName: string };

interface Props {
  action: AccountAction;
  navigate: (to: string) => void;
  onClose: () => void;
}

/** The heading, which is the whole message. */
function promptTitle(action: AccountAction): string {
  switch (action.kind) {
    case 'save': return 'Create an account to save articles';
    case 'repost': return 'Create an account to write about this';
    case 'follow': return `Create an account to follow ${action.siteName}`;
  }
}

function promptBody(action: AccountAction): string {
  switch (action.kind) {
    case 'save':
      return 'Saved articles wait in your reading list, with a tag and a note about why you kept them.';
    case 'repost':
      return 'Every account can post. A repost quotes the article and opens it for discussion.';
    case 'follow':
      // True, not a sales line: FeedOnboarding pre-ticks what was tried here
      // (see utils/welcome followIntents).
      return 'It will be ticked for you when you pick your first sites, along with anything else you tried to follow.';
  }
}

export default function AccountPrompt({ action, navigate, onClose }: Props) {
  const primary = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    primary.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const go = (to: string) => (e: React.MouseEvent) => { e.preventDefault(); navigate(to); };

  return (
    <div className={styles.backdrop} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={styles.card} role="dialog" aria-modal="true" aria-labelledby="account-prompt-title">
        <CloseButton onClick={onClose} label="Not now" className={styles.close} />
        <NewtMark className={styles.mark} />
        <h2 className={styles.title} id="account-prompt-title">{promptTitle(action)}</h2>
        <p className={styles.body}>{promptBody(action)}</p>
        <div className={styles.actions}>
          <a ref={primary} className={styles.primary} href="/signup" onClick={go('/signup')}>
            Create account
          </a>
          <a className={styles.secondary} href="/signin" onClick={go('/signin')}>
            I already have one
          </a>
        </div>
        <p className={styles.foot}>Free, and nothing to install.</p>
      </div>
    </div>
  );
}
