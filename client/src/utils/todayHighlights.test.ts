import { describe, it, expect } from 'vitest';
import { pickHighlights } from './todayHighlights';

interface S { id: string; imageUrl?: string | null; fav?: boolean; read?: boolean }
const opts = { isFavorite: (s: S) => !!s.fav, isRead: (s: S) => !!s.read };
const ids = (l: S[]) => l.map(s => s.id);

describe('pickHighlights', () => {
  it('is empty for an empty page', () => {
    expect(pickHighlights<S>([], opts)).toEqual({ lead: null, more: [] });
  });

  it('leads with a favorite that brought a picture', () => {
    const items: S[] = [
      { id: 'pic', imageUrl: 'x' },
      { id: 'fav' , fav: true },
      { id: 'favpic', fav: true, imageUrl: 'x' },
    ];
    expect(pickHighlights(items, opts).lead?.id).toBe('favpic');
  });

  it('falls back to any favorite, then any picture, then the newest', () => {
    expect(pickHighlights<S>([{ id: 'pic', imageUrl: 'x' }, { id: 'fav', fav: true }], opts).lead?.id).toBe('fav');
    expect(pickHighlights<S>([{ id: 'a' }, { id: 'pic', imageUrl: 'x' }], opts).lead?.id).toBe('pic');
    expect(pickHighlights<S>([{ id: 'a' }, { id: 'b' }], opts).lead?.id).toBe('a');
  });

  it('prefers favorites for the three that follow, kept in river order', () => {
    const items: S[] = [
      { id: 'lead', fav: true, imageUrl: 'x' },
      { id: 'n1' }, { id: 'f1', fav: true }, { id: 'n2' }, { id: 'n3' }, { id: 'f2', fav: true },
    ];
    const h = pickHighlights(items, opts);
    expect(h.lead?.id).toBe('lead');
    expect(ids(h.more)).toEqual(['n1', 'f1', 'f2']);
  });

  it('passes over read stories while unread ones remain', () => {
    const items: S[] = [
      { id: 'readpic', imageUrl: 'x', fav: true, read: true },
      { id: 'u1' }, { id: 'u2', imageUrl: 'x' }, { id: 'u3' }, { id: 'u4' },
    ];
    const h = pickHighlights(items, opts);
    expect(h.lead?.id).toBe('u2');
    expect(ids(h.more)).toEqual(['u1', 'u3', 'u4']);
  });

  it('fills the three from read stories when the unread run short', () => {
    // The case that left the welcome with a lead and nothing under it: one
    // unread story on a page that was otherwise read.
    const items: S[] = [
      { id: 'r1', read: true }, { id: 'r2', read: true, fav: true },
      { id: 'u1', imageUrl: 'x' }, { id: 'r3', read: true }, { id: 'r4', read: true },
    ];
    const h = pickHighlights(items, opts);
    expect(h.lead?.id).toBe('u1');
    // The read favorite first, then the newest read - in river order.
    expect(ids(h.more)).toEqual(['r1', 'r2', 'r3']);
  });

  it('uses read stories when everything is read', () => {
    const items: S[] = [{ id: 'a', read: true }, { id: 'b', read: true }];
    expect(pickHighlights(items, opts).lead?.id).toBe('a');
  });
});
