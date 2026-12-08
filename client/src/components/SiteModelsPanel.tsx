import { useEffect, useState, useCallback } from 'react';
import {
  SiteModel, SiteModelList, SiteModelDraft, PrivateHost,
  fetchSiteModels, createSiteModel, updateSiteModel, deleteSiteModel,
  probeModels, testSiteModel, addPrivateHost, removePrivateHost,
} from '../services/siteModels';
import { apiErrorText } from '../services/api';
import styles from './SiteModelsPanel.module.css';

/**
 * Admin → AI → Models. The endpoints the instance writes with.
 *
 * The screen has two jobs beyond CRUD: making the **private-host rule** legible
 * before it bites, and being where that rule's list is managed. An admin typing
 * a LAN address needs to know, at that moment, whether the host is allowlisted —
 * not after saving a row that looks fine and failing at the first generation
 * days later. So the allowlist is printed next to the URL field, the server
 * re-checks on save and returns the same explanation, and the section at the
 * bottom is where a missing host gets added — it takes effect at once — or
 * removed. Entries that came from the server's environment are shown but are
 * not removable here; the merge, and the guardrails around it, are in
 * lib/llm/privateHosts.ts.
 */

const EMPTY: SiteModelDraft = { label: '', baseUrl: '', model: '', apiKey: '', isDefault: false };

/** A private address by inspection, for a hint shown before any request. */
function looksPrivate(url: string): string | null {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1)/.test(host)) return host;
    // A bare name with no dot is a container or LAN hostname, never public DNS.
    if (!host.includes('.')) return host;
    return null;
  } catch {
    return null;
  }
}

