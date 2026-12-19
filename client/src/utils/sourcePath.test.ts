import { describe, it, expect } from 'vitest';
import { isSourcePath, SOURCES_PATH } from './sourcePath';

describe('isSourcePath', () => {
  it('claims the address and its trailing-slash spelling, nothing neighbourly', () => {
    expect(isSourcePath(SOURCES_PATH)).toBe(true);
    expect(isSourcePath('/sources/')).toBe(true);
    expect(isSourcePath('/sources/all')).toBe(false);
    expect(isSourcePath('/sourc')).toBe(false);
    expect(isSourcePath('/')).toBe(false);
    expect(isSourcePath('')).toBe(false);
  });
});