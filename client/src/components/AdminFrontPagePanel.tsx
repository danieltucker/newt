import { useEffect, useMemo, useState } from 'react';
import { apiGet, apiPut, apiErrorText } from '../services/api';
import adminStyles from '../pages/AdminPage.module.css';
import styles from './AdminFrontPagePanel.module.css';

// Admin → System → Front page. Which suggested-directory feeds the signed-out
// front page shows. Only directory entries can be picked (the server refuses
// anything else; see routes/adminFrontPage), so this is the directory with a
// switch on each row, grouped as the directory groups it.
//
// No picks means the front page uses the whole directory, and the note at the
// top says which of the two is in effect, because "I switched everything off"
// and "the front page is empty" are not the same thing and an admin should not
// have to find that out by signing out.

interface Entry {
  name: string;
  url: string;
  site: string;
  category: string;
  blurb: string;
  frontPage: boolean;
  blocked: boolean;
}

interface Listing {
  categories: { name: string; color: string }[];
  feeds: Entry[];
  curated: boolean;
}

export default function AdminFrontPagePanel() {
  const [data, setData] = useState<Listing | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    apiGet<Listing>('/api/v1/admin/front-page')
      .then(setData)
      .catch(e => setError(apiErrorText(e, 'Could not load the directory')));
  }, []);

  const groups = useMemo(() => {
    if (!data) return [];
    return data.categories
      .map(c => ({ ...c, feeds: data.feeds.filter(f => f.category === c.name) }))
      .filter(g => g.feeds.length > 0);
  }, [data]);

  async function toggle(entry: Entry) {
    setBusy(entry.url);
    setError('');
    try {
      await apiPut('/api/v1/admin/front-page', { url: entry.url, frontPage: !entry.frontPage });
      setData(prev => {
        if (!prev) return prev;
        const feeds = prev.feeds.map(f => f.url === entry.url ? { ...f, frontPage: !f.frontPage } : f);
        return { ...prev, feeds, curated: feeds.some(f => f.frontPage && !f.blocked) };
      });
    } catch (e) {
      setError(apiErrorText(e, 'Could not change that feed'));
    } finally {
      setBusy(null);
    }
  }

  if (!data) {
    return (
      <div className={adminStyles.body}>
        <div className={adminStyles.emptyResult}>{error || 'Loading…'}</div>
      </div>
    );
  }

  const picked = data.feeds.filter(f => f.frontPage && !f.blocked).length;

  return (
    <div className={adminStyles.body}>
      <p className={styles.lede}>
        {data.curated
          ? <>The signed-out front page shows the newest from <strong>{picked}</strong> {picked === 1 ? 'feed' : 'feeds'} picked here.</>
          : <>Nothing is picked, so the signed-out front page draws on the <strong>whole directory</strong>. Pick feeds here to choose what leads it.</>}
        {' '}Changes show on the front page straight away.
      </p>
      {error && <div className={styles.error} role="alert">{error}</div>}

      {groups.map(g => (
        <section key={g.name}>
          <div className={adminStyles.sectionTitle}>
            <span className={styles.dot} style={{ background: g.color }} aria-hidden />
            {g.name}
            <span className={adminStyles.sectionNote}>
              {g.feeds.filter(f => f.frontPage).length} of {g.feeds.length} on the front page
            </span>
          </div>
          <ul className={styles.list}>
            {g.feeds.map(f => (
              <li key={f.url} className={styles.row}>
                <div className={styles.text}>
                  <span className={styles.name}>
                    {f.name}
                    {f.blocked && (
                      <span className={styles.blocked} title="This host is on the blocklist, so the front page leaves it out even when it is picked">
                        Blocked
                      </span>
                    )}
                  </span>
                  <span className={styles.blurb}>{f.blurb}</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={f.frontPage}
                  aria-label={`${f.name} on the front page`}
                  className={`${styles.toggle} ${f.frontPage ? styles.toggleOn : ''}`}
                  disabled={busy === f.url}
                  onClick={() => toggle(f)}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
