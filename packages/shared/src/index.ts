export * from './enums';
export * from './permissions';
export * from './format';
export * from './dates';
export * from './types';
export * from './colors';
export * from './plans';
export * from './site';

/** Pure debt calculation: TOTAL PRICE − DISCOUNT − TOTAL PAID = REMAINING DEBT. */
export function calcFinalPrice(price: number, discount: number): number {
  return Math.max(0, Math.round(price) - Math.round(discount));
}

export function calcDebt(finalPrice: number, paidAmount: number): number {
  return Math.max(0, Math.round(finalPrice) - Math.round(paidAmount));
}

export function paymentStatusOf(finalPrice: number, paidAmount: number): 'PAID' | 'PARTIALLY_PAID' | 'UNPAID' {
  const debt = calcDebt(finalPrice, paidAmount);
  if (debt <= 0) return 'PAID';
  if (paidAmount > 0) return 'PARTIALLY_PAID';
  return 'UNPAID';
}
export * from './system-settings';
export * from './ai';
