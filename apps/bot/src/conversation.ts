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

/**
 * A lead or student wrote to the bot: store it in the CRM inbox (Conversation per chat,
 * idempotent by Telegram message_id), count it unread and start the lead's response SLA.
 * Returns false when there is nothing to store.
 */
export async function recordInboundMessage(ctx: BotContext): Promise<boolean> {
  const m = ctx.message;
  const account = ctx.account;
  if (!m || !account || !ctx.chat) return false;
  const text = (m.text ?? m.caption ?? '').trim().slice(0, 4000) || null;
  const mediaType = mediaTypeOf(m);
  if (!text && !mediaType) return false;
  const orgId = ctx.org.id;
  const now = new Date(m.date * 1000);
  const person = [ctx.from?.first_name, ctx.from?.last_name].filter(Boolean).join(' ') || account.firstName || null;
  try {
    const conv = await prisma.conversation.upsert({
      where: { organizationId_channel_externalId: { organizationId: orgId, channel: 'TELEGRAM', externalId: String(ctx.chat.id) } },
      create: {
        organizationId: orgId,
        channel: 'TELEGRAM',
        externalId: String(ctx.chat.id),
        title: person,
        username: ctx.from?.username ? `@${ctx.from.username}` : null,
        leadId: account.leadId,
        studentId: account.studentId,
        lastMessageAt: now,
        lastInboundAt: now,
        unreadCount: 1,
      },
      update: {
        title: person ?? undefined,
        username: ctx.from?.username ? `@${ctx.from.username}` : undefined,
        leadId: account.leadId ?? undefined,
        studentId: account.studentId ?? undefined,
        lastMessageAt: now,
        lastInboundAt: now,
        closedAt: null,
        unreadCount: { increment: 1 },
      },
    });
    await prisma.conversationMessage.upsert({
      where: { conversationId_externalId: { conversationId: conv.id, externalId: String(m.message_id) } },
      create: { organizationId: orgId, conversationId: conv.id, direction: 'IN', text, mediaType, externalId: String(m.message_id), createdAt: now },
      update: {},
    });
    if (account.leadId) {
      await prisma.lead.updateMany({
        where: { id: account.leadId, awaitingResponseSince: null },
        data: { awaitingResponseSince: now, slaAlertedAt: null },
      });
      await prisma.lead.update({ where: { id: account.leadId }, data: { lastContactAt: now } }).catch(() => undefined);
    }
    return true;
  } catch (err) {
    logger.error({ err }, 'recordInboundMessage failed');
    return false;
  }
}
