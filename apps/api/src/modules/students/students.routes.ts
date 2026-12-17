import { announceTransfer, finishTrials } from '../../lib/trials';
import { orgBotToken, sendTelegramMessage, tgEscape } from '../../lib/telegram';
import { formatSlot } from '../../lib/lesson-notify';
import { assertLimit } from '../../lib/plan';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, parsePagination, toMeta, resolveOrganizationId, requireOrgId, parseDate, optionalDate } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { NotFoundError, BadRequestError, ConflictError, ForbiddenError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { notifyNewStudent } from '../../lib/notifications';
import { sendCsv } from '../../lib/csv';
import { addBranchFilter, assertBranch, assertBranchAccess, branchForCreate } from '../../lib/branch';
import {
  calcFinalPrice,
  paymentStatusOf,
  LABELS,
  Gender,
  StudentStatus,
  EnrollmentStatus,
} from '@edu-crm/shared';
import { hasPermission, type AuthContext } from '../../types';

export const studentsRouter = Router();
studentsRouter.use(requirePermission('students.read'));

const phoneSchema = z
  .string()
  .trim()
  .min(7, 'Phone is too short')
  .max(20)
  .regex(/^[+0-9 ()-]+$/, 'Invalid phone number');

const studentCreateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: phoneSchema,
  phone2: phoneSchema.optional().nullable(),
  dob: z.string().datetime().optional().nullable(),
  gender: z.nativeEnum(Gender).optional().nullable(),
  address: z.string().max(300).optional().nullable(),
  telegram: z.string().trim().max(60).optional().nullable(),
  parentName: z.string().trim().max(120).optional().nullable(),
  parentPhone: phoneSchema.optional().nullable(),
  emergencyContact: z.string().max(120).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  avatarUrl: z.string().max(500).optional().nullable(),
  status: z.nativeEnum(StudentStatus).optional(),
  branchId: z.string().trim().max(40).optional().nullable(),
});

const studentUpdateSchema = studentCreateSchema.partial();

/** Teacher can only see students enrolled in their own groups. */
function teacherScope(ctx: AuthContext): Record<string, unknown> | null {
  if (ctx.role === 'TEACHER' && ctx.teacherId) {
    return {
      enrollments: {
        some: { status: { in: ['ACTIVE', 'COMPLETED'] }, group: { teacherId: ctx.teacherId } },
      },
    };
  }
  if (ctx.role === 'TEACHER') return { id: 'none' };
  return null;
}

function paymentStatusFilter(paymentStatus: string) {
  const active = { status: 'ACTIVE' } as const;
  switch (paymentStatus) {
    case 'PAID':
      return {
        enrollments: {
          some: { ...active },
          none: { ...active, paidAmount: { lt: prisma.enrollment.fields.finalPrice } },
        },
      };
    case 'PARTIALLY_PAID':
      return {
        enrollments: {
          some: {
            ...active,
            paidAmount: { gt: 0, lt: prisma.enrollment.fields.finalPrice },
          },
        },
      };
    case 'UNPAID':
      return {
        enrollments: {
          some: { ...active },
          none: { paidAmount: { gt: 0 } },
        },
      };
    default:
      return {};
  }
}

function buildWhere(ctx: AuthContext, query: Record<string, unknown>) {
  const orgId = resolveOrganizationId(ctx, query.organizationId);
  const where: Record<string, unknown> = { organizationId: orgId, deletedAt: null };
  if (typeof query.status === 'string' && query.status) where.status = query.status;
  if (typeof query.courseId === 'string' && query.courseId) {
    where.enrollments = { some: { courseId: query.courseId } };
  }
  if (typeof query.groupId === 'string' && query.groupId) {
    where.enrollments = { some: { groupId: query.groupId } };
  }
  if (typeof query.paymentStatus === 'string' && query.paymentStatus) {
    Object.assign(where, paymentStatusFilter(query.paymentStatus));
  }
  if (typeof query.q === 'string' && query.q.trim()) {
    const q = query.q.trim();
    where.OR = [
      { fullName: { contains: q, mode: 'insensitive' } },
      { phone: { contains: q } },
      { phone2: { contains: q } },
      { id: q },
    ];
  }
  const ts = teacherScope(ctx);
  if (ts) where.AND = [...((where.AND as unknown[]) ?? []), ts];
  return where;
}

