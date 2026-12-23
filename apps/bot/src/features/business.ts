import { InlineKeyboard, type Bot } from 'grammy';
import type { BusinessConnection } from 'grammy/types';
import type { BotContext } from '../context';
import { prisma, logger } from '../db';
import { botFeature } from '../plan';
import type { OrgInfo } from '../identity';
import { storeMessage } from '../conversation';
import { AI_PAUSE_MS, aiConfig, scheduleReply } from '../ai/assistant';

/**
 * Telegram Business: the bot is connected to the centre's own Telegram account and
 * answers people who write there. Every message lands in the CRM inbox; the AI
 * answers when it is switched on for business chats. When a person at the centre
 * writes in the chat, the assistant steps back.
 */
export function registerBusiness(bot: Bot<BotContext>, getOrg: () => Promise<OrgInfo>): void {
  const connections = new Map<string, BusinessConnection>();

  bot.on('business_connection', (ctx) => {
    connections.set(ctx.businessConnection.id, ctx.businessConnection);
  });

  bot.on('business_message', async (ctx) => {
    const m = ctx.businessMessage;
    const connectionId = m.business_connection_id;
    // our own answers come back marked with the sending bot
    if (!connectionId || m.chat.type !== 'private' || m.sender_business_bot) return;
    const org = await getOrg();
    if (!(await botFeature(org.id))) return;

    let connection = connections.get(connectionId);
    if (!connection) {
      connection = await ctx.api.getBusinessConnection(connectionId);
      connections.set(connectionId, connection);
    }
    if (!connection.is_enabled) return;

    const chat = { externalId: `business:${m.chat.id}`, businessConnectionId: connectionId };
    const title = [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' ') || null;
    const username = m.chat.username ? `@${m.chat.username}` : null;

    // written by hand from the centre's account → a person has the conversation
    if (m.from?.id === connection.user.id) {
      await storeMessage(org.id, m, { ...chat, title, username, direction: 'OUT', pauseAiUntil: new Date(Date.now() + AI_PAUSE_MS) });
      return;
    }

    const account = await prisma.telegramAccount.findUnique({
      where: { organizationId_telegramUserId: { organizationId: org.id, telegramUserId: BigInt(m.chat.id) } },
    });
    // staff and teachers talking to the centre's account are not clients
    if (account?.role === 'ADMIN' || account?.role === 'MENTOR') return;

    const conversationId = await storeMessage(org.id, m, {
      ...chat,
      title,
      username,
      direction: 'IN',
      leadId: account?.leadId,
      studentId: account?.studentId,
    });
    if (!conversationId || !(m.text ?? m.caption) || !connection.rights?.can_reply) return;
    const config = await aiConfig(org.id);
    if (!config?.businessEnabled) return;

    const api = ctx.api;
    const botUsername = ctx.me.username;
    scheduleReply({
      config,
      org,
      conversationId,
      typing: () => api.sendChatAction(m.chat.id, 'typing', { business_connection_id: connectionId }),
      send: async (text) => {
        const sent = await api.sendMessage(m.chat.id, text, {
          business_connection_id: connectionId,
          reply_markup: await openBotButton(conversationId, botUsername),
        });
        return sent.message_id;
      },
      // stay silent: the message is in the inbox for a person to answer
      unavailable: async () => logger.info({ conversationId }, 'business message left for staff'),
    });
  });
}

/** A link to the bot under the first answer of the day, so clients know it exists. */
async function openBotButton(conversationId: string, botUsername: string): Promise<InlineKeyboard | undefined> {
  const recent = await prisma.conversationMessage.count({
    where: { conversationId, ai: true, createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
  });
  return recent ? undefined : new InlineKeyboard().url('🤖 Botni ochish', `https://t.me/${botUsername}`);
}
