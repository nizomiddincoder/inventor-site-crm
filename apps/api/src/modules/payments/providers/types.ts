import type { Request, Router } from 'express';

/**
 * Payment provider contract. Today only `manual` exists (student sends a
 * receipt in the bot, an admin confirms in the CRM). Payme / Click are added
 * later as new files in this folder + one line in registry.ts — see
 * edu-crm/PAYMENTS.md for the step-by-step.
 *
 * A provider never writes Payment rows itself: it turns its webhook into a
 * ProviderPaymentEvent and calls applyProviderPayment() (apply.ts), which is
 * idempotent and goes through the same recordPaymentTx() as manual payments.
 */
export interface PaymentProvider {
  /** Stored in PaymentRequest.provider, e.g. "manual", "payme", "click". */
  id: string;
  title: string;
  /** true → requests stay PENDING until an admin confirms them in the CRM. */
  requiresManualConfirmation: boolean;
  /**
   * Optional: payment link / checkout for an enrollment debt (Payme/Click
   * build a URL with merchant id + amount in tiyin + our order id).
   */
  createCheckout?(input: CheckoutInput): Promise<{ url: string; externalOrderId: string }>;
  /**
   * Optional: provider callbacks. Mounted at /api/payments/providers/<id>
   * WITHOUT user auth — the router must verify the provider's signature.
   */
  webhookRouter?(): Router;
}

export interface CheckoutInput {
  organizationId: string;
  enrollmentId: string;
  studentId: string;
  amount: number; // so'm
  returnUrl?: string;
}

/** Normalised "money arrived" event from any provider. */
export interface ProviderPaymentEvent {
  provider: string;
  externalId: string; // provider transaction id (unique per provider)
  organizationId: string;
  enrollmentId: string;
  studentId: string;
  amount: number; // so'm (convert from tiyin in the provider!)
  paidAt: Date;
  method?: 'CARD' | 'TRANSFER' | 'OTHER';
  raw?: unknown; // for debugging/audit — never trusted for amounts
}

export type WebhookRequest = Request;
