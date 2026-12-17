import { useState, useEffect, useCallback } from 'react';
import { apiErrorText } from '../services/api';
import { fetchSiteModels, type SiteModel } from '../services/siteModels';
import {
  type Persona, type PersonaLastRun, type PersonaList, type PersonaDraft,
  fetchPersonas, createPersona, updatePersona, deletePersona, generatePersona,
} from '../services/personas';
import styles from './AiTasksPanel.module.css';

/**
 * Admin → AI → Personas: the accounts the instance runs, so a site can show
 * new visitors how it works instead of showing them an empty room.
 *
 * This is the panel v1.28.0 deleted, for the reasons recorded on the Persona
 * model in schema.prisma — brought back on the operator's decision of
 * 2026-12-17, with the badge question settled there too. The shape follows the
 * rest of this screen: a row per persona with its pace and what it has written,
 * a form that owns one persona's whole configuration, and a Comment / Ask /
 * Post button per row as the manual path around the nightly roll.
 */

export default function PersonasPanel() {
  const [data, setData] = useState<PersonaList | null>(null);
  const [models, setModels] = useState<SiteModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      // The model list rides along because the form's endpoint picker needs
      // it; both are admin reads of the same screen's subject matter.
      const [list, siteModels] = await Promise.all([fetchPersonas(), fetchSiteModels()]);
      setData(list);
      setModels(siteModels.models);
      setError('');
    } catch (e) {
      setError(apiErrorText(e, 'Could not load personas.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  if (loading) return <div className={styles.empty}>Loading…</div>;
  if (!data) {
    return (
      <div className={styles.empty}>
        {error || 'Personas are unavailable.'}{' '}
        <button type="button" className={styles.linkBtn} onClick={() => { setLoading(true); void reload(); }}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <>
      <div className={styles.sectionTitle}>
        Personas
        <span className={styles.sectionNote}>
          {data.personas.length} configured
        </span>
      </div>
      <div className={styles.sectionNote}>
        Accounts the instance runs, so the site shows visitors how it works. Each one follows
        the sites you pick and writes at the pace you set — comments on their articles, asks it
        shares, posts on its own profile. A daily pass spreads the pace across the week.
      </div>

      {error && <div className={styles.error}>{error}</div>}
      {notice && (
        <div className={styles.notice}>
          {notice}
          <button type="button" className={styles.noticeDismiss} onClick={() => setNotice('')} aria-label="Dismiss">✕</button>
        </div>
      )}
      {!data.siteModelConfigured && (
        <div className={styles.notice}>
          No site model is configured, so a persona cannot write yet. Add an endpoint under <strong>Models</strong>.
        </div>
      )}

      <div className={styles.actions}>
        <button type="button" className={styles.addBtn} onClick={() => setCreating(true)}>
          Add persona
        </button>
      </div>

      {creating && (
        <PersonaForm
          directory={data.directory}
          models={models}
          onCancel={() => setCreating(false)}
          onSaved={async message => {
            setCreating(false);
            setNotice(message);
            await reload();
          }}
        />
      )}

      {data.personas.length === 0 && !creating && (
        <div className={styles.empty}>
          No personas yet. One is a name, a personality and a pace — it will join discussions,
          ask questions and write posts from the sites you give it, so a new visitor sees a site
          at work rather than a site at rest.
        </div>
      )}

      {data.personas.map(persona => (
        editing === persona.id ? (
          <PersonaForm
            key={persona.id}
            persona={persona}
            directory={data.directory}
            models={models}
            onCancel={() => setEditing(null)}
            onSaved={async message => {
              setEditing(null);
              setNotice(message);
              await reload();
            }}
          />
        ) : (
          <PersonaRow
            key={persona.id}
            persona={persona}
            configured={data.siteModelConfigured}
            onEdit={() => setEditing(persona.id)}
            onNotice={setNotice}
            onChanged={reload}
            onError={setError}
          />
        )
      ))}
    </>
  );
}

// ── One persona ──────────────────────────────────────────────────────────────

function paceSummary(p: Persona): string {
  const parts: string[] = [];
  if (p.commentsPerWeek > 0) parts.push(`${p.commentsPerWeek} comment${p.commentsPerWeek === 1 ? '' : 's'}`);
  if (p.asksPerWeek > 0) parts.push(`${p.asksPerWeek} ask${p.asksPerWeek === 1 ? '' : 's'}`);
  if (p.postsPerWeek > 0) parts.push(`${p.postsPerWeek} post${p.postsPerWeek === 1 ? '' : 's'}`);
  return parts.length > 0 ? parts.join(' · ') + ' per week' : 'no targets set';
}

/** What a run landed, in the words the pace summary already uses. */
function runSummary(r: PersonaLastRun): string {
  const parts: string[] = [];
  if (r.comments > 0) parts.push(`${r.comments} comment${r.comments === 1 ? '' : 's'}`);
  if (r.asks > 0) parts.push(`${r.asks} ask${r.asks === 1 ? '' : 's'}`);
  if (r.posts > 0) parts.push(`${r.posts} post${r.posts === 1 ? '' : 's'}`);
  return parts.length > 0 ? `wrote ${parts.join(', ')}` : 'wrote nothing';
}

function ago(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function PersonaRow({ persona, configured, onEdit, onNotice, onChanged, onError }: {
  persona: Persona;
  configured: boolean;
  onEdit: () => void;
  onNotice: (message: string) => void;
  onChanged: () => Promise<void> | void;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  // Which kind is in flight, so its own button says so while the others stay
  // pressable-looking but disabled.
  const [busyKind, setBusyKind] = useState<'comment' | 'ask' | 'post' | null>(null);

  async function generate(kind: 'comment' | 'ask' | 'post') {
    setBusy(true);
    setBusyKind(kind);
    try {
      const result = await generatePersona(persona.id, [kind]);
      const parts: string[] = [];
      if (result.comments > 0) parts.push(`${result.comments} comment${result.comments === 1 ? '' : 's'}`);
      if (result.asks > 0) parts.push(`${result.asks} ask${result.asks === 1 ? '' : 's'}`);
      if (result.posts > 0) parts.push(`${result.posts} post${result.posts === 1 ? '' : 's'}`);
      onNotice(parts.length > 0
        ? `${persona.displayName} wrote ${parts.join(', ')}.`
        : `Nothing landed: ${result.notes.join('; ')}`);
      await onChanged();
    } catch (e) {
      onError(apiErrorText(e, 'Generation failed.'));
    } finally {
      setBusy(false);
      setBusyKind(null);
    }
  }

  async function toggle() {
    setBusy(true);
    try {
      await updatePersona(persona.id, { enabled: !persona.enabled });
      await onChanged();
    } catch (e) {
      onError(apiErrorText(e, 'Could not change that persona.'));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    // Destructive in the truest sense on this screen: the account goes, and
    // everything it wrote goes with it. The confirm says so before the click.
    if (!confirm(`Delete ${persona.displayName}? The account and everything it wrote — comments, asks and posts — are deleted with it.`)) return;
    setBusy(true);
    try {
      await deletePersona(persona.id);
      await onChanged();
    } catch (e) {
      onError(apiErrorText(e, 'Could not delete that persona.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.row}>
      <div className={styles.rowHead}>
        <span className={styles.label}>{persona.displayName}</span>
        <span className={styles.model}>@{persona.username}</span>
        {!persona.enabled && <span className={styles.paused}>paused</span>}
        <span className={styles.model}>{persona.siteModel?.model ?? 'site default'}</span>
      </div>

      <div className={styles.triggers}>
        {paceSummary(persona)} · {persona.sites.length} site{persona.sites.length === 1 ? '' : 's'} ·
        {' '}wrote {persona.counts.comments} comment{persona.counts.comments === 1 ? '' : 's'},{' '}
        {persona.counts.asks} ask{persona.counts.asks === 1 ? '' : 's'},{' '}
        {persona.counts.posts} post{persona.counts.posts === 1 ? '' : 's'}
      </div>

      {/* The last run, so "is it working?" is answered here rather than by
          pressing Generate and watching. A failed run says why in the same
          line — the error the engine recorded, not a generic failure. */}
      <div className={`${styles.hint} ${persona.lastRun?.failed ? styles.status_failed : ''}`}>
        {persona.lastRun
          ? persona.lastRun.failed
            ? `last run failed ${ago(persona.lastRun.createdAt)} · ${persona.lastRun.error}`
            : `last run ${ago(persona.lastRun.createdAt)} · ${persona.lastRun.origin === 'manual' ? 'manual' : 'scheduled'} · ${runSummary(persona.lastRun)}` +
              (persona.lastRun.notes ? ` · ${persona.lastRun.notes}` : '')
          : 'has not run yet'}
      </div>

      {persona.personality && (
        <div className={styles.hint}>{persona.personality.length > 160
          ? `${persona.personality.slice(0, 160).trimEnd()}…`
          : persona.personality}</div>
      )}

      <div className={styles.rowActions}>
        {/* One button per kind, because the kinds are what an operator wants
            to summon: "write a comment today" is a different intent from
            "write everything you can". The targets do not gate these — they
            govern the scheduled pace, and an explicit press is intent. */}
        {(['comment', 'ask', 'post'] as const).map(kind => (
          <button
            key={kind}
            type="button"
            className={styles.btn}
            onClick={() => generate(kind)}
            disabled={busy || !configured}
            title={configured ? `Write one ${kind} now` : 'No site model is configured'}
          >
            {busyKind === kind ? 'Writing…' : kind[0].toUpperCase() + kind.slice(1)}
          </button>
        ))}
        <button type="button" className={styles.btn} onClick={onEdit} disabled={busy}>Edit</button>
        <button type="button" className={styles.btn} onClick={toggle} disabled={busy}>
          {persona.enabled ? 'Pause' : 'Resume'}
        </button>
        <button type="button" className={`${styles.btn} ${styles.danger}`} onClick={remove} disabled={busy}>
          Delete
        </button>
      </div>
    </div>
  );
}

// ── The form ─────────────────────────────────────────────────────────────────

interface DirectoryEntry { name: string; url: string; site: string; category: string }

function PersonaForm({ persona, directory, models, onCancel, onSaved }: {
  /** Absent when creating. */
  persona?: Persona;
  directory: DirectoryEntry[];
  models: SiteModel[];
  onCancel: () => void;
  onSaved: (message: string) => Promise<void> | void;
}) {
  const [firstName, setFirstName] = useState(persona?.firstName ?? '');
  const [lastName, setLastName] = useState(persona?.lastName ?? '');
  const [personality, setPersonality] = useState(persona?.personality ?? '');
  const [comments, setComments] = useState(String(persona?.commentsPerWeek ?? 3));
  const [asks, setAsks] = useState(String(persona?.asksPerWeek ?? 1));
  const [posts, setPosts] = useState(String(persona?.postsPerWeek ?? 0));
  const [sites, setSites] = useState<Set<string>>(new Set(persona?.sites.map(s => s.url) ?? []));
  const [siteFilter, setSiteFilter] = useState('');
  const [siteModelId, setSiteModelId] = useState(persona?.siteModelId ?? '');
  const [enabled, setEnabled] = useState(persona?.enabled ?? true);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const needle = siteFilter.trim().toLowerCase();
  const shown = needle
    ? directory.filter(d => d.name.toLowerCase().includes(needle) || d.site.includes(needle))
    : directory;

  function toggleSite(url: string) {
    setSites(prev => {
      const next = new Set(prev);
      if (next.has(url)) next.delete(url); else next.add(url);
      return next;
    });
  }

  async function save() {
    if (!firstName.trim()) {
      setFormError('A persona needs a first name.');
      return;
    }
    const draft: PersonaDraft = {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      personality,
      commentsPerWeek: Number(comments) || 0,
      asksPerWeek: Number(asks) || 0,
      postsPerWeek: Number(posts) || 0,
      sites: [...sites],
      siteModelId: siteModelId || null,
      enabled,
    };
    setBusy(true);
    setFormError('');
    try {
      if (persona) {
        const { changed } = await updatePersona(persona.id, draft);
        await onSaved(changed.length > 0 ? `Saved ${persona.displayName}.` : `${persona.displayName} was already like that.`);
      } else {
        await createPersona(draft);
        await onSaved(`${firstName.trim()} can start writing on the next pass — or ask it to write right away from their row (Comment, Ask or Post).`);
      }
    } catch (e) {
      setFormError(apiErrorText(e, 'Could not save the persona.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.form}>
      <div className={styles.field}>
        <label className={styles.fieldLabel} htmlFor="persona-first">First name</label>
        <input id="persona-first" className={styles.input} value={firstName}
          onChange={e => setFirstName(e.target.value)} maxLength={40} autoFocus />
      </div>
      <div className={styles.field}>
        <label className={styles.fieldLabel} htmlFor="persona-last">Last name</label>
        <input id="persona-last" className={styles.input} value={lastName}
          onChange={e => setLastName(e.target.value)} maxLength={40} />
      </div>

      <div className={styles.field}>
        <label className={styles.fieldLabel} htmlFor="persona-personality">Personality</label>
        <textarea id="persona-personality" className={styles.textarea} rows={5} value={personality}
          onChange={e => setPersonality(e.target.value)} maxLength={4000}
          placeholder={'Who they are and how they write — what they care about, what they find funny, how long they run on. Plain text; the instance appends its own rules after whatever you write here.'} />
        <span className={styles.hint}>
          The personality is the prompt. Leave it empty for the default voice: a curious, good-humoured reader.
        </span>
      </div>

      <fieldset className={styles.fieldset}>
        <legend className={styles.fieldLabel}>Pace — per week</legend>
        <div className={styles.field}>
          <label className={styles.fieldLabel} htmlFor="persona-comments">Comments on articles</label>
          <input id="persona-comments" className={styles.num} type="number" min={0} max={28}
            value={comments} onChange={e => setComments(e.target.value)} />
        </div>
        <div className={styles.field}>
          <label className={styles.fieldLabel} htmlFor="persona-asks">Asks it shares</label>
          <input id="persona-asks" className={styles.num} type="number" min={0} max={28}
            value={asks} onChange={e => setAsks(e.target.value)} />
        </div>
        <div className={styles.field}>
          <label className={styles.fieldLabel} htmlFor="persona-posts">Posts on its profile</label>
          <input id="persona-posts" className={styles.num} type="number" min={0} max={28}
            value={posts} onChange={e => setPosts(e.target.value)} />
        </div>
        <span className={styles.hint}>
          Zero switches a kind off. The daily pass spreads these across the week, so nothing
          arrives all at one hour.
        </span>
      </fieldset>

      <div className={styles.field}>
        <label className={styles.fieldLabel} htmlFor="persona-sites-filter">
          Sites it follows <span className={styles.hint}>({sites.size} selected)</span>
        </label>
        <input id="persona-sites-filter" className={styles.input} value={siteFilter}
          onChange={e => setSiteFilter(e.target.value)} placeholder="Filter by name…" />
        <div className={styles.siteList}>
          {shown.map(entry => (
            <label key={entry.url} className={styles.check}>
              <input type="checkbox" checked={sites.has(entry.url)} onChange={() => toggleSite(entry.url)} />
              {entry.name} <span className={styles.hint}>{entry.category}</span>
            </label>
          ))}
          {shown.length === 0 && <span className={styles.hint}>No site matches “{siteFilter}”.</span>}
        </div>
        <span className={styles.hint}>
          From the suggested directory only — a persona never pulls an arbitrary URL into the
          instance's polling.
        </span>
      </div>

      <div className={styles.field}>
        <label className={styles.fieldLabel} htmlFor="persona-model">Writes with</label>
        <select id="persona-model" className={styles.select} value={siteModelId}
          onChange={e => setSiteModelId(e.target.value)}>
          <option value="">Site default</option>
          {/* The assigned model stays listed even once it is disabled, marked
              as such: a controlled select whose value matches no option renders
              blank, and a blank select over a real assignment is how a persona
              quietly keeps writing through an endpoint nobody can see. */}
          {models
            .filter(m => m.enabled || m.id === siteModelId)
            .map(m => (
              <option key={m.id} value={m.id}>
                {m.label || m.baseUrl} · {m.model}{m.enabled ? '' : ' (disabled)'}
              </option>
            ))}
        </select>
      </div>

      <label className={styles.check}>
        <input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />
        Enabled — the daily pass writes for this persona
      </label>

      {formError && <div className={styles.error}>{formError}</div>}

      <div className={styles.formActions}>
        <button type="button" className={styles.btn} onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="button" className={styles.primary} onClick={save} disabled={busy}>
          {busy ? 'Saving…' : persona ? 'Save' : 'Create persona'}
        </button>
      </div>
    </div>
  );
}