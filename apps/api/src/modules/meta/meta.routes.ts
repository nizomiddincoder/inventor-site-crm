import { Router, type Request } from 'express';
import { LeadSource } from '@edu-crm/shared';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { logger } from '../../lib/logger';
import { asyncHandler, ok } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { rateLimit } from '../../lib/rate-limit';
import { cleanText } from '../../lib/text';
import { notifyNewLead } from '../../lib/notifications';
import { notifySalesTelegram, tgEscape } from '../../lib/telegram';
import { normalizeUzPhone } from '@edu-crm/shared';
import { upsertInboundLead } from '../../lib/inbound-lead';
import { checkMetaToken, igProfile, metaOrganizationId, privateReplyToComment, validMetaSignature } from '../../lib/meta';

/**
 * Instagram webhook (Meta): Direct messages → Conversation + lead, comments → Conversation
 * (+ optional automatic DM to the author from the IG_COMMENT_AUTOREPLY template).
 *   GET  /api/meta/webhook — subscription check (hub.verify_token = META_WEBHOOK_VERIFY_TOKEN)
 *   POST /api/meta/webhook — events, signed with X-Hub-Signature-256 (META_APP_SECRET)
 */
export const metaWebhookRouter = Router();

metaWebhookRouter.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && env.META_WEBHOOK_VERIFY_TOKEN && token === env.META_WEBHOOK_VERIFY_TOKEN && typeof challenge === 'string') {
    res.status(200).type('text/plain').send(challenge);
    return;
  }
  res.sendStatus(403);
});

metaWebhookRouter.post(
  '/webhook',
  rateLimit({ windowMs: 60_000, limit: 600 }),
  asyncHandler(async (req, res) => {
    const raw = (req as Request & { rawBody?: Buffer }).rawBody;
    if (!validMetaSignature(raw, req.header('x-hub-signature-256'))) {
      res.sendStatus(401);
      return;
    }
    try {
      await handleMetaEvent(req.body as MetaPayload);
    } catch (err) {
      // Meta retries non-200 answers for hours; a bad event must not block the rest.
      logger.error({ err }, 'Meta webhook handling failed');
    }
    res.sendStatus(200);
  })
);

/** Staff: Instagram connection status (token expiry, account) — Settings → Integrations. */
export const metaAdminRouter = Router();
metaAdminRouter.get(
  '/status',
  requirePermission('content.publish'),
  asyncHandler(async (req, res) => {
    const orgId = await metaOrganizationId();
    const row = orgId && orgId === req.user!.organizationId
      ? await prisma.integrationAccount.findUnique({ where: { organizationId_provider: { organizationId: orgId, provider: 'META' } } })
      : null;
    ok(res, {
      configured: Boolean(env.META_PAGE_ACCESS_TOKEN && env.INSTAGRAM_BUSINESS_ID),
      webhook: Boolean(env.META_APP_SECRET && env.META_WEBHOOK_VERIFY_TOKEN),
      thisOrg: Boolean(orgId && orgId === req.user!.organizationId),
      status: row?.status ?? null,
      igUsername: row?.igUsername ?? null,
      expiresAt: row?.expiresAt ?? null,
      lastError: row?.lastError ?? null,
      lastCheckedAt: row?.lastCheckedAt ?? null,
    });
  })
);
metaAdminRouter.post(
  '/check',
  requirePermission('content.publish'),
  asyncHandler(async (req, res) => {
    const orgId = await metaOrganizationId();
    if (!orgId || orgId !== req.user!.organizationId) {
      ok(res, null, { message: 'Instagram is not linked to this centre' });
      return;
    }
    ok(res, await checkMetaToken());
  })
);

// ─────────────── event handling ───────────────

