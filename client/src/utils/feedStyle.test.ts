import { describe, it, expect } from 'vitest';
import { resolveFeedStyle, FEED_STYLES, FEED_STYLE_META } from './feedStyle';

describe('resolveFeedStyle', () => {
  it('offers exactly the four views, in the board order', () => {
    expect(FEED_STYLES).toEqual(['mosaic', 'reader', 'headlines', 'paper']);
  });

  it('lets the v2 key win whenever it is one of the four', () => {
    for (const s of FEED_STYLES) {
      expect(resolveFeedStyle({ feedStyle: s, rssLayout: 'list' })).toBe(s);
    }
  });

  it('maps the retired v2 styles onto their nearest survivor', () => {
    expect(resolveFeedStyle({ feedStyle: 'cards' })).toBe('mosaic');
    expect(resolveFeedStyle({ feedStyle: 'timeline' })).toBe('headlines');
    // A retired pick is still a deliberate one, so it beats the v1 key.
    expect(resolveFeedStyle({ feedStyle: 'timeline', rssLayout: 'magazine' })).toBe('headlines');
  });

  it('translates the v1 layouts', () => {
    expect(resolveFeedStyle({ rssLayout: 'list' })).toBe('headlines');
    expect(resolveFeedStyle({ rssLayout: 'cards' })).toBe('mosaic');
    expect(resolveFeedStyle({ rssLayout: 'magazine' })).toBe('mosaic');
  });

  it('falls back to mosaic when nothing recognisable is stored', () => {
    expect(resolveFeedStyle({})).toBe('mosaic');
    expect(resolveFeedStyle({ feedStyle: 'karaoke' })).toBe('mosaic');
    expect(resolveFeedStyle({ feedStyle: null, rssLayout: null })).toBe('mosaic');
    expect(resolveFeedStyle({ feedStyle: 'karaoke', rssLayout: 'list' })).toBe('headlines');
  });
});

describe('FEED_STYLE_META', () => {
  it('names every view the switcher offers', () => {
    for (const s of FEED_STYLES) {
      expect(FEED_STYLE_META[s].name).toBeTruthy();
      expect(FEED_STYLE_META[s].caption).toBeTruthy();
    }
    expect(FEED_STYLE_META.paper.name).toBe('Paper');
  });
});
