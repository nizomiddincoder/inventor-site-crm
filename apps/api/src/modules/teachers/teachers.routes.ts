import { assertLimit } from '../../lib/plan';
import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, parsePagination, toMeta, resolveOrganizationId, requireOrgId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { NotFoundError, ConflictError, BadRequestError, ForbiddenError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { encryptPassword } from '../../lib/password-vault';
import { sendCsv } from '../../lib/csv';
import { hasPermission } from '../../types';

/** Salaries are visible / editable only with teachers.salary (Super admin). */
function canSeeSalary(req: import('express').Request): boolean {
  return Boolean(req.user && hasPermission(req.user, 'teachers.salary'));
}
function salaryOf(req: import('express').Request, t: { salaryType: unknown; salaryAmount: unknown }) {
  return canSeeSalary(req)
    ? { salaryType: t.salaryType, salaryAmount: t.salaryAmount === null ? null : Number(t.salaryAmount) }
    : { salaryType: null, salaryAmount: null };
}
import { SalaryType, TeacherStatus } from '@edu-crm/shared';

export const teachersRouter = Router();
teachersRouter.use(requirePermission('teachers.read'));

const teacherSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z
    .string()
    .trim()
    .max(20)
    .regex(/^[+0-9 ()-]*$/, 'Invalid phone number')
    .optional()
    .nullable(),
  email: z.string().email().optional().nullable(),
  specialization: z.string().trim().max(120).optional().nullable(),
  experienceYears: z.coerce.number().int().min(0).max(60).optional().nullable(),
  salaryType: z.nativeEnum(SalaryType).optional(),
  salaryAmount: z.coerce.number().nonnegative().optional().nullable(),
  avatarUrl: z.string().max(500).optional().nullable(),
  status: z.nativeEnum(TeacherStatus).optional(),
  // Optional login credentials — creates a TEACHER user account linked to this profile.
  loginEmail: z.string().trim().toLowerCase().email().optional().nullable(),
  loginPassword: z.string().min(8, 'Password must be at least 8 characters').max(128).optional().nullable(),
  // Branches the teacher works in (empty = not tied to a branch). Mirrored to the login's UserBranch.
  branchIds: z.array(z.string().cuid()).max(50).optional(),
});

const teacherInclude = {
  _count: { select: { groups: { where: { deletedAt: null } } } },
  branches: { select: { branch: { select: { id: true, name: true } } } },
};

const branchesOf = (t: { branches?: { branch: { id: string; name: string } }[] }) => (t.branches ?? []).map((b) => b.branch);

/**
 * Replace the teacher's branches (TeacherBranch) and keep the login's UserBranch in step,
 * so the teacher works only in these branches (top-bar switcher).
 */
export async function setTeacherBranches(
  tx: Prisma.TransactionClient,
  organizationId: string,
  teacher: { id: string; userId: string | null },
  branchIds: string[] | undefined
) {
  if (branchIds === undefined) return;
  const unique = [...new Set(branchIds)];
  if (unique.length) {
    const found = await tx.branch.count({ where: { id: { in: unique }, organizationId, deletedAt: null } });
    if (found !== unique.length) throw new NotFoundError('Branch not found');
  }
  await tx.teacherBranch.deleteMany({ where: { teacherId: teacher.id } });
  if (unique.length) await tx.teacherBranch.createMany({ data: unique.map((branchId) => ({ teacherId: teacher.id, branchId })) });
  if (teacher.userId) {
    await tx.userBranch.deleteMany({ where: { userId: teacher.userId } });
    if (unique.length) await tx.userBranch.createMany({ data: unique.map((branchId) => ({ userId: teacher.userId!, branchId })) });
  }
}

function buildWhere(query: Record<string, unknown>, organizationId: string | undefined) {
  const where: Record<string, unknown> = { organizationId, deletedAt: null };
  if (typeof query.status === 'string' && query.status) where.status = query.status;
  if (typeof query.q === 'string' && query.q.trim()) {
    const q = query.q.trim();
    where.OR = [
      { fullName: { contains: q, mode: 'insensitive' } },
      { phone: { contains: q } },
      { specialization: { contains: q, mode: 'insensitive' } },
    ];
  }
  return where;
}

teachersRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const { page, limit, skip, take } = parsePagination(req.query);
    const where = buildWhere(req.query, orgId);
    const [total, teachers] = await Promise.all([
      prisma.teacher.count({ where }),
      prisma.teacher.findMany({ where, include: teacherInclude, orderBy: { createdAt: 'desc' }, skip, take }),
    ]);
    ok(
      res,
      teachers.map((t) => ({ ...t, ...salaryOf(req, t), groupsCount: t._count.groups, _count: undefined, branches: branchesOf(t) })),
      { meta: toMeta(total, page, limit) }
    );
  })
);

