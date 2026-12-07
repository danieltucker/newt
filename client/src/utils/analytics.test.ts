import { describe, it, expect } from 'vitest';
import { pathTemplate, hostOf, PATH_TEMPLATES } from './analytics';

describe('pathTemplate', () => {
  it('keeps the fixed pages as they are', () => {
    for (const p of ['/', '/about', '/explore', '/search', '/signup', '/features/sites', '/blog/new', '/recent']) {
      expect(pathTemplate(p)).toBe(p);
    }
  });

  it('ignores a trailing slash', () => {
    expect(pathTemplate('/about/')).toBe('/about');
    expect(pathTemplate('/u/maren/')).toBe('/u/:user');
  });

  it('never sends a name, an id or a domain', () => {
    expect(pathTemplate('/u/maren')).toBe('/u/:user');
    expect(pathTemplate('/u/maren/on-reading-the-whole-thing')).toBe('/u/:user/:post');
    expect(pathTemplate('/s/theverge.com')).toBe('/s/:domain');
    expect(pathTemplate('/s/theverge.com/2026/12/7/some-story')).toBe('/s/:domain/:article');
    expect(pathTemplate('/a/aHR0cHM6Ly9leGFtcGxlLmNvbQ')).toBe('/a/:article');
    expect(pathTemplate('/ask/cmxabc123')).toBe('/ask/:id');
    expect(pathTemplate('/e/cmxabc123')).toBe('/e/:id');
    expect(pathTemplate('/t/rss')).toBe('/t/:tag');
    expect(pathTemplate('/blog/cmxabc123')).toBe('/blog/:id');
  });

  it('folds every settings section and admin tab into one page each', () => {
    expect(pathTemplate('/settings/reading')).toBe('/settings');
    expect(pathTemplate('/admin/reports/abc')).toBe('/admin');
  });

  it('counts anything it doesn’t know as /other', () => {
    expect(pathTemplate('/features/bookmarks')).toBe('/other');
    expect(pathTemplate('/wp-login.php')).toBe('/other');
    expect(pathTemplate('/u/a/b/c')).toBe('/other');
    expect(pathTemplate('/other')).toBe('/other');
  });

  it('only ever returns a template on the list', () => {
    const samples = ['/', '/x', '/u/a', '/u/a/b', '/s/a', '/s/a/b/c', '/settings/x', '/features/nope', '/ask', '/ask/1'];
    for (const s of samples) expect(PATH_TEMPLATES).toContain(pathTemplate(s));
  });
});

describe('hostOf', () => {
  it('lowercases and drops www.', () => {
    expect(hostOf('https://WWW.TheVerge.com/a')).toBe('theverge.com');
  });

  it('answers null for a non-URL', () => {
    expect(hostOf('not a url')).toBeNull();
  });
});
