import { apiGet, apiPost, apiPatch, apiDelete } from './api';

/**
 * The admin API for personas — the accounts the instance runs, configured in
 * Admin → AI → Personas. All admin-only on the server; see routes/adminPersonas.ts
 * for what each route guarantees (directory-only sites, audited writes, a
 * rate limit on generation).
 */

export interface PersonaSite {
  url: string;
  name: string;
}

/** One entry of the suggested directory — the only sites a persona may follow. */
export interface DirectoryEntry {
  name: string;
  url: string;
  site: string;
  category: string;
}

export interface Persona {
  id: string;
  /** The personality prompt, as written. Empty is allowed and means "the default voice". */
  personality: string;
  commentsPerWeek: number;
  asksPerWeek: number;
  postsPerWeek: number;
  siteModelId: string | null;
  /** Resolved for display. Null means the persona follows the instance default. */
  siteModel: { label: string; model: string } | null;
  enabled: boolean;
  createdAt: string;
  displayName: string;
  username: string;
  firstName: string | null;
  lastName: string | null;
  sites: PersonaSite[];
  counts: { comments: number; posts: number; asks: number };
  /** The most recent run, or null until the persona has run once. */
  lastRun: PersonaLastRun | null;
}

/** The slice of a run the persona row shows. */
export interface PersonaLastRun {
  origin: string;
  comments: number;
  asks: number;
  posts: number;
  notes: string;
  failed: boolean;
  error: string;
  createdAt: string;
}

/** One recorded run, as the Queue section's list reads it. */
export interface PersonaRunRow extends PersonaLastRun {
  id: string;
  personaId: string | null;
  label: string;
  dueComments: number;
  dueAsks: number;
  duePosts: number;
  durationMs: number;
}

export interface PersonaList {
  personas: Persona[];
  directory: DirectoryEntry[];
  /** Whether any endpoint exists to write with — the Generate button's precondition. */
  siteModelConfigured: boolean;
}

export interface PersonaDraft {
  /** Required when creating; the server's PATCH treats every field as optional. */
  firstName?: string;
  lastName?: string;
  personality?: string;
  commentsPerWeek?: number;
  asksPerWeek?: number;
  postsPerWeek?: number;
  /** Directory feed URLs. Replaced wholesale on edit, diffed server-side. */
  sites?: string[];
  siteModelId?: string | null;
  enabled?: boolean;
}

export interface GenerationResult {
  comments: number;
  asks: number;
  posts: number;
  /** Why a requested unit produced nothing. Empty when everything landed. */
  notes: string[];
}

const BASE = '/api/v1/admin/personas';

export function fetchPersonas(): Promise<PersonaList> {
  return apiGet<PersonaList>(BASE);
}

/** The recent runs, newest first — the Queue section's window onto them. */
export function fetchPersonaRuns(): Promise<{ runs: PersonaRunRow[] }> {
  return apiGet<{ runs: PersonaRunRow[] }>(`${BASE}/runs`);
}

export function createPersona(draft: PersonaDraft): Promise<{ id: string; username: string }> {
  return apiPost<{ id: string; username: string }>(BASE, draft);
}

export function updatePersona(id: string, patch: PersonaDraft): Promise<{ id: string; changed: string[] }> {
  return apiPatch<{ id: string; changed: string[] }>(`${BASE}/${id}`, patch);
}

export function deletePersona(id: string): Promise<{ ok: boolean }> {
  return apiDelete<{ ok: boolean }>(`${BASE}/${id}`);
}

/** One unit of each named kind, now — the manual path around the nightly roll.
 * Without `kinds`, one of each positive target, as before. */
export function generatePersona(
  id: string,
  kinds?: Array<'comment' | 'ask' | 'post'>,
): Promise<GenerationResult> {
  return apiPost<GenerationResult>(`${BASE}/${id}/generate`, kinds ? { kinds } : {});
}

/** One comment on a named article, as this persona — the thread-side control. */
export function commentAsPersona(id: string, url: string): Promise<GenerationResult> {
  return apiPost<GenerationResult>(`${BASE}/${id}/comment`, { url });
}