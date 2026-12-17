import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../../lib/prisma';
import { ok, asyncHandler, resolveOrganizationId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { BadRequestError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { generatePassword } from '../../lib/password';
import { encryptPassword } from '../../lib/password-vault';
import { orgToday } from '../../lib/org-time';
import { assertBranchAccess } from '../../lib/branch';
import { addCalendarDays } from '@edu-crm/shared';
import { portalLearningRouter } from './portal-learning';
import { portalCoinsRouter } from '../coins/coins.routes';

/**
 * Student cabinet.
 *  - staff side:  POST/DELETE /api/students/:id/portal-access (students.write)
 *  - student side: GET /api/portal/overview (portal.self) — the student's own data only.
 */
export const portalRouter = Router();
portalRouter.use(requirePermission('portal.self'));
portalRouter.use(portalLearningRouter); // /lessons, /quiz-attempts
portalRouter.use(portalCoinsRouter); // /coins

export const portalAccessRouter = Router({ mergeParams: true });
portalAccessRouter.use(requirePermission('students.write'));

const portalEmail = (studentId: string) => `student-${studentId}@portal.local`;

// POST /api/students/:id/portal-access — create the login or reset its password.
portalAccessRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const student = await prisma.student.findFirst({
      where: { id: req.params.id, organizationId: orgId, deletedAt: null },
      include: { login: true },
    });
    if (!student) throw new NotFoundError('Student not found');
    assertBranchAccess(req, student.branchId);
    if (!student.phone) throw new BadRequestError('The student has no phone number');

    const password = generatePassword();
    const passwordHash = await bcrypt.hash(password, 10);
    if (student.login) {
      await prisma.user.update({
        where: { id: student.login.id },
        data: { passwordHash, passwordEnc: encryptPassword(password), phone: student.phone, fullName: student.fullName, status: 'ACTIVE', deletedAt: null },
      });
      await prisma.refreshToken.updateMany({ where: { userId: student.login.id, revokedAt: null }, data: { revokedAt: new Date() } });
    } else {
      await prisma.user.create({
        data: {
          organizationId: student.organizationId,
          fullName: student.fullName,
          email: portalEmail(student.id),
          phone: student.phone,
          role: 'STUDENT',
          passwordHash,
          passwordEnc: encryptPassword(password),
          studentId: student.id,
        },
      });
    }
    await logActivity(
      ctx,
      { action: student.login ? 'student.portal_password_reset' : 'student.portal_created', entityType: 'Student', entityId: student.id },
      req.ip ?? undefined
    );
    ok(res, { login: student.phone, password }, { message: 'Student cabinet access ready' });
  })
);

// DELETE /api/students/:id/portal-access — block the student's login.
portalAccessRouter.delete(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const student = await prisma.student.findFirst({
      where: { id: req.params.id, organizationId: orgId, deletedAt: null },
      include: { login: true },
    });
    if (!student) throw new NotFoundError('Student not found');
    assertBranchAccess(req, student.branchId);
    if (student.login) {
      await prisma.user.update({ where: { id: student.login.id }, data: { status: 'INACTIVE' } });
      await prisma.refreshToken.updateMany({ where: { userId: student.login.id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await logActivity(ctx, { action: 'student.portal_blocked', entityType: 'Student', entityId: student.id }, req.ip ?? undefined);
    ok(res, { blocked: true }, { message: 'Student cabinet access blocked' });
  })
);

// GET /api/portal/overview — everything the student cabinet shows.
portalRouter.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const studentId = req.user!.studentId;
    if (!studentId) throw new NotFoundError('Student not found');
    const student = await prisma.student.findFirst({
      where: { id: studentId, deletedAt: null },
      select: {
        id: true, fullName: true, phone: true, status: true, organizationId: true,
        branch: { select: { name: true, address: true, phone: true } },
        enrollments: {
          where: { status: { in: ['ACTIVE', 'FROZEN', 'COMPLETED'] } },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true, status: true, startDate: true, endDate: true, finalPrice: true, paidAmount: true,
            course: { select: { name: true } },
            group: {
              select: {
                id: true, name: true, days: true, startTime: true, endTime: true,
                teacher: { select: { fullName: true } },
                room: { select: { name: true } },
              },
            },
          },
        },
      },
    });
    if (!student) throw new NotFoundError('Student not found');

    const today = await orgToday(student.organizationId);
    const activeGroupIds = student.enrollments
      .filter((e) => e.status === 'ACTIVE' && e.group)
      .map((e) => e.group!.id);

    const [lessons, attendance, payments] = await Promise.all([
      prisma.lesson.findMany({
        where: { groupId: { in: activeGroupIds }, date: { gte: today, lt: addCalendarDays(today, 14) }, status: { not: 'CANCELLED' } },
        orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
        take: 20,
        select: { id: true, date: true, startTime: true, endTime: true, topic: true, group: { select: { name: true } }, room: { select: { name: true } } },
      }),
      prisma.attendance.findMany({
        where: { studentId: student.id },
        orderBy: { lesson: { date: 'desc' } },
        take: 30,
        select: { id: true, status: true, lesson: { select: { date: true, topic: true, group: { select: { name: true } } } } },
      }),
      prisma.payment.findMany({
        where: { studentId: student.id, deletedAt: null },
        orderBy: { paidAt: 'desc' },
        take: 30,
        select: { id: true, amount: true, method: true, paidAt: true, enrollment: { select: { course: { select: { name: true } } } } },
      }),
    ]);

    const enrollments = student.enrollments.map((e) => {
      const finalPrice = Number(e.finalPrice);
      const paid = Number(e.paidAmount);
      return { ...e, finalPrice, paidAmount: paid, debt: Math.max(0, finalPrice - paid) };
    });
    const attended = attendance.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length;

    ok(res, {
      student: { id: student.id, fullName: student.fullName, phone: student.phone, status: student.status, branch: student.branch },
      enrollments,
      totals: {
        debt: enrollments.filter((e) => e.status !== 'COMPLETED').reduce((s, e) => s + e.debt, 0),
        paid: payments.reduce((s, p) => s + Number(p.amount), 0),
        attendancePercent: attendance.length ? Math.round((attended / attendance.length) * 100) : null,
      },
      upcomingLessons: lessons,
      attendance,
      payments: payments.map((p) => ({ ...p, amount: Number(p.amount) })),
    });
  })
);
