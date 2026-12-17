import type { Lead, LeadSource, Prisma } from '@prisma/client';
import { normalizeUzPhone } from '@edu-crm/shared';
import { prisma } from './prisma';

/**
 * Inbound lead upsert used by every public channel of the API: the website form,
 * the ManyChat webhook and Instagram Direct. The Telegram bot keeps its own copy
 * (apps/bot/src/leads.ts) with the SAME rules — keep them in sync:
 *  - one lead per phone (last 9 digits) per organization; a person without a phone
 *    (Instagram DM) is matched by Instagram user id;
 *  - the advisory-lock key `lead-upsert:<org>:<last9>` is shared with the bot, so two
 *    channels writing the same phone at once never create two leads;
 *  - existing lead: name / owner / status kept, LOST → NEW, the new request is logged
 *    as an activity, an empty course / module / UTM is filled in;
 *  - starts the response SLA (awaitingResponseSince) unless one is already running.
 */
export interface InboundLeadInput {
  fullName: string;
  /** Any format; normalized to +998XXXXXXXXX (or +<digits> for foreign numbers). Optional for Instagram DMs. */
  phone?: string | null;
  source: LeadSource;
  /** Short channel name for activity notes, e.g. "Website", "ManyChat", "Instagram Direct". */
  channel: string;
  courseId?: string | null;
  /** Course name for the activity note. */
  courseName?: string | null;
  courseModuleId?: string | null;
  campaign?: string | null;
  comment?: string | null;
  utm?: Record<string, string> | null;
  landingPage?: string | null;
  referrer?: string | null;
  instagramUserId?: string | null;
  instagramUsername?: string | null;
  telegramUsername?: string | null;
  preferredLang?: string | null;
  /** Extra free text for the note (e.g. "Instagram: @name"). */
  notes?: string | null;
}

export interface InboundLeadResult {
  lead: Lead;
  created: boolean;
  reopened: boolean;
}

/** "+998901234567" for Uzbek numbers, "+<digits>" for other plausible numbers, null otherwise. */
export function normalizeLeadPhone(raw: string | null | undefined): string | null {
  const uz = normalizeUzPhone(raw);
  if (uz) return uz;
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits.length >= 9 && digits.length <= 15 ? `+${digits}` : null;
}

/** Placeholder phone of a lead that has none yet (Instagram DM). Never matches a real number. */
export const NO_PHONE = '—';