function summarizeEnrollments(
  enrollments: { finalPrice: unknown; paidAmount: unknown; status: string }[]
) {
  const active = enrollments.filter((e) => e.status === 'ACTIVE' || e.status === 'COMPLETED');
  const totalFinal = active.reduce((s, e) => s + Number(e.finalPrice), 0);
  const totalPaid = active.reduce((s, e) => s + Number(e.paidAmount), 0);
  return {
    totalFinal,
    totalPaid,
    totalDebt: Math.max(0, totalFinal - totalPaid),
    paymentStatus: paymentStatusOf(totalFinal, totalPaid),
  };
}

const studentInclude = {
  branch: { select: { id: true, name: true } },
  enrollments: {
    where: { status: { in: ['ACTIVE', 'COMPLETED'] as EnrollmentStatus[] } },
    include: {
      course: { select: { id: true, name: true } },
      group: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: 'desc' as const },
  },
};

// GET /api/students
studentsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const { page, limit, skip, take } = parsePagination(req.query);
    const where = buildWhere(ctx, req.query);
    addBranchFilter(where, req);
    const [total, students] = await Promise.all([
      prisma.student.count({ where }),
      prisma.student.findMany({
        where,
        include: studentInclude,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
    ]);
    ok(
      res,
      students.map((s) => ({
        ...s,
        ...summarizeEnrollments(s.enrollments),
      })),
      { meta: toMeta(total, page, limit) }
    );
  })
);

// GET /api/students/export
studentsRouter.get(
  '/export',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const where = buildWhere(ctx, req.query);
    addBranchFilter(where, req);
    const students = await prisma.student.findMany({
      where,
      include: studentInclude,
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    sendCsv(res, 'students', ['Name', 'Phone', 'Status', 'Courses', 'Payment status', 'Debt', 'Registered'], students.map((s) => {
      const sum = summarizeEnrollments(s.enrollments);
      return [
        s.fullName,
        s.phone,
        s.status,
        s.enrollments.map((e) => e.course?.name).filter(Boolean).join('; '),
        LABELS.PaymentStatus[sum.paymentStatus] ?? sum.paymentStatus,
        sum.totalDebt,
        s.createdAt.toISOString(),
      ];
    }));
  })
);

// POST /api/students
studentsRouter.post(
  '/',
  requirePermission('students.write'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = requireOrgId(ctx, req.query.organizationId);
    const input = studentCreateSchema.parse(req.body);
    if ((input.status ?? 'ACTIVE') === 'ACTIVE') await assertLimit(orgId, 'students');
    const branchId = branchForCreate(req, input.branchId);
    await assertBranch(orgId, branchId, req);
    const student = await prisma.student.create({
      data: {
        organizationId: orgId,
        branchId,
        fullName: input.fullName,
        phone: input.phone,
        phone2: input.phone2 || null,
        dob: input.dob ? parseDate(input.dob) : null,
        gender: input.gender,
        address: input.address || null,
        telegram: input.telegram || null,
        parentName: input.parentName || null,
        parentPhone: input.parentPhone || null,
        emergencyContact: input.emergencyContact || null,
        notes: input.notes || null,
        avatarUrl: input.avatarUrl || null,
        status: input.status,
      },
    });
    await logActivity(ctx, { action: 'student.created', entityType: 'Student', entityId: student.id }, req.ip ?? undefined);
    await notifyNewStudent(orgId, student.fullName, student.id);
    created(res, student, 'Student created');
  })
);

