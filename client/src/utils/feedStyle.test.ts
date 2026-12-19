import { describe, it, expect } from 'vitest';
import { resolveFeedStyle, FEED_STYLES, FEED_STYLE_META } from './feedStyle';

describe('resolveFeedStyle', () => {
  it('lets the new key win whenever it is a known style', () => {
    for (const s of FEED_STYLES) {
      expect(resolveFeedStyle({ feedStyle: s })).toBe(s);
    }
  });

  it('prefers the new key over a conflicting legacy one', () => {
    expect(resolveFeedStyle({ feedStyle: 'timeline', rssLayout: 'list' })).toBe('timeline');
  });

  it('translates the legacy layouts', () => {
    expect(resolveFeedStyle({ rssLayout: 'list' })).toBe('headlines');
    expect(resolveFeedStyle({ rssLayout: 'cards' })).toBe('cards');
    // The editorial grid becomes Cards - the calm default the board replaced
    // it with - not Mosaic, which would swap in pictures unasked.
    expect(resolveFeedStyle({ rssLayout: 'magazine' })).toBe('cards');
  });

  it('falls back to cards when nothing recognisable is stored', () => {
    expect(resolveFeedStyle({})).toBe('cards');
    expect(resolveFeedStyle({ feedStyle: 'karaoke', rssLayout: undefined })).toBe('cards');
    expect(resolveFeedStyle({ feedStyle: null, rssLayout: null })).toBe('cards');
    expect(resolveFeedStyle({ rssLayout: 'something-else' })).toBe('cards');
  });

  it('tolerates style values an older bundle never wrote as themselves', () => {
    // A newer client's write landing on a build that predates the names.
    expect(resolveFeedStyle({ rssLayout: 'mosaic' })).toBe('mosaic');
    expect(resolveFeedStyle({ rssLayout: 'headlines' })).toBe('headlines');
  });
});

describe('FEED_STYLE_META', () => {
  it('describes every style the switcher offers, in the board\'s words', () => {
    for (const s of FEED_STYLES) {
      const meta = FEED_STYLE_META[s];
      expect(meta.name).toBeTruthy();
      expect(meta.caption).toBeTruthy();
    }
    expect(FEED_STYLE_META.cards.caption).toBe('Big, calm, visual');
    expect(FEED_STYLE_META.headlines.caption).toBe('Fastest to scan');
    expect(FEED_STYLE_META.mosaic.caption).toBe('Two columns');
    expect(FEED_STYLE_META.timeline.caption).toBe('By time of day');
    // The desktop pair carries our captions - the board showed them, never described them.
    expect(FEED_STYLE_META.reader.name).toBe('Reader');
    expect(FEED_STYLE_META.paper.name).toBe('Paper');
  });
});