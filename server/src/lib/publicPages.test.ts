import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { PUBLIC_PAGES } from './publicPages';

describe('PUBLIC_PAGES', () => {
  it('lists exactly the feature pages the client has', () => {
    const source = readFileSync(
      join(__dirname, '..', '..', '..', 'client', 'src', 'marketing', 'sections.ts'), 'utf8');
    const slugs = [...source.matchAll(/^ {4}slug: '([^']+)'/gm)].map(m => `/features/${m[1]}`);
    expect(slugs.length).toBeGreaterThan(0);
    expect(PUBLIC_PAGES.map(p => p.path).filter(p => p.startsWith('/features/'))).toEqual(slugs);
  });
});