async function getOrgStudent(orgId: string | undefined, id: string) {
  const student = await prisma.student.findFirst({
    where: { id, organizationId: orgId, deletedAt: null },
  });
  if (!student) throw new NotFoundError('Student not found');
  return student;
}

// GET /api/students/:id — full profile bundle
studentsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const found = await getOrgStudent(orgId, req.params.id);
    assertBranchAccess(req, found.branchId);
    // Teachers: only students of their own groups, and no financial data.
    const ts = teacherScope(ctx);
    if (ts) {
      const visible = await prisma.student.count({ where: { id: req.params.id, AND: [ts] } });
      if (!visible) throw new NotFoundError('Student not found');
    }
    const canSeePayments = hasPermission(ctx, 'payments.read');

    const student = await prisma.student.findUnique({
      where: { id: req.params.id },
      include: {
        branch: { select: { id: true, name: true } },
        login: { select: { id: true, status: true, lastLoginAt: true } },
        enrollments: {
          include: {
            course: { select: { id: true, name: true } },
            group: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        payments: {
          where: canSeePayments ? undefined : { id: '__none__' },
          orderBy: { paidAt: 'desc' },
          take: 20,
          include: {
            enrollment: { include: { course: { select: { name: true } } } },
            createdBy: { select: { fullName: true } },
          },
        },
        studentNotes: {
          orderBy: { createdAt: 'desc' },
          include: { user: { select: { fullName: true } } },
        },
        _count: { select: { enrollments: true } },
      },
    });

    const attendance = await prisma.attendance.groupBy({
      by: ['status'],
      where: { studentId: req.params.id, organizationId: orgId },
      _count: { _all: true },
    });
    const attMap = new Map(attendance.map((a) => [a.status, a._count._all]));
    const totalLessons = attendance.reduce((s, a) => s + a._count._all, 0);
    const attended = (attMap.get('PRESENT') ?? 0) + (attMap.get('LATE') ?? 0);

    const activityLogs = await prisma.activityLog.findMany({
      where: { organizationId: orgId, entityType: 'Student', entityId: req.params.id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { user: { select: { fullName: true } } },
    });

    const summary = summarizeEnrollments(student!.enrollments);
    ok(res, {
      ...student,
      ...summary,
      attendanceStats: {
        total: totalLessons,
        present: attMap.get('PRESENT') ?? 0,
        late: attMap.get('LATE') ?? 0,
        absent: attMap.get('ABSENT') ?? 0,
        excused: attMap.get('EXCUSED') ?? 0,
        percentage: totalLessons === 0 ? 0 : Math.round((attended / totalLessons) * 100),
      },
      activity: activityLogs,
    });
  })
);

// PATCH /api/students/:id
studentsRouter.patch(
  '/:id',
  requirePermission('students.write'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const existing = await getOrgStudent(orgId, req.params.id);
    assertBranchAccess(req, existing.branchId);
    const input = studentUpdateSchema.parse(req.body);
    if (input.branchId) await assertBranch(existing.organizationId, input.branchId, req);
    const student = await prisma.student.update({
      where: { id: existing.id },
      data: {
        fullName: input.fullName,
        phone: input.phone,
        phone2: input.phone2 === undefined ? undefined : input.phone2 || null,
        dob: input.dob === undefined ? undefined : input.dob ? parseDate(input.dob) : null,
        gender: input.gender,
        address: input.address === undefined ? undefined : input.address || null,
        telegram: input.telegram === undefined ? undefined : input.telegram || null,
        parentName: input.parentName === undefined ? undefined : input.parentName || null,
        parentPhone: input.parentPhone === undefined ? undefined : input.parentPhone || null,
        emergencyContact: input.emergencyContact === undefined ? undefined : input.emergencyContact || null,
        notes: input.notes === undefined ? undefined : input.notes || null,
        avatarUrl: input.avatarUrl === undefined ? undefined : input.avatarUrl || null,
        status: input.status,
        branchId: input.branchId === undefined ? undefined : input.branchId || null,
      },
    });
    await logActivity(ctx, { action: 'student.updated', entityType: 'Student', entityId: student.id }, req.ip ?? undefined);
    ok(res, student, { message: 'Student updated' });
  })
);

