import { calendarDay, ymdInZone, zonedInstant } from '@edu-crm/shared';

export const MAX_SCHEDULE_DAYS = 30;

/**
 * Parse an admin-typed send time in the organization's timezone:
 *   "18:30"              → today 18:30
 *   "15.10 18:30"        → 15 October (this year) 18:30
 *   "15.10.2026 18:30"   → full date
 * Must be at least 1 minute in the future and at most 30 days ahead.
 */
export function parseScheduleInput(
  input: string,
  timeZone: string,
  now = new Date()
): { ok: true; at: Date } | { ok: false; error: string } {
  const s = input.trim().replace(/\s+/g, ' ');
  const m = /^(?:(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))? )?([01]?\d|2[0-3])[:.]([0-5]\d)$/.exec(s);
  if (!m) return { ok: false, error: 'Format: 18:30 yoki 15.10 18:30 yoki 15.10.2026 18:30' };
  const [, dd, mm, yyyy, hh, min] = m;
  const today = ymdInZone(now, timeZone);

  let day: Date;
  if (dd && mm) {
    const year = yyyy ? Number(yyyy) : today.year;
    day = new Date(Date.UTC(year, Number(mm) - 1, Number(dd)));
    if (day.getUTCDate() !== Number(dd) || day.getUTCMonth() !== Number(mm) - 1) {
      return { ok: false, error: "Bunday sana yo'q" };
    }
  } else {
    day = calendarDay(timeZone, 0, now);
  }
  const at = zonedInstant(day, `${hh!.padStart(2, '0')}:${min}`, timeZone);
  if (at.getTime() < now.getTime() + 60_000) return { ok: false, error: "Vaqt kelajakda bo'lishi kerak" };
  if (at.getTime() > now.getTime() + MAX_SCHEDULE_DAYS * 24 * 60 * 60_000) {
    return { ok: false, error: `Ko'pi bilan ${MAX_SCHEDULE_DAYS} kun oldinga rejalashtirish mumkin` };
  }
  return { ok: true, at };
}
