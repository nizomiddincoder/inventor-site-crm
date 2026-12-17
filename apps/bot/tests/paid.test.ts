import { describe, expect, it } from 'vitest';
import { warningDue } from '../src/paid/expiry';
import { isSubscriptionClaim } from '../src/paid/service';

const H = 3_600_000;
const now = new Date('2026-10-14T10:00:00Z');
const sub = (hoursLeft: number, warned3d?: 'same' | 'old', warned1d?: 'same' | 'old') => {
  const expiresAt = new Date(now.getTime() + hoursLeft * H);
  const mark = (m?: 'same' | 'old') => (m === 'same' ? expiresAt : m === 'old' ? new Date(expiresAt.getTime() - 30 * 24 * H) : null);
  return { expiresAt, warned3dFor: mark(warned3d), warned1dFor: mark(warned1d) };
};

describe('warningDue', () => {
  it.each([
    [100, undefined, undefined, null], // > 3 days
    [72, undefined, undefined, '3d'],
    [30, undefined, undefined, '3d'],
    [30, 'same', undefined, null], // already warned for this expiry
    [30, 'old', undefined, '3d'], // warned for a PREVIOUS expiry → warn again
    [24, 'same', undefined, '1d'],
    [2, undefined, undefined, '1d'], // missed the 3-day one → still gets the 1-day one
    [2, 'same', 'same', null],
    [-1, undefined, undefined, null], // expired → handled by removal, not warnings
  ] as const)('%ih left (3d:%s, 1d:%s) → %s', (hours, w3, w1, expected) => {
    expect(warningDue(sub(hours, w3, w1), now)).toBe(expected);
  });
});

describe('isSubscriptionClaim', () => {
  it('accepts cs_<code> only', () => {
    expect(isSubscriptionClaim('cs_abc123def456ghij')).toBe(true);
    expect(isSubscriptionClaim('cs_')).toBe(false);
    expect(isSubscriptionClaim('reklama1')).toBe(false);
    expect(isSubscriptionClaim('a_lesson_x_y')).toBe(false);
  });
});