// DELETE /api/students/:id
studentsRouter.delete(
  '/:id',
  requirePermission('students.delete'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const existing = await getOrgStudent(orgId, req.params.id);
    await prisma.student.update({
      where: { id: existing.id },
      data: { deletedAt: new Date(), status: 'LEFT' },
    });
    await logActivity(ctx, { action: 'student.deleted', entityType: 'Student', entityId: existing.id }, req.ip ?? undefined);
    ok(res, { deleted: true }, { message: 'Student deleted' });
  })
);

// POST /api/students/bulk
studentsRouter.post(
  '/bulk',
  requirePermission('students.write'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const input = z
      .object({
        ids: z.array(z.string().cuid()).min(1).max(200),
        action: z.enum(['status', 'delete']),
        status: z.nativeEnum(StudentStatus).optional(),
      })
      .parse(req.body);
    const scope: Record<string, unknown> = { organizationId: orgId, deletedAt: null, id: { in: input.ids } };
    addBranchFilter(scope, req);
    if (input.action === 'delete') {
      if (!hasPermission(ctx, 'students.delete')) throw new ForbiddenError('Missing permission: students.delete');
      const r = await prisma.student.updateMany({ where: scope, data: { deletedAt: new Date(), status: 'LEFT' } });
      await logActivity(ctx, { action: 'student.bulk_delete', entityType: 'Student', meta: { count: r.count } });
      return ok(res, { updated: r.count }, { message: `${r.count} students deleted` });
    }
    if (!input.status) throw new BadRequestError('status is required');
    const r = await prisma.student.updateMany({ where: scope, data: { status: input.status } });
    await logActivity(ctx, { action: 'student.bulk_status', entityType: 'Student', meta: { count: r.count, status: input.status } });
    ok(res, { updated: r.count }, { message: `${r.count} students updated` });
  })
);

// POST /api/students/:id/enrollments/:enrollmentId/transfer — the same place, in another group
studentsRouter.post(
  '/:id/enrollments/:enrollmentId/transfer',
  requirePermission('students.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const student = await getOrgStudent(orgId, req.params.id);
    assertBranchAccess(req, student.branchId);
    const { groupId } = z.object({ groupId: z.string().cuid() }).parse(req.body);
    const enrollment = await prisma.enrollment.findFirst({ where: { id: req.params.enrollmentId, studentId: student.id, status: 'ACTIVE' } });
    if (!enrollment) throw new NotFoundError('Enrollment not found');
    if (enrollment.groupId === groupId) throw new BadRequestError('The student is already in this group');
    const group = await prisma.group.findFirst({
      where: { id: groupId, organizationId: student.organizationId, deletedAt: null, status: { in: ['RECRUITING', 'ACTIVE'] } },
      include: { course: { select: { price: true } } },
    });
    if (!group) throw new NotFoundError('Group not found');
    assertBranchAccess(req, group.branchId);
    if (group.maxStudents !== null && (await prisma.enrollment.count({ where: { groupId: group.id, status: 'ACTIVE' } })) >= group.maxStudents) {
      throw new BadRequestError('Selected group is full');
    }

    // a trial place stays a trial only in a group that is still being collected
    const trial = enrollment.trial && group.status === 'RECRUITING';
    const otherCourse = group.courseId !== enrollment.courseId;
    // another course has its own price (and the old discount was agreed for the old one)
    const price = otherCourse ? Number(group.course.price) : Number(enrollment.price);
    const discount = otherCourse ? 0 : Number(enrollment.discount);
    await prisma.enrollment.update({
      where: { id: enrollment.id },
      data: { groupId: group.id, courseId: group.courseId, price, discount, trial, finalPrice: trial ? 0 : price - discount },
    });
    if (enrollment.trial && !trial) {
      await prisma.lead.updateMany({ where: { convertedStudentId: student.id, status: 'TRIAL' }, data: { status: 'ENROLLED' } });
    }
    await logActivity(req.user!, { action: 'student.transferred', entityType: 'Student', entityId: student.id, meta: { from: enrollment.groupId, to: group.id } }, req.ip ?? undefined);
    announceTransfer(student.id, enrollment.groupId, group.id);
    if (trial) await finishTrials({ groupId: group.id });
    ok(res, { groupId: group.id }, { message: 'Student moved to the group' });
  })
);