/** The speciality list of the selection: what the centre added plus what teachers already have. */
async function specialityList(organizationId: string | undefined) {
  if (!organizationId) return [];
  const [org, used] = await Promise.all([
    prisma.organization.findUnique({ where: { id: organizationId }, select: { specializations: true } }),
    prisma.teacher.findMany({ where: { organizationId, deletedAt: null, specialization: { not: null } }, select: { specialization: true }, distinct: ['specialization'] }),
  ]);
  const all = [...(org?.specializations ?? []), ...used.map((t) => t.specialization ?? '')].map((s) => s.trim()).filter(Boolean);
  return [...new Set(all)].sort((a, b) => a.localeCompare(b));
}

teachersRouter.get(
  '/specializations',
  asyncHandler(async (req, res) => {
    ok(res, await specialityList(resolveOrganizationId(req.user!, req.query.organizationId)));
  })
);

teachersRouter.post(
  '/specializations',
  requirePermission('teachers.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const { name } = z.object({ name: z.string().trim().min(2).max(120) }).parse(req.body);
    const existing = (await specialityList(orgId)).find((s) => s.toLowerCase() === name.toLowerCase());
    if (!existing) await prisma.organization.update({ where: { id: orgId }, data: { specializations: { push: name } } });
    created(res, { name: existing ?? name }, 'Speciality added');
  })
);

teachersRouter.get(
  '/export',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const teachers = await prisma.teacher.findMany({
      where: buildWhere(req.query, orgId),
      include: teacherInclude,
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    sendCsv(res, 'teachers', ['Name', 'Phone', 'Email', 'Specialization', 'Experience (years)', 'Groups', 'Status'], teachers.map((t) => [
      t.fullName, t.phone, t.email, t.specialization, t.experienceYears, t._count.groups, t.status,
    ]));
  })
);

teachersRouter.post(
  '/',
  requirePermission('teachers.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const input = teacherSchema.parse(req.body);
    // Only the Super admin creates staff logins.
    if (input.loginEmail && !hasPermission(req.user!, 'users.manage')) {
      throw new ForbiddenError('Missing permission: users.manage');
    }
    if (Boolean(input.loginEmail) !== Boolean(input.loginPassword)) {
      throw new BadRequestError('Login email and password must be provided together');
    }
    if (input.loginEmail) {
      await assertLimit(orgId, 'users');
      const emailTaken = await prisma.user.findUnique({ where: { email: input.loginEmail }, select: { id: true } });
      if (emailTaken) throw new ConflictError('A user with this email already exists');
    }

    const teacher = await prisma.$transaction(async (tx) => {
      let userId: string | undefined;
      if (input.loginEmail && input.loginPassword) {
        const user = await tx.user.create({
          data: {
            organizationId: orgId,
            fullName: input.fullName,
            email: input.loginEmail,
            phone: input.phone || null,
            role: 'TEACHER',
            passwordHash: await bcrypt.hash(input.loginPassword, 10),
            passwordEnc: encryptPassword(input.loginPassword),
          },
        });
        userId = user.id;
      }
      const t = await tx.teacher.create({
        data: {
          organizationId: orgId,
          userId,
          fullName: input.fullName,
          phone: input.phone || null,
          email: input.email || null,
          specialization: input.specialization || null,
          experienceYears: input.experienceYears ?? null,
          salaryType: canSeeSalary(req) ? input.salaryType : undefined,
          salaryAmount: canSeeSalary(req) ? input.salaryAmount ?? null : null,
          avatarUrl: input.avatarUrl || null,
          status: input.status,
        },
      });
      await setTeacherBranches(tx, orgId, t, input.branchIds);
      return t;
    });
    await logActivity(req.user!, { action: 'teacher.created', entityType: 'Teacher', entityId: teacher.id }, req.ip ?? undefined);
    created(res, { ...teacher, ...salaryOf(req, teacher) }, 'Teacher created');
  })
);

async function getOrgTeacher(orgId: string | undefined, id: string) {
  const teacher = await prisma.teacher.findFirst({ where: { id, organizationId: orgId, deletedAt: null } });
  if (!teacher) throw new NotFoundError('Teacher not found');
  return teacher;
}

teachersRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    await getOrgTeacher(orgId, req.params.id);
    const teacher = await prisma.teacher.findUnique({
      where: { id: req.params.id },
      include: {
        branches: { select: { branch: { select: { id: true, name: true } } } },
        groups: {
          where: { deletedAt: null },
          include: {
            course: { select: { id: true, name: true } },
            _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    const lessonAgg = await prisma.lesson.groupBy({
      by: ['status'],
      where: { organizationId: orgId, teacherId: req.params.id },
      _count: { _all: true },
    });
    const completedLessons = lessonAgg.find((l) => l.status === 'COMPLETED')?._count._all ?? 0;
    const totalLessons = lessonAgg.reduce((s, l) => s + l._count._all, 0);

    const attAgg = await prisma.attendance.groupBy({
      by: ['status'],
      where: { organizationId: orgId, lesson: { teacherId: req.params.id } },
      _count: { _all: true },
    });
    const attTotal = attAgg.reduce((s, a) => s + a._count._all, 0);
    const attPresent = attAgg.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').reduce((s, a) => s + a._count._all, 0);

    const studentsCount = await prisma.enrollment.count({
      where: { status: 'ACTIVE', group: { teacherId: req.params.id, deletedAt: null } },
    });

    ok(res, {
      ...teacher,
      ...salaryOf(req, teacher!),
      branches: branchesOf(teacher!),
      groups: teacher!.groups.map((g) => ({ ...g, studentsCount: g._count.enrollments, _count: undefined })),
      stats: {
        groupsCount: teacher!.groups.length,
        studentsCount,
        completedLessons,
        totalLessons,
        attendancePercentage: attTotal === 0 ? 0 : Math.round((attPresent / attTotal) * 100),
      },
    });
  })
);

teachersRouter.patch(
  '/:id',
  requirePermission('teachers.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const existing = await getOrgTeacher(orgId, req.params.id);
    const input = teacherSchema.partial().parse(req.body);
    // Only the Super admin creates staff logins.
    if (input.loginEmail && !hasPermission(req.user!, 'users.manage')) {
      throw new ForbiddenError('Missing permission: users.manage');
    }
    if (Boolean(input.loginEmail) !== Boolean(input.loginPassword)) {
      throw new BadRequestError('Login email and password must be provided together');
    }
    if (input.loginEmail && existing.userId) {
      throw new BadRequestError('This teacher already has a login');
    }
    if (input.loginEmail) {
      await assertLimit(existing.organizationId, 'users');
      const emailTaken = await prisma.user.findUnique({ where: { email: input.loginEmail }, select: { id: true } });
      if (emailTaken) throw new ConflictError('A user with this email already exists');
    }

    const teacher = await prisma.$transaction(async (tx) => {
      let userId: string | undefined;
      if (input.loginEmail && input.loginPassword) {
        const user = await tx.user.create({
          data: {
            organizationId: existing.organizationId,
            fullName: input.fullName ?? existing.fullName,
            email: input.loginEmail,
            phone: input.phone ?? existing.phone,
            role: 'TEACHER',
            passwordHash: await bcrypt.hash(input.loginPassword, 10),
            passwordEnc: encryptPassword(input.loginPassword),
          },
        });
        userId = user.id;
      }
      const t = await tx.teacher.update({
        where: { id: existing.id },
        data: {
          userId,
          fullName: input.fullName,
          phone: input.phone === undefined ? undefined : input.phone || null,
          email: input.email === undefined ? undefined : input.email || null,
          specialization: input.specialization === undefined ? undefined : input.specialization || null,
          experienceYears: input.experienceYears,
          salaryType: canSeeSalary(req) ? input.salaryType : undefined,
          salaryAmount: !canSeeSalary(req) || input.salaryAmount === undefined ? undefined : input.salaryAmount ?? null,
          avatarUrl: input.avatarUrl === undefined ? undefined : input.avatarUrl || null,
          status: input.status,
        },
      });
      if (input.branchIds !== undefined) {
        await setTeacherBranches(tx, existing.organizationId, t, input.branchIds);
      } else if (userId) {
        // A login created now inherits the branches already set on the profile.
        const current = await tx.teacherBranch.findMany({ where: { teacherId: t.id }, select: { branchId: true } });
        await setTeacherBranches(tx, existing.organizationId, t, current.map((b) => b.branchId));
      }
      return t;
    });
    await logActivity(req.user!, { action: 'teacher.updated', entityType: 'Teacher', entityId: teacher.id }, req.ip ?? undefined);
    ok(res, { ...teacher, ...salaryOf(req, teacher) }, { message: 'Teacher updated' });
  })
);

teachersRouter.delete(
  '/:id',
  requirePermission('teachers.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const existing = await getOrgTeacher(orgId, req.params.id);
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.teacher.update({ where: { id: existing.id }, data: { deletedAt: now, status: 'INACTIVE' } });
      // The linked login must stop working too (it used to stay ACTIVE and could still sign in).
      if (existing.userId && existing.userId !== req.user!.id) {
        await tx.user.updateMany({ where: { id: existing.userId, role: 'TEACHER' }, data: { status: 'INACTIVE' } });
        await tx.refreshToken.updateMany({ where: { userId: existing.userId, revokedAt: null }, data: { revokedAt: now } });
      }
    });
    await logActivity(
      req.user!,
      { action: 'teacher.deleted', entityType: 'Teacher', entityId: existing.id, meta: { userDeactivated: existing.userId ?? null } },
      req.ip ?? undefined
    );
    ok(res, { deleted: true }, { message: 'Teacher deleted' });
  })
);