interface MetaMessaging {
  sender?: { id?: string };
  recipient?: { id?: string };
  timestamp?: number;
  message?: {
    mid?: string;
    text?: string;
    is_echo?: boolean;
    is_deleted?: boolean;
    attachments?: { type?: string; payload?: { url?: string } }[];
  };
}
interface MetaChange {
  field?: string;
  value?: {
    id?: string;
    text?: string;
    parent_id?: string;
    from?: { id?: string; username?: string };
    media?: { id?: string; media_product_type?: string };
  };
}
export interface MetaPayload {
  object?: string;
  entry?: { id?: string; time?: number; messaging?: MetaMessaging[]; changes?: MetaChange[] }[];
}

export async function handleMetaEvent(payload: MetaPayload): Promise<void> {
  if (payload.object !== 'instagram' && payload.object !== 'page') return;
  const orgId = await metaOrganizationId();
  if (!orgId) {
    logger.warn('Meta webhook: no organization (META_ORG_SLUG / SITE_ORG_SLUG)');
    return;
  }
  for (const entry of payload.entry ?? []) {
    // Only the configured Instagram account (when one is configured).
    if (env.INSTAGRAM_BUSINESS_ID && entry.id && entry.id !== env.INSTAGRAM_BUSINESS_ID && entry.id !== env.META_PAGE_ID) continue;
    for (const m of entry.messaging ?? []) await handleDirect(orgId, m);
    for (const c of entry.changes ?? []) if (c.field === 'comments' || c.field === 'live_comments') await handleComment(orgId, c);
  }
}

const PHONE_IN_TEXT = /(?:\+?998[\s\-()]*)?\(?\d{2}\)?[\s\-]*\d{3}[\s\-]*\d{2}[\s\-]*\d{2}/;

/** An Uzbek phone number written in a message ("+998 90 123 45 67", "901234567"). */
export function phoneFromText(text: string | undefined): string | null {
  const m = text?.match(PHONE_IN_TEXT);
  return m ? normalizeUzPhone(m[0]) : null;
}

async function handleDirect(orgId: string, m: MetaMessaging): Promise<void> {
  const senderId = m.sender?.id;
  const msg = m.message;
  if (!senderId || !msg?.mid || msg.is_echo || msg.is_deleted) return; // echoes = our own replies
  if (senderId === env.INSTAGRAM_BUSINESS_ID) return;
  const at = m.timestamp ? new Date(m.timestamp) : new Date();
  const text = msg.text ? (cleanText(msg.text) ?? '').slice(0, 4000) || null : null;
  const attachment = msg.attachments?.[0];

  let conv = await prisma.conversation.findUnique({
    where: { organizationId_channel_externalId: { organizationId: orgId, channel: 'INSTAGRAM_DM', externalId: senderId } },
  });
  if (conv && (await prisma.conversationMessage.findUnique({ where: { conversationId_externalId: { conversationId: conv.id, externalId: msg.mid } } }))) {
    return; // Meta re-delivered the same event
  }
  const profile = conv?.username ? { username: conv.username, name: conv.title ?? undefined } : await igProfile(senderId);
  const phone = phoneFromText(text ?? undefined);

  // Lead: by phone (when written) or Instagram user id; created on the first message.
  let leadId = conv?.leadId ?? null;
  if (!leadId || phone) {
    const { lead, created } = await upsertInboundLead(orgId, {
      fullName: profile.name || (profile.username ? `@${profile.username}` : 'Instagram'),
      phone,
      source: LeadSource.INSTAGRAM,
      channel: 'Instagram Direct',
      instagramUserId: senderId,
      instagramUsername: profile.username ?? null,
      comment: !leadId ? text : null,
    });
    if (created) {
      await notifyNewLead(orgId, lead.fullName, lead.id).catch(() => undefined);
      void notifySalesTelegram(
        orgId,
        [`📸 <b>Instagram Direct — yangi lid</b>`, `👤 ${tgEscape(lead.fullName)}${profile.username ? ` (@${tgEscape(profile.username)})` : ''}`, text ? `💬 ${tgEscape(text.slice(0, 300))}` : null]
          .filter(Boolean)
          .join('\n')
      );
    }
    leadId = lead.id;
  } else {
    await prisma.lead.updateMany({
      where: { id: leadId, awaitingResponseSince: null },
      data: { awaitingResponseSince: at, slaAlertedAt: null },
    });
    if (text) {
      await prisma.leadActivity.create({ data: { organizationId: orgId, leadId, type: 'CLIENT', message: `Instagram: ${text.slice(0, 1000)}` } });
    }
  }

  conv = await prisma.conversation.upsert({
    where: { organizationId_channel_externalId: { organizationId: orgId, channel: 'INSTAGRAM_DM', externalId: senderId } },
    create: {
      organizationId: orgId,
      channel: 'INSTAGRAM_DM',
      externalId: senderId,
      title: profile.name ?? null,
      username: profile.username ?? null,
      leadId,
      lastMessageAt: at,
      lastInboundAt: at,
      unreadCount: 1,
    },
    update: { leadId: leadId ?? undefined, lastMessageAt: at, lastInboundAt: at, unreadCount: { increment: 1 }, closedAt: null },
  });
  await prisma.conversationMessage
    .create({
      data: {
        organizationId: orgId,
        conversationId: conv.id,
        direction: 'IN',
        text,
        mediaType: attachment?.type ?? null,
        mediaUrl: attachment?.payload?.url ?? null,
        externalId: msg.mid,
        createdAt: at,
      },
    })
    .catch(() => undefined); // unique (conversation, mid): a parallel duplicate
}

