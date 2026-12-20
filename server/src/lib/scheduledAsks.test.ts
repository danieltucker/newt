import { describe, it, expect } from 'vitest';
import { nextRunFrom, isValidTime } from './scheduledAsks';

// The schedule clock's arithmetic, anchored to fixed instants so the tests
// assert calendar facts rather than run-day accidents.
describe('nextRunFrom', () => {
  it('lands on the time today while it is still ahead', () => {
    const from = new Date(Date.UTC(2026, 11, 20, 6, 0, 0));
    expect(nextRunFrom('07:00', from).toISOString()).toBe('2026-12-20T07:00:00.000Z');
  });

  it('rolls to tomorrow once the time has passed', () => {
    const from = new Date(Date.UTC(2026, 11, 20, 8, 0, 0));
    expect(nextRunFrom('07:00', from).toISOString()).toBe('2026-12-21T07:00:00.000Z');
  });

  it('is strictly after, never equal - a run at the exact instant is not due again', () => {
    const from = new Date(Date.UTC(2026, 11, 20, 7, 0, 0));
    expect(nextRunFrom('07:00', from).toISOString()).toBe('2026-12-21T07:00:00.000Z');
  });

  it('falls back to the default morning on a malformed time', () => {
    const from = new Date(Date.UTC(2026, 11, 20, 6, 0, 0));
    expect(nextRunFrom('nope', from).toISOString()).toBe('2026-12-20T07:00:00.000Z');
  });
});

describe('isValidTime', () => {
  it('accepts the HH:MM shape and rejects everything else', () => {
    expect(isValidTime('07:00')).toBe(true);
    expect(isValidTime('23:59')).toBe(true);
    expect(isValidTime('7:00')).toBe(false);
    expect(isValidTime('0700')).toBe(false);
    expect(isValidTime('07:60')).toBe(true); // shape-only; minutes are the route's problem
    expect(isValidTime(null)).toBe(false);
    expect(isValidTime(7)).toBe(false);
  });
});