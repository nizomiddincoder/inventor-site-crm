import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, asyncHandler } from '../../lib/response';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { hashToken } from '../../lib/jwt';
import { imageUpload, saveImage } from '../uploads/uploads.routes';
import QRCode from 'qrcode';
import { generateTotpSecret, otpauthUrl, verifyTotp } from '../../lib/totp';
import { checkSecondFactor, issueRecoveryCodes, sealSecret } from '../../lib/mfa';
import { decryptPassword } from '../../lib/password-vault';
import { listSessions, revokeOtherSessions, revokeSession, sessionIdOfCookie } from '../../lib/sessions';

/**
 * Self-service account settings for the signed-in user (any role):
 * change own name / login email / password. Mounted after `authenticate`.
 * Email and password changes require the current password.
 */
export const accountRouter = Router();

const profileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().toLowerCase().email().max(255).optional(),
  currentPassword: z.string().max(128).optional(),
});

const passwordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

/**
 * Everybody changes their own login (email) and password. The exceptions:
 *  - SUPER_ADMIN: the platform owner's login is fixed in the server variables;
 *  - GUEST: signs in through the Telegram bot and has no password.
 * The Rahbar (ORG_ADMIN) sees staff logins in Settings → Users and every change in the audit log.
 */
function canChangeLogin(role: string): boolean {
  return role !== 'SUPER_ADMIN' && role !== 'GUEST';
}

async function loadSelf(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.deletedAt) throw new NotFoundError('User not found');
  return user;
}

async function assertCurrentPassword(hash: string, password: string | undefined): Promise<void> {
  if (!password || !(await bcrypt.compare(password, hash))) {
    throw new BadRequestError('Current password is incorrect');
  }
}

// GET /api/account
accountRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const user = await loadSelf(req.user!.id);
    ok(res, {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      avatarUrl: user.avatarUrl,
      role: user.role,
      lastLoginAt: user.lastLoginAt,
      passwordChangedAt: user.passwordChangedAt,
      canChangeLogin: canChangeLogin(user.role),
      twoFactorEnabled: user.totpEnabledAt !== null,
      twoFactorEnabledAt: user.totpEnabledAt,
    });
  })
);

/** A teacher's photo is also shown on the Teachers pages — keep the profile in step. */
async function setAvatar(userId: string, avatarUrl: string | null) {
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { avatarUrl } }),
    prisma.teacher.updateMany({ where: { userId, deletedAt: null }, data: { avatarUrl } }),
  ]);
}

// POST /api/auth/account/avatar — own profile photo (multipart `file`, any role)
accountRouter.post(
  '/avatar',
  imageUpload.single('file'),
  asyncHandler(async (req, res) => {
    const user = await loadSelf(req.user!.id);
    const avatarUrl = await saveImage(req.file);
    await setAvatar(user.id, avatarUrl);
    await logActivity(req.user!, { action: 'account.avatar_changed', entityType: 'User', entityId: user.id }, req.ip ?? undefined);
    ok(res, { avatarUrl }, { message: 'Photo updated' });
  })
);

// DELETE /api/auth/account/avatar
accountRouter.delete(
  '/avatar',
  asyncHandler(async (req, res) => {
    const user = await loadSelf(req.user!.id);
    await setAvatar(user.id, null);
    await logActivity(req.user!, { action: 'account.avatar_removed', entityType: 'User', entityId: user.id }, req.ip ?? undefined);
    ok(res, { avatarUrl: null }, { message: 'Photo removed' });
  })
);