export async function upsertInboundLead(organizationId: string, input: InboundLeadInput): Promise<InboundLeadResult> {
  const phone = normalizeLeadPhone(input.phone);
  const key = phone ? phone.replace(/\D/g, '').slice(-9) : null;
  const now = new Date();
  const lockKey = key ? `lead-upsert:${organizationId}:${key}` : `lead-upsert:${organizationId}:ig:${input.instagramUserId ?? input.fullName}`;

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

    let existing: Lead | null = null;
    if (key) {
      // Existing leads may have free-form phones ("90 123 45 67"): compare the last 9 digits.
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Lead"
        WHERE "organizationId" = ${organizationId}
          AND "deletedAt" IS NULL
          AND right(regexp_replace("phone", '[^0-9]', '', 'g'), 9) = ${key}
        ORDER BY ("convertedStudentId" IS NULL) DESC, "createdAt" DESC
        LIMIT 1`;
      existing = rows[0] ? await tx.lead.findUnique({ where: { id: rows[0].id } }) : null;
    }
    if (!existing && input.instagramUserId) {
      existing = await tx.lead.findFirst({
        where: { organizationId, deletedAt: null, instagramUserId: input.instagramUserId },
        orderBy: { createdAt: 'desc' },
      });
    }

    const details = [
      `name: ${input.fullName}`,
      input.courseName ? `course: ${input.courseName}` : null,
      input.campaign ? `campaign: ${input.campaign}` : null,
      input.utm?.source ? `utm: ${[input.utm.source, input.utm.medium, input.utm.campaign].filter(Boolean).join('/')}` : null,
      input.instagramUsername ? `instagram: @${input.instagramUsername}` : null,
      input.telegramUsername ? `telegram: ${input.telegramUsername}` : null,
      input.notes,
    ]
      .filter(Boolean)
      .join(', ');

    if (existing) {
      const reopened = existing.status === 'LOST';
      const activities: Prisma.LeadActivityCreateWithoutLeadInput[] = [
        { organization: { connect: { id: organizationId } }, type: 'NOTE', message: `${input.channel}: repeat request (${details})` },
      ];
      if (input.comment) {
        activities.push({ organization: { connect: { id: organizationId } }, type: 'CLIENT', message: input.comment });
      }
      if (reopened) {
        activities.push({
          organization: { connect: { id: organizationId } },
          type: 'STATUS_CHANGE',
          message: `Status changed: LOST → NEW (came back via ${input.channel})`,
          fromStatus: 'LOST',
          toStatus: 'NEW',
        });
      }
      const lead = await tx.lead.update({
        where: { id: existing.id },
        data: {
          // A real phone replaces the Instagram placeholder; otherwise keep the CRM's value.
          ...(phone && (existing.phone === NO_PHONE || key) ? { phone } : {}),
          campaign: input.campaign ?? undefined,
          telegramUsername: existing.telegramUsername ? undefined : input.telegramUsername ?? undefined,
          instagramUserId: existing.instagramUserId ? undefined : input.instagramUserId ?? undefined,
          instagramUsername: input.instagramUsername ?? undefined,
          // Fill in what the CRM does not know yet; never overwrite a manager's choice.
          courseId: existing.courseId ? undefined : input.courseId ?? undefined,
          courseModuleId: existing.courseModuleId ? undefined : input.courseModuleId ?? undefined,
          utm: existing.utm ? undefined : (input.utm as Prisma.InputJsonValue | undefined) ?? undefined,
          landingPage: existing.landingPage ? undefined : input.landingPage ?? undefined,
          referrer: existing.referrer ? undefined : input.referrer ?? undefined,
          preferredLang: input.preferredLang ?? undefined,
          lastContactAt: now,
          ...(existing.awaitingResponseSince ? {} : { awaitingResponseSince: now, slaAlertedAt: null }),
          ...(reopened ? { status: 'NEW' as const, lostReason: null } : {}),
          activities: { create: activities },
        },
      });
      return { lead, created: false, reopened };
    }

    const name = input.fullName.trim().slice(0, 120);
    const createActivities: Prisma.LeadActivityCreateWithoutLeadInput[] = [
      {
        organization: { connect: { id: organizationId } },
        type: 'CREATED',
        message: input.campaign
          ? `Lead created via ${input.channel} (campaign: ${input.campaign})`
          : `Lead created via ${input.channel}`,
      },
    ];
    if (input.comment) {
      createActivities.push({ organization: { connect: { id: organizationId } }, type: 'CLIENT', message: input.comment });
    }
    const lead = await tx.lead.create({
      data: {
        organizationId,
        fullName: name.length >= 2 ? name : `${name || input.channel} (lead)`,
        phone: phone ?? NO_PHONE,
        source: input.source,
        courseId: input.courseId ?? null,
        courseModuleId: input.courseModuleId ?? null,
        campaign: input.campaign ?? null,
        notes: input.notes ?? null,
        utm: (input.utm as Prisma.InputJsonValue | undefined) ?? undefined,
        landingPage: input.landingPage ?? null,
        referrer: input.referrer ?? null,
        instagramUserId: input.instagramUserId ?? null,
        instagramUsername: input.instagramUsername ?? null,
        telegramUsername: input.telegramUsername ?? null,
        preferredLang: input.preferredLang ?? null,
        lastContactAt: now,
        awaitingResponseSince: now,
        activities: { create: createActivities },
      },
    });
    return { lead, created: true, reopened: false };
  });
}
