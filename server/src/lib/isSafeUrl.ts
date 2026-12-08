import { lookup } from 'dns/promises';
import net from 'net';
import http from 'http';
import https from 'https';

/**
 * Anything that is not a public, routable unicast address.
 *
 * Written as a deny-list of "not the public internet" rather than an allow-list
 * because the caller's question is "may I fetch this", and the failure mode of
 * missing a range is reaching something inside the network. Unknown input
 * returns true (unsafe) for the same reason.
 */
export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split('.').map(Number);
    return (
      a === 0 ||                              // "this network"
      a === 10 ||                             // RFC1918
      a === 127 ||                            // loopback
      (a === 100 && b >= 64 && b <= 127) ||   // RFC6598 CGNAT - Tailscale lives here
      (a === 169 && b === 254) ||             // link-local, incl. cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||    // RFC1918
      // 192.0.0.0/24 and 192.0.2.0/24 only — *not* 192.0.0.0/16.
      //
      // This was `a === 192 && b === 0`, which blocked the whole /16. The
      // reserved parts of 192.0 are two /24s: 192.0.0.0/24 (IETF protocol
      // assignments) and 192.0.2.0/24 (TEST-NET-1). Everything else under
      // 192.0 is ordinary routable space that is allocated and in use —
      // 192.0.64.0/18 is Automattic's, which is where WordPress.com and every
      // site on WordPress VIP lives. TechCrunch is one of them (192.0.66.220),
      // so the guard was refusing to fetch a perfectly public feed and
      // reporting it as an address that isn't allowed.
      (a === 192 && b === 0 && c === 0) ||    // IETF protocol assignments
      (a === 192 && b === 0 && c === 2) ||    // TEST-NET-1
      (a === 192 && b === 168) ||             // RFC1918
      (a === 198 && b >= 18 && b <= 19) ||    // benchmarking
      a >= 224                                // multicast, reserved, broadcast
    );
  }

  if (net.isIPv6(ip)) {
    const h = ipv6Hextets(ip);
    if (!h) return true;

    // An IPv4 address wearing an IPv6 hat is judged as the IPv4 address it
    // really is. `http://[::ffff:127.0.0.1]/` connects to loopback on every
    // socket stack, and the URL parser rewrites it as `::ffff:7f00:1`, so a
    // check on how the address is *written* (this was a regex for the dotted
    // form) misses it. These are judged on the bits instead:
    //   ::ffff:a.b.c.d     IPv4-mapped
    //   ::ffff:0:a.b.c.d   IPv4-translated
    //   ::a.b.c.d          IPv4-compatible (deprecated, still routed by some stacks)
    //   64:ff9b::a.b.c.d   NAT64, which a gateway forwards to that IPv4 host
    const embedded = `${h[6] >> 8}.${h[6] & 0xff}.${h[7] >> 8}.${h[7] & 0xff}`;
    const zero = (from: number, to: number) => h.slice(from, to).every(x => x === 0);
    if (zero(0, 5) && h[5] === 0xffff) return isPrivateIp(embedded);
    if (zero(0, 4) && h[4] === 0xffff && h[5] === 0) return isPrivateIp(embedded);
    if (h[0] === 0x64 && h[1] === 0xff9b && zero(2, 6)) return isPrivateIp(embedded);
    if (zero(0, 6)) {
      // :: (unspecified, connects locally) and ::1 (loopback) live here too.
      if (h[6] === 0 && (h[7] === 0 || h[7] === 1)) return true;
      return isPrivateIp(embedded);
    }

    return (
      (h[0] & 0xfe00) === 0xfc00 ||           // unique local fc00::/7
      (h[0] & 0xffc0) === 0xfe80 ||           // link-local fe80::/10
      (h[0] & 0xffc0) === 0xfec0 ||           // site-local fec0::/10 (deprecated)
      (h[0] & 0xff00) === 0xff00              // multicast
    );
  }

  return true;
}

/**
 * An IPv6 address as its eight 16-bit groups, expanding `::` and a trailing
 * dotted IPv4 part. Null if it isn't one. Only called on strings net.isIPv6
 * has already accepted, so this is about normalising, not validating.
 */
