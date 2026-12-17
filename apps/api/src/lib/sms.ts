import { logger } from './logger';

/**
 * SMS — interface only (stage 7). Reminders and alerts go by Telegram; a provider
 * (Eskiz, Play Mobile, …) plugs in here later without touching the callers:
 *
 *   registerSmsProvider({ name: 'eskiz', send: async (phone, text) => { ...; return { ok: true, id } } });
 *
 * Its credentials must come from env (e.g. SMS_LOGIN / SMS_PASSWORD), never from code.
 */
export interface SmsResult {
  ok: boolean;
  id?: string;
  error?: string;
}

export interface SmsProvider {
  readonly name: string;
  /** phone: +998XXXXXXXXX; text: plain text (≤ 160 Latin / 70 Cyrillic chars per part). */
  send(phone: string, text: string): Promise<SmsResult>;
}

/** Default: nothing is sent, the attempt is logged. */
const noop: SmsProvider = {
  name: 'none',
  async send(phone, text) {
    logger.info({ phone: phone.replace(/\d(?=\d{4})/g, '*'), length: text.length }, 'SMS provider not configured — message not sent');
    return { ok: false, error: 'SMS_NOT_CONFIGURED' };
  },
};

let provider: SmsProvider = noop;

export function registerSmsProvider(p: SmsProvider): void {
  provider = p;
}

export function smsEnabled(): boolean {
  return provider !== noop;
}

export function sendSms(phone: string, text: string): Promise<SmsResult> {
  return provider.send(phone, text);
}