// PATCH /api/account — name and/or login email
accountRouter.patch(
  '/',
  asyncHandler(async (req, res) => {
    const input = profileSchema.parse(req.body);
    const user = await loadSelf(req.user!.id);

    const data: { fullName?: string; email?: string } = {};
    if (input.fullName && input.fullName !== user.fullName) data.fullName = input.fullName;
    if (input.email && input.email !== user.email) {
      if (!canChangeLogin(user.role)) throw new ForbiddenError('Login can only be changed by the administrator');
      await assertCurrentPassword(user.passwordHash, input.currentPassword);
      const taken = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
      if (taken) throw new ConflictError('A user with this email already exists');
      data.email = input.email;
    }
    if (Object.keys(data).length === 0) {
      ok(res, { id: user.id, fullName: user.fullName, email: user.email }, { message: 'Account updated' });
      return;
    }

    const updated = await prisma.user.update({ where: { id: user.id }, data });
    // A teacher's name is also shown on the Teachers / Groups pages.
    if (data.fullName) await prisma.teacher.updateMany({ where: { userId: user.id, deletedAt: null }, data: { fullName: data.fullName } });
    await logActivity(
      req.user!,
      {
        action: 'account.updated',
        entityType: 'User',
        entityId: user.id,
        meta: {
          ...(data.email ? { emailFrom: user.email, emailTo: data.email } : {}),
          ...(data.fullName ? { nameChanged: true } : {}),
        },
      },
      req.ip ?? undefined
    );
    ok(res, { id: updated.id, fullName: updated.fullName, email: updated.email }, { message: 'Account updated' });
  })
);

// POST /api/account/password — change own password; other sessions are signed out
accountRouter.post(
  '/password',
  asyncHandler(async (req, res) => {
    const user = await loadSelf(req.user!.id);
    if (!canChangeLogin(user.role)) throw new ForbiddenError('Password can only be changed by the administrator');
    const input = passwordSchema.parse(req.body);
    await assertCurrentPassword(user.passwordHash, input.currentPassword);
    if (await bcrypt.compare(input.newPassword, user.passwordHash)) {
      throw new BadRequestError('New password must differ from the current one');
    }

    const currentToken = req.cookies?.edu_refresh_token as string | undefined;
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        // A password the user picked themselves is private: nobody (Rahbar included) can read it —
        // the Rahbar only sees WHEN it was changed.
        data: { passwordHash: await bcrypt.hash(input.newPassword, 10), passwordEnc: null, passwordChangedAt: new Date() },
      }),
      // Revoke every other session; keep the one making this request.
      prisma.refreshToken.updateMany({
        where: {
          userId: user.id,
          revokedAt: null,
          ...(currentToken ? { NOT: { tokenHash: hashToken(currentToken) } } : {}),
        },
        data: { revokedAt: new Date() },
      }),
    ]);
    await logActivity(
      req.user!,
      { action: 'account.password_changed', entityType: 'User', entityId: user.id },
      req.ip ?? undefined
    );
    ok(res, { changed: true }, { message: 'Password changed' });
  })
);

// ─────────────── Active sessions ───────────────

async function currentSessionOf(req: import('express').Request): Promise<string | null> {
  return req.user?.sessionId ?? (await sessionIdOfCookie(req.cookies?.edu_refresh_token as string | undefined));
}

// GET /api/auth/account/sessions — where I am signed in
accountRouter.get(
  '/sessions',
  asyncHandler(async (req, res) => {
    ok(res, await listSessions(req.user!.id, await currentSessionOf(req)));
  })
);

// POST /api/auth/account/sessions/revoke-others — sign out everywhere except here
accountRouter.post(
  '/sessions/revoke-others',
  asyncHandler(async (req, res) => {
    const count = await revokeOtherSessions(req.user!.id, await currentSessionOf(req));
    await logActivity(req.user!, { action: 'account.sessions_revoked', entityType: 'User', entityId: req.user!.id, meta: { count } }, req.ip ?? undefined);
    ok(res, { revoked: count }, { message: 'Signed out of other devices' });
  })
);

// DELETE /api/auth/account/sessions/:id — end one session (not the current one: use Log out)
accountRouter.delete(
  '/sessions/:id',
  asyncHandler(async (req, res) => {
    if (req.params.id === (await currentSessionOf(req))) throw new BadRequestError('This is your current session. Use Log out.');
    if (!(await revokeSession(req.user!.id, req.params.id))) throw new NotFoundError('Session not found');
    await logActivity(req.user!, { action: 'account.session_revoked', entityType: 'User', entityId: req.user!.id }, req.ip ?? undefined);
    ok(res, { revoked: true }, { message: 'Session ended' });
  })
);

// ─────────────── Two-factor (TOTP) ───────────────
//
// setup  → a new secret (pending until confirmed) + QR code
// enable → the first valid code turns it on and returns 10 one-time recovery codes (shown once)
// disable / recovery-codes → password AND a current code are required.

