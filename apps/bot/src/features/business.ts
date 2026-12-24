import { InlineKeyboard, type Bot } from 'grammy';
import type { BusinessConnection, User } from 'grammy/types';
import type { BusinessAccount } from '@prisma/client';
import type { BotContext } from '../context';
import { prisma, logger } from '../db';
import { botFeature } from '../plan';
import { notifyManagers, type OrgInfo } from '../identity';
import { storeMessage } from '../conversation';
import { AI_PAUSE_MS, aiConfig, scheduleReply } from '../ai/assistant';
import { ownerWrote, personalMessage } from '../ai/personal';

/** Accounts waiting for approval; more than this is somebody spamming the public bot. */
const MAX_UNAPPROVED = 20;

/**
 * Telegram Business: the bot is connected to a Telegram account and answers people who
 * write there. Anyone can connect a public bot, so an account is ignored until an admin
 * gives it a mode in CRM → Settings → AI yordamchi:
 *  - CENTRE: every message lands in the CRM inbox, the AI answers as the centre's consultant;
 *  - PERSONAL: a personal assistant; chats are not stored (ai/personal.ts).
 * When the owner writes in a chat, the assistant steps back.
 */
export function registerBusiness(bot: Bot<BotContext>, getOrg: () => Promise<OrgInfo>): void {
  const connections = new Map<string, BusinessConnection>();

  bot.on('business_connection', async (ctx) => {
    const connection = ctx.businessConnection;
    connections.set(connection.id, connection);
    if (connection.is_enabled) await accountOf((await getOrg()).id, connection.user);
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
    const owner = await accountOf(org.id, connection.user);
    if (!owner || owner.mode === 'OFF') return;

    const byOwner = m.from?.id === connection.user.id;
    const text = m.text ?? m.caption;
    const chat = { externalId: `business:${connection.user.id}:${m.chat.id}`, businessConnectionId: connectionId };
    const name = [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' ') || null;
    const username = m.chat.username ? `@${m.chat.username}` : null;

    // written by hand from the account → a person has the conversation
    if (byOwner) {
      if (owner.mode === 'PERSONAL') ownerWrote(owner, m.chat.id, text ?? '[xabar]');
      else await storeMessage(org.id, m, { ...chat, title: name, username, direction: 'OUT', pauseAiUntil: new Date(Date.now() + AI_PAUSE_MS) });
      return;
    }

    const account = await prisma.telegramAccount.findUnique({
      where: { organizationId_telegramUserId: { organizationId: org.id, telegramUserId: BigInt(m.chat.id) } },
    });
    // staff and teachers are not clients
    if (account?.role === 'ADMIN' || account?.role === 'MENTOR') return;

    const conversationId =
      owner.mode === 'CENTRE'
        ? await storeMessage(org.id, m, { ...chat, title: name, username, direction: 'IN', leadId: account?.leadId, studentId: account?.studentId })
        : null;
    if (!text || !connection.rights?.can_reply) return;
    const config = await aiConfig(org.id);
    if (!config?.businessEnabled) return;

    const api = ctx.api;
    const person = { telegramUserId: m.chat.id, name, username };
    const known = Boolean(account?.leadId || account?.studentId);
    const typing = () => api.sendChatAction(m.chat.id, 'typing', { business_connection_id: connectionId });

    if (owner.mode === 'PERSONAL') {
      personalMessage({
        config,
        org,
        account: owner,
        chatId: m.chat.id,
        text,
        person,
        known,
        typing,
        send: (reply) => api.sendMessage(m.chat.id, reply, { business_connection_id: connectionId }),
      });
      return;
    }
    if (!conversationId) return;
    const botUsername = ctx.me.username;
    scheduleReply({
      config,
      org,
      conversationId,
      account: { id: owner.id, name: owner.name, instructions: owner.instructions, personal: false },
      person: known ? undefined : person,
      typing,
      send: async (reply) => {
        const sent = await api.sendMessage(m.chat.id, reply, {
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

/** The CRM row of the account that connected the bot (created unapproved). */
async function accountOf(organizationId: string, user: User): Promise<BusinessAccount | null> {
  const where = { organizationId_telegramUserId: { organizationId, telegramUserId: BigInt(user.id) } };
  const found = await prisma.businessAccount.findUnique({ where });
  if (found) return found;
  if ((await prisma.businessAccount.count({ where: { organizationId, mode: 'OFF' } })) >= MAX_UNAPPROVED) return null;
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ') || 'Telegram';
  const username = user.username ? `@${user.username}` : null;
  try {
    const created = await prisma.businessAccount.create({ data: { organizationId, telegramUserId: BigInt(user.id), name, username } });
    await notifyManagers(organizationId, {
      type: 'SYSTEM',
      title: 'Botga yangi Business akkaunt ulandi',
      message: `${name}${username ? ` (${username})` : ''}: Sozlamalar → AI yordamchi bo‘limida ruxsat bering yoki rad eting`,
      entityType: 'BusinessAccount',
      entityId: created.id,
    });
    return created;
  } catch {
    // two updates created it at once
    return prisma.businessAccount.findUnique({ where });
  }
}

/** A link to the bot under the first answer of the day, so clients know it exists. */
async function openBotButton(conversationId: string, botUsername: string): Promise<InlineKeyboard | undefined> {
  const recent = await prisma.conversationMessage.count({
    where: { conversationId, ai: true, createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
  });
  return recent ? undefined : new InlineKeyboard().url('🤖 Botni ochish', `https://t.me/${botUsername}`);
}
