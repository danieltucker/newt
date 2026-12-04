import { describe, it, expect } from 'vitest';
import { feedLabel, feedHost } from './feedLabel';

describe('feedHost', () => {
  it('strips the scheme, www and path', () => {
    expect(feedHost('https://www.example.com/blog/feed.xml')).toBe('example.com');
  });

  it('falls back to the raw string when the URL will not parse', () => {
    expect(feedHost('not a url')).toBe('not a url');
  });
});

describe('feedLabel', () => {
  it('prefers the name the user set', () => {
    expect(feedLabel({ name: 'Morning read', url: 'https://arstechnica.com/feed/', title: 'Ars' })).toBe('Morning read');
  });

  it("falls back to the publisher's own title before the hostname", () => {
    expect(feedLabel({ name: '', url: 'https://www.example.com/feed', title: 'Example Daily' }))
      .toBe('Example Daily');
  });

  it('falls back to the hostname with no name and no title', () => {
    expect(feedLabel({ name: '', url: 'https://www.example.com/feed' })).toBe('example.com');
  });

  it('treats a whitespace-only name or title as unset', () => {
    expect(feedLabel({ name: '   ', url: 'https://www.example.com/feed', title: '  ' })).toBe('example.com');
  });

  it('handles a missing name field', () => {
    expect(feedLabel({ url: 'https://arstechnica.com/feed/', title: 'Ars Technica' })).toBe('Ars Technica');
  });
});
