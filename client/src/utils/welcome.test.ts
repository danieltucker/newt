import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  rememberFollowIntents, followIntents, rememberSaveIntent, takeSaveIntents, clearFollowIntents,
  markJustSignedUp, isJustSignedUp, clearJustSignedUp, preselectedFeeds,
} from './welcome';

// See visitedArticles.test.ts: the test environment has no working storage, so
// the tests bring their own.
function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, String(v)); },
    removeItem: (k: string) => { map.delete(k); },
    clear: () => map.clear(),
  };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
});

afterEach(() => vi.unstubAllGlobals());

const saved = (url: string) => ({
  url, title: 'A story', source: 'A Site', readTime: '4 min', tag: '', imageUrl: '', snippet: '',
});

describe('save intents', () => {
  it('hands over what was saved, once', () => {
    rememberSaveIntent(saved('https://a.example/1'));
    rememberSaveIntent(saved('https://a.example/2'));
    rememberSaveIntent(saved('https://a.example/1'));
    expect(takeSaveIntents().map(a => a.url)).toEqual(['https://a.example/2', 'https://a.example/1']);
    expect(takeSaveIntents()).toEqual([]);
  });

  it('reads garbage as nothing, and does without storage', () => {
    sessionStorage.setItem('newt:saveIntents', '[null, {"url": 3}]');
    expect(takeSaveIntents()).toEqual([]);
    vi.stubGlobal('sessionStorage', {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('denied'); },
      removeItem: () => { throw new Error('denied'); },
    });
    expect(() => rememberSaveIntent(saved('https://a.example/1'))).not.toThrow();
    expect(takeSaveIntents()).toEqual([]);
  });
});

describe('follow intents', () => {
  it('keeps the edition the visitor left from, not the ones before it', () => {
    rememberFollowIntents(['https://a.example/feed', 'https://b.example/feed']);
    rememberFollowIntents(['https://c.example/feed']);
    expect(followIntents()).toEqual(['https://c.example/feed']);
    rememberFollowIntents([]);
    expect(followIntents()).toEqual([]);
  });

  it('reads garbage as nothing', () => {
    sessionStorage.setItem('newt:followIntents', '{not json');
    expect(followIntents()).toEqual([]);
    sessionStorage.setItem('newt:followIntents', JSON.stringify([1, 'https://a.example/feed']));
    expect(followIntents()).toEqual(['https://a.example/feed']);
  });

  it('clears', () => {
    rememberFollowIntents(['https://a.example/feed']);
    clearFollowIntents();
    expect(followIntents()).toEqual([]);
  });
});

describe('just signed up', () => {
  it('is set, read and cleared', () => {
    expect(isJustSignedUp()).toBe(false);
    markJustSignedUp();
    expect(isJustSignedUp()).toBe(true);
    clearJustSignedUp();
    expect(isJustSignedUp()).toBe(false);
  });
});

describe('preselectedFeeds', () => {
  const dir = ['https://a.example/feed', 'https://www.b.example/rss/', 'https://c.example/atom'];

  it('ticks the directory entries behind the edition, in directory order', () => {
    expect(preselectedFeeds(dir, ['https://c.example/atom', 'https://a.example/feed']))
      .toEqual(['https://a.example/feed', 'https://c.example/atom']);
  });

  it('matches another spelling of the same feed, and returns the directory’s', () => {
    expect(preselectedFeeds(dir, ['https://b.example/rss'])).toEqual(['https://www.b.example/rss/']);
  });

  it('ignores anything that is not in the directory', () => {
    expect(preselectedFeeds(dir, ['https://elsewhere.example/feed'])).toEqual([]);
    expect(preselectedFeeds(dir, [])).toEqual([]);
  });
});
