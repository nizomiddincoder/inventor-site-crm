import { describe, expect, it } from 'vitest';
import { cleanPersonName, clearOnboarding, getOnboarding, parseStartPayload, setOnboarding } from '../src/onboarding';
import { withinWorkHours } from '../src/sla';
import { normalizeLeadPhone } from '../src/leads';

describe('parseStartPayload (t.me/<bot>?start=…)', () => {
  it('keeps valid deep-link payloads', () => {
    expect(parseStartPayload('reklama1')).toBe('reklama1');
    expect(parseStartPayload('ig_story-oct')).toBe('ig_story-oct');
  });

  it('ignores empty or invalid payloads', () => {
    expect(parseStartPayload('')).toBeUndefined();
    expect(parseStartPayload(undefined)).toBeUndefined();
    expect(parseStartPayload('<script>')).toBeUndefined();
    expect(parseStartPayload('a'.repeat(65))).toBeUndefined();
  });
});

describe('cleanPersonName', () => {
  it.each([
    ['  Aziz   Karimov ', 'Aziz Karimov'],
    ["O'g'iloy", "O'g'iloy"],
    ['Gʻayrat', 'Gʻayrat'],
    ['Алишер', 'Алишер'],
    ['Anna-Maria', 'Anna-Maria'],
  ])('%s → %s', (raw, expected) => {
    expect(cleanPersonName(raw)).toBe(expected);
  });

  it.each(['A', '/start', '12345', 'http://spam.example', 'a'.repeat(61)])('rejects %s', (raw) => {
    expect(cleanPersonName(raw)).toBeNull();
  });
});

describe('onboarding state', () => {
  it('expires after the TTL', () => {
    setOnboarding(1, { stage: 'name', payload: 'reklama1' }, 0);
    expect(getOnboarding(1, 1000)?.payload).toBe('reklama1');
    expect(getOnboarding(1, 61 * 60 * 1000)).toBeUndefined();
    clearOnboarding(1);
  });
});

describe('withinWorkHours (Asia/Tashkent)', () => {
  const tz = 'Asia/Tashkent';
  const at = (utcHour: number, utcMin = 0) => new Date(Date.UTC(2026, 9, 14, utcHour, utcMin));

  it('no window → always', () => {
    expect(withinWorkHours(undefined, tz, at(0))).toBe(true);
  });

  it('daytime window uses the org timezone', () => {
    // 04:00 UTC = 09:00 Tashkent
    expect(withinWorkHours('09:00-21:00', tz, at(4))).toBe(true);
    expect(withinWorkHours('09:00-21:00', tz, at(3, 59))).toBe(false);
    // 16:00 UTC = 21:00 Tashkent (end is exclusive)
    expect(withinWorkHours('09:00-21:00', tz, at(16))).toBe(false);
  });

  it('overnight window', () => {
    expect(withinWorkHours('22:00-06:00', tz, at(18))).toBe(true); // 23:00
    expect(withinWorkHours('22:00-06:00', tz, at(6))).toBe(false); // 11:00
  });
});

describe('normalizeLeadPhone', () => {
  it('Uzbek numbers → +998…, foreign numbers kept as +digits', () => {
    expect(normalizeLeadPhone('998901234567')).toBe('+998901234567');
    expect(normalizeLeadPhone('+7 912 345 67 89')).toBe('+79123456789');
  });
});
