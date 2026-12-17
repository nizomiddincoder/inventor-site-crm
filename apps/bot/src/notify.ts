import type { Api } from 'grammy';
import { env } from './config';
import { prisma, logger } from './db';

/** Minimal sender so SLA logic can be tested without Telegram. */
export type SendHtml = (chatId: string, html: string) => Promise<boolean>;

export function telegramSender(api: Api): SendHtml {
  return async (chatId, html) => {
    try {
      await api.sendMessage(chatId, html, { parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
      return true;
    } catch (err) {
      logger.warn({ chatId, err: (err as Error).message }, 'sendMessage failed');
      return false;
    }
  };
}

async function staffChats(organizationId: string): Promise<{ chatId: string; role: string }[]> {
  const accounts = await prisma.telegramAccount.findMany({
    where: {
      organizationId,
      role: 'ADMIN',
      user: { status: 'ACTIVE', deletedAt: null, role: { in: ['MANAGER', 'ORG_ADMIN'] } },
    },
    select: { chatId: true, user: { select: { role: true } } },
  });
  return accounts.map((a) => ({ chatId: a.chatId.toString(), role: a.user?.role ?? '' }));
}

/** Sales managers linked to the bot (fallback: org admins) + TELEGRAM_LEADS_CHAT_ID. Same as apps/api lib/telegram.ts. */
export async function salesChatIds(organizationId: string): Promise<string[]> {
  const staff = await staffChats(organizationId);
  const managers = staff.filter((s) => s.role === 'MANAGER');
  const ids = new Set((managers.length ? managers : staff).map((s) => s.chatId));
  if (env.TELEGRAM_LEADS_CHAT_ID) ids.add(env.TELEGRAM_LEADS_CHAT_ID);
  return [...ids];
}

/** Org admins linked to the bot (fallback: any linked staff). */
export async function adminChatIds(organizationId: string): Promise<string[]> {
  const staff = await staffChats(organizationId);
  const admins = staff.filter((s) => s.role === 'ORG_ADMIN');
  return [...new Set((admins.length ? admins : staff).map((s) => s.chatId))];
}

export async function broadcast(send: SendHtml, chatIds: string[], html: string): Promise<number> {
  const results = await Promise.all(chatIds.map((id) => send(id, html)));
  return results.filter(Boolean).length;
}
