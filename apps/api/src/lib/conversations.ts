import type { Conversation } from '@prisma/client';
import { prisma } from './prisma';
import { sendTelegramMessage, tgEscape } from './telegram';

/**
 * Sending a staff reply into a conversation. One function per channel; Instagram
 * (stage 6) plugs in here. Returns the delivery result — the caller stores it.
 */
export type ChannelSender = (conv: Conversation, text: string) => Promise<{ ok: boolean; error?: string; externalId?: string }>;

const senders: Partial<Record<Conversation['channel'], ChannelSender>> = {
  TELEGRAM: async (conv, text) => {
    // A chat of a connected account (Telegram Business) is stored as business:<owner id>:<chat id>.
    const sent = conv.businessConnectionId
      ? await sendTelegramMessage(conv.organizationId, conv.externalId.replace(/^business:(\d+:)?/, ''), tgEscape(text), { business_connection_id: conv.businessConnectionId })
      : await sendTelegramMessage(conv.organizationId, conv.externalId, tgEscape(text));
    return sent ? { ok: true } : { ok: false, error: 'Telegram did not accept the message (the person may have blocked the bot)' };
  },
};

/** Registered by other channels at start-up (e.g. Instagram). */
export function registerChannelSender(channel: Conversation['channel'], sender: ChannelSender): void {
  senders[channel] = sender;
}

/** Same pause as the bot's (apps/bot/src/ai/assistant.ts). */
const AI_PAUSE_MS = 12 * 60 * 60 * 1000;

/** Instagram allows replies to a Direct conversation only within 24 h of the person's last message. */
export const IG_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

export function replyBlockedReason(conv: Conversation, now = Date.now()): string | null {
  if (conv.channel === 'INSTAGRAM_DM') {
    if (!conv.lastInboundAt || now - conv.lastInboundAt.getTime() > IG_REPLY_WINDOW_MS) return 'IG_WINDOW_CLOSED';
  }
  if (!senders[conv.channel]) return 'CHANNEL_NOT_CONNECTED';
  return null;
}

/** Store and deliver one staff message. The message row is kept even if delivery fails (status FAILED). */
export async function sendStaffReply(conv: Conversation, text: string, userId: string) {
  const sender = senders[conv.channel];
  const msg = await prisma.conversationMessage.create({
    data: { organizationId: conv.organizationId, conversationId: conv.id, direction: 'OUT', text, status: 'PENDING', sentById: userId },
  });
  const result = sender ? await sender(conv, text) : { ok: false, error: 'Channel is not connected' };
  const now = new Date();
  const [saved] = await prisma.$transaction([
    prisma.conversationMessage.update({
      where: { id: msg.id },
      data: { status: result.ok ? 'SENT' : 'FAILED', error: result.ok ? null : result.error?.slice(0, 300) ?? 'Failed', externalId: result.externalId ?? null },
    }),
    // a person answered: the AI assistant stays out of this chat for a while
    prisma.conversation.update({ where: { id: conv.id }, data: { lastMessageAt: now, unreadCount: 0, aiPausedUntil: new Date(now.getTime() + AI_PAUSE_MS) } }),
    ...(conv.leadId && result.ok
      ? [
          // a staff answer stops the 15-minute response SLA clock
          prisma.lead.update({
            where: { id: conv.leadId },
            data: {
              lastContactAt: now,
              awaitingResponseSince: null,
              activities: { create: { organizationId: conv.organizationId, userId, type: 'NOTE', message: `${conv.channel === 'TELEGRAM' ? 'Telegram' : 'Instagram'} reply: ${text.slice(0, 500)}` } },
            },
          }),
        ]
      : []),
  ]);
  return saved;
}
