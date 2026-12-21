import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { localToUtc, utcToLocal, formatScheduleTime } from './scheduleTime';

// The conversion is only interesting away from UTC, so the suite pins a zone
// with an offset and a daylight-saving rule of its own.
const ORIGINAL_TZ = process.env.TZ;
beforeAll(() => { process.env.TZ = 'America/Los_Angeles'; });
afterAll(() => { process.env.TZ = ORIGINAL_TZ; });

const winter = new Date('2026-01-15T12:00:00Z');   // PST, UTC-8
const summer = new Date('2026-07-15T12:00:00Z');   // PDT, UTC-7

describe('scheduleTime', () => {
  it('turns a local morning into the UTC the server runs on', () => {
    expect(localToUtc('07:00', winter)).toBe('15:00');
    expect(localToUtc('07:00', summer)).toBe('14:00');
  });

  it('wraps past midnight in both directions', () => {
    expect(localToUtc('20:30', winter)).toBe('04:30');
    expect(utcToLocal('04:30', winter)).toBe('20:30');
  });

  it('round-trips', () => {
    for (const t of ['00:00', '07:00', '12:45', '23:59']) {
      expect(utcToLocal(localToUtc(t, summer), summer)).toBe(t);
    }
  });

  it('says the local time the way a reader would', () => {
    expect(formatScheduleTime('15:00', winter, 'en-US')).toBe('7:00 AM');
  });

  it('leaves what it cannot read alone', () => {
    expect(localToUtc('7am')).toBe('7am');
    expect(utcToLocal('25:00')).toBe('25:00');
    expect(formatScheduleTime('')).toBe('');
  });
});
