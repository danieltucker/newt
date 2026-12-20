/**
 * The queue as a sitting, not a live query.
 *
 * buildQueue (readingQueue.ts) answers "what fits in fifteen minutes?" over
 * the pile as it stands. The board asks for something else once you have
 * picked a window: the four articles it named stay the four, "1 of 4 done"
 * counts up as you go, and when the last one lands you get told the fifteen
 * minutes are yours - rather than the window quietly refilling itself with a
 * fifth article and the finish line walking away from you.
 *
 * So a session is the packed order frozen at the moment the chip was pressed,
 * plus what became of each entry since. It is a plain value, every operation
 * returns a new one, and nothing here talks to the server: the page records
 * an outcome here at the same moment it fires the request that makes it true,
 * and undo clears it the same way. Held in memory only - a reload starts a
 * fresh sitting, which is also what the reader would expect of one.
 */

import type { ReadingListItem } from '../types';
import { buildQueue, parseMinutes } from './readingQueue';

export type Outcome = 'done' | 'removed';

export interface ReadingSession {
  /** The chip it was packed for - '5', '15', '30' or 'all'. */
  capacity: string;
  /** The packed order, newest-saved first, frozen when the sitting began. */
  ids: readonly string[];
  /** What happened to each id so far. Absent means still waiting. */
  outcomes: Readonly<Record<string, Outcome>>;
  /** Ids the reader sent to the back with "keep for later" (S), in press order. */
  deferred: readonly string[];
  /** How big the pile was when this was packed; see restartIfEmpty. */
  packedFrom: number;
}

export interface SessionView {
  /** Every entry still represented, in reading order: waiting first, then
      deferred, done rows left where they were so the desktop list can strike
      them through in place. Removed rows are gone - they were never read and
      the board does not list them as part of the sitting. */
  rows: ReadingListItem[];
  /** The one in front of the reader, or null when the sitting is over. */
  upNext: ReadingListItem | null;
  /** Rows still waiting, in order - what the phone lists under the card. */
  remaining: ReadingListItem[];
  done: number;
  /** done + remaining: the "of 4" in "1 of 4 done". */
  total: number;
  doneMinutes: number;
  remainingMinutes: number;
  /** True once something was packed and nothing is left waiting. */
  finished: boolean;
}

export function startSession(pile: readonly ReadingListItem[], capacity: string): ReadingSession {
  const queue = buildQueue(pile, capacity);
  return {
    capacity,
    ids: queue.items.map(i => i.id),
    outcomes: {},
    deferred: [],
    packedFrom: pile.length,
  };
}

/**
 * A session packed when the pile was still loading (or empty) holds nothing,
 * and would hold nothing forever - so when the pile has since changed shape
 * and the session has nothing in it, it is repacked. Returns the same object
 * when there is nothing to do, so a caller can set state with it safely.
 */
export function restartIfEmpty(session: ReadingSession, pile: readonly ReadingListItem[]): ReadingSession {
  if (session.ids.length > 0) return session;
  if (pile.length === session.packedFrom) return session;
  return startSession(pile, session.capacity);
}

export function recordOutcome(session: ReadingSession, id: string, outcome: Outcome): ReadingSession {
  if (!session.ids.includes(id)) return session;
  return { ...session, outcomes: { ...session.outcomes, [id]: outcome } };
}

/** Undo: the entry is waiting again, where it was. */
export function clearOutcome(session: ReadingSession, id: string): ReadingSession {
  if (!(id in session.outcomes)) return session;
  const outcomes = { ...session.outcomes };
  delete outcomes[id];
  return { ...session, outcomes };
}

/** Keep for later: to the back of the waiting order. Pressing it twice moves nothing. */
export function deferItem(session: ReadingSession, id: string): ReadingSession {
  if (!session.ids.includes(id) || session.deferred.includes(id)) return session;
  return { ...session, deferred: [...session.deferred, id] };
}

/**
 * The session read against the live list. An id whose row has gone - deleted
 * from another tab, say - simply drops out; an id whose row left the pile
 * without this page recording why (archived elsewhere) is treated as removed,
 * because claiming it as read would be the one thing this screen must not do.
 */
export function viewSession(session: ReadingSession, items: readonly ReadingListItem[]): SessionView {
  const byId = new Map(items.map(i => [i.id, i]));
  const ordered = [
    ...session.ids.filter(id => !session.deferred.includes(id)),
    ...session.deferred,
  ];

  const rows: ReadingListItem[] = [];
  const remaining: ReadingListItem[] = [];
  let done = 0;
  let doneMinutes = 0;
  let remainingMinutes = 0;

  for (const id of ordered) {
    const item = byId.get(id);
    if (!item) continue;
    const outcome = session.outcomes[id] ?? (item.inLibrary ? 'removed' : undefined);
    if (outcome === 'removed') continue;
    rows.push(item);
    const mins = parseMinutes(item.readTime) ?? 0;
    if (outcome === 'done') {
      done += 1;
      doneMinutes += mins;
    } else {
      remaining.push(item);
      remainingMinutes += mins;
    }
  }

  return {
    rows,
    upNext: remaining[0] ?? null,
    remaining,
    done,
    total: done + remaining.length,
    doneMinutes,
    remainingMinutes,
    finished: session.ids.length > 0 && remaining.length === 0,
  };
}

/** Where a row stands in the sitting: "2 of 4". Null for a row not in it. */
export function positionOf(view: SessionView, id: string): string | null {
  const at = view.rows.findIndex(r => r.id === id);
  return at === -1 ? null : `${at + 1} of ${view.total}`;
}

/** "15 minute" for the queue line and the finish; "whole" has no number. */
export function capacityPhrase(capacity: string): string | null {
  const n = parseInt(capacity, 10);
  return isNaN(n) ? null : `${n} minute`;
}
