/** The reading list's own address: a page rather than a sheet raised over
    whatever you were reading, so the rail's Reading door and the phone tab
    bar's both land somewhere with a URL behind it. */
export const READING_PATH = '/reading';

export function isReadingPath(path: string): boolean {
  return path === READING_PATH || path === `${READING_PATH}/`;
}