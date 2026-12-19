import { describe, it, expect } from 'vitest';
import { railPlaces, activeRailPlace } from './railPlaces';

const ids = (list: { id: string }[]) => list.map(p => p.id);

describe('railPlaces', () => {
  it('offers the places that exist today, in the board\'s order', () => {
    // Today, Posts, then Explore at the foot - the discovery door stayed, the
    // board moved it. See the rationale in railPlaces.
    expect(ids(railPlaces())).toEqual(['today', 'posts', 'explore']);
  });

  it('puts Reading between Today and Posts when it has somewhere to open', () => {
    const open = () => undefined;
    expect(ids(railPlaces({ onOpenReading: open }))).toEqual(['today', 'reading', 'posts', 'explore']);
    // And the row performs the callback rather than navigating anywhere.
    const reading = railPlaces({ onOpenReading: open }).find(p => p.id === 'reading');
    expect(reading?.run).toBe(open);
    expect(reading?.href).toBeUndefined();
  });

  it('offers Explore to everyone, model or not', () => {
    // Discovery search needs no model - it is the AI feature that moved to Ask.
    expect(ids(railPlaces({ hasModel: false }))).toContain('explore');
    expect(railPlaces().find(p => p.id === 'explore')?.href).toBe('/explore');
  });

  it('adds Ask only once a model is connected', () => {
    expect(ids(railPlaces({ hasModel: true }))).toEqual(['today', 'posts', 'ask', 'explore']);
    expect(ids(railPlaces({ hasModel: false }))).not.toContain('ask');
    expect(railPlaces({ hasModel: true }).find(p => p.id === 'ask')?.href).toBe('/ask');
  });

  it('points Posts at the blog manager rather than the public tab', () => {
    // Drafts only exist in the manager, so /blog is the honest destination.
    expect(railPlaces().find(p => p.id === 'posts')?.href).toBe('/blog');
  });
});

describe('activeRailPlace', () => {
  it('lights up Today on the new tab only', () => {
    expect(activeRailPlace('/')).toBe('today');
    expect(activeRailPlace('')).toBe('today');
  });

  it('claims the whole subtree a place owns', () => {
    expect(activeRailPlace('/blog')).toBe('posts');
    expect(activeRailPlace('/blog/new')).toBe('posts');
    expect(activeRailPlace('/blog/abc123')).toBe('posts');
    expect(activeRailPlace('/ask')).toBe('ask');
    expect(activeRailPlace('/ask/thread1')).toBe('ask');
    expect(activeRailPlace('/explore')).toBe('explore');
  });

  it('lights up nothing for settings or the admin console', () => {
    // Neither is in the rail's places - they are the avatar menu's, on the
    // account side of the split. A highlight with no row to land on is worse
    // than none. (The rail's identity footer is not a place either.)
    expect(activeRailPlace('/settings')).toBeNull();
    expect(activeRailPlace('/settings/reading')).toBeNull();
    expect(activeRailPlace('/admin')).toBeNull();
    expect(activeRailPlace('/admin/users')).toBeNull();
  });

  it('lights up nothing where the rail names nothing', () => {
    // Arrived from a link. Highlighting Today because nothing else matched
    // would tell the reader they are somewhere they are not.
    expect(activeRailPlace('/u/maren')).toBeNull();
    expect(activeRailPlace('/u/maren/a-post')).toBeNull();
    expect(activeRailPlace('/s/theverge.com')).toBeNull();
    expect(activeRailPlace('/t/design')).toBeNull();
    expect(activeRailPlace('/recent')).toBeNull();
    expect(activeRailPlace('/e/shared1')).toBeNull();
  });

  it('never lights Reading - it is a room, not a path', () => {
    // The room opens over whatever was underneath, so there is no address that
    // means "you are in Reading". The shell highlights that slot itself.
    for (const path of ['/', '/blog', '/explore', '/ask']) {
      expect(activeRailPlace(path)).not.toBe('reading');
    }
  });

  it('does not let a neighbouring path steal a place', () => {
    expect(activeRailPlace('/blogroll')).toBeNull();
  });

  it('only ever names a row that exists', () => {
    // Every id activeRailPlace can return has to be a row in the rail, or the
    // highlight lands on nothing.
    const known = new Set(ids(railPlaces({ hasModel: true, onOpenReading: () => undefined })));
    for (const path of ['/', '/blog', '/blog/new', '/explore', '/ask', '/ask/x']) {
      expect(known).toContain(activeRailPlace(path));
    }
  });
});