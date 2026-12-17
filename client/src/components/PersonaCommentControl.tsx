import { useEffect, useState } from 'react';
import { apiErrorText, hasAccessToken } from '../services/api';
import { fetchPersonas, commentAsPersona, type Persona } from '../services/personas';
import styles from './CommentsPanel.module.css';

/**
 * The admin-only row inside a thread: pick a persona, press Comment, and the
 * instance writes a comment on *this* article as that account.
 *
 * Self-hiding by design. There is no prop threading admin identity down the
 * half-dozen surfaces that mount this panel — the modal, the post page, the
 * reading list — so the control asks instead: one fetch of the personas list,
 * which only an admin session can answer, and nothing draws when it is refused
 * or empty. A signed-out viewer never even makes the call (hasAccessToken),
 * and a non-admin's single 403 costs them one quiet request per thread open.
 *
 * The write itself goes through the admin route, not the comments route: a
 * persona's words are the operator's act, they land in the audit log, and they
 * must never look like the viewing admin typing.
 */
export default function PersonaCommentControl({ articleUrl, onWritten }: {
  articleUrl: string;
  /** Reread the thread after a successful write, so the comment appears. */
  onWritten: () => void;
}) {
  const [personas, setPersonas] = useState<Persona[] | null>(null);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!hasAccessToken()) { setPersonas([]); return; }
    let cancelled = false;
    fetchPersonas()
      .then(list => { if (!cancelled) setPersonas(list.personas); })
      // Refused or unreachable: hide rather than explain. An anonymous reader
      // should not be told about a control they cannot use, and a non-admin
      // should not be told about one they may become later without reloading.
      .catch(() => { if (!cancelled) setPersonas([]); });
    return () => { cancelled = true; };
  }, []);

  if (!personas || personas.length === 0) return null;

  const chosen = personas.find(p => p.id === selected) ?? personas[0];

  async function write() {
    setBusy(true);
    setMsg(null);
    try {
      const result = await commentAsPersona(chosen.id, articleUrl);
      if (result.comments > 0) {
        setMsg({ ok: true, text: `${chosen.displayName} joined the discussion.` });
        onWritten();
      } else {
        setMsg({ ok: false, text: result.notes.join('; ') || `${chosen.displayName} wrote nothing.` });
      }
    } catch (e) {
      setMsg({ ok: false, text: apiErrorText(e, 'Could not write that comment.') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.personaRow}>
      <label className={styles.personaLabel} htmlFor="persona-comment-select">Write as</label>
      <select
        id="persona-comment-select"
        className={styles.personaSelect}
        value={chosen.id}
        onChange={e => setSelected(e.target.value)}
        disabled={busy}
      >
        {personas.map(p => (
          <option key={p.id} value={p.id}>{p.displayName}</option>
        ))}
      </select>
      <button type="button" className={styles.promptBtn} onClick={write} disabled={busy}>
        {busy ? 'Writing…' : 'Comment'}
      </button>
      {msg && (
        <span className={msg.ok ? styles.personaOk : styles.statusError} role="status">{msg.text}</span>
      )}
    </div>
  );
}