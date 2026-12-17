import { describe, expect, it } from 'vitest';
import { normalizeTelegramPhone, phoneKey } from '../src/phone';
import { calendarDay, formatCalendarDay, formatInstantDate, zonedDayStart } from '../src/time';
import { BTN, buttonsForRole, esc, type BotRole } from '../src/menu';

describe('phoneKey', () => {
  it('matches CRM free-form phones with Telegram phones on the last 9 digits', () => {
    const tg = phoneKey('998901234567');
    expect(tg).toBe('901234567');
    expect(phoneKey('+998 (90) 123-45-67')).toBe(tg);
    expect(phoneKey('90 123 45 67')).toBe(tg);
  });

  it('rejects too-short values', () => {
    expect(phoneKey('12345')).toBeNull();
    expect(phoneKey(null)).toBeNull();
  });

  it('normalizes Telegram phones to +digits', () => {
    expect(normalizeTelegramPhone('998901234567')).toBe('+998901234567');
    expect(normalizeTelegramPhone('+998 90 123 45 67')).toBe('+998901234567');
  });
});

describe('time helpers (Asia/Tashkent, UTC+5)', () => {
  const tz = 'Asia/Tashkent';
  // 2026-10-13 21:30 UTC = 2026-10-14 02:30 in Tashkent
  const now = new Date(Date.UTC(2026, 9, 13, 21, 30));

  it('calendarDay uses the organization timezone, not the server one', () => {
    expect(calendarDay(tz, 0, now).toISOString()).toBe('2026-10-14T00:00:00.000Z');
    expect(calendarDay(tz, 7, now).toISOString()).toBe('2026-10-21T00:00:00.000Z');
  });

  it('zonedDayStart returns the instant of local midnight', () => {
    expect(zonedDayStart(tz, 0, now).toISOString()).toBe('2026-10-13T19:00:00.000Z');
    expect(zonedDayStart(tz, 1, now).toISOString()).toBe('2026-10-14T19:00:00.000Z');
  });

  it('formats dates in Uzbek', () => {
    expect(formatCalendarDay(new Date(Date.UTC(2026, 9, 14)))).toBe('Chorshanba, 14.10.2026');
    expect(formatInstantDate(now, tz)).toBe('14.10.2026');
  });
});

describe('role menus', () => {
  const roles: BotRole[] = ['LEAD', 'STUDENT', 'MENTOR', 'ADMIN'];

  it('every role can refresh its menu', () => {
    for (const role of roles) expect(buttonsForRole(role).flat()).toContain(BTN.refresh);
  });

  it('admin and student buttons never leak to leads', () => {
    const lead = buttonsForRole('LEAD').flat();
    expect(lead).not.toContain(BTN.todayReport);
    expect(lead).not.toContain(BTN.myPayments);
    expect(buttonsForRole('ADMIN').flat()).toContain(BTN.debtors);
    expect(buttonsForRole('MENTOR').flat()).toContain(BTN.todayLessons);
  });

  it('escapes HTML', () => {
    expect(esc('<b>A&B</b>')).toBe('&lt;b&gt;A&amp;B&lt;/b&gt;');
  });
});
