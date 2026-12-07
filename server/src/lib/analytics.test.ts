import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  validateEvent, referrerHostOf, isBot, optedOut, visitorHash, dayOf, PATH_TEMPLATES,
  spendEventBudget, resetEventBudgets, DAILY_EVENTS_PER_NETWORK,
} from './analytics';

describe('spendEventBudget', () => {
  const DAY = new Date('2026-12-08T10:00:00Z');

  it('grants up to the daily allowance per network, then nothing', () => {
    resetEventBudgets();
    expect(spendEventBudget('203.0.113.7', DAILY_EVENTS_PER_NETWORK - 5, DAY)).toBe(DAILY_EVENTS_PER_NETWORK - 5);
    expect(spendEventBudget('203.0.113.7', 20, DAY)).toBe(5);
    expect(spendEventBudget('203.0.113.7', 20, DAY)).toBe(0);
    // Another network is counted separately.
    expect(spendEventBudget('198.51.100.1', 20, DAY)).toBe(20);
  });

  it('starts again on the next UTC day', () => {
    resetEventBudgets();
    spendEventBudget('203.0.113.7', DAILY_EVENTS_PER_NETWORK, DAY);
    expect(spendEventBudget('203.0.113.7', 20, new Date('2026-12-09T00:00:01Z'))).toBe(20);
  });
});

describe('validateEvent', () => {
  const base = { type: 'page_view', path: '/' };

  it('accepts a known event on a known page', () => {
    expect(validateEvent(base, 'newt.page')).toMatchObject({ type: 'page_view', path: '/' });
  });

  it('refuses an unknown type or a raw path', () => {
    expect(validateEvent({ ...base, type: 'keystroke' }, null)).toBeNull();
    // The whole point of templates: a real address names somebody.
    expect(validateEvent({ ...base, path: '/u/maren' }, null)).toBeNull();
    expect(validateEvent({ ...base, path: '/search?q=private' }, null)).toBeNull();
    expect(validateEvent(null, null)).toBeNull();
    expect(validateEvent('page_view', null)).toBeNull();
  });

  it('drops fields that are off the lists rather than storing them', () => {
    const e = validateEvent({
      type: 'article_click', path: '/', surface: 'nowhere', layout: 'grid',
      domain: 'not a host', feedItemId: 'DROP TABLE', count: -1,
    }, null)!;
    expect(e).toMatchObject({ surface: null, layout: null, domain: null, feedItemId: null, count: null });
  });

  it('keeps the fields that are on them', () => {
    const e = validateEvent({
      type: 'article_click', path: '/', surface: 'feed', layout: 'magazine',
      domain: 'WWW.TheVerge.com', feedItemId: 'cmxdj05q3001hdgwc4ygxo2u6',
    }, null)!;
    expect(e).toMatchObject({ surface: 'feed', layout: 'magazine', domain: 'theverge.com', feedItemId: 'cmxdj05q3001hdgwc4ygxo2u6' });
  });

  it('records a search’s tab and count, and has nowhere to put its words', () => {
    const e = validateEvent({ type: 'search', path: '/search', tab: 'posts', count: 12, q: 'secret', query: 'secret' }, null)!;
    expect(e).toMatchObject({ tab: 'posts', count: 12 });
    expect(JSON.stringify(e)).not.toContain('secret');
  });

  it('keeps only the host of an outside referrer, and only on page views', () => {
    expect(validateEvent({ ...base, referrer: 'https://news.ycombinator.com/item?id=1' }, 'newt.page')!.referrerHost)
      .toBe('news.ycombinator.com');
    expect(validateEvent({ ...base, referrer: 'https://newt.page/u/maren' }, 'newt.page')!.referrerHost).toBeNull();
    expect(validateEvent({ type: 'search', path: '/search', referrer: 'https://x.example/' }, null)!.referrerHost).toBeNull();
  });
});

describe('referrerHostOf', () => {
  it('reads nothing out of garbage', () => {
    expect(referrerHostOf('javascript:alert(1)', null)).toBeNull();
    expect(referrerHostOf('', null)).toBeNull();
    expect(referrerHostOf(42, null)).toBeNull();
  });
});

describe('isBot and optedOut', () => {
  it('drops crawlers, headless browsers and plain HTTP clients, and an empty agent', () => {
    for (const ua of ['Googlebot/2.1', 'Mozilla/5.0 HeadlessChrome/120', 'curl/8.4', 'python-requests/2', 'Slackbot-LinkExpanding', '']) {
      expect(isBot(ua)).toBe(true);
    }
  });

  it('lets an ordinary browser through', () => {
    expect(isBot('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36')).toBe(false);
    expect(isBot('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')).toBe(false);
  });

  it('honors DNT and GPC', () => {
    expect(optedOut(n => (n === 'dnt' ? '1' : undefined))).toBe(true);
    expect(optedOut(n => (n === 'sec-gpc' ? '1' : undefined))).toBe(true);
    expect(optedOut(() => undefined)).toBe(false);
  });
});

describe('visitorHash and dayOf', () => {
  it('is stable within a salt and different across salts', () => {
    expect(visitorHash('a', '1.2.3.4', 'ua')).toBe(visitorHash('a', '1.2.3.4', 'ua'));
    expect(visitorHash('a', '1.2.3.4', 'ua')).not.toBe(visitorHash('b', '1.2.3.4', 'ua'));
    expect(visitorHash('a', '1.2.3.4', 'ua')).not.toContain('1.2.3.4');
  });

  it('names the UTC day', () => {
    expect(dayOf(new Date('2026-12-08T23:59:59.999Z'))).toBe('2026-12-08');
    expect(dayOf(new Date('2026-12-09T00:00:00.000Z'))).toBe('2026-12-09');
  });
});

describe('path templates', () => {
  it('match the client’s list exactly', () => {
    // The client turns real paths into these; a template it can send that the
    // server refuses is an event silently lost, and the reverse is dead code.
    const src = readFileSync(join(__dirname, '..', '..', '..', 'client', 'src', 'utils', 'analytics.ts'), 'utf8');
    const block = src.slice(src.indexOf('export const PATH_TEMPLATES'), src.indexOf('] as const'));
    const client = [...block.matchAll(/'([^']+)'/g)].map(m => m[1]);
    expect(client.sort()).toEqual([...PATH_TEMPLATES].sort());
  });
});