// POST /api/students/:id/notes
studentsRouter.post(
  '/:id/notes',
  requirePermission('students.notes'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const student = await getOrgStudent(orgId, req.params.id);
    const input = z.object({ content: z.string().trim().min(1).max(2000) }).parse(req.body);
    const note = await prisma.studentNote.create({
      data: {
        organizationId: student.organizationId,
        studentId: student.id,
        userId: req.user!.id,
        content: input.content,
      },
      include: { user: { select: { fullName: true } } },
    });
    created(res, note, 'Note added');
  })
);

// в”””””””””””””””””””””””””””””Ђ Enrollments в”””””””””””””””””””””””””””””Ђ

const enrollmentCreateSchema = z.object({
  courseId: z.string().cuid(),
  groupId: z.string().cuid().optional().nullable(),
  price: z.coerce.number().nonnegative().max(1_000_000_000),
  discount: z.coerce.number().nonnegative().max(1_000_000_000).default(0),
  startDate: z.string().datetime().optional(),
});

const enrollmentUpdateSchema = z.object({
  groupId: z.string().cuid().nullable().optional(),
  price: z.coerce.number().nonnegative().max(1_000_000_000).optional(),
  discount: z.coerce.number().nonnegative().max(1_000_000_000).optional(),
  endDate: z.string().datetime().nullable().optional(),
  status: z.nativeEnum(EnrollmentStatus).optional(),
});

async function validateEnrollmentRefs(orgId: string | undefined, courseId: string, groupId?: string | null) {
  const course = await prisma.course.findFirst({
    where: { id: courseId, organizationId: orgId, deletedAt: null },
  });
  if (!course) throw new NotFoundError('Course not found');
  if (groupId) {
    const group = await prisma.group.findFirst({
      where: { id: groupId, organizationId: orgId, deletedAt: null },
    });
    if (!group) throw new NotFoundError('Group not found');
    if (group.courseId !== courseId) throw new BadRequestError('Group belongs to a different course');
    if (group.maxStudents !== null) {
      const count = await prisma.enrollment.count({ where: { groupId, status: 'ACTIVE' } });
      if (count >= group.maxStudents) throw new ConflictError('Group is full');
    }
  }
}

/** One reminder of a kind to a student in this time. */
const REMIND_AGAIN_MS = 30 * 60 * 1000;
const remindSchema = z.object({ kind: z.enum(['debt', 'absent']), attendanceId: z.string().cuid().optional() });

