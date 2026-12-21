import { describe, it, expect } from 'vitest';
import { draftOf, profilePatch, isDirty, moveLink } from './profileDraft';

const base = draftOf({
  firstName: 'Maren', lastName: null, email: 'maren@example.com',
  avatar: null, coverTheme: null, coverImage: null,
  profileLinks: [{ platform: 'bluesky', url: 'https://bsky.app/profile/m' }, { platform: 'website', url: 'https://m.test' }],
});

describe('profilePatch', () => {
  it('is empty for an untouched draft, and for whitespace alone', () => {
    expect(profilePatch(base, base)).toEqual({});
    expect(isDirty(base, { ...base, firstName: ' Maren ' })).toBe(false);
  });

  it('sends only what changed, with empty text as null', () => {
    expect(profilePatch(base, { ...base, lastName: 'Ashby ', email: '' }))
      .toEqual({ lastName: 'Ashby', email: null });
    expect(profilePatch(base, { ...base, coverTheme: 'moss', avatar: 'data:x' }))
      .toEqual({ coverTheme: 'moss', avatar: 'data:x' });
  });

  it('counts a reorder of the links as a change', () => {
    const swapped = moveLink(base.profileLinks, 0, 1);
    expect(profilePatch(base, { ...base, profileLinks: swapped })).toEqual({ profileLinks: swapped });
  });
});

describe('moveLink', () => {
  const l = (url: string) => ({ platform: 'website', url });
  it('moves within bounds and leaves a bad index alone', () => {
    const list = [l('a'), l('b'), l('c')];
    expect(moveLink(list, 2, 0).map(x => x.url)).toEqual(['c', 'a', 'b']);
    expect(moveLink(list, 0, 9).map(x => x.url)).toEqual(['b', 'c', 'a']);
    expect(moveLink(list, 5, 0)).toBe(list);
  });
});
