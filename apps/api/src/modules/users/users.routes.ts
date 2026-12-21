import { assertLimit } from '../../lib/plan';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, parsePagination, toMeta, resolveOrganizationId, requireOrgId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { NotFoundError, BadRequestError, ConflictError } from '../../lib/errors';
import { assertBranch } from '../../lib/branch';
import { logActivity } from '../../lib/audit';
import { ASSIGNABLE_STAFF_ROLES, Role, UserStatus, LABELS } from '@edu-crm/shared';
import { generatePassword } from '../../lib/password';
import { decryptPassword, encryptPassword } from '../../lib/password-vault';
import { describeDevice } from '../../lib/device';
import { listSessions, revokeOtherSessions, revokeSession } from '../../lib/sessions';

const staffRole = z.nativeEnum(Role).refine((r) => ASSIGNABLE_STAFF_ROLES.includes(r), 'This role cannot be assigned here');
const branchIdsSchema = z.array(z.string().cuid()).max(50);

/** Branch ids must belong to the organization; replaces the user's assignments. */
async function setUserBranches(organizationId: string, userId: string, branchIds: string[] | undefined) {
  if (branchIds === undefined) return;
  const unique = [...new Set(branchIds)];
  if (unique.length) {
    const found = await prisma.branch.count({ where: { id: { in: unique }, organizationId, deletedAt: null } });
    if (found !== unique.length) throw new NotFoundError('Branch not found');
  }
  // A teacher's login mirrors the teacher profile's branches (TeacherBranch) — keep both in step.
  const teacher = await prisma.teacher.findUnique({ where: { userId }, select: { id: true } });
  await prisma.$transaction([
    prisma.userBranch.deleteMany({ where: { userId } }),
    prisma.userBranch.createMany({ data: unique.map((branchId) => ({ userId, branchId })) }),
    ...(teacher
      ? [
          prisma.teacherBranch.deleteMany({ where: { teacherId: teacher.id } }),
          prisma.teacherBranch.createMany({ data: unique.map((branchId) => ({ teacherId: teacher.id, branchId })) }),
        ]
      : []),
  ]);
}

const userSelect = {
  id: true, fullName: true, email: true, phone: true, avatarUrl: true, role: true, status: true, lastLoginAt: true, createdAt: true,
  passwordEnc: true,
  passwordChangedAt: true,
  totpEnabledAt: true,
  branches: { select: { branch: { select: { id: true, name: true } } } },
  refreshTokens: { where: { revokedAt: null }, select: { sessionId: true, ip: true, userAgent: true, lastUsedAt: true, expiresAt: true }, orderBy: { lastUsedAt: 'desc' as const } },
} as const;

/**
 * Never sends the encrypted password itself — only whether the Super admin can look it up.
 * The Rahbar sees WHEN a password was changed and whether two-factor is on, never the password a user chose.
 */
function userView<
  T extends {
    passwordEnc: string | null;
    totpEnabledAt: Date | null;
    branches: { branch: { id: string; name: string } }[];
    refreshTokens: { sessionId: string; ip: string | null; userAgent: string | null; lastUsedAt: Date; expiresAt: Date }[];
  },
>(u: T) {
  const { passwordEnc, totpEnabledAt, ...rest } = u;
  const now = Date.now();
  const refreshTokens = u.refreshTokens.filter((r) => r.expiresAt.getTime() > now);
  delete (rest as { refreshTokens?: unknown }).refreshTokens;
  const sessionIds = new Set(refreshTokens.map((r) => r.sessionId));
  const last = refreshTokens[0];
  return {
    ...rest,
    hasStoredPassword: !!passwordEnc,
    twoFactorEnabled: totpEnabledAt !== null,
    activeSessions: sessionIds.size,
    lastSeenAt: last?.lastUsedAt ?? null,
    lastIp: last?.ip ?? null,
    lastDevice: last ? describeDevice(last.userAgent) : null,
    branches: u.branches.map((b) => b.branch),
  };
}

export const usersRouter = Router();
usersRouter.use(requirePermission('users.manage'));

const createUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email(),
  phone: z.string().trim().max(20).optional().nullable(),
  role: staffRole,
  /** Optional: a readable temporary password is generated when omitted. */
  password: z.string().min(8, 'Password must be at least 8 characters').max(128).optional(),
  branchIds: branchIdsSchema.optional(),
  status: z.nativeEnum(UserStatus).optional(),
});

const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  role: staffRole.optional(),
  branchIds: branchIdsSchema.optional(),
  password: z.string().min(8).max(128).optional(),
  status: z.nativeEnum(UserStatus).optional(),
});

/** An Admin runs one branch: exactly one, and it must exist in the organization. */
async function assertAdminBranch(organizationId: string, branchIds: string[]) {
  if (new Set(branchIds).size !== 1) throw new BadRequestError('Choose the branch this Admin works in');
  await assertBranch(organizationId, branchIds[0]);
}

// GET /api/users
usersRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const { page, limit, skip, take } = parsePagination(req.query);
    // Student cabinet logins are managed from the student card, not here.
    const where: Record<string, unknown> = { organizationId: orgId, deletedAt: null, role: { notIn: ['STUDENT', 'GUEST', 'SUPER_ADMIN'] } };
    if (typeof req.query.role === 'string' && req.query.role && req.query.role !== 'STUDENT' && req.query.role !== 'GUEST') where.role = req.query.role;
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      where.OR = [
        { fullName: { contains: req.query.q.trim(), mode: 'insensitive' } },
        { email: { contains: req.query.q.trim(), mode: 'insensitive' } },
      ];
    }
    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        select: userSelect,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
    ]);
    ok(res, users.map(userView), { meta: toMeta(total, page, limit) });
  })
);

// POST /api/users
usersRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const input = createUserSchema.parse(req.body);
    if (input.role !== 'STUDENT') await assertLimit(orgId, 'users');

    const emailTaken = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
    if (emailTaken) throw new ConflictError('A user with this email already exists');
    // checked before the account is created, so a refusal leaves nothing behind
    if (input.role === Role.MANAGER) await assertAdminBranch(orgId, input.branchIds ?? []);
    if (input.role === Role.ORG_ADMIN) await assertSingleAdmin(orgId);

    const password = input.password ?? generatePassword();
    const passwordHash = await bcrypt.hash(password, 10);
    // A TEACHER employee gets a teacher profile right away so they appear in
    // the Teachers section and can be assigned to groups.
    const user = await prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          organizationId: orgId,
          fullName: input.fullName,
          email: input.email,
          phone: input.phone || null,
          role: input.role,
          passwordHash,
          passwordEnc: encryptPassword(password),
          status: input.status,
        },
      });
      if (input.role === Role.TEACHER) {
        const existingProfile = await tx.teacher.findFirst({
          where: { organizationId: orgId, userId: createdUser.id, deletedAt: null },
          select: { id: true },
        });
        if (!existingProfile) {
          await tx.teacher.create({
            data: {
              organizationId: orgId,
              userId: createdUser.id,
              fullName: input.fullName,
              phone: input.phone || null,
              email: input.email,
            },
          });
        }
      }
      return createdUser;
    });
    await setUserBranches(orgId, user.id, input.branchIds);
    await logActivity(ctx, { action: 'user.created', entityType: 'User', entityId: user.id, meta: { role: input.role } }, req.ip ?? undefined);
    // The password is shown once to the Super admin so they can hand it over.
    created(
      res,
      { id: user.id, fullName: user.fullName, email: user.email, role: user.role, roleLabel: LABELS.Role[user.role], password },
      'User created'
    );
  })
);

async function getOrgUser(orgId: string | undefined, id: string) {
  const user = await prisma.user.findFirst({ where: { id, organizationId: orgId, deletedAt: null } });
  if (!user) throw new NotFoundError('User not found');
  if (user.role === 'SUPER_ADMIN') throw new BadRequestError('Cannot manage super admins here');
  if (user.role === 'STUDENT') throw new BadRequestError('Student logins are managed from the student card');
  if (user.role === 'GUEST') throw new BadRequestError('Guest logins are created by the Telegram bot');
  return user;
}