/** Sends one student their reminder; throws with the reason when it cannot. */
async function remindStudent(req: Request, orgId: string, studentId: string, input: z.infer<typeof remindSchema>): Promise<number> {
    const student = await getOrgStudent(orgId, studentId);
    assertBranchAccess(req, student.branchId);

    let text: string;
    if (input.kind === 'debt') {
      if (!hasPermission(req.user!, 'debts.read')) throw new ForbiddenError('You do not have access to debts');
      const owing = await prisma.enrollment.findMany({
        where: { organizationId: orgId, studentId: student.id, status: 'ACTIVE' },
        select: { finalPrice: true, paidAmount: true, course: { select: { name: true } }, group: { select: { name: true } } },
      });
      const lines = owing.flatMap((e) => {
        const debt = Number(e.finalPrice) - Number(e.paidAmount);
        return debt > 0 ? [{ debt, name: e.group?.name ?? e.course.name }] : [];
      });
      if (!lines.length) throw new BadRequestError('This student has no debt');
      const money = (n: number) => `${new Intl.NumberFormat('ru-RU').format(n)} so‘m`;
      text = [
        '💳 <b>To‘lov eslatmasi</b>',
        `Hurmatli ${tgEscape(student.fullName)}, sizda to‘lanmagan summa bor:`,
        ...lines.map((l) => `• ${tgEscape(l.name)}: <b>${money(l.debt)}</b>`),
        'Iltimos, to‘lovni amalga oshiring.',
      ].join('\n');
    } else {
      const absence = await prisma.attendance.findFirst({
        where: { id: input.attendanceId ?? '', organizationId: orgId, studentId: student.id, status: 'ABSENT' },
        select: { lesson: { select: { date: true, startTime: true, endTime: true, group: { select: { name: true } } } } },
      });
      if (!absence) throw new NotFoundError('Missed lesson not found');
      text = [
        '📌 <b>Darsda qatnashmadingiz</b>',
        `Hurmatli ${tgEscape(student.fullName)},`,
        `<b>${tgEscape(absence.lesson.group.name)}</b> — ${formatSlot(absence.lesson)}`,
        'Sababini markazga ma’lum qiling.',
      ].join('\n');
    }

    if (!(await orgBotToken(orgId))) throw new BadRequestError('The Telegram bot is not connected');
    const accounts = await prisma.telegramAccount.findMany({ where: { organizationId: orgId, studentId: student.id }, select: { chatId: true } });
    const chats = [...new Set(accounts.map((a) => a.chatId.toString()))];
    if (!chats.length) throw new BadRequestError('The student has not connected the Telegram bot');

    const action = `student.reminded_${input.kind}`;
    const recent = await prisma.activityLog.findFirst({
      where: { organizationId: orgId, action, entityId: student.id, createdAt: { gte: new Date(Date.now() - REMIND_AGAIN_MS) } },
      select: { id: true },
    });
    if (recent) throw new BadRequestError('A reminder was already sent a short while ago');

    const sent = (await Promise.all(chats.map((chat) => sendTelegramMessage(orgId, chat, text)))).filter(Boolean).length;
    if (!sent) throw new BadRequestError('Telegram did not accept the message');
    await logActivity(req.user!, { action, entityType: 'Student', entityId: student.id }, req.ip ?? undefined);
    return sent;
}

// POST /api/students/:id/remind — the bot tells a student about their debt or a missed lesson.
studentsRouter.post(
  '/:id/remind',
  requirePermission('students.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const sent = await remindStudent(req, orgId, req.params.id, remindSchema.parse(req.body));
    ok(res, { sent }, { message: 'Reminder sent to the student' });
  })
);

const remindAllSchema = z.object({
  kind: z.enum(['debt', 'absent']),
  items: z.array(z.object({ studentId: z.string().cuid(), attendanceId: z.string().cuid().optional() })).min(1).max(200),
});

// POST /api/students/remind-all — the same for a whole list; whoever cannot be reached is counted, not an error.
studentsRouter.post(
  '/remind-all',
  requirePermission('students.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const { kind, items } = remindAllSchema.parse(req.body);
    if (!(await orgBotToken(orgId))) throw new BadRequestError('The Telegram bot is not connected');

    const result = { sent: 0, noBot: 0, skipped: 0 };
    for (const item of items) {
      try {
        await remindStudent(req, orgId, item.studentId, { kind, attendanceId: item.attendanceId });
        result.sent++;
        await new Promise((r) => setTimeout(r, 60)); // stay well under Telegram's ~30 msg/s
      } catch (err) {
        if (err instanceof Error && err.message === 'The student has not connected the Telegram bot') result.noBot++;
        else result.skipped++;
      }
    }
    ok(res, result);
  })
);

