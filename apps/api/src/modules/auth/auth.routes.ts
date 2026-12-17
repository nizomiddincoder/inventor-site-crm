import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { withSiteFeature } from '../../lib/plan';
import { prisma } from '../../lib/prisma';
import { ok, asyncHandler } from '../../lib/response';
import { AppError, UnauthorizedError, BadRequestError, NotFoundError, ConflictError } from '../../lib/errors';
import {
  signAccessToken,
  signMfaToken,
  verifyMfaToken,
  generateRefreshToken,
  hashToken,
  refreshExpiry,
} from '../../lib/jwt';
import { describeDevice } from '../../lib/device';
import { checkSecondFactor, isMfaEnabled } from '../../lib/mfa';
import { revokeOtherSessions } from '../../lib/sessions';
import { env } from '../../config/env';
import { authUserPayload, toAuthContext, AUTH_USER_INCLUDE, type AuthContext } from '../../types';
import { logActivity } from '../../lib/audit';
import { logger } from '../../lib/logger';
import { organizationBlockReason, accessBlockedError, blockReasonFor } from '../../lib/org-access';
import { emailVerificationEnabled, sendMail, signupCodeMail, passwordResetMail } from '../../lib/mailer';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { permissionsForRole, Role, normalizeUzPhone, Plan, OrgStatus } from '@edu-crm/shared';
import type { User } from '@prisma/client';
import { botOwner, verifyInitData } from '../../lib/telegram-webapp';
import { ensurePortalUser, REGISTER_IN_BOT } from '../../lib/portal-user';
import { orgBotToken, sendTelegramMessage, tgEscape } from '../../lib/telegram';

export const authRouter = Router();

/** Organization fields sent with the signed-in user (branding + demo status). */
const ORG_SELECT = {
  id: true,
  name: true,
  slug: true,
  logoUrl: true,
  brandColor: true,
  planStatus: true,
  trialEndsAt: true,
  subscriptionEndsAt: true,
  tariff: { select: { code: true, name: true, features: true } },
} as const;

const loginSchema = z.object({
  /** Email, or a phone number (student cabinet / staff with a phone). */
  email: z.string().trim().min(3).max(255),
  password: z.string().min(1, 'Password is required').max(128),
  remember: z.boolean().optional().default(false),
});

/**
 * Per-account brute-force guard. The IP limiter alone is weak: X-Forwarded-For
 * can be rotated when the API port is reachable directly, and behind the
 * Next.js proxy many users can share one IP. In-memory, single instance.
 */
const LOGIN_MAX_FAILURES = 10;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const loginFailures = new Map<string, { count: number; resetAt: number }>();

function assertLoginAllowed(email: string): void {
  const entry = loginFailures.get(email);
  if (entry && entry.resetAt > Date.now() && entry.count >= LOGIN_MAX_FAILURES) {
    throw new AppError('Too many failed login attempts. Try again in 15 minutes.', 429);
  }
}

function recordLoginFailure(email: string): void {
  const now = Date.now();
  const entry = loginFailures.get(email);
  if (!entry || entry.resetAt <= now) {
    loginFailures.set(email, { count: 1, resetAt: now + LOGIN_LOCK_MS });
  } else {
    entry.count++;
  }
  if (loginFailures.size > 10_000) {
    for (const [k, v] of loginFailures) if (v.resetAt <= now) loginFailures.delete(k);
  }
}

/**
 * Phone login (student cabinet). Matches the last 9 digits of User.phone; only
 * a single unambiguous active account signs in.
 */
