import net from 'net';
import prisma from '../prisma';
import logger from '../logger';
import { privateHostAllowlist as envPrivateHosts } from './operatorEnv';

/**
 * The private-host allowlist the SSRF gate actually consults: the environment
 * baseline (OPERATOR_LLM_PRIVATE_HOSTS, plus the legacy base URL's own host —
 * operatorEnv.ts) merged with whatever admins have added in Admin → AI →
 * Models.
 *
 * ── What changed, and why ──
 * operatorEnv.ts records the v2.0 decision this module revises: a private host
 * could only be named from the environment, because widening what the server
 * may reach should cost more than an admin web session. On a Docker install
 * that cost meant editing .env *and* recreating the container every time a box
 * joined the LAN, and the decision was reversed on purpose — the panel now
 * manages the list (Decision log in docs/v2-plan.md, 2026-12-08).
 *
 * What replaces the old guarantee is guardrails, not a wall:
 *
 *   - exact match only, one host per row — no wildcard, no CIDR, no suffix,
 *     enforced by normalizePrivateHost below and by the gate's comparison;
 *   - every add and remove is an audited admin action (host.add / host.remove)
 *     on a rate-limited, admin-only route;
 *   - the gate itself is untouched where it matters: an allowlisted host still
 *     gets the pinned agent from resolveSafeAgent, so the connection goes to
 *     the exact address that passed the check, and an allowlist entry can no
 *     more redirect a connection than it could before.
 *
 * The honest cost, said here so no reader has to rediscover it: an admin
 * session can now point the instance's model traffic at any address on the
 * operator's network. That is the trade that was made, deliberately.
 *
 * ── The cache, and why a database failure is survivable ──
 * The table is read at most once every CACHE_TTL_MS and written through
 * (invalidatePrivateHostsCache after every admin change), so the panel sees
 * its own edits at once and the gate does not query per call. If the read
 * fails, the last good list is served — or nothing, which leaves the
 * environment baseline in force. A database that is down must not turn into
 * "every trusted LLM call errors", and it must not turn into "everything is
 * allowed": the failure direction is always the narrow one.
 */

const CACHE_TTL_MS = 30_000;

interface DbHost { host: string; note: string; addedAt: Date }

let cache: { at: number; hosts: DbHost[] } | null = null;
let failureLogged = false;

/** Forgets the cached table. The admin routes call it after every write. */
export function invalidatePrivateHostsCache(): void {
  cache = null;
}

async function dbHosts(): Promise<DbHost[]> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.hosts;
  try {
    const rows = await prisma.llmPrivateHost.findMany({
      select: { host: true, note: true, addedAt: true },
      orderBy: { addedAt: 'asc' },
    });
    cache = { at: Date.now(), hosts: rows };
    failureLogged = false;
    return rows;
  } catch (err) {
    // Once per outage, not once per call: this runs on the hot path of every
    // trusted LLM call, and a log line per call would bury the real problem.
    if (!failureLogged) {
      failureLogged = true;
      logger.error(err, 'LlmPrivateHost read failed — serving the cached or empty allowlist');
    }
    return cache?.hosts ?? [];
  }
}

/** One entry of the merged list, as the panel shows it. */
export interface PrivateHostEntry {
  host: string;
  /** 'env' entries came from the environment and are not removable from the panel. */
  source: 'env' | 'panel';
  note: string;
  addedAt: string | null;
}

/** The merged list with provenance, for the panel. Environment entries first. */
export async function listPrivateHosts(): Promise<PrivateHostEntry[]> {
  const env = envPrivateHosts();
  const db = await dbHosts();
  const out: PrivateHostEntry[] = env.map(host => ({ host, source: 'env' as const, note: '', addedAt: null }));
  for (const r of db) {
    // A host both named in the environment and stored (possible only if the
    // environment changed after the row was added) is shown as env: that is
    // where removing it from the panel would have no effect.
    if (env.includes(r.host)) continue;
    out.push({ host: r.host, source: 'panel', note: r.note, addedAt: r.addedAt.toISOString() });
  }
  return out;
}

/** The flat merged list, for explaining a refusal and for the predicate. */
export async function privateHostAllowlist(): Promise<string[]> {
  const env = envPrivateHosts();
  const db = await dbHosts();
  const merged = [...env];
  for (const r of db) if (!merged.includes(r.host)) merged.push(r.host);
  return merged;
}

/**
 * The predicate for resolveSafeAgent, or undefined when nothing is allowlisted.
 *
 * Async because the panel table is in the database; the predicate it returns
 * is synchronous and closes over the merged list, exactly as operatorEnv's
 * was. Matching is the same exact-match-on-either-form rule, for the reasons
 * recorded there: a URL written as `http://ollama:11434` arrives with hostname
 * `ollama` and some Docker-assigned address, and an allowlist entry may be
 * either form.
 */
export async function privateHostPredicate(): Promise<((hostname: string, address: string) => boolean) | undefined> {
  const allowed = await privateHostAllowlist();
  if (allowed.length === 0) return undefined;
  const set = new Set(allowed);
  return (hostname: string, address: string) =>
    set.has(hostname.toLowerCase()) || set.has(address.toLowerCase());
}

// A hostname as DNS names it: dot-separated labels of letters, digits and
// hyphens, at least one label — "ollama" is a compose service name, not a
// mistake — 253 characters at most. IP literals, v4 and v6, are checked with
// net.isIP before this ever sees them.
const HOSTNAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

/**
 * What an admin typed, made into a storable host, or null to refuse.
 *
 * Stricter than the environment variable's own parsing, on purpose: an env
 * entry is typed by someone with the host's shell, where a typo is visible in
 * the refusal message and fixable by restarting; a row here is typed into a
 * form and takes effect at once, for every trusted call the instance makes.
 * So only a bare host or IP literal passes — no scheme, no port, no path, no
 * whitespace within, no wildcard — and case is folded, because the gate
 * compares lowercase and an upper-case row would silently never match.
 */
export function normalizePrivateHost(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const host = raw.trim().toLowerCase();
  if (!host || host.length > 253) return null;
  if (net.isIP(host)) return host;
  // A label that is all digits is an inet_aton trap: the resolver reads
  // "192.168.1" as 192.168.0.1 and "1" as 0.0.0.1, so a fat-fingered address
  // would allowlist a *different* host than the one typed, and the panel's
  // exact-match story would be a lie. No real DNS name has such a label.
  if (host.split('.').some(label => /^\d+$/.test(label))) return null;
  return HOSTNAME.test(host) ? host : null;
}
