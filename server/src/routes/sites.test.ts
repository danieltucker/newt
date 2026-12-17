import { describe, it, expect } from 'vitest';
import { normalizeDomain, directoryEntriesFor } from './sites';
import { SUGGESTED_FEEDS } from '../lib/suggestedFeeds';

// The site key travels from a card byline, through a URL, to a database query.
// Every hop is somewhere a spelling can drift, so the normaliser is what makes
// /s/WWW.Example.com/ and /s/example.com the same page. Its client-side twin is
// siteDomainOf in client/src/utils/siteUrl.ts - the two must agree.
describe('normalizeDomain', () => {
  it('lowercases, drops the scheme, www and any path', () => {
    expect(normalizeDomain('HTTPS://WWW.ArsTechnica.com/gadgets/x')).toBe('arstechnica.com');
  });

  it('accepts a bare hostname', () => {
    expect(normalizeDomain('theverge.com')).toBe('theverge.com');
  });

  it('keeps a subdomain that is not www', () => {
    expect(normalizeDomain('blog.cloudflare.com')).toBe('blog.cloudflare.com');
  });

  it('drops a trailing dot and a query string', () => {
    expect(normalizeDomain('https://example.com./a?b=c#d')).toBe('example.com');
  });

  it('rejects anything that is not a public hostname', () => {
    for (const bad of ['', '   ', 'localhost', 'not a domain', 'example', '.com', 'http://']) {
      expect(normalizeDomain(bad)).toBeNull();
    }
  });

  it('rejects a hostname longer than DNS allows', () => {
    expect(normalizeDomain(`${'a'.repeat(300)}.com`)).toBeNull();
  });
});

// Which directory entries belong to a domain decides what the sample path on
// /s/<domain> shows an undecided reader - including the aggregator cases where
// the feed lives somewhere else entirely (hnrss.org deals Hacker News) and the
// one-publisher-many-feeds case (the BBC keeps news and sport under one host).
describe('directoryEntriesFor', () => {
  it('matches a feed that lives at the domain itself', () => {
    const names = directoryEntriesFor('theverge.com').map(f => f.name);
    expect(names).toContain('The Verge');
  });

  it('matches a feed on a subdomain of the domain (Ars Technica)', () => {
    const urls = directoryEntriesFor('arstechnica.com').map(f => f.url);
    expect(urls.some(u => u.includes('arstechnica.com'))).toBe(true);
  });

  it('matches through the directory\'s own site field (Hacker News)', () => {
    // hnrss.org is the feed's host, not the publisher's - the site field is how
    // /s/news.ycombinator.com still knows it deals Hacker News.
    const names = directoryEntriesFor('news.ycombinator.com').map(f => f.name);
    expect(names).toContain('Hacker News');
  });

  it('returns every feed of a publisher that keeps several (BBC)', () => {
    const names = directoryEntriesFor('bbc.co.uk').map(f => f.name);
    expect(names).toEqual(expect.arrayContaining(['BBC News', 'BBC Sport']));
  });

  it('answers nothing for a domain the directory does not know', () => {
    expect(directoryEntriesFor('nowhere-in-the-directory.example')).toEqual([]);
  });

  it('stays consistent with what the directory declares', () => {
    // Whatever matches must be real directory entries with the fields the
    // sample path prints - a matcher drifting from the catalogue would show
    // blurbs for sites that are not listed.
    for (const domain of ['theverge.com', 'bbc.co.uk', 'news.ycombinator.com', 'arstechnica.com']) {
      const entries = directoryEntriesFor(domain);
      expect(entries.length).toBeGreaterThan(0);
      for (const e of entries) {
        expect(SUGGESTED_FEEDS).toContainEqual(e);
        expect(e.blurb.trim()).not.toBe('');
      }
    }
  });
});