async function findUserByPhone(input: string) {
  const digits = input.replace(/\D/g, '');
  if (digits.length < 9) return null;
  const last9 = digits.slice(-9);
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "User"
    WHERE "deletedAt" IS NULL AND "phone" IS NOT NULL
      AND right(regexp_replace("phone", '[^0-9]', '', 'g'), 9) = ${last9}
    LIMIT 2
  `;
  if (rows.length !== 1) return null;
  return prisma.user.findUnique({
    where: { id: rows[0].id },
    include: { organization: { select: ORG_SELECT }, ...AUTH_USER_INCLUDE },
  });
}

function refreshCookieName(): string {
  return 'edu_refresh_token';
}

function setRefreshCookie(res: import('express').Response, token: string, remember: boolean) {
  res.cookie(refreshCookieName(), token, {
    httpOnly: true,
    secure: env.COOKIE_SECURE || env.isProd,
    sameSite: env.COOKIE_SAMESITE,
    path: '/api/auth',
    maxAge: refreshExpiry(remember).getTime() - Date.now(),
  });
}

async function loadAuthContext(userId: string): Promise<AuthContext> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: AUTH_USER_INCLUDE,
  });
  if (!user || user.deletedAt || user.status !== 'ACTIVE') {
    throw new UnauthorizedError('Account is inactive or no longer exists');
  }
  // Suspended / expired organizations can't sign in or refresh sessions — except
  // the centre's owner, who signs in to reach Billing (the middleware limits it).
  const blocked = await organizationBlockReason(user.organizationId);
  if (blocked && (user.role !== 'ORG_ADMIN' || !env.TARIFFS_ENABLED)) throw accessBlockedError(blocked, false);
  return toAuthContext(user);
}

/**
 * New session (a sign-in) unless `session` is given (a refresh keeps the old one).
 * `via` tells how the person signed in (shown in the sessions list).
 */
async function issueTokens(
  ctx: AuthContext,
  remember: boolean,
  meta: { userAgent?: string; ip?: string },
  session?: { sessionId: string; startedAt: Date; via: string | null },
  via?: string
) {
  const sessionId = session?.sessionId ?? randomBytes(16).toString('hex');
  const accessToken = signAccessToken({
    sub: ctx.id,
    email: ctx.email,
    role: ctx.role,
    organizationId: ctx.organizationId,
    sid: sessionId,
  });
  const refreshToken = generateRefreshToken();
  await prisma.refreshToken.create({
    data: {
      userId: ctx.id,
      tokenHash: hashToken(refreshToken),
      expiresAt: refreshExpiry(remember),
      userAgent: meta.userAgent?.slice(0, 255),
      ip: meta.ip,
      sessionId,
      startedAt: session?.startedAt ?? new Date(),
      via: session?.via ?? via ?? 'password',
    },
  });
  return { accessToken, refreshToken };
}

function withOrganization(
  user: User & {
    organization?: {
      id: string;
      name: string;
      slug?: string | null;
      logoUrl: string | null;
      brandColor: string | null;
      planStatus: string;
      trialEndsAt: Date | null;
      subscriptionEndsAt: Date | null;
      tariff: { code: string; name: string; features: string[] } | null;
    } | null;
    teacherProfile?: { id: string } | null;
    branches?: { branchId: string }[];
  }
) {
  const ctx = toAuthContext(user);
  const org = user.organization;
  return {
    ...authUserPayload(ctx),
    avatarUrl: user.avatarUrl ?? null,
    tariffsEnabled: env.TARIFFS_ENABLED,
    organization: org
      ? {
          id: org.id,
          name: org.name,
          logoUrl: org.logoUrl,
          brandColor: org.brandColor,
          planStatus: org.planStatus,
          trialEndsAt: org.trialEndsAt ? org.trialEndsAt.toISOString() : null,
          subscriptionEndsAt: org.subscriptionEndsAt ? org.subscriptionEndsAt.toISOString() : null,
          tariffCode: org.tariff?.code ?? null,
          tariffName: org.tariff?.name ?? null,
          // null = every feature (demo, or a centre without a tariff) — see lib/plan.ts
          features: !env.TARIFFS_ENABLED || !org.tariff || org.planStatus === 'TRIAL' ? null : withSiteFeature(org.tariff.features, org.slug),
          accessBlocked: blockReasonFor(org),
        }
      : null,
  };
}

// POST /api/auth/register — public self-signup: a new, EMPTY centre on a free
// trial (TRIAL_DAYS, default 7) with the person as its Super admin (ORG_ADMIN).
// Every sign-up is its own organization, so demo users never see each other's data.
const registerSchema = z.object({
  centerName: z.string().trim().min(2, 'Center name is required').max(120),
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  phone: z.string().trim().min(7).max(30),
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  /** Tariff chosen on the pricing page (START / BUSINESS / PRO); the demo itself has every feature. */
  tariffCode: z.string().trim().max(40).optional().nullable(),
});

function slugBase(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 40) || 'center'
  );
}

// GET /api/auth/brand — the centre this program belongs to (name and logo for the sign-in pages).
authRouter.get(
  '/brand',
  asyncHandler(async (_req, res) => {
    const org = await prisma.organization.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { name: true, logoUrl: true } });
    ok(res, { name: org?.name ?? null, logoUrl: org?.logoUrl ?? null });
  })
);

// GET /api/auth/signup-info — for the landing / register pages (also the public tariff list).
authRouter.get(
  '/signup-info',
  asyncHandler(async (_req, res) => {
    const tariffs = env.TARIFFS_ENABLED
      ? await prisma.tariff.findMany({
          where: { isActive: true },
          orderBy: [{ position: 'asc' }, { priceMonthly: 'asc' }],
        })
      : [];
    ok(res, {
      enabled: env.SIGNUP_ENABLED,
      trialDays: env.TRIAL_DAYS ?? 7,
      emailVerification: emailVerificationEnabled(),
      tariffsEnabled: env.TARIFFS_ENABLED,
      tariffs: tariffs.map(publicTariff),
    });
  })
);

export function publicTariff(t: {
  id: string; code: string; name: string; description: string | null; priceMonthly: unknown; yearlyPaidMonths: number;
  priceLifetime: unknown; maxStudents: number | null; maxBranches: number | null; maxUsers: number | null;
  features: string[]; highlighted: boolean; isActive: boolean; position: number;
}) {
  return {
    id: t.id,
    code: t.code,
    name: t.name,
    description: t.description,
    priceMonthly: Number(t.priceMonthly),
    yearlyPaidMonths: t.yearlyPaidMonths,
    priceLifetime: t.priceLifetime === null || t.priceLifetime === undefined ? null : Number(t.priceLifetime),
    maxStudents: t.maxStudents,
    maxBranches: t.maxBranches,
    maxUsers: t.maxUsers,
    features: t.features,
    highlighted: t.highlighted,
    isActive: t.isActive,
    position: t.position,
  };
}

/** Sign-up data kept with the emailed code until it is confirmed (password already hashed). */
interface SignupPayload {
  centerName: string;
  fullName: string;
  phone: string;
  email: string;
  passwordHash: string;
  tariffId: string | null;
}

const CODE_TTL_MIN = 15;
const CODE_MAX_ATTEMPTS = 5;
const CODE_RESEND_SECONDS = 60;
const CODES_PER_EMAIL_PER_HOUR = 5;

const hashCode = (id: string, code: string) => createHash('sha256').update(`${id}:${code}`).digest('hex');

async function sendSignupCode(email: string, fullName: string, ip: string | undefined, payload: SignupPayload) {
  const recent = await prisma.emailVerification.count({
    where: { email, purpose: 'SIGNUP', createdAt: { gt: new Date(Date.now() - 60 * 60 * 1000) } },
  });
  if (recent >= CODES_PER_EMAIL_PER_HOUR) {
    throw new AppError('Too many codes were sent to this email. Try again later.', 429);
  }
  const code = String(randomInt(100000, 1000000));
  const row = await prisma.emailVerification.create({
    data: {
      email,
      purpose: 'SIGNUP',
      codeHash: 'pending',
      payload: payload as unknown as object,
      expiresAt: new Date(Date.now() + CODE_TTL_MIN * 60 * 1000),
      ip,
    },
  });
  await prisma.emailVerification.update({ where: { id: row.id }, data: { codeHash: hashCode(row.id, code) } });
  try {
    await sendMail(signupCodeMail(email, code, fullName, CODE_TTL_MIN));
  } catch (err) {
    logger.error({ err, email }, 'Failed to send sign-up code');
    await prisma.emailVerification.delete({ where: { id: row.id } }).catch(() => undefined);
    throw new AppError('Could not send the email. Check the address or try again later.', 502);
  }
  return row.id;
}

/** Validates sign-up input; returns what is needed to create the centre. */
async function prepareSignup(body: unknown): Promise<SignupPayload> {
  if (!env.SIGNUP_ENABLED) throw new AppError('Registration is closed', 403);
  const input = registerSchema.parse(body);
  const phone = normalizeUzPhone(input.phone);
  if (!phone) throw new BadRequestError('Invalid phone number');
  const taken = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
  if (taken) throw new ConflictError('A user with this email already exists');
  let tariffId: string | null = null;
  if (input.tariffCode) {
    const tariff = await prisma.tariff.findFirst({ where: { code: input.tariffCode, isActive: true }, select: { id: true } });
    tariffId = tariff?.id ?? null;
  }
  return {
    centerName: input.centerName,
    fullName: input.fullName,
    phone,
    email: input.email,
    passwordHash: await bcrypt.hash(input.password, 10),
    tariffId,
  };
}

// POST /api/auth/register — with email verification on, this only emails a
// 6-digit code ({ step: 'verify', verificationId }); the centre is created by
// POST /register/verify. Without a mail provider (or EMAIL_VERIFICATION=off)
// the centre is created at once.
authRouter.post(
  '/register',
  asyncHandler(async (req, res) => {
    const payload = await prepareSignup(req.body);
    if (emailVerificationEnabled()) {
      const verificationId = await sendSignupCode(payload.email, payload.fullName, req.ip ?? undefined, payload);
      ok(res, { step: 'verify', verificationId, email: payload.email, expiresInMinutes: CODE_TTL_MIN });
      return;
    }
    await completeSignup(payload, req, res);
  })
);

// POST /api/auth/register/resend { verificationId } — a fresh code (old one stops working).
authRouter.post(
  '/register/resend',
  asyncHandler(async (req, res) => {
    const { verificationId } = z.object({ verificationId: z.string().min(1).max(64) }).parse(req.body);
    const old = await prisma.emailVerification.findUnique({ where: { id: verificationId } });
    if (!old || old.consumedAt || old.purpose !== 'SIGNUP') throw new BadRequestError('Verification not found. Start again.');
    const waited = (Date.now() - old.createdAt.getTime()) / 1000;
    if (waited < CODE_RESEND_SECONDS) {
      throw new AppError('Please wait a minute before requesting a new code', 429);
    }
    const payload = old.payload as unknown as SignupPayload;
    await prisma.emailVerification.update({ where: { id: old.id }, data: { consumedAt: new Date() } });
    const id = await sendSignupCode(old.email, payload.fullName, req.ip ?? undefined, payload);
    ok(res, { step: 'verify', verificationId: id, email: old.email, expiresInMinutes: CODE_TTL_MIN });
  })
);

// POST /api/auth/register/verify { verificationId, code } → creates the centre and signs in.
authRouter.post(
  '/register/verify',
  asyncHandler(async (req, res) => {
    const { verificationId, code } = z
      .object({ verificationId: z.string().min(1).max(64), code: z.string().trim().regex(/^\d{6}$/, 'Code must be 6 digits') })
      .parse(req.body);
    const row = await prisma.emailVerification.findUnique({ where: { id: verificationId } });
    if (!row || row.consumedAt || row.purpose !== 'SIGNUP') throw new BadRequestError('Verification not found. Start again.');
    if (row.expiresAt < new Date()) throw new BadRequestError('The code has expired. Request a new one.');
    if (row.attempts >= CODE_MAX_ATTEMPTS) throw new AppError('Too many wrong codes. Request a new one.', 429);
    if (row.codeHash !== hashCode(row.id, code)) {
      await prisma.emailVerification.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
      throw new BadRequestError('Wrong code');
    }
    // Atomic claim: a double submit cannot create two centres.
    const claimed = await prisma.emailVerification.updateMany({
      where: { id: row.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (claimed.count === 0) throw new BadRequestError('Verification not found. Start again.');
    const payload = row.payload as unknown as SignupPayload;
    const taken = await prisma.user.findUnique({ where: { email: payload.email }, select: { id: true } });
    if (taken) throw new ConflictError('A user with this email already exists');
    await completeSignup(payload, req, res);
  })
);

async function completeSignup(payload: SignupPayload, req: import('express').Request, res: import('express').Response) {
    const input = payload;
    const phone = payload.phone;
    const base = slugBase(input.centerName);
    let slug = base;
    for (let i = 1; await prisma.organization.findUnique({ where: { slug }, select: { id: true } }); i++) {
      slug = `${base}-${i}`;
    }

    const now = new Date();
    const trialDays = env.TRIAL_DAYS ?? 7;
    const passwordHash = payload.passwordHash;
    const admin = await prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          name: input.centerName,
          slug,
          phone,
          tariffId: payload.tariffId,
          plan: Plan.FREE,
          planStatus: OrgStatus.TRIAL,
          trialStartsAt: now,
          trialEndsAt: new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000),
        },
      });
      return tx.user.create({
        data: {
          organizationId: org.id,
          fullName: input.fullName,
          email: input.email,
          phone,
          role: Role.ORG_ADMIN,
          passwordHash,
          lastLoginAt: now,
        },
        include: { organization: { select: ORG_SELECT }, ...AUTH_USER_INCLUDE },
      });
    });

    const ctx = await loadAuthContext(admin.id);
    const { accessToken, refreshToken } = await issueTokens(
      ctx,
      true,
      { userAgent: req.headers['user-agent'], ip: req.ip },
      undefined,
      'signup'
    );
    setRefreshCookie(res, refreshToken, true);
    await logActivity(
      ctx,
      { action: 'organization.signup', entityType: 'Organization', entityId: admin.organizationId!, meta: { trialDays } },
      req.ip ?? undefined
    );
    logger.info({ organizationId: admin.organizationId, slug }, 'New self-signup centre created');

    ok(res, { step: 'done', user: withOrganization(admin), accessToken }, { status: 201 });
}

// POST /api/auth/login
authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = loginSchema.parse(req.body);
    const emailKey = body.email.toLowerCase();
    assertLoginAllowed(emailKey);

    const user = emailKey.includes('@')
      ? await prisma.user.findUnique({ where: { email: emailKey }, include: { organization: { select: ORG_SELECT }, ...AUTH_USER_INCLUDE } })
      : await findUserByPhone(emailKey);
    if (!user || user.deletedAt) {
      recordLoginFailure(emailKey);
      throw new UnauthorizedError('Invalid email or password');
    }
    const passwordValid = await bcrypt.compare(body.password, user.passwordHash);
    if (!passwordValid) {
      recordLoginFailure(emailKey);
      throw new UnauthorizedError('Invalid email or password');
    }
    // Checked only after the password, so the status doesn't leak to guessers.
    if (user.status !== 'ACTIVE') {
      throw new UnauthorizedError('Account is deactivated. Contact your administrator.');
    }
    loginFailures.delete(emailKey);

    // Two-factor is on: the password alone does not open a session. The browser gets a
    // 5-minute proof and must send the authenticator / recovery code to /login/2fa.
    if (isMfaEnabled(user)) {
      ok(res, { mfaRequired: true, mfaToken: signMfaToken(user.id, body.remember) });
      return;
    }
    await finishLogin(user, body.remember, req, res, 'password');
  })
);

async function finishLogin(
  user: Parameters<typeof withOrganization>[0],
  remember: boolean,
  req: import('express').Request,
  res: import('express').Response,
  via: string
) {
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

  const ctx = await loadAuthContext(user.id);
  const { accessToken, refreshToken } = await issueTokens(
    ctx,
    remember,
    { userAgent: req.headers['user-agent'], ip: req.ip },
    undefined,
    via
  );
  setRefreshCookie(res, refreshToken, remember);

  await logActivity(
    ctx,
    { action: 'auth.login', entityType: 'User', entityId: user.id, meta: via === 'password' ? undefined : { via } },
    req.ip ?? undefined
  );

  ok(res, { user: withOrganization(user), accessToken });
}

// POST /api/auth/login/2fa { mfaToken, code } — second step of a two-factor sign-in.
authRouter.post(
  '/login/2fa',
  asyncHandler(async (req, res) => {
    const body = z.object({ mfaToken: z.string().min(10).max(2000), code: z.string().trim().min(6).max(20) }).parse(req.body);
    const proof = verifyMfaToken(body.mfaToken);
    if (!proof) throw new UnauthorizedError('Sign-in expired. Enter your password again.');
    const user = await prisma.user.findUnique({
      where: { id: proof.userId },
      include: { organization: { select: ORG_SELECT }, ...AUTH_USER_INCLUDE },
    });
    if (!user || user.deletedAt || user.status !== 'ACTIVE' || !isMfaEnabled(user)) {
      throw new UnauthorizedError('Sign-in expired. Enter your password again.');
    }
    if (!(await checkSecondFactor(user, body.code))) throw new UnauthorizedError('Wrong code');
    await finishLogin(user, proof.remember, req, res, '2fa');
  })
);

// POST /api/auth/telegram-webapp { botId, initData } — sign in from the centre's
// Telegram bot (Mini App). Telegram signs initData with the bot's token; the bot
// account (phone shared in the bot) decides which CRM login is used.
authRouter.post(
  '/telegram-webapp',
  asyncHandler(async (req, res) => {
    const body = z
      .object({ botId: z.string().regex(/^\d{1,20}$/), initData: z.string().min(10).max(8192) })
      .parse(req.body);
    const owner = await botOwner(body.botId);
    if (!owner) throw new NotFoundError('This bot is not connected to any centre');
    const check = verifyInitData(body.initData, owner.token, 60 * 60);
    if (!check.ok) throw new UnauthorizedError('Telegram sign-in could not be verified. Open the page from the bot again.');

    const account = await prisma.telegramAccount.findUnique({
      where: { organizationId_telegramUserId: { organizationId: owner.organizationId, telegramUserId: BigInt(check.user.id) } },
    });
    if (!account) throw new NotFoundError(REGISTER_IN_BOT);
    const userId = await ensurePortalUser(account);

    await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
    const ctx = await loadAuthContext(userId);
    const { accessToken, refreshToken } = await issueTokens(ctx, true, { userAgent: req.headers['user-agent'], ip: req.ip }, undefined, 'telegram-webapp');
    setRefreshCookie(res, refreshToken, true);
    await logActivity(ctx, { action: 'auth.login', entityType: 'User', entityId: userId, meta: { via: 'telegram-webapp' } }, req.ip ?? undefined);
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { organization: { select: ORG_SELECT }, ...AUTH_USER_INCLUDE },
    });
    if (!user) throw new NotFoundError('User not found');
    ok(res, { user: withOrganization(user), accessToken });
  })
);

/**
 * "Sign in with Telegram" on the website (computer):
 *  1. POST /telegram-login/start { phone, organizationId? } — finds the person's
 *     bot account by phone; with several centres the browser picks one. The
 *     centre's bot sends "Sign in to the website?" [Yes] [No]. Only the browser
 *     gets `secret`, so nobody else can finish this sign-in.
 *  2. The person presses Yes in Telegram (apps/bot → TelegramLoginRequest = APPROVED).
 *  3. POST /telegram-login/poll { requestId, secret } — once approved, signs in (one time).
 */
const TG_LOGIN_TTL_MS = 5 * 60 * 1000;
const TG_LOGIN_FINISH_GRACE_MS = 2 * 60 * 1000;
const NO_TELEGRAM_ACCOUNT = "No Telegram account with this phone number. Register in your centre's Telegram bot first.";
const TG_REQUEST_NOT_FOUND = 'Sign-in request not found. Start again.';

authRouter.post(
  '/telegram-login/start',
  asyncHandler(async (req, res) => {
    const body = z
      .object({ phone: z.string().trim().min(7).max(30), organizationId: z.string().min(1).max(64).optional() })
      .parse(req.body);
    const digits = body.phone.replace(/\D/g, '');
    if (digits.length < 9) throw new BadRequestError('Invalid phone number');
    const last9 = digits.slice(-9);

    const rows = await prisma.$queryRaw<{ id: string; organizationId: string }[]>`
      SELECT ta."id", ta."organizationId"
      FROM "TelegramAccount" ta JOIN "Organization" o ON o."id" = ta."organizationId"
      WHERE o."deletedAt" IS NULL
        AND right(regexp_replace(ta."phone", '[^0-9]', '', 'g'), 9) = ${last9}
      ORDER BY ta."updatedAt" DESC
      LIMIT 20`;
    // One account per centre (the latest), and only centres whose bot can send.
    const byOrg = new Map<string, string>();
    for (const r of rows) if (!byOrg.has(r.organizationId)) byOrg.set(r.organizationId, r.id);
    const usable: { organizationId: string; accountId: string }[] = [];
    for (const [organizationId, accountId] of byOrg) {
      if (await orgBotToken(organizationId)) usable.push({ organizationId, accountId });
    }
    if (usable.length === 0) throw new NotFoundError(NO_TELEGRAM_ACCOUNT);

    if (usable.length > 1 && !body.organizationId) {
      const orgs = await prisma.organization.findMany({
        where: { id: { in: usable.map((u) => u.organizationId) } },
        select: { id: true, name: true, logoUrl: true },
        orderBy: { name: 'asc' },
      });
      ok(res, { step: 'choose', centres: orgs });
      return;
    }
    const chosen = body.organizationId ? usable.find((u) => u.organizationId === body.organizationId) : usable[0];
    if (!chosen) throw new NotFoundError(NO_TELEGRAM_ACCOUNT);

    const recent = await prisma.telegramLoginRequest.count({
      where: { telegramAccountId: chosen.accountId, createdAt: { gt: new Date(Date.now() - TG_LOGIN_TTL_MS) } },
    });
    if (recent >= 3) throw new AppError('A confirmation was already sent. Check Telegram or try again in a few minutes.', 429);

    const [account, org] = await Promise.all([
      prisma.telegramAccount.findUniqueOrThrow({ where: { id: chosen.accountId }, select: { chatId: true } }),
      prisma.organization.findUniqueOrThrow({ where: { id: chosen.organizationId }, select: { name: true, botUsername: true } }),
    ]);
    const secret = randomBytes(32).toString('base64url');
    const request = await prisma.telegramLoginRequest.create({
      data: {
        organizationId: chosen.organizationId,
        telegramAccountId: chosen.accountId,
        secretHash: hashToken(secret),
        ip: req.ip ?? null,
        userAgent: req.headers['user-agent']?.slice(0, 255) ?? null,
        expiresAt: new Date(Date.now() + TG_LOGIN_TTL_MS),
      },
    });
    const sent = await sendTelegramMessage(
      chosen.organizationId,
      account.chatId.toString(),
      [
        `🔐 <b>${tgEscape(org.name)}</b> — saytga kirish`,
        '',
        'Sizning raqamingiz bilan saytga kirmoqchi bo\'lishyapti.',
        `Qurilma: ${tgEscape(describeDevice(req.headers['user-agent']))}`,
        '',
        "Bu siz bo'lsangiz — «✅ Ha, men» tugmasini bosing. Siz bo'lmasangiz — «❌ Yo'q». So'rov 5 daqiqa amal qiladi.",
      ].join('\n'),
      {
        reply_markup: {
          inline_keyboard: [[
            { text: '✅ Ha, men', callback_data: `wl:a:${request.id}` },
            { text: "❌ Yo'q", callback_data: `wl:d:${request.id}` },
          ]],
        },
      }
    );
    if (!sent) {
      await prisma.telegramLoginRequest.delete({ where: { id: request.id } }).catch(() => undefined);
      throw new AppError("Could not send the message to Telegram. Open the centre's bot, press /start, then try again.", 502);
    }
    ok(res, {
      step: 'sent',
      requestId: request.id,
      secret,
      expiresAt: request.expiresAt.toISOString(),
      centre: org.name,
      botUsername: org.botUsername,
    });
  })
);

authRouter.post(
  '/telegram-login/poll',
  asyncHandler(async (req, res) => {
    const body = z.object({ requestId: z.string().min(1).max(64), secret: z.string().min(20).max(100) }).parse(req.body);
    const request = await prisma.telegramLoginRequest.findUnique({ where: { id: body.requestId } });
    if (!request || request.secretHash !== hashToken(body.secret) || request.status === 'USED') {
      throw new NotFoundError(TG_REQUEST_NOT_FOUND);
    }
    const now = Date.now();
    if (request.status === 'DENIED') throw new AppError('Sign-in was declined in Telegram', 403);
    if (request.status === 'PENDING') {
      if (request.expiresAt.getTime() < now) throw new AppError('The request has expired. Start again.', 410);
      ok(res, { status: 'pending' });
      return;
    }
    // APPROVED: finish once, shortly after the approval.
    if (request.expiresAt.getTime() + TG_LOGIN_FINISH_GRACE_MS < now) throw new AppError('The request has expired. Start again.', 410);
    const claimed = await prisma.telegramLoginRequest.updateMany({
      where: { id: request.id, status: 'APPROVED' },
      data: { status: 'USED' },
    });
    if (claimed.count === 0) throw new NotFoundError(TG_REQUEST_NOT_FOUND);

    const account = await prisma.telegramAccount.findUnique({ where: { id: request.telegramAccountId } });
    if (!account) throw new NotFoundError(REGISTER_IN_BOT);
    const userId = await ensurePortalUser(account);
    await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
    const ctx = await loadAuthContext(userId);
    const { accessToken, refreshToken } = await issueTokens(ctx, true, { userAgent: req.headers['user-agent'], ip: req.ip }, undefined, 'telegram');
    setRefreshCookie(res, refreshToken, true);
    await logActivity(ctx, { action: 'auth.login', entityType: 'User', entityId: userId, meta: { via: 'telegram-confirm' } }, req.ip ?? undefined);
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { organization: { select: ORG_SELECT }, ...AUTH_USER_INCLUDE },
    });
    if (!user) throw new NotFoundError('User not found');
    ok(res, { status: 'done', user: withOrganization(user), accessToken });
  })
);

// POST /api/auth/refresh
authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const token = req.cookies?.[refreshCookieName()] as string | undefined;
    if (!token) throw new UnauthorizedError('No refresh token');

    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: true },
    });
    if (!stored || stored.revokedAt || stored.expiresAt < new Date() || stored.user.deletedAt) {
      res.clearCookie(refreshCookieName(), { path: '/api/auth' });
      throw new UnauthorizedError('Session expired');
    }

    const ctx = await loadAuthContext(stored.userId);
    // Rotate: revoke old (atomically — a replayed token loses the race), issue a new pair
    // inside the SAME session so the sessions list keeps one row per device.
    const claimed = await prisma.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (claimed.count === 0) {
      res.clearCookie(refreshCookieName(), { path: '/api/auth' });
      throw new UnauthorizedError('Session expired');
    }
    const remember = stored.expiresAt.getTime() - Date.now() > env.JWT_REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000;
    const { accessToken, refreshToken } = await issueTokens(
      ctx,
      remember,
      { userAgent: req.headers['user-agent'], ip: req.ip },
      { sessionId: stored.sessionId, startedAt: stored.startedAt, via: stored.via }
    );
    setRefreshCookie(res, refreshToken, remember);

    const user = await prisma.user.findUnique({
      where: { id: ctx.id },
      include: {
        organization: { select: ORG_SELECT },
        ...AUTH_USER_INCLUDE,
      },
    });
    if (!user) throw new NotFoundError('User not found');
    ok(res, { user: withOrganization(user), accessToken });
  })
);

// POST /api/auth/logout
authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const token = req.cookies?.[refreshCookieName()] as string | undefined;
    if (token) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: hashToken(token), revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (req.user) {
        await logActivity(
          req.user,
          { action: 'auth.logout', entityType: 'User', entityId: req.user.id },
          req.ip ?? undefined
        );
      }
    }
    res.clearCookie(refreshCookieName(), { path: '/api/auth' });
    ok(res, { loggedOut: true }, { message: 'Logged out' });
  })
);

// GET /api/auth/me
authRouter.get(
  '/me',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: {
        organization: { select: ORG_SELECT },
        ...AUTH_USER_INCLUDE,
      },
    });
    if (!user) throw new NotFoundError('User not found');
    ok(res, { user: withOrganization(user) });
  })
);

/**
 * Password recovery. Everyone (except the platform owner, whose login lives in the server
 * variables, and Telegram-only guests) can recover their own password:
 *  1. POST /forgot-password { login } — a 6-digit code (15 min) goes to the account's email
 *     and, when the person is linked to the centre's Telegram bot, to Telegram too.
 *     The answer is always the same, so nobody can probe which logins exist.
 *  2. POST /reset-password { resetId, code, newPassword, twoFactorCode? } — with two-factor on,
 *     an authenticator / recovery code is required as well (otherwise a reset would bypass it).
 * Afterwards every session of the person is ended.
 */
const RESET_PURPOSE = 'PASSWORD_RESET';
const RESET_TTL_MIN = 15;
const RESETS_PER_USER_PER_HOUR = 5;

authRouter.post(
  '/forgot-password',
  asyncHandler(async (req, res) => {
    const { login } = z.object({ login: z.string().trim().min(3).max(255) }).parse(req.body);
    const key = login.toLowerCase();
    const found = key.includes('@')
      ? await prisma.user.findUnique({ where: { email: key } })
      : await findUserByPhone(key);
    const user = found && !found.deletedAt && found.status === 'ACTIVE' && found.role !== 'SUPER_ADMIN' && found.role !== 'GUEST' ? found : null;

    // Same answer for known and unknown logins (the id of an unknown login simply never works).
    let resetId = randomBytes(12).toString('hex');
    if (user) {
      const recent = await prisma.emailVerification.count({
        where: { email: user.id, purpose: RESET_PURPOSE, createdAt: { gt: new Date(Date.now() - 60 * 60 * 1000) } },
      });
      if (recent < RESETS_PER_USER_PER_HOUR) {
        const code = String(randomInt(100000, 1000000));
        const row = await prisma.emailVerification.create({
          data: {
            email: user.id,
            purpose: RESET_PURPOSE,
            codeHash: 'pending',
            payload: { userId: user.id },
            expiresAt: new Date(Date.now() + RESET_TTL_MIN * 60 * 1000),
            ip: req.ip ?? undefined,
          },
        });
        await prisma.emailVerification.update({ where: { id: row.id }, data: { codeHash: hashCode(row.id, code) } });
        resetId = row.id;

        const sent: string[] = [];
        try {
          await sendMail(passwordResetMail(user.email, code, user.fullName, RESET_TTL_MIN));
          sent.push('email');
        } catch (err) {
          logger.error({ err, userId: user.id }, 'Failed to send password reset email');
        }
        // Telegram: the centre's own bot, to the account linked to this person.
        if (user.organizationId) {
          const tg = await prisma.telegramAccount.findFirst({
            where: {
              organizationId: user.organizationId,
              OR: [{ userId: user.id }, ...(user.studentId ? [{ studentId: user.studentId }] : [])],
            },
            select: { chatId: true },
          });
          if (tg) {
            const ok2 = await sendTelegramMessage(
              user.organizationId,
              tg.chatId.toString(),
              `🔑 <b>Parolni tiklash</b>\n\nKod: <code>${code}</code>\n\nKod ${RESET_TTL_MIN} daqiqa amal qiladi. Siz so'ramagan bo'lsangiz, e'tibor bermang va hech kimga kodni aytmang.`
            ).catch(() => false);
            if (ok2) sent.push('telegram');
          }
        }
        logger.info({ userId: user.id, channels: sent }, 'Password reset code issued');
      }
    }
    ok(res, { resetId, expiresInMinutes: RESET_TTL_MIN }, { message: 'If the account exists, a code has been sent.' });
  })
);

