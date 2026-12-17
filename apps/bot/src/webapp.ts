import { InlineKeyboard } from 'grammy';
import { env } from './config';
import type { BotRole } from './menu';

/**
 * The CRM page opened inside Telegram (Mini App). Needs a public https address
 * (CRM_URL / WEBHOOK_BASE_URL / Railway domain); without one the button is not shown.
 * /tg signs the person in with Telegram's signed initData — no password.
 */
export function webAppEnabled(): boolean {
  return Boolean(env.WEBHOOK_BASE);
}

export function webAppUrl(botId: number | string): string | null {
  return env.WEBHOOK_BASE ? `${env.WEBHOOK_BASE}/tg?bot=${botId}` : null;
}

export const CABINET_TEXT: Record<BotRole, string> = {
  ADMIN: '🖥 CRM ni ochish',
  MENTOR: '🖥 Sahifamni ochish',
  STUDENT: '🖥 Kabinetimni ochish',
  LEAD: '🖥 Sahifamni ochish',
};

/** Inline "open my page" button, or undefined when there is no https address. */
export function cabinetKeyboard(botId: number, role: BotRole): InlineKeyboard | undefined {
  const url = webAppUrl(botId);
  return url ? new InlineKeyboard().webApp(CABINET_TEXT[role], url) : undefined;
}

export function cabinetHint(role: BotRole): string {
  return role === 'LEAD'
    ? "Sahifangizda kurslarimiz bilan tanishib, kursga ariza qoldirishingiz mumkin 👇"
    : 'Shaxsiy sahifangiz Telegram ichida ochiladi — parol kerak emas 👇';
}
