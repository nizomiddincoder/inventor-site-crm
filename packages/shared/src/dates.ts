/**
 * Calendar-day helpers that do NOT depend on the server's timezone.
 *
 * `Lesson.date` is a Postgres DATE (`@db.Date`): Prisma reads/writes it as
 * UTC midnight of that calendar day. Always build such values with
 * `calendarDay()` / `utcCalendarDay()`, never with `setHours(0,0,0,0)` —
 * the latter is local midnight and lands on the PREVIOUS day east of UTC
 * (Tashkent = UTC+5).
 */

export const DEFAULT_TIMEZONE = 'Asia/Tashkent';

export interface Ymd {
  year: number;
  month: number; // 1-12
  day: number;
}

export function ymdInZone(instant: Date, timeZone: string): Ymd {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

/** Offset of `timeZone` from UTC at `instant`, in minutes (Tashkent → +300). */
export function zoneOffsetMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - instant.getTime()) / 60_000);
}

/** Today (+offsetDays) in `timeZone`, as UTC midnight — the value of a `@db.Date` column. */
export function calendarDay(timeZone: string, offsetDays = 0, now = new Date()): Date {
  const { year, month, day } = ymdInZone(now, timeZone);
  return new Date(Date.UTC(year, month - 1, day + offsetDays));
}

/** Truncate any instant to its UTC calendar day (e.g. "2026-10-14T00:00:00Z" stays, "…T10:00Z" → 00:00Z). */
export function utcCalendarDay(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

export function addCalendarDays(day: Date, days: number): Date {
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + days));
}

/** Real instant of local midnight in `timeZone` — for timestamp columns (createdAt, paidAt). */
export function zonedDayStart(timeZone: string, offsetDays = 0, now = new Date()): Date {
  const day = calendarDay(timeZone, offsetDays, now);
  return new Date(day.getTime() - zoneOffsetMinutes(day, timeZone) * 60_000);
}

/** Instant of "HH:mm" on a calendar day (UTC-midnight Date) in `timeZone` — e.g. a lesson start. */
export function zonedInstant(calendarDate: Date, hhmm: string, timeZone: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const naive = Date.UTC(
    calendarDate.getUTCFullYear(),
    calendarDate.getUTCMonth(),
    calendarDate.getUTCDate(),
    h ?? 0,
    m ?? 0
  );
  return new Date(naive - zoneOffsetMinutes(new Date(naive), timeZone) * 60_000);
}