async function handleComment(orgId: string, c: MetaChange): Promise<void> {
  const v = c.value;
  if (!v?.id || !v.from?.id) return;
  if (v.from.id === env.INSTAGRAM_BUSINESS_ID) return; // our own answer
  const text = v.text ? (cleanText(v.text) ?? '').slice(0, 2000) || null : null;
  const rootId = v.parent_id ?? v.id;
  const now = new Date();
  const lead = await prisma.lead.findFirst({
    where: { organizationId: orgId, deletedAt: null, instagramUserId: v.from.id },
    select: { id: true },
  });
  const conv = await prisma.conversation.upsert({
    where: { organizationId_channel_externalId: { organizationId: orgId, channel: 'INSTAGRAM_COMMENT', externalId: rootId } },
    create: {
      organizationId: orgId,
      channel: 'INSTAGRAM_COMMENT',
      externalId: rootId,
      username: v.from.username ?? null,
      title: v.from.username ? `@${v.from.username}` : null,
      leadId: lead?.id ?? null,
      mediaId: v.media?.id ?? null,
      lastMessageAt: now,
      lastInboundAt: now,
      unreadCount: 1,
    },
    update: { lastMessageAt: now, lastInboundAt: now, unreadCount: { increment: 1 }, closedAt: null },
  });
  const created = await prisma.conversationMessage
    .create({ data: { organizationId: orgId, conversationId: conv.id, direction: 'IN', text, externalId: v.id } })
    .then(() => true)
    .catch(() => false); // already stored (webhook retry)
  if (!created || v.parent_id) return;

  // Automatic private reply (a DM to the commenter) — once per top-level comment.
  const tpl = await prisma.messageTemplate.findFirst({ where: { organizationId: orgId, code: 'IG_COMMENT_AUTOREPLY', active: true, deletedAt: null } });
  if (!tpl?.body.trim()) return;
  const body = tpl.body.replaceAll('{username}', v.from.username ? `@${v.from.username}` : '').trim();
  let status: 'SENT' | 'FAILED' = 'SENT';
  let error: string | null = null;
  let mid: string | undefined;
  try {
    mid = await privateReplyToComment(v.id, body);
  } catch (err) {
    status = 'FAILED';
    error = (err as Error).message.slice(0, 300);
  }
  await prisma.conversationMessage.create({
    data: { organizationId: orgId, conversationId: conv.id, direction: 'OUT', text: `[Direct] ${body}`, status, error, externalId: mid ?? `auto-${v.id}` },
  });
}
