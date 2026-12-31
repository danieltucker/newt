import { useEffect, useMemo, useState } from 'react';
import styles from './ExploreShareModal.module.css';
import { CommentVisibility } from '../types';
import { ResearchMessage, setThreadVisibility, apiErrorText } from '../services/llm';
import { sharedExplorePathFor } from '../utils/exploreShareUrl';
import CloseButton from './CloseButton';

// Sharing an Ask conversation: its link, and one switch that makes it public.
//
// It was a transcript to read through and three audiences to choose between,
// with a button to commit the choice, and people could not find the link in it.
// The reason for all that is real - an answer can quote your private comments
// and notes back at you, so a conversation may hold writing you forgot was in
// scope - and it is one sentence now, next to the switch it is about, with the
// messages themselves a press away for anyone who wants to check.
//
// Turning the switch on is the publishing, at once, and off takes it back at
// once. Nothing is published by opening this or by pressing Ask's Share button.
//
// The Friends tier is not offered here any more. A thread that already has it
// keeps it, and says so, until its owner changes it.

interface Props {
  threadId: string;
  title: string;
  visibility: CommentVisibility;
  messages: ResearchMessage[];
  /** Whether it started from an article, whose page lists its public asks. */
  hasArticle: boolean;
  /** Told the new tier once it has been saved, so the page can update. */
  onChanged: (v: CommentVisibility) => void;
  onClose: () => void;
}

export default function ExploreShareModal({
  threadId, title, visibility, messages, hasArticle, onChanged, onClose,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const shareHref = `${window.location.origin}${sharedExplorePathFor(threadId)}`;
  const isPublic = visibility === 'public';
  const isShared = visibility !== 'private';

  // Both halves of every exchange: what is risky to publish is as often the
  // question as the answer.
  const turns = useMemo(
    () => messages.filter(m => m.body.trim().length > 0),
    [messages],
  );

  async function setTier(next: CommentVisibility) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await setThreadVisibility(threadId, next);
      onChanged(next);
    } catch (e) {
      setError(apiErrorText(e, 'Could not change who can see this'));
    } finally {
      setBusy(false);
    }
  }

  function copy() {
    const failed = () => setError('Could not copy the link - select it and copy by hand');
    // Absent over plain http, which is how a self-hosted Newt is often reached.
    if (!navigator.clipboard) { failed(); return; }
    navigator.clipboard.writeText(shareHref).then(
      () => { setCopied(true); setTimeout(() => setCopied(false), 1600); },
      failed,
    );
  }

  return (
    <div className={styles.backdrop} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className={styles.card}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Share this conversation"
      >
        <div className={styles.head}>
          <div className={styles.title}>Share “{title}”</div>
          <CloseButton onClick={onClose} />
        </div>

        <div className={styles.body}>
          <div className={styles.linkRow}>
            <input
              className={`${styles.linkField} ${isShared ? '' : styles.linkOff}`}
              readOnly
              value={shareHref}
              aria-label="Link to this conversation"
              onFocus={e => e.currentTarget.select()}
            />
            {/* Not while it is private: that address answers nobody, its owner
                included, and handing over a dead link is worse than none. */}
            <button className={styles.primaryBtn} onClick={copy} disabled={!isShared}>
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>

          <label className={styles.publicRow}>
            <span className={styles.publicText}>
              <span className={styles.publicLabel}>Public</span>
              <span className={styles.publicHint}>
                {isPublic
                  ? `Anyone with the link can read it.${hasArticle ? ' It is also listed on the article.' : ''}`
                  : visibility === 'friends'
                    ? 'Only your friends can open the link.'
                    : 'Only you can see this. Turn on to make the link work.'}
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className={styles.switchInput}
              checked={isPublic}
              disabled={busy}
              onChange={e => setTier(e.target.checked ? 'public' : 'private')}
            />
            <span className={styles.switchTrack} aria-hidden><span className={styles.switchKnob} /></span>
          </label>

          {visibility === 'friends' && (
            <button className={styles.textBtn} onClick={() => setTier('private')} disabled={busy}>
              Stop sharing with friends
            </button>
          )}

          {error && <div className={styles.error} role="alert">{error}</div>}

          <p className={styles.note}>
            Answers can quote your private notes and comments, so read it over first.
          </p>
          <details className={styles.details}>
            <summary>
              See what is shared · {turns.length} message{turns.length === 1 ? '' : 's'}
            </summary>
            <div className={styles.preview}>
              {turns.map(m => (
                <div key={m.id} className={m.role === 'user' ? styles.turnUser : styles.turnAssistant}>
                  <div className={styles.turnWho}>{m.role === 'user' ? 'You asked' : 'Answer'}</div>
                  {/* Plain text on purpose: this is for checking the words,
                      and rendered markdown invites skimming. */}
                  <div className={styles.turnBody}>{m.body}</div>
                </div>
              ))}
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
