import type { Lead, LeadSource } from '@prisma/client';
import { normalizeUzPhone } from '@edu-crm/shared';
import { prisma } from './db';
import { normalizeTelegramPhone, phoneKey } from './phone';

/**
 * Inbound lead upsert — the SAME rules as the ManyChat webhook
 * (apps/api/src/modules/leads/lead-webhook.ts). Keep both in sync:
 *  - one lead per phone (last 9 digits) per organization;
 *  - the advisory-lock key `lead-upsert:<org>:<last9>` is shared, so a bot
 *    contact and a ManyChat webhook for the same phone never race;
 *  - existing lead: name/owner/status kept, LOST → NEW, note added;
 *  - starts the response SLA (awaitingResponseSince) unless one is running.
 */
export interface InboundLeadInput {
  fullName: string;
  phone: string;
  source: LeadSource;
  campaign?: string;
  telegramUsername?: string;
  /** Short channel name for activity notes, e.g. "Telegram bot". */
  channel: string;
}

export interface InboundLeadResult {
  lead: Lead;
  created: boolean;
  reopened: boolean;
}

/** "+998901234567" for Uzbek numbers, otherwise "+<digits>" (foreign Telegram accounts). */
export function normalizeLeadPhone(raw: string): string {
  return normalizeUzPhone(raw) ?? normalizeTelegramPhone(raw);
}

export async function upsertInboundLead(organizationId: string, input: InboundLeadInput): Promise<InboundLeadResult> {
  const phone = normalizeLeadPhone(input.phone);
  const key = phoneKey(phone) ?? phone;
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lead-upsert:${organizationId}:${key}`}))`;

    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Lead"
      WHERE "organizationId" = ${organizationId}
        AND "deletedAt" IS NULL
        AND right(regexp_replace("phone", '[^0-9]', '', 'g'), 9) = ${key}
      ORDER BY ("convertedStudentId" IS NULL) DESC, "createdAt" DESC
      LIMIT 1`;
    const existing = rows[0] ? await tx.lead.findUnique({ where: { id: rows[0].id } }) : null;

    if (existing) {
      const reopened = existing.status === 'LOST';
      const details = [
        `name: ${input.fullName}`,
        input.campaign ? `campaign: ${input.campaign}` : null,
        input.telegramUsername ? `telegram: ${input.telegramUsername}` : null,
      ]
        .filter(Boolean)
        .join(', ');
      const lead = await tx.lead.update({
        where: { id: existing.id },
        data: {
          phone,
          campaign: input.campaign ?? undefined,
          telegramUsername: input.telegramUsername ?? undefined,
          lastContactAt: now,
          // Keep a running SLA clock; otherwise start a new one.
          ...(existing.awaitingResponseSince ? {} : { awaitingResponseSince: now, slaAlertedAt: null }),
          ...(reopened ? { status: 'NEW' as const, lostReason: null } : {}),
          activities: {
            create: [
              { organizationId, type: 'NOTE' as const, message: `${input.channel}: repeat request (${details})` },
              ...(reopened
                ? [
                    {
                      organizationId,
                      type: 'STATUS_CHANGE' as const,
                      message: `Status changed: LOST → NEW (came back via ${input.channel})`,
                      fromStatus: 'LOST' as const,
                      toStatus: 'NEW' as const,
                    },
                  ]
                : []),
            ],
          },
        },
      });
      return { lead, created: false, reopened };
    }

    const fullName = input.fullName.trim().slice(0, 120);
    const lead = await tx.lead.create({
      data: {
        organizationId,
        fullName: fullName.length >= 2 ? fullName : `${fullName || 'Telegram'} (lead)`,
        phone,
        source: input.source,
        campaign: input.campaign ?? null,
        telegramUsername: input.telegramUsername ?? null,
        lastContactAt: now,
        awaitingResponseSince: now,
        activities: {
          create: {
            organizationId,
            type: 'CREATED',
            message: input.campaign
              ? `Lead created via ${input.channel} (campaign: ${input.campaign})`
              : `Lead created via ${input.channel}`,
          },
        },
      },
    });
    return { lead, created: true, reopened: false };
  });
}
