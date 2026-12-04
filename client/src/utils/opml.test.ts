// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { parseOpml, buildOpml } from './opml';
import { FeedSubscription } from '../types';

const FEEDLY = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="1.0">
  <head><title>Feedly</title></head>
  <body>
    <outline text="Tech" title="Tech">
      <outline type="rss" text="The Verge" title="The Verge" xmlUrl="https://www.theverge.com/rss/index.xml" htmlUrl="https://www.theverge.com/"/>
      <outline text="Nested">
        <outline type="rss" text="Deep" xmlUrl="https://deep.example/feed"/>
      </outline>
    </outline>
    <outline type="rss" text="Loose" xmlurl="https://loose.example/rss" htmlurl="https://loose.example"/>
    <outline type="rss" text="Again" xmlUrl="https://www.theverge.com/rss/index.xml"/>
    <outline type="rss" text="Bad" xmlUrl="javascript:alert(1)"/>
  </body>
</opml>`;

describe('parseOpml', () => {
  it('reads feeds with their folder and site, once each, skipping non-http', () => {
    expect(parseOpml(FEEDLY)).toEqual([
      { url: 'https://www.theverge.com/rss/index.xml', title: 'The Verge', siteUrl: 'https://www.theverge.com/', folder: 'Tech' },
      // Folders don't nest here; the nearest folder wins.
      { url: 'https://deep.example/feed', title: 'Deep', folder: 'Nested' },
      { url: 'https://loose.example/rss', title: 'Loose', siteUrl: 'https://loose.example' },
    ]);
  });

  it('throws on something that is not OPML', () => {
    expect(() => parseOpml('<html><body>hi</body></html>')).toThrow();
    expect(() => parseOpml('not xml at all <')).toThrow();
  });
});

describe('buildOpml', () => {
  const site = (over: Partial<FeedSubscription>): FeedSubscription =>
    ({ id: 'x', url: 'https://a.com/feed', name: '', position: 0, feedFolderId: null, ...over });

  it('round-trips through parseOpml, folders and all', () => {
    const xml = buildOpml(
      [
        site({ id: '1', url: 'https://a.com/feed', name: 'A & Co', feedFolderId: 'f1', siteDomain: 'a.com/blog' }),
        site({ id: '2', url: 'https://b.com/rss', title: 'B', position: 1 }),
      ],
      [{ id: 'f1', name: 'News "today"', color: '#000000', position: 0 }],
    );
    expect(parseOpml(xml)).toEqual([
      { url: 'https://a.com/feed', title: 'A & Co', siteUrl: 'https://a.com/blog', folder: 'News "today"' },
      { url: 'https://b.com/rss', title: 'B', siteUrl: 'https://b.com' },
    ]);
  });
});