/** A centre has one main Admin: nobody else can be given that role. */
async function assertSingleAdmin(organizationId: string | null, exceptUserId?: string) {
  const others = await prisma.user.count({
    where: { organizationId, role: Role.ORG_ADMIN, status: 'ACTIVE', deletedAt: null, ...(exceptUserId ? { id: { not: exceptUserId } } : {}) },
  });
  if (others > 0) throw new BadRequestError('A centre has one main Admin only');
}

/** An organization must always keep at least one active ORG_ADMIN. */
async function assertAnotherActiveAdmin(organizationId: string | null, exceptUserId: string) {
  const others = await prisma.user.count({
    where: { organizationId, role: Role.ORG_ADMIN, status: 'ACTIVE', deletedAt: null, id: { not: exceptUserId } },
  });
  if (others === 0) throw new BadRequestError('The organization must keep at least one active admin');
}

// PATCH /api/users/:id
usersRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const existing = await getOrgUser(orgId, req.params.id);
    const input = updateUserSchema.parse(req.body);

    // Changing your own role can strip your admin rights and lock you out of
    // management features — forbid it.
    if (input.role && input.role !== existing.role && existing.id === ctx.id) {
      throw new BadRequestError('You cannot change your own role');
    }
    if (input.status === 'INACTIVE' && existing.id === ctx.id) {
      throw new BadRequestError('You cannot deactivate your own account');
    }
    if (input.role === Role.ORG_ADMIN && existing.role !== Role.ORG_ADMIN) await assertSingleAdmin(existing.organizationId, existing.id);
    const losesAdmin =
      existing.role === Role.ORG_ADMIN &&
      ((input.role && input.role !== Role.ORG_ADMIN) || input.status === 'INACTIVE');
    if (losesAdmin) await assertAnotherActiveAdmin(existing.organizationId, existing.id);
    // whenever the role or the branches change, an Admin must end up with one branch
    if ((input.role !== undefined || input.branchIds !== undefined) && (input.role ?? existing.role) === Role.MANAGER && existing.organizationId) {
      const current = input.branchIds ?? (await prisma.userBranch.findMany({ where: { userId: existing.id }, select: { branchId: true } })).map((b) => b.branchId);
      await assertAdminBranch(existing.organizationId, current);
    }

    if (input.password) {
      const passwordHash = await bcrypt.hash(input.password, 10);
      await prisma.user.update({ where: { id: existing.id }, data: { passwordHash, passwordEnc: encryptPassword(input.password) } });
      // Invalidate sessions
      await prisma.refreshToken.updateMany({
        where: { userId: existing.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    const user = await prisma.user.update({
      where: { id: existing.id },
      data: {
        fullName: input.fullName,
        phone: input.phone === undefined ? undefined : input.phone || null,
        role: input.role,
        status: input.status,
      },
      select: userSelect,
    });
    if (existing.organizationId) await setUserBranches(existing.organizationId, existing.id, input.branchIds);
    // Promoting someone to TEACHER ensures they get a teacher profile to attach to groups.
    if (input.role === Role.TEACHER && orgId) {
      const existingProfile = await prisma.teacher.findFirst({
        where: { organizationId: orgId, userId: existing.id, deletedAt: null },
        select: { id: true },
      });
      if (!existingProfile) {
        await prisma.teacher.create({
          data: {
            organizationId: orgId,
            userId: existing.id,
            fullName: user.fullName,
            phone: user.phone,
            email: user.email,
          },
        });
      }
    }
    if (input.status === 'INACTIVE') {
      await prisma.refreshToken.updateMany({
        where: { userId: existing.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    await logActivity(ctx, { action: 'user.updated', entityType: 'User', entityId: user.id }, req.ip ?? undefined);
    ok(res, userView(user), { message: 'User updated' });
  })
);

// POST /api/users/:id/reset-password — new readable password, shown once to the Super admin.
usersRouter.post(
  '/:id/reset-password',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const existing = await getOrgUser(orgId, req.params.id);
    const password = generatePassword();
    await prisma.user.update({ where: { id: existing.id }, data: { passwordHash: await bcrypt.hash(password, 10), passwordEnc: encryptPassword(password) } });
    await prisma.refreshToken.updateMany({ where: { userId: existing.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await logActivity(ctx, { action: 'user.password_reset', entityType: 'User', entityId: existing.id }, req.ip ?? undefined);
    ok(res, { password, email: existing.email, phone: existing.phone }, { message: 'Password reset' });
  })
);

// ─────────────── Sessions & two-factor of a staff member (Rahbar / platform owner) ───────────────

// GET /api/users/:id/sessions — where this person is signed in right now
usersRouter.get(
  '/:id/sessions',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const existing = await getOrgUser(orgId, req.params.id);
    ok(res, await listSessions(existing.id, null));
  })
);

// DELETE /api/users/:id/sessions/:sessionId — end one session
usersRouter.delete(
  '/:id/sessions/:sessionId',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const existing = await getOrgUser(orgId, req.params.id);
    if (!(await revokeSession(existing.id, req.params.sessionId))) throw new NotFoundError('Session not found');
    await logActivity(ctx, { action: 'user.session_revoked', entityType: 'User', entityId: existing.id }, req.ip ?? undefined);
    ok(res, { revoked: true }, { message: 'Session ended' });
  })
);

// POST /api/users/:id/sessions/revoke-all — sign the person out everywhere
usersRouter.post(
  '/:id/sessions/revoke-all',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const existing = await getOrgUser(orgId, req.params.id);
    const count = await revokeOtherSessions(existing.id, null);
    await logActivity(ctx, { action: 'user.sessions_revoked', entityType: 'User', entityId: existing.id, meta: { count } }, req.ip ?? undefined);
    ok(res, { revoked: count }, { message: 'Signed out of all devices' });
  })
);