authRouter.post(
  '/reset-password',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        resetId: z.string().min(1).max(64),
        code: z.string().trim().regex(/^\d{6}$/, 'Code must be 6 digits'),
        newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128),
        twoFactorCode: z.string().trim().max(20).optional(),
      })
      .parse(req.body);
    const row = await prisma.emailVerification.findUnique({ where: { id: body.resetId } });
    if (!row || row.consumedAt || row.purpose !== RESET_PURPOSE) throw new BadRequestError('Reset request not found. Start again.');
    if (row.expiresAt < new Date()) throw new BadRequestError('The code has expired. Request a new one.');
    if (row.attempts >= CODE_MAX_ATTEMPTS) throw new AppError('Too many wrong codes. Request a new one.', 429);
    if (row.codeHash !== hashCode(row.id, body.code)) {
      await prisma.emailVerification.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
      throw new BadRequestError('Wrong code');
    }
    const user = await prisma.user.findUnique({ where: { id: row.email } });
    if (!user || user.deletedAt || user.status !== 'ACTIVE') throw new BadRequestError('Reset request not found. Start again.');

    if (isMfaEnabled(user)) {
      if (!body.twoFactorCode) throw new BadRequestError('Two-factor code is required');
      if (!(await checkSecondFactor(user, body.twoFactorCode))) throw new BadRequestError('Wrong two-factor code');
    }
    // Atomic claim: one code, one reset.
    const claimed = await prisma.emailVerification.updateMany({ where: { id: row.id, consumedAt: null }, data: { consumedAt: new Date() } });
    if (claimed.count === 0) throw new BadRequestError('Reset request not found. Start again.');

    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(body.newPassword, 10), passwordEnc: null, passwordChangedAt: new Date() },
    });
    await revokeOtherSessions(user.id, null);
    loginFailures.delete((user.email ?? '').toLowerCase());
    await logActivity(toAuthContext(user), { action: 'account.password_reset_by_code', entityType: 'User', entityId: user.id }, req.ip ?? undefined);
    ok(res, { reset: true }, { message: 'Password changed. Sign in with the new password.' });
  })
);

export function authPermissionsOf(role: string): string[] {
  void permissionsForRole; // keep tree-shaking import parity with shared
  return permissionsForRole(role as Role);
}

export function assertPasswordStrength(password: string): void {
  if (password.length < 8) {
    throw new BadRequestError('Password must be at least 8 characters');
  }
}
