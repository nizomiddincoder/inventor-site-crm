import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { asyncHandler, ok, requireOrgId } from '../../lib/response';
import { AppError, NotFoundError } from '../../lib/errors';
import { requirePermission } from '../../middleware/auth';
import { ownLeadsCondition } from '../../lib/lead-scope';
import { replyBlockedReason, sendStaffReply } from '../../lib/conversations';

/**
 * Inbox ("Xabarlar"): Telegram chats (and Instagram from stage 6) tied to leads/students.
 * Operators see conversations of their own leads + unassigned ones + not yet tied to a lead,
 * like the leads list (lib/lead-scope.ts). The Rahbar has no inbox (no inbox.read).
 */
export const inboxRouter = Router();

function scope(req: Parameters<typeof ownLeadsCondition>[0]): Prisma.ConversationWhereInput {
  const own = ownLeadsCondition(req) as Prisma.LeadWhereInput | null;
  const base: Prisma.ConversationWhereInput = { organizationId: requireOrgId(req.user!, req.query.organizationId) };
  if (!own) return base;
  return { ...base, OR: [{ leadId: null }, { lead: own }] };
}

const PERSON = {
  lead: { select: { id: true, fullName: true, phone: true, status: true, assignedToId: true, course: { select: { name: true } } } },
  student: { select: { id: true, fullName: true, phone: true } },
} satisfies Prisma.ConversationInclude;

const listQuery = z.object({
  channel: z.enum(['TELEGRAM', 'INSTAGRAM_DM', 'INSTAGRAM_COMMENT']).optional(),
  q: z.string().trim().max(80).optional(),
  leadId: z.string().max(40).optional(),
  studentId: z.string().max(40).optional(),
  unread: z.enum(['1', 'true']).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});

inboxRouter.get(
  '/',
  requirePermission('inbox.read'),
  asyncHandler(async (req, res) => {
    const q = listQuery.parse(req.query);
    const and: Prisma.ConversationWhereInput[] = [scope(req)];
    if (q.channel) and.push({ channel: q.channel });
    if (q.leadId) and.push({ leadId: q.leadId });
    if (q.studentId) and.push({ studentId: q.studentId });
    if (q.unread) and.push({ unreadCount: { gt: 0 } });
    if (q.q) {
      and.push({
        OR: [
          { title: { contains: q.q, mode: 'insensitive' } },
          { username: { contains: q.q, mode: 'insensitive' } },
          { lead: { fullName: { contains: q.q, mode: 'insensitive' } } },
          { lead: { phone: { contains: q.q } } },
          { student: { fullName: { contains: q.q, mode: 'insensitive' } } },
        ],
      });
    }
    const where: Prisma.ConversationWhereInput = { AND: and };
    const take = 30;
    const [items, total, unread] = await Promise.all([
      prisma.conversation.findMany({
        where,
        include: { ...PERSON, messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { text: true, direction: true, mediaType: true, createdAt: true } } },
        orderBy: { lastMessageAt: 'desc' },
        skip: (q.page - 1) * take,
        take,
      }),
      prisma.conversation.count({ where }),
      prisma.conversation.count({ where: { AND: [scope(req), { unreadCount: { gt: 0 } }] } }),
    ]);
    ok(res, {
      items: items.map(({ messages, ...c }) => ({ ...c, last: messages[0] ?? null, replyBlocked: replyBlockedReason(c) })),
      total,
      unread,
      page: q.page,
      pages: Math.max(1, Math.ceil(total / take)),
    });
  })
);

async function loadConversation(req: Parameters<typeof scope>[0], id: string) {
  const conv = await prisma.conversation.findFirst({ where: { AND: [scope(req), { id }] }, include: PERSON });
  if (!conv) throw new NotFoundError('Conversation not found');
  return conv;
}

inboxRouter.get(
  '/:id',
  requirePermission('inbox.read'),
  asyncHandler(async (req, res) => {
    const conv = await loadConversation(req, String(req.params.id));
    const messages = await prisma.conversationMessage.findMany({
      where: { conversationId: conv.id },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const staffIds = [...new Set(messages.map((m) => m.sentById).filter(Boolean))] as string[];
    const staff = staffIds.length ? await prisma.user.findMany({ where: { id: { in: staffIds } }, select: { id: true, fullName: true } }) : [];
    if (conv.unreadCount > 0) await prisma.conversation.update({ where: { id: conv.id }, data: { unreadCount: 0 } });
    ok(res, {
      ...conv,
      unreadCount: 0,
      replyBlocked: replyBlockedReason(conv),
      messages: messages.reverse().map((m) => ({ ...m, sentBy: staff.find((s) => s.id === m.sentById)?.fullName ?? null })),
    });
  })
);

const replySchema = z.object({ text: z.string().trim().min(1).max(4000) });

inboxRouter.post(
  '/:id/reply',
  requirePermission('inbox.write'),
  asyncHandler(async (req, res) => {
    const conv = await loadConversation(req, String(req.params.id));
    const { text } = replySchema.parse(req.body);
    const blocked = replyBlockedReason(conv);
    if (blocked) throw new AppError(blocked === 'IG_WINDOW_CLOSED' ? 'Instagram allows replies only within 24 hours of the last message' : 'Channel is not connected', 409, undefined, blocked);
    const msg = await sendStaffReply(conv, text, req.user!.id);
    ok(res, msg, { status: msg.status === 'SENT' ? 201 : 502, message: msg.status === 'SENT' ? 'Sent' : msg.error ?? 'Not delivered' });
  })
);

inboxRouter.post(
  '/:id/close',
  requirePermission('inbox.write'),
  asyncHandler(async (req, res) => {
    const conv = await loadConversation(req, String(req.params.id));
    const closed = z.object({ closed: z.boolean().default(true) }).parse(req.body ?? {}).closed;
    ok(res, await prisma.conversation.update({ where: { id: conv.id }, data: { closedAt: closed ? new Date() : null, unreadCount: 0 } }));
  })
);
