/**
 * The environment half of the private-host allowlist: OPERATOR_LLM_PRIVATE_HOSTS
 * and the legacy base URL's own host, parsed.
 *
 * This module exists to have no imports. It decides what the *environment*
 * authorises, and it is better that the decision depends on nothing but
 * `process.env` and this file — there is no third module whose behaviour could
 * change what the guard lets through, and no import cycle to reason about
 * (operator.ts needs LlmError from chat.ts, so chat.ts cannot import it back).
 *
 * ── Why this is no longer the whole answer ──
 * v2.0 kept private hosts here and only here, on purpose: the *capability*
 * those settings exercise — making the server open a connection to an address
 * inside your network — is a different order of thing from choosing a model
 * name, and the two should not need the same level of access. An env var needs
 * shell access to the host; a database row needs an admin web session, which is
 * a far cheaper thing to obtain. Without the split, an admin session was a
 * port scanner pointed at the LAN.
 *
 * That split was revised on purpose (2026-12-08, Decision log in
 * docs/v2-plan.md): on a Docker install, naming a new box meant editing .env
 * *and* recreating the container, and that friction was real. The panel now
 * manages a table of hosts too — see privateHosts.ts, which merges the two
 * lists and carries the guardrails that replaced the old wall (exact match
 * only, audited writes, rate limits, pinned agents). This module stays the
 * environment baseline: it still works exactly as before, and if the database
 * is unreachable it is the whole allowlist, which is the narrow direction to
 * fail in.
 */

export function normalizeBase(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

/**
 * Legacy single-endpoint configuration, kept working.
 *
 * v1.22.0 configured the site model entirely through OPERATOR_LLM_BASE_URL and
 * OPERATOR_LLM_MODEL. Those still function as a fallback when no site model has
 * been added in the panel, so upgrading does not turn personas off — see
 * resolveSiteModel. The panel shows this one as read-only, because a row it
 * cannot edit pretending to be editable is worse than one that says where it
 * came from.
 */
export function operatorBaseUrl(): string | null {
  return normalizeBase(process.env.OPERATOR_LLM_BASE_URL ?? '') || null;
}

/**
 * The hosts the environment authorises, lowercased — the baseline that
 * privateHosts.ts merges the panel's table into.
 *
 * Comma-separated, and entries may be either a hostname (`ollama`) or a literal
 * address (`192.168.1.50`). Both forms are needed and they are not
 * interchangeable:
 *
 *   - A compose service is reached by **name**. Its container address is
 *     assigned by Docker and changes on recreate, so allowlisting the address
 *     would break on the next `up -d`.
 *   - A box on the LAN is usually typed as an **address**, and has no name the
 *     server can resolve.
 *
 * The legacy OPERATOR_LLM_BASE_URL's own host is always included. An operator
 * upgrading from v1.22.0 had a working private endpoint and must not find it
 * refused because a new variable exists that they have not read about yet.
 */
export function privateHostAllowlist(): string[] {
  const listed = (process.env.OPERATOR_LLM_PRIVATE_HOSTS ?? '')
    .split(',')
    .map(h => h.trim().toLowerCase())
    .filter(Boolean);

  const legacy = operatorBaseUrl();
  if (legacy) {
    try {
      const host = new URL(legacy).hostname.toLowerCase();
      if (host && !listed.includes(host)) listed.push(host);
    } catch {
      // A malformed OPERATOR_LLM_BASE_URL contributes nothing rather than
      // throwing here — resolveSiteModel reports it where an admin will see it.
    }
  }
  return listed;
}