/** "Dec 8" for the allowlist's added date. */
function addedOn(iso: string): string {
  return new Date(iso).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export default function SiteModelsPanel({ onChanged }: { onChanged?: () => void }) {
  const [data, setData] = useState<SiteModelList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [draft, setDraft] = useState<SiteModelDraft>(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [found, setFound] = useState<string[] | null>(null);
  // Typing a name even though the box reported a list. Not persisted: it is a
  // per-edit choice, and defaulting back to the list on the next open is right
  // — the list is the answer nearly every time.
  const [freeText, setFreeText] = useState(false);
  const [probing, setProbing] = useState(false);

  // The private-host allowlist section: a host being typed, its optional note,
  // and the two busy/confirm states the list's buttons use.
  const [hostDraft, setHostDraft] = useState('');
  const [hostNote, setHostNote] = useState('');
  const [addingHost, setAddingHost] = useState(false);
  const [confirmHost, setConfirmHost] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchSiteModels());
      setError('');
    } catch (e) {
      setError(apiErrorText(e, 'Could not load site models.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  function reset() {
    setDraft(EMPTY);
    setEditingId(null);
    setShowForm(false);
    setFound(null);
    setFreeText(false);
  }

  async function probe() {
    if (!draft.baseUrl) return;
    setProbing(true);
    setError('');
    try {
      const { models } = await probeModels(draft.baseUrl, draft.apiKey || undefined);
      setFound(models);
      // A fresh list supersedes a previous decision to type one out.
      setFreeText(false);
      if (models.length === 0) setNotice('That endpoint reported no models. Pull one first.');
    } catch (e) {
      setError(apiErrorText(e, 'Could not read the model list.'));
    } finally {
      setProbing(false);
    }
  }

  async function save() {
    setSaving(true);
    setError('');
    try {
      if (editingId) {
        // An omitted apiKey leaves the stored one alone; only send it when the
        // admin actually typed something, or the key would be cleared on every
        // unrelated edit.
        const patch: SiteModelDraft = { ...draft };
        if (!patch.apiKey) delete patch.apiKey;
        const updated = await updateSiteModel(editingId, patch);
        setNotice(`Saved ${updated.label || updated.baseUrl}.`);
      } else {
        const created = await createSiteModel(draft);
        setNotice(`Added ${created.label || created.baseUrl}.`);
      }
      reset();
      await load();
      onChanged?.();
    } catch (e) {
      setError(apiErrorText(e, 'Could not save that endpoint.'));
    } finally {
      setSaving(false);
    }
  }

  function startEdit(m: SiteModel) {
    setEditingId(m.id);
    // apiKey deliberately blank: the server never sends it back, and prefilling
    // dots would invite an edit that silently rewrites the key with the dots.
    setDraft({ label: m.label, baseUrl: m.baseUrl, model: m.model, apiKey: '', isDefault: m.isDefault });
    setFound(null);
    setFreeText(false);
    setShowForm(true);
  }

  async function act(id: string, fn: () => Promise<unknown>, message?: string) {
    setBusyId(id);
    setError('');
    try {
      await fn();
      if (message) setNotice(message);
      await load();
      onChanged?.();
    } catch (e) {
      setError(apiErrorText(e, 'That did not work.'));
    } finally {
      setBusyId(null);
    }
  }

  async function runTest(m: SiteModel) {
    setBusyId(m.id);
    setError('');
    try {
      const { durationMs, reply } = await testSiteModel(m.id);
      // The duration is the useful half: a cold model on a GPU takes tens of
      // seconds to load, and knowing that is the point of the button.
      setNotice(`${m.label || m.baseUrl} answered in ${(durationMs / 1000).toFixed(1)}s — “${reply}”`);
    } catch (e) {
      setError(apiErrorText(e, 'That endpoint did not answer.'));
    } finally {
      setBusyId(null);
    }
  }

  async function addHost() {
    const host = hostDraft.trim();
    if (!host) return;
    setAddingHost(true);
    setError('');
    try {
      const { privateHosts } = await addPrivateHost(host, hostNote.trim() || undefined);
      setData(d => (d ? { ...d, privateHosts } : d));
      setHostDraft('');
      setHostNote('');
      setNotice('That host is allowlisted. Endpoints using it will work right away.');
    } catch (e) {
      setError(apiErrorText(e, 'Could not allowlist that host.'));
    } finally {
      setAddingHost(false);
    }
  }

  async function removeHost(host: string) {
    setBusyId(`host:${host}`);
    setError('');
    try {
      const { privateHosts } = await removePrivateHost(host);
      setData(d => (d ? { ...d, privateHosts } : d));
      setConfirmHost(null);
      setNotice(`${host} is no longer allowlisted.`);
    } catch (e) {
      setError(apiErrorText(e, 'Could not remove that host.'));
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <div className={styles.empty}>Loading…</div>;

  const privateHost = draft.baseUrl ? looksPrivate(draft.baseUrl) : null;
  const hosts: PrivateHost[] = data?.privateHosts ?? [];
  const hostAllowed = privateHost ? hosts.some(h => h.host === privateHost) : true;

  return (
    <div className={styles.wrap}>
      {error && <div className={styles.error}>{error}</div>}
      {notice && (
        <div className={styles.notice}>
          {notice}
          <button className={styles.noticeDismiss} onClick={() => setNotice('')} aria-label="Dismiss">✕</button>
        </div>
      )}

      <p className={styles.blurb}>
        Endpoints the instance generates with. These are paid for by you, not by the account
        using them, and are used only by the instance’s AI tasks — everyone’s research and proofreading
        still runs on their own key.
      </p>

      {data?.env && data.models.length === 0 && (
        <div className={styles.envNote}>
          Currently using the endpoint from the server’s environment:{' '}
          <code>{data.env.model}</code> at <code>{data.env.baseUrl}</code>.
          Adding one below replaces it.
        </div>
      )}

      {!showForm && (
        <button className={styles.primary} onClick={() => { setDraft(EMPTY); setShowForm(true); }}>
          Add endpoint
        </button>
      )}

      {showForm && (
        <div className={styles.form}>
          <h4 className={styles.formTitle}>{editingId ? 'Edit endpoint' : 'Add endpoint'}</h4>

          <label className={styles.field}>
            <span className={styles.fieldLabel}>Name</span>
            <input
              className={styles.input}
              value={draft.label ?? ''}
              onChange={e => setDraft(d => ({ ...d, label: e.target.value }))}
              placeholder="3090 box"
            />
          </label>

          <label className={styles.field}>
            <span className={styles.fieldLabel}>Base URL</span>
            <input
              className={styles.input}
              value={draft.baseUrl ?? ''}
              onChange={e => { setDraft(d => ({ ...d, baseUrl: e.target.value })); setFound(null); }}
              placeholder="http://ollama:11434/v1"
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
            />
            {/* The rule, said where it applies rather than in a help page. */}
            {privateHost && (
              <span className={hostAllowed ? styles.fieldHint : styles.fieldWarn}>
                {hostAllowed
                  ? `“${privateHost}” is a private address, and is allowlisted on this server.`
                  : `“${privateHost}” is a private address and is not allowlisted, so this will be refused. ` +
                    `Add it under Private hosts below — it takes effect at once. ` +
                    (hosts.length ? `Currently allowed: ${hosts.map(h => h.host).join(', ')}.` : 'Nothing is allowed yet.')}
              </span>
            )}
          </label>

          <label className={styles.field}>
            <span className={styles.fieldLabel}>API key</span>
            <input
              className={styles.input}
              type="password"
              value={draft.apiKey ?? ''}
              onChange={e => setDraft(d => ({ ...d, apiKey: e.target.value }))}
              placeholder={editingId ? 'Leave blank to keep the stored key' : 'Leave blank — a local Ollama has no auth'}
              autoComplete="new-password"
            />
          </label>

          <label className={styles.field}>
            <span className={styles.fieldLabel}>Model</span>
            <div className={styles.modelRow}>
              {/* A real <select> once the endpoint has been asked, not a
                  datalist on a text box.

                  The datalist this replaces did not work: a browser offers its
                  own autofill list on a text input, that list wins, and what
                  opened on click was saved form history rather than the models
                  the box reported. ModelPicker had already learned the same
                  thing for the user-facing picker — its doc block records the
                  first version being exactly this control — and this panel was
                  simply never brought across.

                  A select also states the thing a datalist hides: these options
                  came off the box, so a name that is not among them is a name
                  it does not serve. */}
              {found && found.length > 0 && !freeText ? (
                <select
                  className={styles.input}
                  value={found.includes(draft.model ?? '') ? (draft.model ?? '') : ''}
                  onChange={e => setDraft(d => ({ ...d, model: e.target.value }))}
                >
                  <option value="" disabled>Choose a model…</option>
                  {found.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
              ) : (
                <input
                  className={styles.input}
                  value={draft.model ?? ''}
                  onChange={e => setDraft(d => ({ ...d, model: e.target.value }))}
                  placeholder="qwen3:30b-a3b"
                  spellCheck={false}
                  // Without this the browser's saved-value dropdown covers the
                  // field, which is the bug that took the datalist out.
                  autoComplete="off"
                />
              )}
              <button
                className={styles.secondary}
                onClick={() => void probe()}
                disabled={!draft.baseUrl || probing}
                title="Ask the endpoint which models it serves"
              >
                {probing ? 'Asking…' : 'List models'}
              </button>
            </div>

            {/* The escape hatch stays, for the same reason ModelPicker keeps
                one: a model pulled onto the box a minute ago should be usable
                without re-probing, and a name Newt has never seen is not an
                error — SiteModel.model is free text on purpose. */}
            {found && found.length > 0 && (
              <span className={styles.fieldHint}>
                {found.length} model{found.length === 1 ? '' : 's'} on that endpoint.{' '}
                <button
                  type="button"
                  className={styles.linkBtn}
                  onClick={() => setFreeText(f => !f)}
                >
                  {freeText ? 'Choose from the list' : 'Type a name instead'}
                </button>
              </span>
            )}
          </label>

          <label className={styles.check}>
            <input
              type="checkbox"
              checked={draft.isDefault ?? false}
              onChange={e => setDraft(d => ({ ...d, isDefault: e.target.checked }))}
            />
            <span>Use this by default for every task</span>
          </label>

          <div className={styles.formActions}>
            <button className={styles.primary} onClick={() => void save()} disabled={saving || !draft.baseUrl || !draft.model}>
              {saving ? 'Saving…' : editingId ? 'Save' : 'Add'}
            </button>
            <button className={styles.secondary} onClick={reset} disabled={saving}>Cancel</button>
          </div>
        </div>
      )}

      {data && data.models.length === 0 ? (
        <div className={styles.empty}>No endpoints yet.</div>
      ) : (
        <ul className={styles.list}>
          {data?.models.map(m => (
            <li key={m.id} className={`${styles.item} ${m.enabled ? '' : styles.itemOff}`}>
              <div className={styles.itemHead}>
                <span className={styles.name}>{m.label || m.baseUrl}</span>
                {m.isDefault && <span className={styles.tag}>Default</span>}
                {!m.enabled && <span className={styles.tagMuted}>Disabled</span>}
              </div>
              <div className={styles.meta}><code>{m.model}</code> at <code>{m.baseUrl}</code></div>
              <div className={styles.meta}>
                {m.keyLast4 ? `Key ending ${m.keyLast4}` : 'No key'}
                {m.createdBy && <> · added by {m.createdBy}</>}
              </div>

              {confirmId === m.id ? (
                <div className={styles.confirm}>
                  <span>
                    Remove <strong>{m.label || m.baseUrl}</strong>? Tasks using it fall back to
                    the default. Its usage history is kept.
                  </span>
                  <div className={styles.itemActions}>
                    <button
                      className={styles.danger}
                      disabled={busyId === m.id}
                      onClick={() => void act(m.id, async () => {
                        const { tasksAffected } = await deleteSiteModel(m.id);
                        setConfirmId(null);
                        setNotice(tasksAffected > 0
                          ? `Removed. ${tasksAffected} task${tasksAffected === 1 ? '' : 's'} moved to the default.`
                          : 'Removed.');
                      })}
                    >
                      Remove
                    </button>
                    <button className={styles.secondary} onClick={() => setConfirmId(null)}>Keep</button>
                  </div>
                </div>
              ) : (
                <div className={styles.itemActions}>
                  <button className={styles.secondary} onClick={() => void runTest(m)} disabled={busyId === m.id}>
                    {busyId === m.id ? 'Testing…' : 'Test'}
                  </button>
                  <button className={styles.secondary} onClick={() => startEdit(m)}>Edit</button>
                  {!m.isDefault && m.enabled && (
                    <button
                      className={styles.secondary}
                      disabled={busyId === m.id}
                      onClick={() => void act(m.id, () => updateSiteModel(m.id, { isDefault: true }), 'Default changed.')}
                    >
                      Make default
                    </button>
                  )}
                  <button
                    className={styles.secondary}
                    disabled={busyId === m.id}
                    onClick={() => void act(m.id, () => updateSiteModel(m.id, { enabled: !m.enabled }))}
                  >
                    {m.enabled ? 'Disable' : 'Enable'}
                  </button>
                  <button className={styles.dangerGhost} onClick={() => setConfirmId(m.id)}>Remove</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* The allowlist, where it is managed and not only explained. */}
      <section className={styles.hostsSection}>
        <h4 className={styles.formTitle}>Private hosts</h4>
        <p className={styles.fieldHint}>
          Addresses inside your network that the instance’s model calls may reach — an Ollama box,
          a container on the compose network. Exact hosts only: no port, no path, no wildcard.
          Adding one takes effect at once and is recorded in the audit log — which cuts both ways:
          anyone with admin access can point Newt’s model traffic at your network, and the log is
          where that stays reviewable.
        </p>

        {hosts.length > 0 ? (
          <ul className={styles.list}>
            {hosts.map(h => (
              <li key={h.host} className={styles.item}>
                <div className={styles.itemHead}>
                  <code>{h.host}</code>
                  {h.source === 'env' ? (
                    <span
                      className={styles.tagMuted}
                      title="Set in the server’s environment. Change it there and restart the server."
                    >
                      Environment
                    </span>
                  ) : (
                    <span className={styles.tag} title="Added in this panel. Takes effect at once.">Panel</span>
                  )}
                </div>
                {h.source === 'panel' && (
                  <div className={styles.meta}>
                    {h.note || 'No note'}
                    {h.addedAt ? <> · added {addedOn(h.addedAt)}</> : null}
                  </div>
                )}
                {h.source === 'panel' && (confirmHost === h.host ? (
                  <div className={styles.confirm}>
                    <span>
                      Remove <strong>{h.host}</strong>? Endpoints using it will be refused until it is allowed again.
                    </span>
                    <div className={styles.itemActions}>
                      <button
                        className={styles.danger}
                        disabled={busyId !== null}
                        onClick={() => void removeHost(h.host)}
                      >
                        Remove
                      </button>
                      <button className={styles.secondary} onClick={() => setConfirmHost(null)}>Keep</button>
                    </div>
                  </div>
                ) : (
                  <div className={styles.itemActions}>
                    <button className={styles.dangerGhost} onClick={() => setConfirmHost(h.host)}>Remove</button>
                  </div>
                ))}
              </li>
            ))}
          </ul>
        ) : (
          <div className={styles.meta}>Nothing is allowlisted yet. Public endpoints need nothing here.</div>
        )}

        <div className={styles.hostAdd}>
          <input
            className={styles.input}
            value={hostDraft}
            onChange={e => setHostDraft(e.target.value)}
            placeholder="ollama or 192.168.1.50"
            aria-label="Host to allowlist"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void addHost(); } }}
          />
          <input
            className={styles.input}
            value={hostNote}
            onChange={e => setHostNote(e.target.value)}
            placeholder="Note — what the box is (optional)"
            aria-label="Note for the host"
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void addHost(); } }}
          />
          <button
            className={styles.primary}
            onClick={() => void addHost()}
            disabled={addingHost || !hostDraft.trim()}
          >
            {addingHost ? 'Adding…' : 'Allowlist'}
          </button>
        </div>
      </section>
    </div>
  );
}
