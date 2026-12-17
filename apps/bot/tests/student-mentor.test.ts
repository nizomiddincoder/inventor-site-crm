import { describe, expect, it } from 'vitest';
import { calendarDay, zonedInstant, utcCalendarDay, addCalendarDays } from '@edu-crm/shared';
import { createQrToken, isQrPayload, qrKey, verifyQrToken } from '../src/qr';
import { BTN, buttonsForRole } from '../src/menu';

const key = qrKey('test-secret');
const LESSON = 'cm1abcdefghijklmnopqrstuv'; // cuid-like, 25 chars

describe('attendance QR tokens', () => {
  const now = new Date('2026-10-14T09:00:00Z');

  it('fits Telegram deep-link rules and round-trips', () => {
    const { token, expiresAt } = createQrToken(key, LESSON, 15, now);
    expect(token.length).toBeLessThanOrEqual(64);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(isQrPayload(token)).toBe(true);
    expect(expiresAt.toISOString()).toBe('2026-10-14T09:15:00.000Z');
    expect(verifyQrToken(key, token, new Date('2026-10-14T09:14:59Z'))).toMatchObject({ ok: true, lessonId: LESSON });
  });

  it('expires after 15 minutes', () => {
    const { token } = createQrToken(key, LESSON, 15, now);
    expect(verifyQrToken(key, token, new Date('2026-10-14T09:15:00Z'))).toEqual({ ok: false, reason: 'expired' });
  });

  it('rejects tampering, other keys and garbage', () => {
    const { token } = createQrToken(key, LESSON, 15, now);
    const otherLesson = token.replace(LESSON, 'cm1zzzzzzzzzzzzzzzzzzzzzz');
    expect(verifyQrToken(key, otherLesson, now)).toEqual({ ok: false, reason: 'invalid' });
    const longer = token.replace(/_([0-9a-z]+)_/, (_m, exp: string) => `_${(parseInt(exp, 36) + 3600).toString(36)}_`);
    expect(verifyQrToken(key, longer, now)).toEqual({ ok: false, reason: 'invalid' });
    expect(verifyQrToken(qrKey('another'), token, now)).toEqual({ ok: false, reason: 'invalid' });
    expect(verifyQrToken(key, 'reklama1', now)).toEqual({ ok: false, reason: 'invalid' });
    expect(isQrPayload('reklama1')).toBe(false);
  });

  it('every generation gives a different code', () => {
    const a = createQrToken(key, LESSON, 15, now).token;
    const b = createQrToken(key, LESSON, 15, new Date(now.getTime() + 60_000)).token;
    expect(a).not.toBe(b);
  });
});

describe('calendar-day helpers (shared, server-timezone independent)', () => {
  it('lesson start instant in Tashkent', () => {
    const day = new Date(Date.UTC(2026, 9, 14));
    expect(zonedInstant(day, '14:00', 'Asia/Tashkent').toISOString()).toBe('2026-10-14T09:00:00.000Z');
    expect(zonedInstant(day, '08:00', 'Asia/Tashkent').toISOString()).toBe('2026-10-14T03:00:00.000Z');
  });

  it('calendarDay / utcCalendarDay / addCalendarDays', () => {
    // 2026-10-14 01:00 in Tashkent is still 2026-10-13 in UTC
    expect(calendarDay('Asia/Tashkent', 0, new Date('2026-10-13T20:00:00Z')).toISOString()).toBe('2026-10-14T00:00:00.000Z');
    expect(utcCalendarDay(new Date('2026-10-14T23:59:00Z')).toISOString()).toBe('2026-10-14T00:00:00.000Z');
    expect(addCalendarDays(new Date('2026-10-31T00:00:00Z'), 1).toISOString()).toBe('2026-11-01T00:00:00.000Z');
  });
});

describe('mentor menu', () => {
  it('has the attendance button; students do not', () => {
    expect(buttonsForRole('MENTOR').flat()).toContain(BTN.attendance);
    expect(buttonsForRole('STUDENT').flat()).not.toContain(BTN.attendance);
  });
});
