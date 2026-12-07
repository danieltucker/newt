import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  hasSeenAbout, markAboutSeen, rememberFollowIntent, followIntents, clearFollowIntents,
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

describe('about box', () => {
  it('has not been seen on a first visit, and has once marked', () => {
    expect(hasSeenAbout()).toBe(false);
    markAboutSeen();
    expect(hasSeenAbout()).toBe(true);
  });

  it('stays unseen, without throwing, when storage is unavailable', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('denied'); },
      removeItem: () => { throw new Error('denied'); },
    });
    expect(() => markAboutSeen()).not.toThrow();
    expect(hasSeenAbout()).toBe(false);
  });
});

describe('follow intents', () => {
  it('keeps the feeds in the order they were tried, without repeats', () => {
    rememberFollowIntent('https://a.example/feed');
    rememberFollowIntent('https://b.example/feed');
    rememberFollowIntent('https://a.example/feed');
    expect(followIntents()).toEqual(['https://b.example/feed', 'https://a.example/feed']);
  });

  it('holds at most twenty', () => {
    for (let i = 0; i < 25; i++) rememberFollowIntent(`https://${i}.example/feed`);
    const list = followIntents();
    expect(list).toHaveLength(20);
    expect(list[19]).toBe('https://24.example/feed');
  });

  it('reads garbage as nothing', () => {
    sessionStorage.setItem('newt:followIntents', '{not json');
    expect(followIntents()).toEqual([]);
    sessionStorage.setItem('newt:followIntents', JSON.stringify([1, 'https://a.example/feed']));
    expect(followIntents()).toEqual(['https://a.example/feed']);
  });

  it('clears', () => {
    rememberFollowIntent('https://a.example/feed');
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

  it('ticks the directory entries the visitor tried to follow, in directory order', () => {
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
