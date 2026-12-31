// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  resolveAppearance, applyAppearance, cacheAppearance, readCachedAppearance,
  appearanceCaption, prefersReducedMotion, DEFAULT_APPEARANCE, accentLabel,
} from './appearance';

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
}

describe('resolveAppearance', () => {
  it('keeps known values and defaults the rest', () => {
    expect(resolveAppearance({ accent: 'ember', textSize: 'l', reduceMotion: true }))
      .toEqual({ accent: 'ember', textSize: 'l', reduceMotion: true });
    expect(resolveAppearance({ accent: 'red', textSize: 'xl', reduceMotion: 'yes' })).toEqual(DEFAULT_APPEARANCE);
    expect(resolveAppearance(undefined)).toEqual(DEFAULT_APPEARANCE);
  });
});

describe('applyAppearance', () => {
  beforeEach(() => {
    const root = document.documentElement;
    delete root.dataset.accent; delete root.dataset.textSize; delete root.dataset.motion;
  });

  it('writes attributes for the choices and removes them for the defaults', () => {
    const root = document.documentElement;
    applyAppearance(root, { accent: 'mono', textSize: 's', reduceMotion: true });
    expect(root.getAttribute('data-accent')).toBe('mono');
    expect(root.getAttribute('data-text-size')).toBe('s');
    expect(root.getAttribute('data-motion')).toBe('reduce');
    expect(prefersReducedMotion()).toBe(true);
    applyAppearance(root, DEFAULT_APPEARANCE);
    expect(root.hasAttribute('data-accent')).toBe(false);
    expect(root.hasAttribute('data-text-size')).toBe(false);
    expect(root.hasAttribute('data-motion')).toBe(false);
  });
});

describe('the cache', () => {
  it('round-trips, and survives junk', () => {
    const s = memoryStorage();
    expect(readCachedAppearance(s)).toEqual(DEFAULT_APPEARANCE);
    cacheAppearance(s, { accent: 'ember', textSize: 'm', reduceMotion: false });
    expect(readCachedAppearance(s).accent).toBe('ember');
    s.setItem('appearance', '{not json');
    expect(readCachedAppearance(s)).toEqual(DEFAULT_APPEARANCE);
  });
});

describe('appearanceCaption', () => {
  it('reads the way the board does', () => {
    expect(appearanceCaption({ theme: 'light', accent: 'fern', view: 'mosaic', density: 'comfortable' }))
      .toBe('Light, Fern, Mosaic, Comfortable.');
  });

  it('names the default accent after the theme it is drawn in', () => {
    expect(appearanceCaption({ theme: 'dark', accent: 'fern', view: 'paper', density: 'compact' }))
      .toBe('Dark, Starlight, Paper, Compact.');
    expect(accentLabel('ember', 'dark')).toBe('Ember');
  });
});
