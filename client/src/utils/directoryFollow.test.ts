import { describe, it, expect } from 'vitest';
import type { SuggestedFeed } from '../types';
import { directoryFollowCheck, siteHostKey } from './directoryFollow';

const feed = (name: string, url: string, site: string): SuggestedFeed =>
  ({ name, url, site, blurb: '', category: 'Tech' });

const ARS = feed('Ars Technica', 'https://feeds.arstechnica.com/arstechnica/index', 'arstechnica.com');
const VERGE = feed('The Verge', 'https://www.theverge.com/rss/index.xml', 'theverge.com');
const BBC_NEWS = feed('BBC News', 'https://feeds.bbci.co.uk/news/world/rss.xml', 'bbc.co.uk');
const BBC_SPORT = feed('BBC Sport', 'https://feeds.bbci.co.uk/sport/rss.xml', 'bbc.co.uk');
const DIR = [ARS, VERGE, BBC_NEWS, BBC_SPORT];

describe('siteHostKey', () => {
  it('reduces an address to the host a site is known by', () => {
    expect(siteHostKey('https://www.Example.com/feed?x=1')).toBe('example.com');
    expect(siteHostKey('feeds.arstechnica.com/arstechnica/index')).toBe('arstechnica.com');
    expect(siteHostKey('rss.example.org:8080')).toBe('example.org');
  });
});

describe('directoryFollowCheck', () => {
  it('counts a site followed through another of its feeds', () => {
    const followed = directoryFollowCheck(DIR, [{ url: 'https://arstechnica.com/feed', siteDomain: 'arstechnica.com' }]);
    expect(followed(ARS)).toBe(true);
    expect(followed(VERGE)).toBe(false);
  });

  it('still matches the directory feed itself, spelled differently', () => {
    const followed = directoryFollowCheck(DIR, [{ url: 'https://theverge.com/rss/index.xml' }]);
    expect(followed(VERGE)).toBe(true);
  });

  it('does not let one feed on a shared host stand for its neighbours', () => {
    const followed = directoryFollowCheck(DIR, [{ url: BBC_NEWS.url, siteDomain: 'bbc.co.uk' }]);
    expect(followed(BBC_NEWS)).toBe(true);
    expect(followed(BBC_SPORT)).toBe(false);
  });
});
