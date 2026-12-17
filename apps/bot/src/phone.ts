/**
 * Phones in the CRM are free-form ("+998 90 123-45-67", "90 1234567", …) while
 * Telegram sends "998901234567" or "+998901234567". We compare on the last 9
 * digits — the Uzbek subscriber number without the 998 country code.
 */
export const PHONE_KEY_LENGTH = 9;

export function phoneKey(raw: string | null | undefined): string | null {
  const digits = (raw ?? '').replace(/\D/g, '');
  if (digits.length < PHONE_KEY_LENGTH) return null;
  return digits.slice(-PHONE_KEY_LENGTH);
}

/** Telegram contact phone → "+998901234567" for storing in the CRM. */
export function normalizeTelegramPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return `+${digits}`;
}