function ipv6Hextets(ip: string): number[] | null {
  let s = ip.trim().toLowerCase().replace(/%.*$/, ''); // drop a zone id
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (dotted) {
    const [a, b, c, d] = dotted[1].split('.').map(Number);
    s = s.slice(0, -dotted[1].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const parse = (part: string) => (part ? part.split(':') : []);
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : fill < 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? fill : 0).fill('0'), ...tail].map(g => parseInt(g, 16));
  return groups.length === 8 && groups.every(g => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

export type SafeAgent = http.Agent | https.Agent;

/**
 * Either an agent, or the reason there isn't one.
 *
 * The reason exists because four quite different faults used to arrive as the
 * same `null`: a URL that doesn't parse, a scheme we don't speak, a name that
 * doesn't resolve, and an address we refuse to connect to. Callers turned that
 * into one sentence — "Address is not allowed" — and an admin looking at a
 * broken feed had no way to tell a DNS outage from a blocked range, which is
 * the single most useful thing to know when a feed stops working.
 */
export type SafeAgentResult =
  | { agent: SafeAgent; address: string; reason?: undefined; kind?: undefined }
  | { agent: null; address: null; reason: string; kind: SafeAgentRefusal };

/**
 * The reason, for code rather than for people.
 *
 * `reason` is a sentence for an admin; `kind` is what a caller branches on.
 * The split between the two DNS kinds is the one that matters most: `dns-missing`
 * (ENOTFOUND) means the name doesn't exist, which is as permanent as anything
 * on the internet gets, while `dns-error` is the resolver itself failing and
 * will usually have cleared by the next attempt. The bookmark-to-site migration
 * deletes on the first and retries on the second.
 */
export type SafeAgentRefusal = 'invalid' | 'scheme' | 'dns-missing' | 'dns-error' | 'private';

/**
 * Resolves the URL's hostname, validates it's not a private/internal IP, then
 * returns an HTTP/HTTPS agent whose lookup function is pinned to that resolved
 * address. Using this agent on the subsequent fetch prevents DNS rebinding:
 * the same IP that passed the check is the one used for the connection.
 *
 * Reports *why* it refused. Prefer this over `makeSafeAgent` anywhere the
 * failure is shown to a human.
 *
 * `allowPrivate` is the single, narrow exception, and it exists for one caller:
 * the site model an operator configures for AI personas, which is legitimately
 * a box on the LAN or a container on the compose network. It is consulted
 * **only** once an address has already been found to be private, it receives
 * both the hostname and the address it resolved to, and — this is the part that
 * matters — a host it approves still gets the **pinned agent**. Approving a host
 * is not the same as switching the protection off: the connection still goes to
 * the exact address that was just validated, so a name that answers with an
 * allowlisted address on one lookup and something else on the next cannot slip
 * through.
 *
 * Nothing may pass a predicate derived from user input. The implementations are
 * built from the environment variable and the admin-managed allowlist table —
 * both exact-match, both audited; see lib/llm/privateHosts.ts.
 */
export async function resolveSafeAgent(
  urlStr: string,
  allowPrivate?: (hostname: string, address: string) => boolean,
): Promise<SafeAgentResult> {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return { agent: null, address: null, kind: 'invalid', reason: 'the address could not be parsed as a URL' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      agent: null,
      address: null,
      kind: 'scheme',
      reason: `the scheme "${parsed.protocol}" is not allowed - only http and https are fetched`,
    };
  }

  let address: string;
  try {
    // An IPv6 literal's hostname keeps its brackets (`[::1]`), and glibc's
    // resolver answers a bracketed name with ENOTFOUND. Windows resolves it
    // anyway, so this passed on the dev machine and refused every IPv6 literal
    // in production, public ones included. See isSafeUrl.linux.test.ts.
    const result = await lookup(parsed.hostname.replace(/^\[(.*)\]$/, '$1'));
    address = result.address;
  } catch (err) {
    // The DNS error code is the whole point of surfacing this separately:
    // ENOTFOUND is a dead or misspelled hostname, EAI_AGAIN is the resolver
    // itself failing, and those want opposite responses from an admin.
    const code = (err as NodeJS.ErrnoException)?.code;
    return {
      agent: null,
      address: null,
      kind: code === 'ENOTFOUND' ? 'dns-missing' : 'dns-error',
      reason: `DNS lookup for "${parsed.hostname}" failed${code ? ` (${code})` : ''}`,
    };
  }

  if (isPrivateIp(address) && !allowPrivate?.(parsed.hostname, address)) {
    return {
      agent: null,
      address: null,
      kind: 'private',
      reason: `"${parsed.hostname}" resolved to ${address}, which is not allowed - `
        + 'that is a private, loopback or otherwise reserved address rather than the public internet',
    };
  }

  const family = net.isIPv6(address) ? 6 : 4;
  const AgentClass = parsed.protocol === 'https:' ? https.Agent : http.Agent;
  const agent = new AgentClass(
    { lookup: pinnedLookup(address, family) } as ConstructorParameters<typeof AgentClass>[0],
  );
  return { agent, address };
}

/**
 * The agent alone, or null. Kept for callers that only branch on success and
 * have nowhere to print a reason.
 */
export async function makeSafeAgent(urlStr: string): Promise<SafeAgent | null> {
  return (await resolveSafeAgent(urlStr)).agent;
}

type LookupCallback =
  (err: Error | null, addr: string | { address: string; family: number }[], fam?: number) => void;

/**
 * A dns.lookup stand-in that always answers with one already-vetted address.
 *
 * It has to answer in two different shapes. Node ≥20 turns on `autoSelectFamily`
 * by default, and that path asks a custom lookup for *every* address by passing
 * `all: true`, expecting an array of `{ address, family }` back. Replying in the
 * single-address form there aborts the connection with "Invalid IP address:
 * undefined" — which every caller here reads as "the site had no metadata",
 * because a failed fetch and a page without an og:title are indistinguishable
 * once the error is swallowed. So the breakage is total and completely silent.
 */
function pinnedLookup(address: string, family: number) {
  return (_host: string, opts: { all?: boolean } | undefined, cb: LookupCallback) => {
    if (opts?.all) cb(null, [{ address, family }]);
    else cb(null, address, family);
  };
}

/** Convenience wrapper — use makeSafeAgent when you also need to fetch. */
export async function isSafeUrl(urlStr: string): Promise<boolean> {
  return (await makeSafeAgent(urlStr)) !== null;
}
