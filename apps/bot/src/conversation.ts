import type { Message } from 'grammy/types';
import type { BotContext } from './context';
import { prisma, logger } from './db';

/** What kind of message it is, for the CRM inbox (text is stored, files are not downloaded). */
function mediaTypeOf(m: Message): string | null {
  if (m.photo) return 'photo';
  if (m.video) return 'video';
  if (m.voice) return 'voice';
  if (m.audio) return 'audio';
  if (m.document) return 'document';
  if (m.sticker) return 'sticker';
  if (m.video_note) return 'video_note';
  if (m.location) return 'location';
  return null;
}

export interface StoredChat {
  /** Telegram chat id; `business:<owner id>:<chat id>` for a connected account. */
  externalId: string;
  direction: 'IN' | 'OUT';
  title: string | null;
  username: string | null;
  leadId?: string | null;
  studentId?: string | null;
  businessConnectionId?: string;
  pauseAiUntil?: Date;
}

/**
 * Stores one Telegram message in the CRM inbox (Conversation per chat, idempotent by
 * message_id). An incoming one counts as unread and starts the lead's response SLA.
 * Returns the conversation id, or null when there is nothing to store.
 */
export async function storeMessage(organizationId: string, m: Message, chat: StoredChat): Promise<string | null> {
  const text = (m.text ?? m.caption ?? '').trim().slice(0, 4000) || null;
  const mediaType = mediaTypeOf(m);
  if (!text && !mediaType) return null;
  const incoming = chat.direction === 'IN';
  const now = new Date(m.date * 1000);
  const common = {
    businessConnectionId: chat.businessConnectionId,
    leadId: chat.leadId ?? undefined,
    studentId: chat.studentId ?? undefined,
    aiPausedUntil: chat.pauseAiUntil,
    lastMessageAt: now,
    ...(incoming ? { lastInboundAt: now } : {}),
  };
  try {
    const conv = await prisma.conversation.upsert({
      where: { organizationId_channel_externalId: { organizationId, channel: 'TELEGRAM', externalId: chat.externalId } },
      create: {
        organizationId,
        channel: 'TELEGRAM',
        externalId: chat.externalId,
        title: chat.title,
        username: chat.username,
        unreadCount: incoming ? 1 : 0,
        ...common,
      },
      update: {
        title: chat.title ?? undefined,
        username: chat.username ?? undefined,
        ...common,
        ...(incoming ? { closedAt: null, unreadCount: { increment: 1 } } : { unreadCount: 0 }),
      },
    });
    await prisma.conversationMessage.upsert({
      where: { conversationId_externalId: { conversationId: conv.id, externalId: String(m.message_id) } },
      create: {
        organizationId,
        conversationId: conv.id,
        direction: chat.direction,
        status: incoming ? 'RECEIVED' : 'SENT',
        text,
        mediaType,
        externalId: String(m.message_id),
        createdAt: now,
      },
      update: {},
    });
    const leadId = chat.leadId ?? conv.leadId;
    if (leadId) {
      if (incoming) {
        await prisma.lead.updateMany({ where: { id: leadId, awaitingResponseSince: null }, data: { awaitingResponseSince: now, slaAlertedAt: null } });
      }
      await prisma.lead
        .update({ where: { id: leadId }, data: incoming ? { lastContactAt: now } : { lastContactAt: now, awaitingResponseSince: null } })
        .catch(() => undefined);
    }
    return conv.id;
  } catch (err) {
    logger.error({ err }, 'storeMessage failed');
    return null;
  }
}

/** A lead or student wrote to the bot itself. Returns the conversation id, or null. */
export async function recordInboundMessage(ctx: BotContext): Promise<string | null> {
  const m = ctx.message;
  const account = ctx.account;
  if (!m || !account || !ctx.chat) return null;
  const person = [ctx.from?.first_name, ctx.from?.last_name].filter(Boolean).join(' ') || account.firstName || null;
  return storeMessage(ctx.org.id, m, {
    externalId: String(ctx.chat.id),
    direction: 'IN',
    title: person,
    username: ctx.from?.username ? `@${ctx.from.username}` : null,
    leadId: account.leadId,
    studentId: account.studentId,
  });
}
