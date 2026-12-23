import { env } from '../config/env';
import { logger } from './logger';
import { prisma } from './prisma';
import { decryptBotToken } from './bot-token';

/** Escape CRM/user data for Telegram parse_mode: HTML. */
export function tgEscape(value: string | null | undefined): string {
  return (value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function telegramApiRoot(): string {
  return (env.TELEGRAM_API_ROOT ?? 'https://api.telegram.org').replace(/\/+$/, '');
}

const TOKEN_CACHE_MS = 30_000;
const tokenCache = new Map<string, { at: number; token: string | null }>();

/**
 * Bot token that speaks for this centre: its own connected bot (Settings →
 * Telegram bot), otherwise the legacy TELEGRAM_BOT_TOKEN. Cached for 30 s.
 */
export async function orgBotToken(organizationId: string): Promise<string | null> {
  const hit = tokenCache.get(organizationId);
  if (hit && Date.now() - hit.at < TOKEN_CACHE_MS) return hit.token;
  const org = await prisma.organization
    .findUnique({ where: { id: organizationId }, select: { botToken: true, botStatus: true } })
    .catch(() => null);
  const own = org?.botToken && org.botStatus !== 'NONE' ? decryptBotToken(org.botToken) : null;
  const token = own ?? env.TELEGRAM_BOT_TOKEN ?? null;
  tokenCache.set(organizationId, { at: Date.now(), token });
  return token;
}

/** Forget a cached token (after the centre connects / disconnects its bot). */
export function forgetOrgBotToken(organizationId: string): void {
  tokenCache.delete(organizationId);
}

/** Send one HTML message through the centre's bot. Never throws; 5s timeout. */
export async function sendTelegramMessage(
  organizationId: string,
  chatId: string,
  html: string,
  extra: { reply_markup?: unknown; business_connection_id?: string } = {}
): Promise<boolean> {
  const token = await orgBotToken(organizationId);
  if (!token) return false;
  try {
    const res = await fetch(`${telegramApiRoot()}/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true, ...extra }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { description?: string };
      logger.warn({ chatId, status: res.status, description: body.description }, 'Telegram sendMessage failed');
      return false;
    }
    return true;
  } catch (err) {
    logger.warn({ chatId, err: (err as Error).message }, 'Telegram sendMessage error');
    return false;
  }
}

/**
 * Chats that should hear about new leads: everyone with the MANAGER role who
 * linked the bot (apps/bot → TelegramAccount). If no manager is linked, the
 * org admins get it instead. TELEGRAM_LEADS_CHAT_ID (e.g. a sales group) is
 * always added.
 */
export async function salesChatIds(organizationId: string): Promise<string[]> {
  const accounts = await prisma.telegramAccount.findMany({
    where: {
      organizationId,
      role: 'ADMIN',
      user: { status: 'ACTIVE', deletedAt: null, role: { in: ['MANAGER', 'ORG_ADMIN'] } },
    },
    select: { chatId: true, user: { select: { role: true } } },
  });
  const managers = accounts.filter((a) => a.user?.role === 'MANAGER');
  const chosen = managers.length > 0 ? managers : accounts;
  const ids = new Set(chosen.map((a) => a.chatId.toString()));
  if (env.TELEGRAM_LEADS_CHAT_ID) ids.add(env.TELEGRAM_LEADS_CHAT_ID);
  return [...ids];
}

export async function notifySalesTelegram(organizationId: string, html: string): Promise<number> {
  try {
    if (!(await orgBotToken(organizationId))) return 0;
    const chatIds = await salesChatIds(organizationId);
    const results = await Promise.all(chatIds.map((id) => sendTelegramMessage(organizationId, id, html)));
    return results.filter(Boolean).length;
  } catch (err) {
    logger.error({ err }, 'notifySalesTelegram failed');
    return 0;
  }
}
