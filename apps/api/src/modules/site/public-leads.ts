import { Router } from 'express';
import { z } from 'zod';
import { LeadSource } from '@edu-crm/shared';
import { prisma } from '../../lib/prisma';
import { asyncHandler, ok } from '../../lib/response';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { rateLimit } from '../../lib/rate-limit';
import { cleanText } from '../../lib/text';
import { notifyNewLead } from '../../lib/notifications';
import { notifySalesTelegram, tgEscape } from '../../lib/telegram';
import { normalizeLeadPhone, upsertInboundLead } from '../../lib/inbound-lead';
import { siteOrganizationId } from '../../lib/site-revalidate';
import { env } from '../../config/env';

/**
 * POST /api/public/leads — the application form of the public website.
 * No login. Spam protection: a hidden "website" field real people never fill
 * (honeypot → answered as success, nothing stored) and a per-IP rate limit.
 * One lead per phone (lib/inbound-lead.ts): a repeat application is added to
 * the existing lead as a new request. Sales get a Telegram message at once.
 */
export const publicLeadsRouter = Router();

const short = (max: number) =>
  z
    .string()
    .max(max * 4)
    .nullish()
    .transform((v) => cleanText(v ?? '')?.slice(0, max) || null);

const UTM_KEYS = ['source', 'medium', 'campaign', 'term', 'content'] as const;

export const publicLeadSchema = z.object({
  fullName: z
    .string()
    .max(200)
    .transform((v) => (cleanText(v) ?? '').replace(/\s+/g, ' ').trim().slice(0, 80))
    .refine((v) => v.length >= 2, 'Name is required'),
  phone: z.string().max(40),
  courseSlug: z.string().max(80).regex(/^[a-z0-9-]*$/i).nullish(),
  moduleId: z.string().max(40).nullish(),
  comment: short(1000),
  utm: z
    .record(z.string().max(200))
    .nullish()
    .transform((u) => {
      if (!u) return null;
      const out: Record<string, string> = {};
      for (const k of UTM_KEYS) {
        const v = cleanText(u[k] ?? '')?.slice(0, 120);
        if (v) out[k] = v;
      }
      return Object.keys(out).length ? out : null;
    }),
  landingPage: short(300),
  referrer: short(300),
  lang: z.enum(['uz', 'uz-cyrl', 'ru']).nullish(),
  /** Honeypot: hidden from people, bots fill it in. */
  website: z.string().max(500).nullish(),
});

/** Several people may share one office IP: 6 applications / 10 min is plenty for real use. */
const formLimiter = rateLimit({
  windowMs: 10 * 60_000,
  limit: Number(process.env.PUBLIC_LEAD_RATE_LIMIT ?? 6),
  message: { success: false, message: 'Too many applications from this address. Please call us or try again later.' },
});

function crmBase(): string {
  return (env.CRM_PUBLIC_URL ?? env.FRONTEND_URL.split(',')[0] ?? '').trim().replace(/\/+$/, '');
}

publicLeadsRouter.post(
  '/',
  formLimiter,
  asyncHandler(async (req, res) => {
    const input = publicLeadSchema.parse(req.body);
    if (input.website && input.website.trim()) {
      // Looks like success to the bot; nothing is stored.
      logger.info({ ip: req.ip }, 'Public lead form: honeypot filled, ignored');
      ok(res, { received: true }, { status: 201 });
      return;
    }
    const phone = normalizeLeadPhone(input.phone);
    if (!phone || !/^\+998\d{9}$/.test(phone)) {
      throw new AppError('Validation failed', 422, [{ field: 'phone', message: 'Phone must be an Uzbek number: +998 XX XXX XX XX' }]);
    }
    const orgId = await siteOrganizationId();
    if (!orgId) throw new AppError('Website is not configured', 503);

    const course = input.courseSlug
      ? await prisma.course.findFirst({
          where: { organizationId: orgId, deletedAt: null, showOnSite: true, slug: input.courseSlug.toLowerCase() },
          select: { id: true, name: true },
        })
      : null;
    const mod =
      course && input.moduleId
        ? await prisma.courseModule.findFirst({ where: { id: input.moduleId, courseId: course.id, deletedAt: null }, select: { id: true, name: true } })
        : null;

    const { lead, created, reopened } = await upsertInboundLead(orgId, {
      fullName: input.fullName,
      phone,
      source: LeadSource.WEBSITE,
      channel: 'Website',
      courseId: course?.id ?? null,
      courseName: course ? (mod ? `${course.name} / ${mod.name}` : course.name) : null,
      courseModuleId: mod?.id ?? null,
      campaign: input.utm?.campaign ?? null,
      comment: input.comment,
      utm: input.utm,
      landingPage: input.landingPage,
      referrer: input.referrer,
      preferredLang: input.lang === 'uz' ? 'uz-latn' : input.lang ?? null,
    });

    await prisma.activityLog
      .create({
        data: {
          organizationId: orgId,
          action: created ? 'lead.created' : 'lead.updated',
          entityType: 'Lead',
          entityId: lead.id,
          meta: { via: 'website', course: course?.name ?? null, reopened },
          ip: req.ip,
        },
      })
      .catch((err) => logger.error({ err }, 'Public lead audit failed'));

    if (created) await notifyNewLead(orgId, lead.fullName, lead.id).catch(() => undefined);
    const lines = [
      created ? '🆕 <b>Yangi ariza</b> (sayt)' : '🔁 <b>Takroriy ariza</b> (sayt)',
      `👤 ${tgEscape(lead.fullName)}`,
      `📞 ${tgEscape(lead.phone)}`,
      `📚 Kurs: ${course ? tgEscape(mod ? `${course.name} / ${mod.name}` : course.name) : 'tanlanmagan'}`,
      input.comment ? `💬 ${tgEscape(input.comment.slice(0, 300))}` : null,
      input.utm?.source ? `📣 UTM: ${tgEscape([input.utm.source, input.utm.medium, input.utm.campaign].filter(Boolean).join(' / '))}` : null,
      input.landingPage ? `🌐 ${tgEscape(input.landingPage)}` : null,
      crmBase() ? `🔗 ${tgEscape(`${crmBase()}/leads/${lead.id}`)}` : null,
    ].filter(Boolean);
    // The visitor gets the answer at once; Telegram may be slow.
    void notifySalesTelegram(orgId, lines.join('\n'));

    ok(res, { received: true }, { status: 201 });
  })
);
