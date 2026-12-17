import type { PaymentProvider } from './types';

/**
 * Manual transfer: the student pays by card/bank transfer, sends the receipt
 * in the Telegram bot (apps/bot/src/payments/claim.ts) and an admin confirms
 * or rejects it in the CRM (Payments → To'lov so'rovlari).
 */
export const manualProvider: PaymentProvider = {
  id: 'manual',
  title: "Qo'lda tasdiqlash (chek orqali)",
  requiresManualConfirmation: true,
};