// POST /api/users/:id/2fa/reset — help for a lost authenticator and no recovery codes
usersRouter.post(
  '/:id/2fa/reset',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const existing = await getOrgUser(orgId, req.params.id);
    await prisma.$transaction([
      prisma.user.update({ where: { id: existing.id }, data: { totpSecretEnc: null, totpEnabledAt: null, totpLastStep: null } }),
      prisma.recoveryCode.deleteMany({ where: { userId: existing.id } }),
    ]);
    await revokeOtherSessions(existing.id, null);
    await logActivity(ctx, { action: 'user.2fa_reset', entityType: 'User', entityId: existing.id }, req.ip ?? undefined);
    ok(res, { reset: true }, { message: 'Two-factor was turned off' });
  })
);

// GET /api/users/:id/password — the admin-issued password (Super admin only, every view is audited).
// null = unknown: created before this feature, or the user changed it themselves → reset it.
usersRouter.get(
  '/:id/password',
  requirePermission('users.passwords'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const existing = await getOrgUser(orgId, req.params.id);
    const password = decryptPassword(existing.passwordEnc);
    await logActivity(ctx, { action: 'user.password_viewed', entityType: 'User', entityId: existing.id }, req.ip ?? undefined);
    ok(res, { password, email: existing.email, phone: existing.phone });
  })
);

// DELETE /api/users/:id (soft)
usersRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    if (req.params.id === ctx.id) throw new BadRequestError('You cannot delete your own account');
    const existing = await getOrgUser(orgId, req.params.id);
    if (existing.role === Role.ORG_ADMIN) await assertAnotherActiveAdmin(existing.organizationId, existing.id);
    await prisma.user.update({
      where: { id: existing.id },
      data: { deletedAt: new Date(), status: 'INACTIVE' },
    });
    await prisma.refreshToken.updateMany({
      where: { userId: existing.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await logActivity(ctx, { action: 'user.deleted', entityType: 'User', entityId: existing.id }, req.ip ?? undefined);
    ok(res, { deleted: true }, { message: 'User deleted' });
  })
);
