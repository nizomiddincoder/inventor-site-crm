import type { PaymentReminderKind } from '@prisma/client';
import { ymdInZone, zoneOffsetMinutes } from '@edu-crm/shared';

/**
 * Which payment reminder is due today for an enrollment whose due date
 * (Enrollment.endDate) is `daysUntilDue` calendar days away (negative = late):
 *
 *   3, 2, 1 → BEFORE_3D   (normally sent 3 days before; 2/1 = catch-up if the bot was down)
 *   0       → DUE_DAY
 *   -1, -2  → nothing
 *   -3..-5  → OVERDUE_1   (late: every 3 days…)
 *   -6..-8  → OVERDUE_2
 *   -9..-11 → OVERDUE_3   (…at most 3 times)
 *   ≤ -12   → nothing more
 * Each kind is sent once per due date (PaymentReminder unique row).
 */
export function reminderKindFor(daysUntilDue: number): PaymentReminderKind | null {
  if (daysUntilDue >= 1 && daysUntilDue <= 3) return 'BEFORE_3D';
  if (daysUntilDue === 0) return 'DUE_DAY';
  if (daysUntilDue <= -3 && daysUntilDue >= -11) {
    const n = Math.floor(-daysUntilDue / 3);
    return (['OVERDUE_1', 'OVERDUE_2', 'OVERDUE_3'] as const)[n - 1] ?? null;
  }
  return null;
}

/** Calendar day (UTC midnight) of an instant as seen in `timeZone`. */
export function dayInZone(instant: Date, timeZone: string): Date {
  const { year, month, day } = ymdInZone(instant, timeZone);
  return new Date(Date.UTC(year, month - 1, day));
}

export function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

/** Minutes since local midnight in `timeZone`. */
export function localMinutes(now: Date, timeZone: string): number {
  const local = new Date(now.getTime() + zoneOffsetMinutes(now, timeZone) * 60_000);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
}

export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** ISO week key "2026-W42" of a calendar day — used to send the weekly report once. */
export function isoWeekKey(day: Date): string {
  const d = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
  const weekday = d.getUTCDay() || 7; // Mon=1 … Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - weekday); // Thursday of this week decides the year
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
