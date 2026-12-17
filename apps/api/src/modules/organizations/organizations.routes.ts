import { assertFeature, invalidatePlan } from '../../lib/plan';
import { PLAN_FEATURES } from '@edu-crm/shared';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, resolveOrganizationId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { AppError, NotFoundError, ConflictError, BadRequestError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { encryptPassword } from '../../lib/password-vault';
import { BOT_TOKEN_RE, checkBotToken, encryptBotToken, publicOrganization } from '../../lib/bot-token';
import { forgetOrgBotToken } from '../../lib/telegram';
import { HEX_COLOR_RE, Plan, OrgStatus, Role } from '@edu-crm/shared';

export const organizationsRouter = Router();

// ─────────────── Current organization (settings) ───────────────

const orgSettingsSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  // Only our own uploads or an https image — never javascript:/data: URLs.
  logoUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === '' || v.startsWith('/uploads/') || /^https:\/\//i.test(v), 'Logo must be an uploaded image')
    .nullable()
    .optional(),
  brandColor: z.string().regex(HEX_COLOR_RE, 'Colour must be #rrggbb').nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  telegram: z.string().trim().max(100).nullable().optional(),
  instagram: z.string().trim().max(100).nullable().optional(),
  website: z.string().trim().max(200).nullable().optional(),
  currency: z.string().trim().max(10).optional(),
  timezone: z.string().trim().max(50).optional(),
  workStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:mm').optional(),
  workEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:mm').optional(),
  lessonMinutes: z.number().int().min(30).max(360).optional(),
});

// GET /api/organizations/current
organizationsRouter.get(
  '/current',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    if (!ctx.organizationId) throw new BadRequestError('Super admins must use the organizations endpoints');
    const org = await prisma.organization.findUnique({ where: { id: ctx.organizationId } });
    if (!org) throw new NotFoundError('Organization not found');
    ok(res, publicOrganization(org));
  })
);

// ─────────────── Current organization: own Telegram bot ───────────────

const BOT_SELECT = {
  botUsername: true,
  botTelegramId: true,
  botStatus: true,
  botError: true,
  botUpdatedAt: true,
} as const;

function botDto(o: { botUsername: string | null; botTelegramId: string | null; botStatus: string; botError: string | null; botUpdatedAt: Date | null }) {
  return {
    connected: o.botStatus !== 'NONE' && !!o.botUsername,
    username: o.botUsername,
    botId: o.botTelegramId,
    status: o.botStatus,
    error: o.botError,
    updatedAt: o.botUpdatedAt,
    link: o.botUsername ? `https://t.me/${o.botUsername}` : null,
  };
}

// GET /api/organizations/current/telegram-bot — the token itself is never returned.
organizationsRouter.get(
  '/current/telegram-bot',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    if (!ctx.organizationId) throw new BadRequestError('Super admins must use the organizations endpoints');
    const org = await prisma.organization.findUnique({ where: { id: ctx.organizationId }, select: BOT_SELECT });
    if (!org) throw new NotFoundError('Organization not found');
    ok(res, botDto(org));
  })
);

// PUT /api/organizations/current/telegram-bot { token } — check with Telegram (getMe), then save encrypted.
organizationsRouter.put(
  '/current/telegram-bot',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    if (!ctx.organizationId) throw new BadRequestError('Super admins must use the organizations endpoints');
    const { token } = z.object({ token: z.string().trim().max(120) }).parse(req.body);
    const match = BOT_TOKEN_RE.exec(token);
    if (!match) throw new BadRequestError('This does not look like a bot token. Copy it from @BotFather.');

    const check = await checkBotToken(token);
    if (!check.ok) {
      if (check.reason === 'INVALID_TOKEN') throw new BadRequestError('Telegram did not accept this token. Check it in @BotFather.');
      if (check.reason === 'NOT_A_BOT') throw new BadRequestError('This token does not belong to a bot');
      throw new AppError('Could not reach Telegram. Try again in a minute.', 502);
    }

    const owner = await prisma.organization.findUnique({ where: { botTelegramId: check.bot.id }, select: { id: true } });
    if (owner && owner.id !== ctx.organizationId) {
      throw new ConflictError('This bot is already connected to another centre');
    }

    const org = await prisma.organization.update({
      where: { id: ctx.organizationId },
      data: {
        botToken: encryptBotToken(token),
        botUsername: check.bot.username,
        botTelegramId: check.bot.id,
        botStatus: 'ACTIVE',
        botError: null,
        botUpdatedAt: new Date(),
      },
      select: BOT_SELECT,
    });
    await logActivity(
      ctx,
      { action: 'organization.bot_connected', entityType: 'Organization', entityId: ctx.organizationId, meta: { bot: check.bot.username } },
      req.ip ?? undefined
    );
    forgetOrgBotToken(ctx.organizationId);
    ok(res, botDto(org), { message: 'Telegram bot connected' });
  })
);

