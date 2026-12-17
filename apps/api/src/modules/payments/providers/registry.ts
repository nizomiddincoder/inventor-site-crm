import { Router } from 'express';
import type { PaymentProvider } from './types';
import { manualProvider } from './manual';

/**
 * All payment providers. To add Payme/Click later: create payme.ts / click.ts
 * implementing PaymentProvider and add it here — nothing else in the CRM
 * needs to change (see edu-crm/PAYMENTS.md).
 */
const PROVIDERS: PaymentProvider[] = [manualProvider];

export function getProvider(id: string): PaymentProvider | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

export function listProviders(): PaymentProvider[] {
  return [...PROVIDERS];
}

/** Public webhook endpoints: /api/payments/providers/<id>/... (no JWT — providers verify signatures). */
export function providerWebhooksRouter(): Router {
  const router = Router();
  for (const p of PROVIDERS) {
    if (p.webhookRouter) router.use(`/${p.id}`, p.webhookRouter());
  }
  return router;
}
