import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('../prisma', async () => {
  const { prismaMock } = await import('../../test/prismaMock');
  return { default: prismaMock };
});

import {
  normalizePrivateHost, listPrivateHosts, privateHostAllowlist,
  privateHostPredicate, invalidatePrivateHostsCache,
} from './privateHosts';
import { prismaMock, resetPrismaMock } from '../../test/prismaMock';

/**
 * The merged private-host allowlist: the environment baseline plus the
 * panel's table, and the validator that decides what a row may be.
 *
 * The exact-match rules these predicates enforce are the whole security story
 * of the panel-managed allowlist (see the module header), so they are tested
 * here against the seam resolveSafeAgent is actually handed.
 */

const ENV = ['OPERATOR_LLM_PRIVATE_HOSTS', 'OPERATOR_LLM_BASE_URL'] as const;
const saved: Record<string, string | undefined> = {};

function dbRow(host: string, over: Partial<{ note: string; addedAt: Date }> = {}) {
  return { host, note: over.note ?? '', addedAt: over.addedAt ?? new Date('2026-12-08T00:00:00Z') };
}

beforeEach(() => {
  resetPrismaMock();
  invalidatePrivateHostsCache();
  prismaMock.llmPrivateHost.findMany.mockResolvedValue([]);
  for (const k of ENV) { saved[k] = process.env[k]; delete process.env[k]; }
});

afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe('normalizePrivateHost', () => {
  it('accepts a hostname, with or without dots, and folds case', () => {
    expect(normalizePrivateHost('ollama')).toBe('ollama');
    expect(normalizePrivateHost('  Ollama.Local ')).toBe('ollama.local');
    expect(normalizePrivateHost('a-b.c')).toBe('a-b.c');
  });

  it('accepts IP literals, v4 and v6', () => {
    expect(normalizePrivateHost('192.168.1.50')).toBe('192.168.1.50');
    expect(normalizePrivateHost('fd00::1')).toBe('fd00::1');
  });

  it('refuses anything that is not a bare host', () => {
    for (const bad of [
      '', '   ', 'http://ollama', 'https://ollama.local/v1', 'ollama:11434', 'ollama/path',
      'ol lama', '*', 'ollama.evil.example/*', '-ollama', 'ollama-', 'a..b',
      'x'.repeat(254), null, 42, {}, [],
    ]) {
      expect(normalizePrivateHost(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  // The resolver reads "192.168.1" as 192.168.0.1 and "1" as 0.0.0.1, so a
  // fat-fingered address would allowlist a different host than the one typed.
  it('refuses the inet_aton traps: a digit-only label that is not a full IP', () => {
    expect(normalizePrivateHost('192.168.1')).toBeNull();
    expect(normalizePrivateHost('1')).toBeNull();
    expect(normalizePrivateHost('127.1')).toBeNull();
    expect(normalizePrivateHost('192.168.1.500')).toBeNull();
  });
});

describe('the merged list', () => {
  it('is the environment when the table is empty', async () => {
    process.env.OPERATOR_LLM_PRIVATE_HOSTS = 'ollama,192.168.1.50';
    expect(await privateHostAllowlist()).toEqual(['ollama', '192.168.1.50']);
  });

  it('adds the table to the environment, without duplicating a host both name', async () => {
    process.env.OPERATOR_LLM_PRIVATE_HOSTS = 'ollama';
    prismaMock.llmPrivateHost.findMany.mockResolvedValue([
      dbRow('ollama'),          // the environment named it first
      dbRow('studio.local'),
      dbRow('192.168.1.77'),
    ]);
    expect(await privateHostAllowlist()).toEqual(['ollama', 'studio.local', '192.168.1.77']);
  });

  it('lists entries with where each came from', async () => {
    process.env.OPERATOR_LLM_PRIVATE_HOSTS = 'ollama';
    prismaMock.llmPrivateHost.findMany.mockResolvedValue([
      dbRow('studio.local', { note: 'Studio Ollama' }),
      dbRow('ollama'), // hidden behind the environment's own entry
    ]);
    expect(await listPrivateHosts()).toEqual([
      { host: 'ollama', source: 'env', note: '', addedAt: null },
      { host: 'studio.local', source: 'panel', note: 'Studio Ollama', addedAt: '2026-12-08T00:00:00.000Z' },
    ]);
  });

  it('reads the table once per cache window, not once per call', async () => {
    prismaMock.llmPrivateHost.findMany.mockResolvedValue([dbRow('studio.local')]);
    await privateHostAllowlist();
    await privateHostAllowlist();
    await listPrivateHosts();
    expect(prismaMock.llmPrivateHost.findMany).toHaveBeenCalledTimes(1);
    invalidatePrivateHostsCache();
    await privateHostAllowlist();
    expect(prismaMock.llmPrivateHost.findMany).toHaveBeenCalledTimes(2);
  });

  // A database that is down must not take the environment baseline with it,
  // and must not open the gate: the failure direction is always the narrow one.
  it('serves the environment alone when the table cannot be read', async () => {
    process.env.OPERATOR_LLM_PRIVATE_HOSTS = 'ollama';
    prismaMock.llmPrivateHost.findMany.mockRejectedValue(new Error('database is down'));
    expect(await privateHostAllowlist()).toEqual(['ollama']);
    const pred = await privateHostPredicate();
    expect(pred?.('ollama', '172.18.0.4')).toBe(true);
    expect(pred?.('studio.local', '172.18.0.9')).toBe(false);
  });

  // Past the cache window a re-read that fails falls back to the last good
  // table rather than to nothing: a flapping database degrades the panel's
  // additions, it does not take the instance's model calls down with it.
  // A revocation cannot hide here — every write invalidates, and a write
  // during an outage fails with it, so a stale list can only be missing an
  // addition, never keeping a removal.
  it('serves the last good table when a re-read fails past the cache window', async () => {
    vi.useFakeTimers();
    try {
      prismaMock.llmPrivateHost.findMany.mockResolvedValue([dbRow('studio.local')]);
      expect(await privateHostAllowlist()).toContain('studio.local');
      vi.advanceTimersByTime(31_000);
      prismaMock.llmPrivateHost.findMany.mockRejectedValue(new Error('database is down'));
      expect(await privateHostAllowlist()).toContain('studio.local');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the predicate', () => {
  it('is undefined when nothing is allowlisted', async () => {
    // Undefined rather than a false-returning function, so an instance that
    // has configured nothing takes the identical code path as before.
    expect(await privateHostPredicate()).toBeUndefined();
  });

  it('matches on the hostname, for a container reached by name', async () => {
    // The address is Docker-assigned and changes on recreate, which is exactly
    // why the *name* has to be matchable.
    prismaMock.llmPrivateHost.findMany.mockResolvedValue([dbRow('ollama')]);
    const pred = await privateHostPredicate();
    expect(pred?.('ollama', '172.18.0.4')).toBe(true);
  });

  it('matches on the address, for a LAN box typed as an IP', async () => {
    prismaMock.llmPrivateHost.findMany.mockResolvedValue([dbRow('192.168.1.50')]);
    const pred = await privateHostPredicate();
    expect(pred?.('192.168.1.50', '192.168.1.50')).toBe(true);
  });

  it('is case-insensitive on the hostname', async () => {
    prismaMock.llmPrivateHost.findMany.mockResolvedValue([dbRow('ollama')]);
    const pred = await privateHostPredicate();
    expect(pred?.('OLLAMA', '172.18.0.4')).toBe(true);
  });

  // Exact match only — the whole allowlist is worthless if a listed name
  // authorises names that merely contain it.
  it('does not match a suffix or a prefix', async () => {
    prismaMock.llmPrivateHost.findMany.mockResolvedValue([dbRow('ollama'), dbRow('192.168.1.50')]);
    const pred = await privateHostPredicate();
    expect(pred?.('ollama.evil.example', '10.0.0.1')).toBe(false);
    expect(pred?.('evil-ollama', '10.0.0.1')).toBe(false);
    expect(pred?.('192.168.1.500', '192.168.1.500')).toBe(false);
    expect(pred?.('192.168.1.5', '192.168.1.5')).toBe(false);
    expect(pred?.('192.168.1.99', '192.168.1.99')).toBe(false);
  });
});
