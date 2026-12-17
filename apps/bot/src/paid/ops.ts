import type { Api, InlineKeyboard } from 'grammy';
import { logger } from '../db';

/**
 * Telegram operations the paid-channel logic needs — an interface so the
 * logic can be tested without Telegram (tests pass a fake).
 * The bot must be a channel ADMIN with "Add members" (can_invite_users) and
 * "Ban users" (can_restrict_members) rights.
 */
export type MemberState = 'member' | 'admin' | 'left' | 'unknown';

export interface PaidChannelOps {
  approve(chatId: bigint, userId: bigint): Promise<void>;
  decline(chatId: bigint, userId: bigint): Promise<void>;
  /** Remove without a permanent ban: ban, then unban (the user can rejoin after paying). */
  kick(chatId: bigint, userId: bigint): Promise<void>;
  memberState(chatId: bigint, userId: bigint): Promise<MemberState>;
  memberCount(chatId: bigint): Promise<number>;
  adminIds(chatId: bigint): Promise<bigint[]>;
  dm(chatId: bigint | string, html: string, keyboard?: InlineKeyboard): Promise<boolean>;
}

export function telegramOps(api: Api): PaidChannelOps {
  const id = (v: bigint) => Number(v); // Telegram ids fit in 52 bits
  return {
    approve: async (chat, user) => void (await api.approveChatJoinRequest(id(chat), id(user))),
    decline: async (chat, user) => void (await api.declineChatJoinRequest(id(chat), id(user))),
    kick: async (chat, user) => {
      // until_date in the near future = temporary ban; unban right away anyway.
      await api.banChatMember(id(chat), id(user), { until_date: Math.floor(Date.now() / 1000) + 60 });
      await api.unbanChatMember(id(chat), id(user), { only_if_banned: true });
    },
    memberState: async (chat, user) => {
      try {
        const m = await api.getChatMember(id(chat), id(user));
        if (m.status === 'creator' || m.status === 'administrator') return 'admin';
        if (m.status === 'member') return 'member';
        if (m.status === 'restricted') return m.is_member ? 'member' : 'left';
        return 'left'; // left | kicked
      } catch (err) {
        logger.warn({ chat: String(chat), user: String(user), err: (err as Error).message }, 'getChatMember failed');
        return 'unknown';
      }
    },
    memberCount: async (chat) => api.getChatMemberCount(id(chat)),
    adminIds: async (chat) => (await api.getChatAdministrators(id(chat))).map((a) => BigInt(a.user.id)),
    dm: async (chat, html, keyboard) => {
      try {
        await api.sendMessage(String(chat), html, { parse_mode: 'HTML', reply_markup: keyboard, link_preview_options: { is_disabled: true } });
        return true;
      } catch {
        return false; // user never started the bot / blocked it
      }
    },
  };
}
