import { describe, it, expect } from 'vitest';
import {
  isAskPath, parseAskPath, askPathFor, askArticlePath, askQuestionPath,
  legacyAskPath, askReferencePath, parseAskRefs,
} from './askUrl';

describe('isAskPath', () => {
  it('matches the index and a thread', () => {
    expect(isAskPath('/ask')).toBe(true);
    expect(isAskPath('/ask/')).toBe(true);
    expect(isAskPath('/ask/abc123')).toBe(true);
  });

  it('does not match a neighbouring path', () => {
    // The prefix test must not claim /asking or an unrelated route.
    expect(isAskPath('/asking')).toBe(false);
    expect(isAskPath('/blog')).toBe(false);
    expect(isAskPath('/')).toBe(false);
  });

  it('does not claim the old addresses', () => {
    // Those redirect rather than rendering - see App.
    expect(isAskPath('/research/abc123')).toBe(false);
    expect(isAskPath('/explore/abc123')).toBe(false);
  });
});

describe('parseAskPath', () => {
  it('reads the thread id', () => {
    expect(parseAskPath('/ask/abc123')).toBe('abc123');
    expect(parseAskPath('/ask/abc123/')).toBe('abc123');
  });

  it('returns null for the bare index', () => {
    expect(parseAskPath('/ask')).toBeNull();
    expect(parseAskPath('/ask/')).toBeNull();
  });

  it('round-trips an id that needs encoding', () => {
    const id = 'a b/c';
    expect(parseAskPath(askPathFor(id))).toBe(id);
  });
});

// The feature was Research until v1.17.0 and Explore until v2.0. Thread links
// were shareable from the day they existed, so both old addresses have to keep
// landing on the same thread.
describe('legacyAskPath', () => {
  it('moves /research, index and thread alike', () => {
    expect(legacyAskPath('/research/abc123')).toBe('/ask/abc123');
    expect(legacyAskPath('/research')).toBe('/ask');
    expect(legacyAskPath('/research/')).toBe('/ask');
    expect(legacyAskPath('/researchers')).toBeNull();
  });

  it('moves an /explore thread', () => {
    expect(legacyAskPath('/explore/abc123')).toBe('/ask/abc123');
    expect(legacyAskPath('/explore/abc123/')).toBe('/ask/abc123');
    expect(parseAskPath(legacyAskPath('/explore/abc123')!)).toBe('abc123');
  });

  // Bare /explore is discovery search now, so it only moves when the link can
  // only have meant a thread.
  it('moves a bare /explore that seeded a thread with an article', () => {
    expect(legacyAskPath('/explore', '?url=https%3A%2F%2Fx.test%2Fa&title=A'))
      .toBe('/ask?url=https%3A%2F%2Fx.test%2Fa&title=A');
    expect(legacyAskPath('/explore', '?ref=https%3A%2F%2Fx.test%2Fa'))
      .toBe('/ask?ref=https%3A%2F%2Fx.test%2Fa');
    expect(legacyAskPath('/explore', '?q=why&url=https%3A%2F%2Fx.test%2Fa'))
      .toBe('/ask?q=why&url=https%3A%2F%2Fx.test%2Fa');
  });

  it('leaves discovery alone', () => {
    expect(legacyAskPath('/explore')).toBeNull();
    expect(legacyAskPath('/explore/')).toBeNull();
    expect(legacyAskPath('/explore', '?q=looms')).toBeNull();
    expect(legacyAskPath('/explorers')).toBeNull();
    expect(legacyAskPath('/ask/abc123')).toBeNull();
  });

  it('carries the query string over', () => {
    // A seeded link is exactly the kind that gets shared, so dropping the
    // query would redirect to an empty page.
    expect(legacyAskPath('/research', '?url=https%3A%2F%2Fx.test%2Fa'))
      .toBe('/ask?url=https%3A%2F%2Fx.test%2Fa');
  });
});

describe('askArticlePath', () => {
  it('carries the url, and the title when there is one', () => {
    const params = new URLSearchParams(askArticlePath('https://x.test/a', 'A Title').split('?')[1]);
    expect(params.get('url')).toBe('https://x.test/a');
    expect(params.get('title')).toBe('A Title');
  });

  it('omits the title rather than sending an empty one', () => {
    expect(askArticlePath('https://x.test/a')).not.toContain('title=');
  });
});

describe('askQuestionPath', () => {
  it('carries the question, and the url when there is one', () => {
    const params = new URLSearchParams(askQuestionPath('why is the sky blue?', 'https://x.test/a').split('?')[1]);
    expect(params.get('q')).toBe('why is the sky blue?');
    expect(params.get('url')).toBe('https://x.test/a');
  });

  it('works without an article - a question away from one is still a question', () => {
    const path = askQuestionPath('what is a newt?');
    expect(new URLSearchParams(path.split('?')[1]).get('q')).toBe('what is a newt?');
    expect(path).not.toContain('url=');
  });

  it('encodes a question containing separators', () => {
    // A question with & or = in it must not split into extra params.
    const path = askQuestionPath('a=b & c?');
    const params = new URLSearchParams(path.split('?')[1]);
    expect(params.get('q')).toBe('a=b & c?');
    expect([...params.keys()]).toEqual(['q']);
  });

  it('carries attached articles alongside the question', () => {
    // The newt button's Ask field collects both at once: a question, and the
    // articles a /reference pinned to it before it was sent.
    const path = askQuestionPath('compare these', undefined, ['https://x.test/a', 'https://y.test/b']);
    const search = path.split('?').slice(1).join('?');
    expect(new URLSearchParams(search).get('q')).toBe('compare these');
    expect(parseAskRefs(search)).toEqual(['https://x.test/a', 'https://y.test/b']);
  });

  it('adds no ref= when nothing was attached', () => {
    expect(askQuestionPath('what is a newt?')).not.toContain('ref=');
  });
});

describe('askReferencePath', () => {
  it('round-trips one article', () => {
    const path = askReferencePath('https://x.test/a?b=c');
    expect(parseAskRefs(path.split('?').slice(1).join('?')))
      .toEqual(['https://x.test/a?b=c']);
  });

  it('keeps several, in the order they were added', () => {
    // Order is the reader's: "compare these two" is a different question from
    // "compare those two", and the chips are drawn in this sequence.
    const urls = ['https://x.test/a', 'https://y.test/b', 'https://z.test/c'];
    const path = askReferencePath(urls);
    expect(parseAskRefs(path.split('?').slice(1).join('?'))).toEqual(urls);
  });

  it('does not collide with ?q= or ?url=', () => {
    // The three seeds mean different things - ask this, be about this, and have
    // this to hand - so a reference must never be read as either of the others.
    const params = new URLSearchParams(askReferencePath('https://x.test/a').split('?')[1]);
    expect([...params.keys()]).toEqual(['ref']);
  });

  it('finds nothing in a link that carries no references', () => {
    expect(parseAskRefs('?q=hello')).toEqual([]);
    expect(parseAskRefs('')).toEqual([]);
  });
});
