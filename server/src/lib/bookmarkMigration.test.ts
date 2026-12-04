import { describe, it, expect } from 'vitest';
import {
  planUserMigration, noticeBody, chosenColor,
  MigrationBookmark, MigrationInput, FeedOutcome,
} from './bookmarkMigration';
import { deriveColor } from './siteAddress';

// The one piece of v2 that deletes user data, so every route a bookmark can
// take is pinned down here: what becomes a site, what's removed, and above all
// what is *kept* because we couldn't be sure.

function bm(id: string, over: Partial<MigrationBookmark> = {}): MigrationBookmark {
  return { id, name: id.toUpperCase(), domain: `${id}.com`, color: deriveColor(`${id}.com`), pinned: false, folder: null, ...over };
}

function input(bookmarks: MigrationBookmark[], outcomes: Record<string, FeedOutcome>, over: Partial<MigrationInput> = {}): MigrationInput {
  return {
    bookmarks,
    outcomes: new Map(Object.entries(outcomes)),
    subscriptions: [],
    feedFolders: [],
    final: false,
    maxSubscriptions: 200,
    maxFolders: 50,
    ...over,
  };
}

const feed = (url: string): FeedOutcome => ({ ok: true, url });
const fail = (reason: 'no-feed' | 'unreachable' | 'private-address' | 'no-host' | 'empty' | 'invalid'): FeedOutcome =>
  ({ ok: false, reason, error: reason });

describe('planUserMigration', () => {
  it('turns a bookmark with a feed into a site, keeping its name and domain', () => {
    const plan = planUserMigration(input([bm('a')], { a: feed('https://a.com/feed') }));
    expect(plan.creates).toEqual([expect.objectContaining({
      bookmarkIds: ['a'], url: 'https://a.com/feed', name: 'A', siteDomain: 'a.com', favorite: false, color: null, folder: null,
    })]);
    expect(plan.converted.map(n => n.bookmarkId)).toEqual(['a']);
    expect(plan.removed).toEqual([]);
  });

  it('makes a pinned bookmark a favorite', () => {
    const plan = planUserMigration(input([bm('a', { pinned: true })], { a: feed('https://a.com/feed') }));
    expect(plan.creates[0].favorite).toBe(true);
  });

  it('removes bookmarks whose site has no feed, for every permanent reason', () => {
    const reasons = ['no-feed', 'empty', 'private-address', 'no-host', 'invalid'] as const;
    const bookmarks = reasons.map(r => bm(r.replace('-', '')));
    const outcomes = Object.fromEntries(reasons.map(r => [r.replace('-', ''), fail(r)]));
    const plan = planUserMigration(input(bookmarks, outcomes));
    expect(plan.removed).toHaveLength(reasons.length);
    expect(plan.creates).toEqual([]);
    expect(plan.kept).toEqual([]);
  });

  it('removes a bookmark whose feed is on a blocked domain', () => {
    const plan = planUserMigration(input([bm('a')], { a: { ok: false, reason: 'blocked', error: 'blocked' } }));
    expect(plan.removed.map(n => n.bookmarkId)).toEqual(['a']);
  });

  it('keeps an unreachable site for the next run instead of deleting it', () => {
    // A site that was down during the deploy must not be lost.
    const plan = planUserMigration(input([bm('a')], { a: fail('unreachable') }));
    expect(plan.kept.map(n => n.bookmarkId)).toEqual(['a']);
    expect(plan.removed).toEqual([]);
  });

  it('removes unreachable sites on the --final run', () => {
    const plan = planUserMigration(input([bm('a')], { a: fail('unreachable') }, { final: true }));
    expect(plan.removed.map(n => n.bookmarkId)).toEqual(['a']);
  });

  it('never deletes a bookmark it has no outcome for', () => {
    // An interrupted run, or a bookmark the script didn't get to.
    const plan = planUserMigration(input([bm('a')], {}, { final: true }));
    expect(plan.kept.map(n => n.bookmarkId)).toEqual(['a']);
    expect(plan.removed).toEqual([]);
  });

  it('folds a bookmark into a site the user already follows, favoriting it if pinned', () => {
    const plan = planUserMigration(input(
      [bm('a', { pinned: true })],
      { a: feed('https://www.a.com/feed/') },
      { subscriptions: [{ id: 's1', url: 'https://a.com/feed', favorite: false, color: null, siteDomain: null }] },
    ));
    expect(plan.creates).toEqual([]);
    expect(plan.merges).toEqual([{ subscriptionId: 's1', bookmarkIds: ['a'], data: { favorite: true, siteDomain: 'a.com' } }]);
    expect(plan.converted.map(n => n.bookmarkId)).toEqual(['a']);
  });

  it('never un-favorites or recolours a site the user already has', () => {
    const plan = planUserMigration(input(
      [bm('a', { color: '#123456' })],
      { a: feed('https://a.com/feed') },
      { subscriptions: [{ id: 's1', url: 'https://a.com/feed', favorite: true, color: '#ABCDEF', siteDomain: 'a.com' }] },
    ));
    expect(plan.merges[0].data).toEqual({});
  });

  it('makes one site from two bookmarks that resolve to the same feed', () => {
    const plan = planUserMigration(input(
      [bm('a'), bm('b', { pinned: true })],
      { a: feed('https://same.com/feed'), b: feed('https://same.com/feed') },
    ));
    expect(plan.creates).toHaveLength(1);
    expect(plan.creates[0].bookmarkIds).toEqual(['a', 'b']);
    expect(plan.creates[0].favorite).toBe(true);
    expect(plan.converted).toHaveLength(2);
  });

  it('files into an existing folder by name, case-insensitively', () => {
    const plan = planUserMigration(input(
      [bm('a', { folder: { name: 'News ', color: '#111111' } })],
      { a: feed('https://a.com/feed') },
      { feedFolders: [{ id: 'f1', name: 'news' }] },
    ));
    expect(plan.creates[0].folder).toEqual({ existingId: 'f1' });
    expect(plan.newFolders).toEqual([]);
  });

  it('creates a missing folder once, with the bookmark folder colour', () => {
    const plan = planUserMigration(input(
      [bm('a', { folder: { name: 'Dev', color: '#4AA3DF' } }), bm('b', { folder: { name: 'dev', color: '#000000' } })],
      { a: feed('https://a.com/feed'), b: feed('https://b.com/feed') },
    ));
    expect(plan.newFolders).toEqual([{ key: 'dev', name: 'Dev', color: '#4AA3DF' }]);
    expect(plan.creates.map(c => c.folder)).toEqual([{ newKey: 'dev' }, { newKey: 'dev' }]);
  });

  it('still creates the site, unfiled, when the folder cap is reached', () => {
    const plan = planUserMigration(input(
      [bm('a', { folder: { name: 'New', color: '#111111' } })],
      { a: feed('https://a.com/feed') },
      { feedFolders: [{ id: 'f1', name: 'Old' }], maxFolders: 1 },
    ));
    expect(plan.creates[0].folder).toBeNull();
    expect(plan.newFolders).toEqual([]);
  });

  it('keeps bookmarks past the site limit rather than deleting them', () => {
    const plan = planUserMigration(input(
      [bm('a'), bm('b')],
      { a: feed('https://a.com/feed'), b: feed('https://b.com/feed') },
      { maxSubscriptions: 1 },
    ));
    expect(plan.creates.map(c => c.bookmarkIds[0])).toEqual(['a']);
    expect(plan.kept.map(n => n.bookmarkId)).toEqual(['b']);
  });

  it('keeps the bookmark path in the site address, so clicking still opens that page', () => {
    // A GitHub profile bookmark has to open the profile, not github.com.
    const plan = planUserMigration(input(
      [bm('g', { domain: 'https://www.GitHub.com/someone/' })],
      { g: feed('https://github.com/someone.atom') },
    ));
    expect(plan.creates[0].siteDomain).toBe('github.com/someone');
  });

  it('keeps an explicit http:// for a site that only speaks http', () => {
    const plan = planUserMigration(input([bm('h', { domain: 'http://old.example.org/blog' })], { h: feed('http://old.example.org/feed') }));
    expect(plan.creates[0].siteDomain).toBe('http://old.example.org/blog');
  });
});

