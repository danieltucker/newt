import { apiGet, apiPost, apiPatch, apiDelete } from './api';

/**
 * The admin API for the instance's own model endpoints, and their usage history.
 *
 * All admin-only on the server. Note what never crosses this boundary: a stored
 * API key. `keyLast4` is the whole of the disclosure, exactly as with a user's
 * own credentials — the server cannot serve a key without decrypting one, and no
 * route does.
 */

export interface SiteModel {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  keyLast4: string;
  isDefault: boolean;
  enabled: boolean;
  createdAt: string;
  createdBy: string | null;
  source: 'db';
}

export interface PrivateHost {
  host: string;
  /**
   * 'env' entries came from OPERATOR_LLM_PRIVATE_HOSTS (or the legacy base
   * URL's host) on the server machine. They are shown so the admin can see
   * what is allowed, and are not removable here: the fix for one of those
   * belongs in the environment.
   */
  source: 'env' | 'panel';
  /** What the box is, for the next admin reading the list. '' when never set. */
  note: string;
  addedAt: string | null;
}

export interface SiteModelList {
  models: SiteModel[];
  /** The legacy OPERATOR_LLM_* endpoint, shown read-only. Null when unset. */
  env: { baseUrl: string; model: string } | null;
  /**
   * Hosts the server will accept at a private address: the environment's,
   * merged with the ones added here (source 'panel'). The form uses this to
   * explain a refusal before the request is made, and to say what to add if
   * the admin wants one.
   */
  privateHosts: PrivateHost[];
  retentionDays: number;
}

export interface SiteModelDraft {
  label?: string;
  baseUrl?: string;
  model?: string;
  /** Omit to leave a stored key alone; '' to remove it. Never read back. */
  apiKey?: string;
  isDefault?: boolean;
  enabled?: boolean;
}

const BASE = '/api/v1/admin/site-models';

export function fetchSiteModels(): Promise<SiteModelList> {
  return apiGet<SiteModelList>(BASE);
}

export function createSiteModel(draft: SiteModelDraft): Promise<SiteModel> {
  return apiPost<SiteModel>(BASE, draft);
}

export function updateSiteModel(id: string, patch: SiteModelDraft): Promise<SiteModel> {
  return apiPatch<SiteModel>(`${BASE}/${id}`, patch);
}

export function deleteSiteModel(id: string): Promise<{ ok: true; tasksAffected: number }> {
  return apiDelete<{ ok: true; tasksAffected: number }>(`${BASE}/${id}`);
}

/**
 * Ask an endpoint what it serves. Takes a URL rather than an id so the picker
 * works for an endpoint still being typed.
 */
export function probeModels(baseUrl: string, apiKey?: string): Promise<{ models: string[] }> {
  return apiPost<{ models: string[] }>(`${BASE}/models`, { baseUrl, apiKey });
}

/** One tiny prompt, to see whether the box answers and how long a cold start takes. */
export function testSiteModel(id: string): Promise<{ ok: true; durationMs: number; reply: string }> {
  return apiPost<{ ok: true; durationMs: number; reply: string }>(`${BASE}/${id}/test`, {});
}

// ── The private-host allowlist ───────────────────────────────────────────────
// The hosts the instance's model calls may reach at a private address, merged
// with the server's environment. Adding one takes effect at once — that is the
// point of the table — so both calls answer with the full merged list, and the
// server audits every change.

export function addPrivateHost(host: string, note?: string): Promise<{ host: string; privateHosts: PrivateHost[] }> {
  return apiPost<{ host: string; privateHosts: PrivateHost[] }>(`${BASE}/private-hosts`, { host, note });
}

export function removePrivateHost(host: string): Promise<{ ok: true; privateHosts: PrivateHost[] }> {
  return apiDelete<{ ok: true; privateHosts: PrivateHost[] }>(`${BASE}/private-hosts/${encodeURIComponent(host)}`);
}

// ── Usage ────────────────────────────────────────────────────────────────────

export interface UsageStats {
  windowDays: number;
  totals: {
    calls: number;
    failed: number;
    inputTokens: number;
    outputTokens: number;
    /** Null means no successful call reported one — never render this as 0. */
    medianMs: number | null;
    p95Ms: number | null;
    tokensPerSecond: number | null;
  };
  byModel: {
    siteModelId: string | null;
    label: string;
    model: string;
    calls: number;
    failed: number;
    medianMs: number | null;
    outputTokens: number;
  }[];
  byTask: { taskId: string | null; name: string; calls: number; failed: number }[];
  byDay: { date: string; calls: number; failed: number }[];
  recent: {
    id: string; kind: string; outcome: string; label: string; model: string;
    taskLabel: string; durationMs: number; inputTokens: number; outputTokens: number;
    error: string; createdAt: string;
  }[];
}

export function fetchUsage(days: number): Promise<UsageStats> {
  return apiGet<UsageStats>(`${BASE}/usage?days=${days}`);
}