// DELETE /api/organizations/current/telegram-bot — forget the token.
organizationsRouter.delete(
  '/current/telegram-bot',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    if (!ctx.organizationId) throw new BadRequestError('Super admins must use the organizations endpoints');
    const org = await prisma.organization.update({
      where: { id: ctx.organizationId },
      data: { botToken: null, botUsername: null, botTelegramId: null, botStatus: 'NONE', botError: null, botUpdatedAt: new Date() },
      select: BOT_SELECT,
    });
    await logActivity(ctx, { action: 'organization.bot_disconnected', entityType: 'Organization', entityId: ctx.organizationId }, req.ip ?? undefined);
    forgetOrgBotToken(ctx.organizationId);
    ok(res, botDto(org), { message: 'Telegram bot disconnected' });
  })
);

// PATCH /api/organizations/current
organizationsRouter.patch(
  '/current',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    if (!ctx.organizationId) throw new BadRequestError('Super admins must use the organizations endpoints');
    const input = orgSettingsSchema.parse(req.body);
    if (input.brandColor !== undefined || input.logoUrl !== undefined) {
      // Only a real change of logo / colour needs the tariff (forms resend unchanged values).
      const cur = await prisma.organization.findUnique({
        where: { id: ctx.organizationId },
        select: { brandColor: true, logoUrl: true },
      });
      const colorChanged = input.brandColor !== undefined && (input.brandColor?.toLowerCase() || null) !== cur?.brandColor;
      const logoChanged = input.logoUrl !== undefined && (input.logoUrl || null) !== cur?.logoUrl;
      if (colorChanged || logoChanged) await assertFeature(ctx.organizationId, PLAN_FEATURES.BRANDING);
    }
    if (input.workStart !== undefined || input.workEnd !== undefined) {
      const cur = await prisma.organization.findUnique({ where: { id: ctx.organizationId }, select: { workStart: true, workEnd: true } });
      if ((input.workEnd ?? cur?.workEnd ?? '21:00') <= (input.workStart ?? cur?.workStart ?? '09:00')) {
        throw new BadRequestError('Closing time must be after opening time');
      }
    }
    const org = await prisma.organization.update({
      where: { id: ctx.organizationId },
      data: {
        name: input.name,
        logoUrl: input.logoUrl === undefined ? undefined : input.logoUrl || null,
        brandColor: input.brandColor === undefined ? undefined : input.brandColor?.toLowerCase() || null,
        phone: input.phone === undefined ? undefined : input.phone || null,
        address: input.address === undefined ? undefined : input.address || null,
        telegram: input.telegram === undefined ? undefined : input.telegram || null,
        instagram: input.instagram === undefined ? undefined : input.instagram || null,
        website: input.website === undefined ? undefined : input.website || null,
        currency: input.currency,
        timezone: input.timezone,
        workStart: input.workStart,
        workEnd: input.workEnd,
        lessonMinutes: input.lessonMinutes,
      },
    });
    await logActivity(ctx, { action: 'organization.updated', entityType: 'Organization', entityId: org.id }, req.ip ?? undefined);
    ok(res, publicOrganization(org), { message: 'Organization settings saved' });
  })
);

// ─────────────── Super admin: manage all organizations ───────────────

const createOrgSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(30).optional().nullable(),
  adminFullName: z.string().trim().min(2).max(120),
  adminEmail: z.string().trim().toLowerCase().email(),
  adminPassword: z.string().min(8).max(128),
});

