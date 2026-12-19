/**
 * The Sources route - where you go to see and reach everything you follow.
 * A path rather than an overlay because §4.5 gave it a screen of its own: the
 * phone tab bar's second door lands here, and a place deserves an address.
 */

export const SOURCES_PATH = '/sources';

export function isSourcePath(path: string): boolean {
  return path === SOURCES_PATH || path === SOURCES_PATH + '/';
}