// POST /api/students/:id/enrollments
studentsRouter.post(
  '/:id/enrollments',
  requirePermission('students.write'),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const student = await getOrgStudent(orgId, req.params.id);
    const input = enrollmentCreateSchema.parse(req.body);
    await validateEnrollmentRefs(student.organizationId, input.courseId, input.groupId);

    const finalPrice = calcFinalPrice(input.price, input.discount);
    const enrollment = await prisma.enrollment.create({
      data: {
        organizationId: student.organizationId,
        studentId: student.id,
        courseId: input.courseId,
        groupId: input.groupId || null,
        startDate: input.startDate ? parseDate(input.startDate) : new Date(),
        price: input.price,
        discount: input.discount,
        finalPrice,
      },
      include: {
        course: { select: { id: true, name: true } },
        group: { select: { id: true, name: true } },
      },
    });
    await logActivity(
      ctx,
      { action: 'enrollment.created', entityType: 'Enrollment', entityId: enrollment.id, meta: { studentId: student.id } },
      req.ip ?? undefined
    );
    created(res, enrollment, 'Student enrolled');
  })
);

// Standalone enrollment router: PATCH/DELETE /api/enrollments/:id
export const enrollmentsRouter = Router();
enrollmentsRouter.use(requirePermission('students.write'));

enrollmentsRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const existing = await prisma.enrollment.findFirst({
      where: { id: req.params.id, organizationId: orgId },
    });
    if (!existing) throw new NotFoundError('Enrollment not found');
    const input = enrollmentUpdateSchema.parse(req.body);
    if (input.groupId) {
      await validateEnrollmentRefs(orgId, existing.courseId, input.groupId);
    }
    const price = input.price ?? Number(existing.price);
    const discount = input.discount ?? Number(existing.discount);
    const enrollment = await prisma.enrollment.update({
      where: { id: existing.id },
      data: {
        groupId: input.groupId === undefined ? undefined : input.groupId || null,
        price: input.price,
        discount: input.discount,
        finalPrice: input.price !== undefined || input.discount !== undefined ? calcFinalPrice(price, discount) : undefined,
        endDate: input.endDate === undefined ? undefined : input.endDate ? parseDate(input.endDate) : null,
        status: input.status,
      },
      include: {
        course: { select: { id: true, name: true } },
        group: { select: { id: true, name: true } },
      },
    });
    // Price/discount edits change the debt — keep before/after in the audit log.
    const priceChanged = input.price !== undefined || input.discount !== undefined;
    await logActivity(
      ctx,
      {
        action: 'enrollment.updated',
        entityType: 'Enrollment',
        entityId: enrollment.id,
        meta: priceChanged
          ? {
              before: { price: Number(existing.price), discount: Number(existing.discount), finalPrice: Number(existing.finalPrice) },
              after: { price, discount, finalPrice: calcFinalPrice(price, discount) },
            }
          : undefined,
      },
      req.ip ?? undefined
    );
    ok(res, enrollment, { message: 'Enrollment updated' });
  })
);

enrollmentsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const existing = await prisma.enrollment.findFirst({
      where: { id: req.params.id, organizationId: orgId },
    });
    if (!existing) throw new NotFoundError('Enrollment not found');
    const paymentCount = await prisma.payment.count({ where: { enrollmentId: existing.id, deletedAt: null } });
    if (paymentCount > 0) {
      throw new ConflictError('Cannot delete an enrollment that has payments. Cancel it instead.');
    }
    await prisma.attendance.deleteMany({ where: { enrollmentId: existing.id } });
    await prisma.enrollment.delete({ where: { id: existing.id } });
    await logActivity(ctx, { action: 'enrollment.deleted', entityType: 'Enrollment', entityId: existing.id }, req.ip ?? undefined);
    ok(res, { deleted: true }, { message: 'Enrollment deleted' });
  })
);

export { optionalDate };
