import { useEffect, useRef, useState } from 'react';
import styles from './NotificationsModal.module.css';
import { useFriends } from '../hooks/useFriends';
import { AppNotification, PublicUser } from '../types';
import { notifActor, notifAction, notifText, relTime } from '../utils/notifications';
import CloseButton from './CloseButton';

// The bell's panel: one column, newest first. Friend *management* (who you know,
// who you've asked, who to add) moved onto your profile's Friends tab - what's
// left here is only the things that happened while you were away.
//
// Incoming friend requests stay, because they're the one notification you can
// act on without leaving: answering them here is the whole point of the badge.

interface Props {
  accessToken: string | null;
  notifications: AppNotification[];
  notifLoading: boolean;
  onLoadNotifications: () => void;
  onMarkAllRead: () => void;
  onClearAll: () => Promise<void>;
  onClearOne: (id: string) => void;
  onClose: () => void;
  onViewProfile?: (username: string) => void;
  // Open a report in the admin panel's moderation queue. Absent for anyone who
  // isn't an admin - they never receive a report alert in the first place.
  onOpenReport?: (reportId: string) => void;
}

function initialOf(name: string): string {
  return (name.trim()[0] ?? '?').toUpperCase();
}

function Avatar({ user, onView }: { user: PublicUser | null; onView?: (username: string) => void }) {
  const img = user?.avatar
    ? <img className={styles.avatar} src={user.avatar} alt="" />
    : <span className={styles.avatarFallback}>{initialOf(user?.displayName ?? '?')}</span>;
  if (!user || !onView) return img;
  return (
    <button type="button" className={styles.personBtn} onClick={() => onView(user.username)} title={`View @${user.username}`}>
      {img}
    </button>
  );
}

// "<name> replied to your comment", with the name as a link to their profile.
// The name is only a link when there's an actor to route to - a report notice
// carries none, and a deleted account leaves the fallback text.
function ActorLine({ notification: n, onView }: {
  notification: AppNotification;
  onView?: (username: string) => void;
}) {
  const who = notifActor(n);
  const action = notifAction(n.type);
  const linkable = n.actor && onView;
  return (
    <>
      {linkable
        ? (
          <button
            type="button"
            className={styles.nameBtn}
            onClick={() => onView!(n.actor!.username)}
            title={`View @${n.actor!.username}`}
          >
            <strong>{who}</strong>
          </button>
        )
        : <strong>{who}</strong>}
      {action && ` ${action}`}
    </>
  );
}

