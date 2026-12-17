import { describe, it, expect } from 'vitest';
import {
  matchesUserFilter, userSortValue, matchesCommentFilter, commentSortValue,
  matchesPostFilter, postSortValue, matchesAuditFilter, sortedBy, countBy,
  type AdminUser, type AdminComment, type AdminBlogPost,
} from './adminLists';

// These functions decide what every list in the admin console shows and in
// what order. They moved out of AdminPage.tsx unchanged; the tests pin the
// behaviours the comments claim, so a refactor can't quietly reorder a
// moderator's queue.

const AT = '2026-12-08T00:00:00.000Z';

function user(over: Partial<AdminUser> = {}): AdminUser {
  return {
    id: 'u1', username: 'maren', email: null, isAdmin: false, isPersona: false,
    bannedAt: null, totpEnabled: false, createdAt: AT, sites: 0, siteFolders: 0,
    readingItems: 0, comments: 0, blogPosts: 0, lastActiveAt: AT, ...over,
  };
}

function comment(over: Partial<AdminComment> = {}): AdminComment {
  return {
    id: 'c1', author: 'maren', articleTitle: 'A', articleUrl: 'https://x.example/a',
    title: null, snippet: 's', visibility: 'public', isReply: false, replies: 0,
    edits: 0, deleted: false, hidden: false, hiddenReason: '', screening: null,
    openReports: 0, createdAt: AT, updatedAt: AT, ...over,
  };
}

function post(over: Partial<AdminBlogPost> = {}): AdminBlogPost {
  return {
    id: 'p1', author: 'maren', title: 'A post', slug: 'a-post', excerpt: '',
    visibility: 'public', commentsEnabled: true, url: '/blog/a-post', comments: 0,
    publishedAt: AT, createdAt: AT, updatedAt: AT, ...over,
  };
}

describe('matchesUserFilter', () => {
  it('narrows by each mark on the row', () => {
    expect(matchesUserFilter(user({ isAdmin: true }), 'admins')).toBe(true);
    expect(matchesUserFilter(user({ bannedAt: AT }), 'banned')).toBe(true);
    expect(matchesUserFilter(user({ totpEnabled: true }), 'totp')).toBe(true);
    expect(matchesUserFilter(user(), 'noTotp')).toBe(true);
    expect(matchesUserFilter(user({ lastActiveAt: null }), 'idle')).toBe(true);
    expect(matchesUserFilter(user(), 'all')).toBe(true);
  });

  it('does not cross the marks over', () => {
    expect(matchesUserFilter(user(), 'admins')).toBe(false);
    expect(matchesUserFilter(user(), 'banned')).toBe(false);
    expect(matchesUserFilter(user({ lastActiveAt: null }), 'totp')).toBe(false);
    expect(matchesUserFilter(user(), 'idle')).toBe(false);
  });
});

describe('userSortValue', () => {
  it('puts never-active first when ordering by activity', () => {
    // "Least recently active" has to surface the accounts that never showed
    // up, so absent sorts as the beginning of time, not as NaN or absent.
    expect(userSortValue(user({ lastActiveAt: null }), 'active')).toBe(0);
    expect(userSortValue(user(), 'active')).toBe(new Date(AT).getTime());
  });

  it('folds case on names and reads counts as numbers', () => {
    expect(userSortValue(user({ username: 'Zoe' }), 'username')).toBe('zoe');
    expect(userSortValue(user({ sites: 7 }), 'sites')).toBe(7);
    expect(userSortValue(user({ comments: 3 }), 'comments')).toBe(3);
    expect(userSortValue(user({ blogPosts: 1 }), 'posts')).toBe(1);
  });
});

describe('matchesCommentFilter', () => {
  it('filters by visibility, reply, edits and deletion', () => {
    expect(matchesCommentFilter(comment({ visibility: 'friends' }), 'friends')).toBe(true);
    expect(matchesCommentFilter(comment({ isReply: true }), 'replies')).toBe(true);
    expect(matchesCommentFilter(comment({ edits: 2 }), 'edited')).toBe(true);
    expect(matchesCommentFilter(comment({ deleted: true }), 'deleted')).toBe(true);
    expect(matchesCommentFilter(comment({ edits: 0 }), 'edited')).toBe(false);
    expect(matchesCommentFilter(comment(), 'all')).toBe(true);
  });

  it('filters by what the AI screen said — review and hide only', () => {
    const screened = (verdict: string) => ({
      status: 'done', verdict, category: '', confidence: 0.9, reason: '', at: AT,
    });
    // The chip row is for work: an allow verdict is the boring majority, and
    // counting it as "flagged" would drown the ones that need a person.
    expect(matchesCommentFilter(comment({ screening: screened('review') }), 'aiFlagged')).toBe(true);
    expect(matchesCommentFilter(comment({ screening: screened('hide') }), 'aiFlagged')).toBe(true);
    expect(matchesCommentFilter(comment({ screening: screened('allow') }), 'aiFlagged')).toBe(false);
    expect(matchesCommentFilter(comment({ screening: null }), 'aiFlagged')).toBe(false);
    // A failed screen has no verdict — it is not a flag either.
    expect(matchesCommentFilter(
      comment({ screening: { status: 'failed', verdict: '', category: '', confidence: 0, reason: 'endpoint down', at: AT } }),
      'aiFlagged',
    )).toBe(false);
  });

  it('filters by hidden state, independently of deletion', () => {
    expect(matchesCommentFilter(comment({ hidden: true }), 'hidden')).toBe(true);
    expect(matchesCommentFilter(comment({ hidden: true, deleted: true }), 'deleted')).toBe(true);
    expect(matchesCommentFilter(comment({ hidden: true }), 'deleted')).toBe(false);
    expect(matchesCommentFilter(comment(), 'hidden')).toBe(false);
  });
});

