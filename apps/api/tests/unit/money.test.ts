import { describe, expect, it } from 'vitest';
import { calcFinalPrice, calcDebt, paymentStatusOf, formatCurrency, timeToMinutes, isValidTimeString } from '@edu-crm/shared';

describe('debt calculation', () => {
  it('computes final price as price minus discount', () => {
    expect(calcFinalPrice(1_500_000, 200_000)).toBe(1_300_000);
    expect(calcFinalPrice(1_000_000, 0)).toBe(1_000_000);
  });

  it('never lets discount exceed price', () => {
    expect(calcFinalPrice(500_000, 900_000)).toBe(0);
  });

  it('computes remaining debt: total − discount − paid', () => {
    const final = calcFinalPrice(1_500_000, 300_000);
    expect(calcDebt(final, 400_000)).toBe(800_000);
    expect(calcDebt(final, 1_200_000)).toBe(0);
  });

  it('derives payment status', () => {
    expect(paymentStatusOf(1_000_000, 1_000_000)).toBe('PAID');
    expect(paymentStatusOf(1_000_000, 400_000)).toBe('PARTIALLY_PAID');
    expect(paymentStatusOf(1_000_000, 0)).toBe('UNPAID');
  });
});

describe('currency formatting (UZS)', () => {
  it('groups thousands with spaces and appends so‘m', () => {
    expect(formatCurrency(1_500_000)).toBe('1 500 000 so‘m');
    expect(formatCurrency(0)).toBe('0 so‘m');
    expect(formatCurrency(-250_000)).toBe('-250 000 so‘m');
  });
});

describe('time helpers (24h HH:mm)', () => {
  it('validates time strings', () => {
    expect(isValidTimeString('09:00')).toBe(true);
    expect(isValidTimeString('23:59')).toBe(true);
    expect(isValidTimeString('24:00')).toBe(false);
    expect(isValidTimeString('9:00')).toBe(false);
    expect(isValidTimeString('09:60')).toBe(false);
  });

  it('converts to minutes for overlap math', () => {
    expect(timeToMinutes('09:30')).toBe(570);
    expect(timeToMinutes('00:00')).toBe(0);
    expect(timeToMinutes('18:45')).toBe(1125);
  });
});