export default function NotificationsModal({
  accessToken, notifications, notifLoading, onLoadNotifications, onMarkAllRead, onClearAll, onClearOne, onClose, onViewProfile, onOpenReport,
}: Props) {
  const { requests, load, accept, decline } = useFriends(accessToken);
  const [clearFailed, setClearFailed] = useState(false);

  // Load the feed and the actionable requests on open; mark the feed seen.
  const markedRef = useRef(false);
  useEffect(() => {
    load();
    onLoadNotifications();
    if (!markedRef.current) { markedRef.current = true; setTimeout(onMarkAllRead, 400); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const incoming = requests.incoming;
  // Requests are rendered actionably above; don't also list them as plain text.
  const feed = notifications.filter(n => n.type !== 'friend_request');
  const empty = incoming.length === 0 && feed.length === 0;

  return (
    <div className={styles.backdrop} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={styles.card} onClick={e => e.stopPropagation()} role="dialog" aria-label="Notifications">
        <div className={styles.head}>
          <div className={styles.title}>Notifications</div>
          {/* Friend requests are not cleared: they wait for an answer, and the
              two buttons on each are how to give one. */}
          {feed.length > 0 && (
            <button
              type="button"
              className={styles.clearBtn}
              onClick={() => { setClearFailed(false); onClearAll().catch(() => setClearFailed(true)); }}
            >
              Clear all
            </button>
          )}
          <CloseButton onClick={onClose} />
        </div>
        {clearFailed && <div className={styles.clearError} role="alert">Those couldn't be cleared. Try again.</div>}

        <div className={styles.body}>
          {empty ? (
            <div className={styles.empty}>{notifLoading ? 'Loading…' : 'Nothing new right now.'}</div>
          ) : (
            <div className={styles.list}>
              {incoming.map(r => (
                <div key={r.id} className={styles.rowActionable}>
                  <Avatar user={r.user} onView={onViewProfile} />
                  <div className={styles.rowText}>
                    <div>
                      {onViewProfile
                        ? (
                          <button
                            type="button"
                            className={styles.nameBtn}
                            onClick={() => onViewProfile(r.user.username)}
                            title={`View @${r.user.username}`}
                          >
                            <strong>{r.user.displayName}</strong>
                          </button>
                        )
                        : <strong>{r.user.displayName}</strong>}
                      {' wants to be friends'}
                    </div>
                    <div className={styles.sub}>@{r.user.username} · {relTime(r.createdAt)}</div>
                  </div>
                  <div className={styles.rowBtns}>
                    <button className={styles.primaryBtn} onClick={() => accept(r.id)}>Accept</button>
                    <button className={styles.ghostBtn} onClick={() => decline(r.id)}>Decline</button>
                  </div>
                </div>
              ))}

              {feed.map(n => {
                const isComment = n.type === 'comment_reply' || n.type === 'friend_comment';
                // A report alert belongs in the moderation queue, not at the
                // reported content: the moderator needs the report - its
                // category, the reporter's note, the Uphold/Dismiss controls -
                // and the content is one click away from there. Everything else
                // links out to the article the comment sits on.
                const report = n.type === 'report_new' && n.reportId && onOpenReport ? n.reportId : null;
                // A failing-feed alert carries which feed and how many checks it
                // has missed in articleTitle, and the feed URL in articleUrl.
                // That detail is the whole content of the alert - "A feed is
                // failing to load" on its own says nothing actionable - so it
                // gets the same treatment an article link does.
                // The disabled alert carries exactly the same payload and needs
                // exactly the same treatment - it is the terminal state of the
                // failing one, and the feed URL is even more the point there.
                const failingFeed = (n.type === 'feed_failing' || n.type === 'feed_disabled')
                  && n.articleUrl ? n.articleUrl : null;
                return (
                  <div key={n.id} className={`${styles.row} ${n.read ? '' : styles.rowUnread}`}>
                    <Avatar user={n.actor} onView={onViewProfile} />
                    <div className={styles.rowText}>
                      {/* The name in the sentence is the obvious thing to click,
                          and it was the only unlinked mention of a person left
                          in the app - the avatar beside it already routed. */}
                      <div><ActorLine notification={n} onView={onViewProfile} /></div>
                      {/* A notice from the instance carries its whole message.
                          Plain text, rendered as text, so nothing in it is markup. */}
                      {n.type === 'system_notice' && n.body && (
                        <div className={styles.notice}>{n.body}</div>
                      )}
                      {report ? (
                        <button
                          className={styles.articleLink}
                          onClick={() => { onOpenReport!(report); onClose(); }}
                        >
                          {n.articleTitle || 'Open report'} →
                        </button>
                      ) : failingFeed ? (
                        <a className={styles.articleLink} href={failingFeed} target="_blank" rel="noopener noreferrer">
                          {n.articleTitle || failingFeed}
                        </a>
                      ) : isComment && n.articleUrl ? (
                        <a className={styles.articleLink} href={n.articleUrl} target="_blank" rel="noopener noreferrer">
                          {n.articleTitle || 'Open article'}
                        </a>
                      ) : null}
                      <div className={styles.sub}>{relTime(n.createdAt)}</div>
                    </div>
                    <button
                      type="button"
                      className={styles.rowClear}
                      onClick={() => onClearOne(n.id)}
                      aria-label={`Clear: ${notifText(n)}`}
                      title="Clear"
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                        <path d="M6 6l12 12M18 6L6 18" />
                      </svg>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
