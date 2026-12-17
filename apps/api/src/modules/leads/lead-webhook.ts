import { assertFeature } from '../../lib/plan';
import { PLAN_FEATURES } from '@edu-crm/shared';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { LeadSource, normalizeUzPhone } from '@edu-crm/shared';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { logger } from '../../lib/logger';
import { AppError, UnauthorizedError } from '../../lib/errors';
import { asyncHandler, ok } from '../../lib/response';
import { notifyNewLead } from '../../lib/notifications';
import { notifySalesTelegram, tgEscape } from '../../lib/telegram';

/**
 * POST /api/leads from ManyChat (or any external form).
 *
 * The same path is used by the CRM UI (JWT). Requests that carry the
 * `X-Webhook-Secret` header are handled here; everything else falls through
 * to the authenticated leads router. A request WITH the header is never
 * passed on — a wrong secret is a 401, not a JWT check.
 */
export const WEBHOOK_SECRET_HEADER = 'x-webhook-secret';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || undefined);

export const webhookLeadSchema = z.object({
  first_name: optionalText(60),
  last_name: optionalText(60),
  phone: z.string({ required_error: 'phone is required' }).trim().min(1, 'phone is required').max(40),
  source: optionalText(30),
  campaign: optionalText(120),
  instagram_username: optionalText(60),
});

const SOURCE_ALIASES: Record<string, LeadSource> = {
  ig: LeadSource.INSTAGRAM,
  insta: LeadSource.INSTAGRAM,
  tg: LeadSource.TELEGRAM,
  site: LeadSource.WEBSITE,
  web: LeadSource.WEBSITE,
  ads: LeadSource.ADVERTISEMENT,
  ad: LeadSource.ADVERTISEMENT,
};

export function mapLeadSource(raw: string | undefined): LeadSource {
  if (!raw) return LeadSource.INSTAGRAM;
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const direct = (Object.values(LeadSource) as string[]).find((v) => v.toLowerCase() === key);
  return (direct as LeadSource | undefined) ?? SOURCE_ALIASES[key] ?? LeadSource.OTHER;
}

