import { describe, it, expect, vi } from 'vitest';

// The resolver as Linux behaves. `new URL('http://[::1]/').hostname` keeps the
// brackets, and glibc's getaddrinfo answers a bracketed literal with ENOTFOUND.
// Windows resolves it anyway, which is how the SSRF guard passed every test on
// the dev machine and failed them all on the first Linux CI run: every IPv6
// literal was refused, public ones included. This stands in for glibc so the
// test fails here too if the brackets ever reach the resolver again.
vi.mock('dns/promises', async importOriginal => {
  const real = await importOriginal<typeof import('dns/promises')>();
  const lookup = async (host: string, ...rest: unknown[]) => {
    if (host.startsWith('[')) {
      throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' });
    }
    return (real.lookup as (h: string, ...r: unknown[]) => unknown)(host, ...rest);
  };
  return { ...real, lookup, default: { ...real, lookup } };
});

import { isSafeUrl, resolveSafeAgent } from './isSafeUrl';

describe('IPv6 literals, with a resolver that rejects brackets', () => {
  it('allows a public IPv6 literal', async () => {
    expect(await isSafeUrl('http://[2606:4700:4700::1111]/')).toBe(true);
  });

  it('allows an IPv4-mapped public address', async () => {
    expect(await isSafeUrl('http://[::ffff:8.8.8.8]/')).toBe(true);
  });

  it('refuses loopback as a private address, not as a DNS failure', async () => {
    const res = await resolveSafeAgent('http://[::1]/');
    expect(res.agent).toBeNull();
    expect(res.kind).toBe('private');
  });

  it('refuses an IPv4-mapped loopback as private', async () => {
    const res = await resolveSafeAgent('http://[::ffff:127.0.0.1]/');
    expect(res.kind).toBe('private');
  });
});
