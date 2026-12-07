import { describe, it, expect } from 'vitest';
import { parseFeaturePath, isAboutPath, isSelfHostPath } from './marketingUrl';

describe('parseFeaturePath', () => {
  it('finds a section by its slug', () => {
    expect(parseFeaturePath('/features/sites')?.slug).toBe('sites');
    expect(parseFeaturePath('/features/explore/')?.slug).toBe('explore');
  });

  it('keeps the old bookmarks page working as the sites page', () => {
    expect(parseFeaturePath('/features/bookmarks')?.slug).toBe('sites');
  });

  it('answers null for anything else', () => {
    expect(parseFeaturePath('/features/')).toBeNull();
    expect(parseFeaturePath('/features/nope')).toBeNull();
    expect(parseFeaturePath('/features/sites/more')).toBeNull();
    expect(parseFeaturePath('/about')).toBeNull();
  });
});

describe('isAboutPath', () => {
  it('matches /about with or without a trailing slash, and nothing else', () => {
    expect(isAboutPath('/about')).toBe(true);
    expect(isAboutPath('/about/')).toBe(true);
    expect(isAboutPath('/about/team')).toBe(false);
    expect(isAboutPath('/')).toBe(false);
  });
});

describe('isSelfHostPath', () => {
  it('still matches', () => {
    expect(isSelfHostPath('/self-hosting')).toBe(true);
  });
});