function secretMatches(provided: string, expected: string): boolean {
  // Hash both sides so timingSafeEqual gets equal-length buffers.
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function frontendBase(): string {
  return env.FRONTEND_URL.split(',')[0]!.trim().replace(/\/+$/, '');
}

async function handleWebhookLead(req: Request, res: Response): Promise<void> {
  const provided = req.get(WEBHOOK_SECRET_HEADER) ?? '';
  if (!env.LEAD_WEBHOOK_SECRET || !env.LEAD_WEBHOOK_ORG_SLUG) {
    throw new AppError('Lead webhook is not configured on the server', 503);
  }
  if (!secretMatches(provided, env.LEAD_WEBHOOK_SECRET)) {
    logger.warn({ ip: req.ip }, 'Lead webhook: invalid secret');
    throw new UnauthorizedError('Invalid webhook secret');
  }

  const org = await prisma.organization.findUnique({
    where: { slug: env.LEAD_WEBHOOK_ORG_SLUG },
    select: { id: true, deletedAt: true },
  });
  if (!org || org.deletedAt) {
    throw new AppError('Lead webhook organization not found (LEAD_WEBHOOK_ORG_SLUG)', 503);
  }
  await assertFeature(org.id, PLAN_FEATURES.MANYCHAT);

  const input = webhookLeadSchema.parse(req.body);
  const phone = normalizeUzPhone(input.phone);
  if (!phone) {
    throw new AppError('Validation failed', 422, [
      { field: 'phone', message: 'Phone must be an Uzbek number: +998XXXXXXXXX' },
    ]);
  }
  const source = mapLeadSource(input.source);
  const nameFromParts = [input.first_name, input.last_name].filter(Boolean).join(' ').trim();
  const fullName =
    nameFromParts.length >= 2
      ? nameFromParts.slice(0, 120)
      : input.instagram_username
        ? `@${input.instagram_username.replace(/^@/, '')}`
        : 'Instagram lead';
  const igNote = input.instagram_username ? `Instagram: @${input.instagram_username.replace(/^@/, '')}` : null;
  const phoneKey = phone.slice(-9);

  const result = await prisma.$transaction(async (tx) => {
    // Serialize concurrent inbound requests for the same phone → no duplicate leads.
    // Same key as the Telegram bot (apps/bot/src/leads.ts) so the two channels never race.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lead-upsert:${org.id}:${phoneKey}`}))`;

    // Existing leads may have free-form phones ("90 123 45 67"): compare the last 9 digits.
    const existingRows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Lead"
      WHERE "organizationId" = ${org.id}
        AND "deletedAt" IS NULL
        AND right(regexp_replace("phone", '[^0-9]', '', 'g'), 9) = ${phoneKey}
      ORDER BY ("convertedStudentId" IS NULL) DESC, "createdAt" DESC
      LIMIT 1`;
    const existing = existingRows[0]
      ? await tx.lead.findUnique({ where: { id: existingRows[0].id } })
      : null;

    if (existing) {
      const reopen = existing.status === 'LOST';
      const details = [
        `name: ${fullName}`,
        `source: ${source}`,
        input.campaign ? `campaign: ${input.campaign}` : null,
        igNote,
      ]
        .filter(Boolean)
        .join(', ');
      const lead = await tx.lead.update({
        where: { id: existing.id },
        data: {
          // Manager-curated fields (name, status, owner) are kept; we only
          // refresh contact info and the campaign that brought them back.
          phone,
          campaign: input.campaign ?? undefined,
          lastContactAt: new Date(),
          // Response SLA (checked by the Telegram bot): keep a running clock, else start one.
          ...(existing.awaitingResponseSince ? {} : { awaitingResponseSince: new Date(), slaAlertedAt: null }),
          ...(reopen ? { status: 'NEW' as const, lostReason: null } : {}),
          activities: {
            create: [
              { organizationId: org.id, type: 'NOTE' as const, message: `ManyChat: repeat request (${details})` },
              ...(reopen
                ? [
                    {
                      organizationId: org.id,
                      type: 'STATUS_CHANGE' as const,
                      message: 'Status changed: LOST → NEW (came back via ManyChat)',
                      fromStatus: 'LOST' as const,
                      toStatus: 'NEW' as const,
                    },
                  ]
                : []),
            ],
          },
        },
      });
      return { lead, created: false, reopened: reopen };
    }

    const lead = await tx.lead.create({
      data: {
        organizationId: org.id,
        fullName,
        phone,
        source,
        campaign: input.campaign ?? null,
        notes: igNote,
        lastContactAt: new Date(),
        awaitingResponseSince: new Date(),
        activities: {
          create: {
            organizationId: org.id,
            type: 'CREATED',
            message: input.campaign ? `Lead created via ManyChat (campaign: ${input.campaign})` : 'Lead created via ManyChat',
          },
        },
      },
    });
    return { lead, created: true, reopened: false };
  });

  const { lead, created, reopened } = result;
  await prisma.activityLog
    .create({
      data: {
        organizationId: org.id,
        action: created ? 'lead.created' : 'lead.updated',
        entityType: 'Lead',
        entityId: lead.id,
        meta: { via: 'manychat', campaign: input.campaign ?? null, reopened },
        ip: req.ip,
      },
    })
    .catch((err) => logger.error({ err }, 'Lead webhook audit failed'));

  if (created) {
    await notifyNewLead(org.id, lead.fullName, lead.id);
    const lines = [
      '🆕 <b>Yangi lid</b> (Instagram / ManyChat)',
      `👤 ${tgEscape(lead.fullName)}`,
      `📞 ${tgEscape(lead.phone)}`,
      input.campaign ? `📣 Kampaniya: ${tgEscape(input.campaign)}` : null,
      igNote ? `📷 ${tgEscape(igNote)}` : null,
      `🔗 ${tgEscape(`${frontendBase()}/leads/${lead.id}`)}`,
    ].filter(Boolean);
    // Fire-and-forget: ManyChat must get its answer quickly even if Telegram is slow.
    void notifySalesTelegram(org.id, lines.join('\n'));
  }

  ok(
    res,
    { leadId: lead.id, created, status: lead.status, phone: lead.phone },
    { status: created ? 201 : 200, message: created ? 'Lead created' : 'Existing lead updated' }
  );
}

const webhookHandler = asyncHandler(handleWebhookLead);

/** Mounted on POST /api/leads before `authenticate` (see routes.ts). */
export function leadWebhookGate(req: Request, res: Response, next: NextFunction): void {
  if (req.get(WEBHOOK_SECRET_HEADER) === undefined) {
    next();
    return;
  }
  webhookHandler(req, res, next);
}