describe('chosenColor', () => {
  it('drops a colour that is just what the domain derives', () => {
    expect(chosenColor(deriveColor('a.com'), 'a.com')).toBeNull();
    expect(chosenColor(deriveColor('a.com').toLowerCase(), 'a.com')).toBeNull();
  });

  it('keeps a colour someone picked, normalised to upper case', () => {
    const picked = deriveColor('a.com') === '#5E6AD2' ? '#FF4500' : '#5E6AD2';
    expect(chosenColor(picked.toLowerCase(), 'a.com')).toBe(picked);
  });

  it('ignores anything that is not #RRGGBB', () => {
    expect(chosenColor('red', 'a.com')).toBeNull();
    expect(chosenColor('', 'a.com')).toBeNull();
  });
});

describe('noticeBody', () => {
  it('says nothing when the run changed nothing', () => {
    const plan = planUserMigration(input([bm('a')], { a: fail('unreachable') }));
    expect(noticeBody(plan)).toBeNull();
  });

  it('lists what was removed by name, domain and reason', () => {
    const plan = planUserMigration(input(
      [bm('a'), bm('plex', { name: 'Plex', domain: 'app.plex.tv' }), bm('c')],
      { a: feed('https://a.com/feed'), plex: fail('no-feed'), c: fail('unreachable') },
    ));
    const body = noticeBody(plan)!;
    expect(body).toContain('Now sites (1)');
    expect(body).toContain('- A (a.com)');
    expect(body).toContain('- Plex (app.plex.tv): no RSS feed');
    expect(body).toContain('1 more couldn\'t be checked this time');
  });

  it('caps a long list', () => {
    const many = Array.from({ length: 45 }, (_, i) => bm(`s${i}`));
    const plan = planUserMigration(input(many, Object.fromEntries(many.map(b => [b.id, fail('no-feed')]))));
    expect(noticeBody(plan)).toContain('- and 5 more');
  });
});