organizationsRouter.post(
  '/',
  requirePermission('orgs.manage'),
  asyncHandler(async (req, res) => {
    const input = createOrgSchema.parse(req.body);
    const adminEmailTaken = await prisma.user.findUnique({ where: { email: input.adminEmail }, select: { id: true } });
    if (adminEmailTaken) throw new ConflictError('A user with this email already exists');

    const baseSlug = input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 40) || 'org';
    let slug = baseSlug;
    let attempt = 1;
    while (await prisma.organization.findUnique({ where: { slug }, select: { id: true } })) {
      slug = `${baseSlug}-${attempt++}`;
    }

    const result = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const org = await tx.organization.create({
        data: {
          name: input.name,
          slug,
          phone: input.phone || null,
          plan: Plan.FREE,
          planStatus: OrgStatus.TRIAL,
          trialStartsAt: now,
          trialEndsAt: new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
        },
      });
      const passwordHash = await bcrypt.hash(input.adminPassword, 10);
      const admin = await tx.user.create({
        data: {
          organizationId: org.id,
          fullName: input.adminFullName,
          email: input.adminEmail,
          role: Role.ORG_ADMIN,
          passwordHash,
          passwordEnc: encryptPassword(input.adminPassword),
        },
      });
      return { org, admin };
    });

    await logActivity(req.user!, { action: 'organization.created', entityType: 'Organization', entityId: result.org.id }, req.ip ?? undefined);
    created(res, { organization: result.org, admin: { id: result.admin.id, email: result.admin.email } }, 'Organization created');
  })
);

// GET /api/organizations (super admin list)
organizationsRouter.get(
  '/',
  requirePermission('orgs.manage'),
  asyncHandler(async (req, res) => {
    const orgs = await prisma.organization.findMany({
      where: { deletedAt: null },
      include: {
        _count: {
          select: {
            users: { where: { deletedAt: null } },
            students: { where: { deletedAt: null } },
            groups: { where: { deletedAt: null } },
          },
        },
        // The centre's first Super admin = the person who signed up (contact for sales).
        users: {
          where: { role: Role.ORG_ADMIN, deletedAt: null },
          orderBy: { createdAt: 'asc' },
          take: 1,
          select: { fullName: true, email: true, phone: true, lastLoginAt: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    ok(
      res,
      orgs.map((o) => ({
        id: o.id,
        name: o.name,
        slug: o.slug,
        plan: o.plan,
        planStatus: o.planStatus,
        trialEndsAt: o.trialEndsAt,
        createdAt: o.createdAt,
        owner: o.users[0] ?? null,
        usersCount: o._count.users,
        studentsCount: o._count.students,
        groupsCount: o._count.groups,
      }))
    );
  })
);

// PATCH /api/organizations/:id (super admin: plan, status, name)
organizationsRouter.patch(
  '/:id',
  requirePermission('orgs.manage'),
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        name: z.string().trim().min(2).max(120).optional(),
        plan: z.nativeEnum(Plan).optional(),
        planStatus: z.nativeEnum(OrgStatus).optional(),
        /** Extend the demo by N days (from today if it has already ended); sets TRIAL. */
        extendTrialDays: z.coerce.number().int().min(1).max(365).optional(),
      })
      .parse(req.body);
    const existing = await prisma.organization.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.deletedAt) throw new NotFoundError('Organization not found');
    const now = new Date();
    const trialBase =
      existing.trialEndsAt && existing.trialEndsAt.getTime() > now.getTime() ? existing.trialEndsAt : now;
    const org = await prisma.organization.update({
      where: { id: existing.id },
      data: {
        name: input.name,
        plan: input.plan,
        planStatus: input.extendTrialDays ? OrgStatus.TRIAL : input.planStatus,
        ...(input.extendTrialDays
          ? { trialEndsAt: new Date(trialBase.getTime() + input.extendTrialDays * 24 * 60 * 60 * 1000) }
          : input.planStatus === 'ACTIVE'
            ? { trialStartsAt: existing.trialStartsAt ?? now, trialEndsAt: null }
            : {}),
      },
    });
    invalidatePlan(org.id);
    await logActivity(req.user!, { action: 'organization.updated', entityType: 'Organization', entityId: org.id }, req.ip ?? undefined);
    ok(res, publicOrganization(org), { message: 'Organization updated' });
  })
);