describe('commentSortValue', () => {
  it('reads the four sortable columns', () => {
    expect(commentSortValue(comment({ author: 'Zed' }), 'author')).toBe('zed');
    expect(commentSortValue(comment({ replies: 4 }), 'replies')).toBe(4);
    expect(commentSortValue(comment({ edits: 1 }), 'edits')).toBe(1);
    expect(commentSortValue(comment(), 'posted')).toBe(new Date(AT).getTime());
  });
});

describe('matchesPostFilter', () => {
  it('calls a draft what an author calls it: private', () => {
    expect(matchesPostFilter(post({ visibility: 'private' }), 'drafts')).toBe(true);
    expect(matchesPostFilter(post({ visibility: 'public' }), 'drafts')).toBe(false);
  });

  it('filters visibility and the comments switch', () => {
    expect(matchesPostFilter(post({ visibility: 'friends' }), 'friends')).toBe(true);
    expect(matchesPostFilter(post({ commentsEnabled: false }), 'commentsOff')).toBe(true);
    expect(matchesPostFilter(post(), 'commentsOff')).toBe(false);
  });
});

describe('postSortValue', () => {
  it('keeps drafts at the top of "newest first"', () => {
    // A draft has never been published; sorted as the end of time it stays
    // where "newest first" puts the thing most likely to need looking at.
    expect(postSortValue(post({ visibility: 'private' }), 'published')).toBe(Number.MAX_SAFE_INTEGER);
    expect(postSortValue(post(), 'published')).toBe(new Date(AT).getTime());
  });

  it('folds case on text and reads counts', () => {
    expect(postSortValue(post({ author: 'Ann' }), 'author')).toBe('ann');
    expect(postSortValue(post({ title: 'Zeta' }), 'title')).toBe('zeta');
    expect(postSortValue(post({ comments: 5 }), 'comments')).toBe(5);
    expect(postSortValue(post({ updatedAt: AT }), 'updated')).toBe(new Date(AT).getTime());
  });
});

describe('matchesAuditFilter', () => {
  it('cuts the log into destructive and everything else', () => {
    expect(matchesAuditFilter({ destructive: true }, 'destructive')).toBe(true);
    expect(matchesAuditFilter({ destructive: false }, 'routine')).toBe(true);
    expect(matchesAuditFilter({ destructive: true }, 'all')).toBe(true);
    expect(matchesAuditFilter({ destructive: false }, 'destructive')).toBe(false);
  });
});

describe('sortedBy', () => {
  const items = [
    { name: 'b', n: 1 }, { name: 'a', n: 2 }, { name: 'c', n: 1 },
  ];
  const value = (i: { name: string; n: number }, k: 'n' | 'name') => (k === 'n' ? i.n : i.name);

  it('orders by the key, in both directions', () => {
    expect(sortedBy(items, 'n', 'asc', value, i => i.name).map(i => i.name)).toEqual(['b', 'c', 'a']);
    expect(sortedBy(items, 'n', 'desc', value, i => i.name).map(i => i.name)).toEqual(['a', 'b', 'c']);
  });

  it('breaks ties on the tiebreak, so equal rows never reshuffle', () => {
    // b and c both have n=1; without the tiebreak their order would be
    // whatever the server sent, and the list would jump on every reload.
    expect(sortedBy(items, 'n', 'asc', value, i => i.name).map(i => i.name)).toEqual(['b', 'c', 'a']);
    expect(sortedBy(items, 'name', 'desc', value, i => i.name).map(i => i.name)).toEqual(['c', 'b', 'a']);
  });

  it('does not mutate the input', () => {
    const input = [{ name: 'b', n: 1 }, { name: 'a', n: 2 }];
    sortedBy(input, 'n', 'asc', value, i => i.name);
    expect(input.map(i => i.name)).toEqual(['b', 'a']);
  });
});

describe('countBy', () => {
  // A two-chip slice of the real vocabulary, as every real caller passes a
  // complete map: countBy's F is inferred from it and from the predicate
  // together, so a map missing a filter its chips render is a type error -
  // the bug this prevents is a chip row that forgot a filter.
  const userLabels: Record<'admins' | 'idle', string> = { admins: 'Admins', idle: 'Never active' };
  const isUserFilter = (u: AdminUser, f: 'admins' | 'idle') => matchesUserFilter(u, f);

  it('counts each chip against the items given', () => {
    const counts = countBy([user({ isAdmin: true }), user(), user({ isAdmin: true })], userLabels, isUserFilter);
    expect(counts).toEqual({ admins: 2, idle: 0 });
  });

  it('describes the searched subset, not the whole list', () => {
    // The chips are counted against whatever search already found - that is
    // the documented reading ("3 of these are admins"), and it falls out of
    // passing the filtered array in.
    const subset = [user({ lastActiveAt: null })];
    expect(countBy(subset, userLabels, isUserFilter)).toEqual({ admins: 0, idle: 1 });
  });

  it('handles an empty list', () => {
    expect(countBy([], userLabels, isUserFilter)).toEqual({ admins: 0, idle: 0 });
  });
});
