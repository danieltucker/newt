// A scheduled ask's time of day, between the reader's clock and the server's.
//
// The server stores and runs a scheduled ask at an "HH:MM" in UTC
// (lib/scheduledAsks nextRunFrom), which is the only zone it can be sure of.
// The page used to show that string as it came and send the time input's value
// straight back, so "Morning brief runs every day at 07:00" was 07:00 in
// London - eleven at night the evening before in California - and /schedule's
// "run this ask every morning" created exactly that.
//
// So the page speaks local time and converts at the edge. The conversion uses
// today's offset, which means a brief set in winter runs an hour off its
// wall-clock time after a daylight-saving change; fixing that needs the zone on
// the server, and an hour's drift twice a year beats eight hours every day.

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

function parse(hhmm: string): [number, number] | null {
  const m = HHMM.exec(hhmm);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** A local "HH:MM" as the UTC "HH:MM" the server stores. Bad input passes through. */
export function localToUtc(hhmm: string, on: Date = new Date()): string {
  const p = parse(hhmm);
  if (!p) return hhmm;
  const d = new Date(on.getFullYear(), on.getMonth(), on.getDate(), p[0], p[1]);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** The server's UTC "HH:MM" as local "HH:MM", for a time input. Bad input passes through. */
export function utcToLocal(hhmm: string, on: Date = new Date()): string {
  const p = parse(hhmm);
  if (!p) return hhmm;
  const d = new Date(Date.UTC(on.getUTCFullYear(), on.getUTCMonth(), on.getUTCDate(), p[0], p[1]));
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The server's UTC "HH:MM" as the reader would say it: "7:00 AM", "19:00". */
export function formatScheduleTime(hhmmUtc: string, on: Date = new Date(), locale?: string): string {
  const local = parse(utcToLocal(hhmmUtc, on));
  if (!local) return hhmmUtc;
  const d = new Date(on.getFullYear(), on.getMonth(), on.getDate(), local[0], local[1]);
  return d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

/** The morning /schedule means, in the server's terms: 07:00 on the reader's clock. */
export const MORNING_LOCAL = '07:00';