const codeSchema = z.object({ code: z.string().trim().min(6).max(20) });
const passwordOnlySchema = z.object({ password: z.string().min(1).max(128) });

// POST /api/auth/account/2fa/setup { password }
accountRouter.post(
  '/2fa/setup',
  asyncHandler(async (req, res) => {
    const user = await loadSelf(req.user!.id);
    if (user.totpEnabledAt) throw new ConflictError('Two-factor is already on');
    const { password } = passwordOnlySchema.parse(req.body);
    await assertCurrentPassword(user.passwordHash, password);
    const secret = generateTotpSecret();
    await prisma.user.update({ where: { id: user.id }, data: { totpSecretEnc: sealSecret(secret), totpLastStep: null } });
    const url = otpauthUrl(secret, user.email);
    ok(res, { secret, otpauthUrl: url, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }) });
  })
);

// POST /api/auth/account/2fa/enable { code }
accountRouter.post(
  '/2fa/enable',
  asyncHandler(async (req, res) => {
    const user = await loadSelf(req.user!.id);
    if (user.totpEnabledAt) throw new ConflictError('Two-factor is already on');
    if (!user.totpSecretEnc) throw new BadRequestError('Start the setup first');
    const { code } = codeSchema.parse(req.body);
    const secret = decryptPassword(user.totpSecretEnc);
    const step = secret ? verifyTotp(secret, code) : null;
    if (step === null) throw new BadRequestError('Wrong code');
    await prisma.user.update({ where: { id: user.id }, data: { totpEnabledAt: new Date(), totpLastStep: step } });
    const recoveryCodes = await issueRecoveryCodes(user.id);
    await logActivity(req.user!, { action: 'account.2fa_enabled', entityType: 'User', entityId: user.id }, req.ip ?? undefined);
    ok(res, { enabled: true, recoveryCodes }, { message: 'Two-factor is on' });
  })
);

// POST /api/auth/account/2fa/disable { password, code }
accountRouter.post(
  '/2fa/disable',
  asyncHandler(async (req, res) => {
    const user = await loadSelf(req.user!.id);
    if (!user.totpEnabledAt) throw new BadRequestError('Two-factor is not on');
    const body = passwordOnlySchema.merge(codeSchema).parse(req.body);
    await assertCurrentPassword(user.passwordHash, body.password);
    if (!(await checkSecondFactor(user, body.code))) throw new BadRequestError('Wrong code');
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { totpSecretEnc: null, totpEnabledAt: null, totpLastStep: null } }),
      prisma.recoveryCode.deleteMany({ where: { userId: user.id } }),
    ]);
    await logActivity(req.user!, { action: 'account.2fa_disabled', entityType: 'User', entityId: user.id }, req.ip ?? undefined);
    ok(res, { enabled: false }, { message: 'Two-factor is off' });
  })
);

// GET /api/auth/account/2fa — status + how many recovery codes are left
accountRouter.get(
  '/2fa',
  asyncHandler(async (req, res) => {
    const user = await loadSelf(req.user!.id);
    const left = user.totpEnabledAt ? await prisma.recoveryCode.count({ where: { userId: user.id, usedAt: null } }) : 0;
    ok(res, { enabled: user.totpEnabledAt !== null, enabledAt: user.totpEnabledAt, recoveryCodesLeft: left });
  })
);

// POST /api/auth/account/2fa/recovery-codes { password, code } — a fresh set (the old codes stop working)
accountRouter.post(
  '/2fa/recovery-codes',
  asyncHandler(async (req, res) => {
    const user = await loadSelf(req.user!.id);
    if (!user.totpEnabledAt) throw new BadRequestError('Two-factor is not on');
    const body = passwordOnlySchema.merge(codeSchema).parse(req.body);
    await assertCurrentPassword(user.passwordHash, body.password);
    if (!(await checkSecondFactor(user, body.code))) throw new BadRequestError('Wrong code');
    const recoveryCodes = await issueRecoveryCodes(user.id);
    await logActivity(req.user!, { action: 'account.2fa_codes_renewed', entityType: 'User', entityId: user.id }, req.ip ?? undefined);
    ok(res, { recoveryCodes }, { message: 'New recovery codes created' });
  })
);
