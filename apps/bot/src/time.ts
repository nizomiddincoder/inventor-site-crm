/**
 * Timezone helpers. The bot always works in the organization's timezone
 * (Organization.timezone, default Asia/Tashkent) regardless of the server TZ.
 * The core date math lives in @edu-crm/shared (dates.ts) so the API and the
 * bot agree on what "today" and a lesson's calendar day are.
 *
 *  - timestamps (createdAt, paidAt) → zonedDayStart (real instant of local midnight)
 *  - `@db.Date` (Lesson.date)         → calendarDay (UTC midnight of the calendar day)
 */
import { ymdInZone } from '@edu-crm/shared';

export { calendarDay, zonedDayStart, zonedInstant, ymdInZone } from '@edu-crm/shared';

const WEEKDAYS_UZ = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** "Dushanba, 13.10.2026" for a `@db.Date` value (read with UTC getters). */
export function formatCalendarDay(date: Date): string {
  return `${WEEKDAYS_UZ[date.getUTCDay()]}, ${pad(date.getUTCDate())}.${pad(date.getUTCMonth() + 1)}.${date.getUTCFullYear()}`;
}

/** "13.10.2026" for a timestamp, shown in the organization's timezone. */
export function formatInstantDate(instant: Date, timeZone: string): string {
  const { year, month, day } = ymdInZone(instant, timeZone);
  return `${pad(day)}.${pad(month)}.${year}`;
}

/** "14:05" for a timestamp in the organization's timezone. */
export function formatInstantTime(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(instant);
}
