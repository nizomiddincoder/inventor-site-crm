import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { ok, asyncHandler, resolveOrganizationId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { addCalendarDays, calendarDay, percent, zonedInstant, zonedDayStart } from '@edu-crm/shared';
import { orgTimezone, orgToday } from '../../lib/org-time';
import { hasPermission } from '../../types';
import { branchAnd, branchScopeOf, branchSql, branchVia } from '../../lib/branch';
import { leadAndList } from '../../lib/lead-scope';

export const dashboardRouter = Router();
dashboardRouter.use(requirePermission('dashboard.read'));

function startOfDay(d = new Date()): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function rangeToFrom(range: string, from?: Date): Date {
  const today = startOfDay();
  switch (range) {
    case 'today':
      return today;
    case 'week':
      return new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
    case 'lastMonth': {
      const d = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      return d;
    }
    case 'month':
    default:
      return new Date(today.getFullYear(), today.getMonth(), 1);
  }
}

// GET /api/dashboard?range=today|week|month|lastMonth|custom&from&to
dashboardRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);

    const range = String(req.query.range ?? 'month');
    const from = req.query.from ? new Date(String(req.query.from)) : rangeToFrom(range);
    const to = req.query.to ? new Date(String(req.query.to)) : new Date();
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      return ok(res, { error: 'Invalid date range' }, { status: 400 });
    }

    const isTeacher = ctx.role === 'TEACHER' && ctx.teacherId;
    const canReadLeads = hasPermission(ctx, 'leads.read');
    const teacherGroupFilter = isTeacher ? { teacherId: ctx.teacherId } : {};
    // Super admins (no organization) get a global overview across all orgs.
    const orgSqlFilter = orgId
      ? Prisma.sql` AND "organizationId" = ${orgId}`
      : Prisma.empty;
    // Branch (filial) scope: students/leads/groups directly, payments/enrollments via the student, lessons via the group.
    const scope = branchScopeOf(req);
    const ownB = branchAnd(req);
    const viaStudent = branchVia(req, 'student');
    const viaGroup = branchVia(req, 'group');
    const studentSqlFilter = branchSql(scope);
    const viaStudentSql = scope
      ? Prisma.sql` AND "studentId" IN (SELECT "id" FROM "Student" WHERE TRUE${branchSql(scope)})`
      : Prisma.empty;

    const today = startOfDay();
    const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    // Lesson.date is a calendar day (UTC midnight) — "today" in the org's timezone.
    const lessonToday = await orgToday(orgId);
    const tz = await orgTimezone(orgId);

    const [
      totalStudents,
      activeStudents,
      newLeadsInRange,
      activeGroups,
      revenueTodayAgg,
      revenueMonthAgg,
      revenueRangeAgg,
      debtAgg,
      paidAgg,
      lessonsToday,
      revenueSeries,
      studentsSeries,
      leadFunnel,
      attendanceAgg,
      coursePopularity,
      upcomingLessons,
      recentPayments,
      recentLeads,
      topCoursesRaw,
      paymentsTodayCount,
      paymentsMonthCount,
      revenueDaily,
      revenueByMethod,
      debtorsRaw,
    ] = await Promise.all([
      prisma.student.count({ where: { organizationId: orgId, deletedAt: null, ...ownB } }),
      prisma.student.count({ where: { organizationId: orgId, deletedAt: null, status: 'ACTIVE', ...ownB } }),
      prisma.lead.count({ where: { organizationId: orgId, deletedAt: null, createdAt: { gte: from, lte: to }, ...ownB } }),
      prisma.group.count({ where: { organizationId: orgId, deletedAt: null, status: 'ACTIVE', ...teacherGroupFilter, ...ownB } }),
      prisma.payment.aggregate({ where: { organizationId: orgId, deletedAt: null, paidAt: { gte: today, lt: tomorrow }, ...viaStudent }, _sum: { amount: true } }),
      prisma.payment.aggregate({ where: { organizationId: orgId, deletedAt: null, paidAt: { gte: monthStart }, ...viaStudent }, _sum: { amount: true } }),
      prisma.payment.aggregate({ where: { organizationId: orgId, deletedAt: null, paidAt: { gte: from, lte: to }, ...viaStudent }, _sum: { amount: true } }),
      prisma.enrollment.aggregate({
        where: { organizationId: orgId, status: 'ACTIVE', finalPrice: { gt: 0 }, ...viaStudent },
        _sum: { finalPrice: true, paidAmount: true },
      }),
      prisma.payment.aggregate({ where: { organizationId: orgId, deletedAt: null, ...viaStudent }, _sum: { amount: true } }),
      prisma.lesson.count({
        where: {
          organizationId: orgId,
          date: lessonToday,
          status: { not: 'CANCELLED' },
          ...viaGroup,
          ...(isTeacher ? { teacherId: ctx.teacherId } : {}),
        },
      }),
      prisma.$queryRaw<{ bucket: Date; amount: bigint | number }[]>`
        SELECT date_trunc('month', "paidAt") AS bucket, SUM("amount"::float8) AS amount
        FROM "Payment"
        WHERE "deletedAt" IS NULL AND "paidAt" >= ${new Date(today.getFullYear(), today.getMonth() - 11, 1)}${orgSqlFilter}${viaStudentSql}
        GROUP BY 1 ORDER BY 1
      `,
      prisma.$queryRaw<{ bucket: Date; count: bigint | number }[]>`
        SELECT date_trunc('month', "createdAt") AS bucket, COUNT(*) AS count
        FROM "Student"
        WHERE "deletedAt" IS NULL AND "createdAt" >= ${new Date(today.getFullYear(), today.getMonth() - 11, 1)}${orgSqlFilter}${studentSqlFilter}
        GROUP BY 1 ORDER BY 1
      `,
      prisma.lead.groupBy({ by: ['status'], where: { organizationId: orgId, deletedAt: null, ...ownB }, _count: { _all: true } }),
      prisma.attendance.groupBy({
        by: ['status'],
        where: { organizationId: orgId, lesson: { date: { gte: new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000) }, ...teacherGroupFilter, ...viaGroup } },
        _count: { _all: true },
      }),
      prisma.enrollment.groupBy({
        by: ['courseId'],
        where: { organizationId: orgId, status: { in: ['ACTIVE', 'COMPLETED'] as never }, ...viaStudent },
        _count: { _all: true },
        orderBy: { _count: { courseId: 'desc' } },
        take: 5,
      }),
      prisma.lesson.findMany({
        where: {
          organizationId: orgId,
          date: { gte: lessonToday, lt: addCalendarDays(lessonToday, 7) },
          status: { not: 'CANCELLED' },
          ...viaGroup,
          ...(isTeacher ? { teacherId: ctx.teacherId } : {}),
        },
        include: {
          group: { include: { course: { select: { name: true } }, teacher: { select: { fullName: true } }, room: { select: { name: true } } } },
        },
        orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
        take: 8,
      }),
      prisma.payment.findMany({
        where: { organizationId: orgId, deletedAt: null, ...viaStudent },
        include: {
          student: { select: { fullName: true } },
          enrollment: { include: { course: { select: { name: true } } } },
        },
        orderBy: { paidAt: 'desc' },
        take: 5,
      }),
      prisma.lead.findMany({
        where: { organizationId: orgId, deletedAt: null, ...ownB },
        include: { course: { select: { name: true } }, assignedTo: { select: { fullName: true } } },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      prisma.course.findMany({
        where: { organizationId: orgId, deletedAt: null },
        include: { _count: { select: { enrollments: { where: { status: { in: ['ACTIVE', 'COMPLETED'] as never }, ...viaStudent } } } } },
        orderBy: { enrollments: { _count: 'desc' } },
        take: 5,
      }),
      prisma.payment.count({ where: { organizationId: orgId, deletedAt: null, paidAt: { gte: today, lt: tomorrow }, ...viaStudent } }),
      prisma.payment.count({ where: { organizationId: orgId, deletedAt: null, paidAt: { gte: monthStart }, ...viaStudent } }),
      // Last 7 calendar days (org timezone) for the weekly revenue chart.
      prisma.$queryRaw<{ day: string; amount: number }[]>`
        SELECT to_char(("paidAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS day, SUM("amount"::float8) AS amount
        FROM "Payment"
        WHERE "deletedAt" IS NULL AND "paidAt" >= ${new Date(Date.now() - 8 * 24 * 60 * 60 * 1000)}${orgSqlFilter}${viaStudentSql}
        GROUP BY 1
      `,
      prisma.payment.groupBy({
        by: ['method'],
        where: { organizationId: orgId, deletedAt: null, paidAt: { gte: monthStart }, ...viaStudent },
        _sum: { amount: true },
      }),
      prisma.$queryRaw<{ count: bigint | number }[]>`
        SELECT COUNT(*) AS count FROM "Enrollment"
        WHERE "status" = 'ACTIVE' AND "finalPrice" > "paidAmount"${orgSqlFilter}${viaStudentSql}
      `,
    ]);

    // ── Students by status, income vs expenses, rooms ──
    const canSeeIncome = hasPermission(ctx, 'payments.read');
    const canSeeExpenses = hasPermission(ctx, 'expenses.read') && canSeeIncome;
    const canSeeSalary = hasPermission(ctx, 'teachers.salary');
    const canSeeRooms = hasPermission(ctx, 'groups.read');
    // The trend covers 6 months; also reach back 8 days so the weekly view has its expenses.
    const trendStart = new Date(Math.min(new Date(today.getFullYear(), today.getMonth() - 5, 1).getTime(), Date.now() - 8 * 24 * 60 * 60 * 1000));
    // Expenses follow their own branch rule: restricted staff see only their branches (not center-wide rows).
    const expenseWhere: Record<string, unknown> = {
      organizationId: orgId,
      deletedAt: null,
      ...(scope ? { branchId: { in: scope.ids } } : {}),
      ...(canSeeSalary ? {} : { payeeType: { notIn: ['TEACHER', 'STAFF'] }, category: { isSalary: false } }),
    };

    // Other income (not student payments) follows the expense branch rule.
    const otherIncomeWhere = { organizationId: orgId, deletedAt: null, ...(scope ? { branchId: { in: scope.ids } } : {}) };

    const [studentStatus, newStudentsMonth, expenseMonthAgg, expenseRows, incomeRows, otherIncomeRows, rooms, roomLessonsToday] = await Promise.all([
      prisma.student.groupBy({ by: ['status'], where: { organizationId: orgId, deletedAt: null, ...ownB }, _count: { _all: true } }),
      prisma.student.count({ where: { organizationId: orgId, deletedAt: null, createdAt: { gte: monthStart }, ...ownB } }),
      canSeeExpenses
        ? prisma.expense.aggregate({ where: { ...expenseWhere, paidAt: { gte: monthStart } }, _sum: { amount: true } })
        : Promise.resolve(null),
      canSeeExpenses
        ? prisma.expense.findMany({ where: { ...expenseWhere, paidAt: { gte: trendStart } }, select: { amount: true, paidAt: true } })
        : Promise.resolve([]),
      canSeeIncome
        ? prisma.payment.findMany({ where: { organizationId: orgId, deletedAt: null, paidAt: { gte: trendStart }, ...viaStudent }, select: { amount: true, paidAt: true } })
        : Promise.resolve([]),
      canSeeIncome
        ? prisma.income.findMany({ where: { ...otherIncomeWhere, paidAt: { gte: trendStart } }, select: { amount: true, paidAt: true } })
        : Promise.resolve([]),
      canSeeRooms
        ? prisma.room.findMany({
            where: { organizationId: orgId, ...ownB },
            include: {
              groups: {
                where: { deletedAt: null, status: { in: ['ACTIVE', 'RECRUITING'] }, ...teacherGroupFilter },
                select: {
                  id: true,
                  name: true,
                  color: true,
                  days: true,
                  startTime: true,
                  endTime: true,
                  status: true,
                  course: { select: { name: true } },
                  teacher: { select: { id: true, fullName: true } },
                  _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } },
                },
                orderBy: { startTime: 'asc' },
              },
            },
            orderBy: { name: 'asc' },
          })
        : Promise.resolve([]),
      canSeeRooms
        ? prisma.lesson.findMany({
            where: { organizationId: orgId, date: lessonToday, status: { not: 'CANCELLED' }, roomId: { not: null }, ...viaGroup, ...(isTeacher ? { teacherId: ctx.teacherId } : {}) },
            select: { roomId: true, startTime: true, endTime: true, group: { select: { id: true, name: true } } },
            orderBy: { startTime: 'asc' },
          })
        : Promise.resolve([]),
    ]);

    const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const financeByMonth = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(today.getFullYear(), today.getMonth() - 5 + i, 1);
      return { month: monthKey(d), income: 0, expense: 0 };
    });
    const financeIdx = new Map(financeByMonth.map((m, i) => [m.month, i]));
    for (const p of [...incomeRows, ...otherIncomeRows]) {
      const i = financeIdx.get(monthKey(p.paidAt));
      if (i !== undefined) financeByMonth[i].income += Number(p.amount);
    }
    for (const e of expenseRows) {
      const i = financeIdx.get(monthKey(e.paidAt));
      if (i !== undefined) financeByMonth[i].expense += Number(e.amount);
    }

    // Last 7 calendar days (org timezone): income from the revenue query, expenses bucketed here.
    const tzDay = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    const expenseByDayMap = new Map<string, number>();
    for (const e of expenseRows) {
      const k = tzDay.format(e.paidAt);
      expenseByDayMap.set(k, (expenseByDayMap.get(k) ?? 0) + Number(e.amount));
    }
    const otherIncomeByDay = new Map<string, number>();
    let otherIncomeMonth = 0;
    for (const r of otherIncomeRows) {
      const k = tzDay.format(r.paidAt);
      otherIncomeByDay.set(k, (otherIncomeByDay.get(k) ?? 0) + Number(r.amount));
      if (r.paidAt >= monthStart) otherIncomeMonth += Number(r.amount);
    }
    const financeByDay = Array.from({ length: 7 }, (_, i) => {
      const day = calendarDay(tz, i - 6).toISOString().slice(0, 10);
      return {
        day,
        income: Number(revenueDaily.find((r) => r.day === day)?.amount ?? 0) + (otherIncomeByDay.get(day) ?? 0),
        expense: expenseByDayMap.get(day) ?? 0,
      };
    });

    // "Now" in the organization's timezone, to tell which rooms are busy at this moment.
    const nowHm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());

    const fillMonths = (rows: { bucket: Date; amount?: bigint | number; count?: bigint | number }[], key: 'amount' | 'count') => {
      const map = new Map(rows.map((r) => [r.bucket.toISOString().slice(0, 7), key === 'amount' ? Number(r.amount ?? 0) : Number(r.count ?? 0)]));
      const out: { month: string; value: number }[] = [];
      for (let i = 11; i >= 0; i--) {
        const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
        const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        out.push({ month: k, value: map.get(k) ?? 0 });
      }
      return out;
    };

    const funnelMap = new Map(leadFunnel.map((f) => [f.status, f._count._all]));
    const totalLeads = leadFunnel.reduce((s, f) => s + f._count._all, 0);
    const enrolledLeads = funnelMap.get('ENROLLED') ?? 0;

    const attTotal = attendanceAgg.reduce((s, a) => s + a._count._all, 0);
    const attPresent = attendanceAgg.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').reduce((s, a) => s + a._count._all, 0);

    const canSeeMoney = hasPermission(ctx, 'payments.read');
    const canSeeDebts = hasPermission(ctx, 'debts.read');
    const money = (n: number) => (canSeeMoney ? n : 0);
    const debt = (n: number) => (canSeeDebts ? n : 0);

    ok(res, {
      // Roles without payments.read (operator: has it; call center / teacher: not) get no revenue.
      access: { money: canSeeMoney, debts: canSeeDebts },
      kpis: {
        totalStudents,
        activeStudents,
        newLeads: newLeadsInRange,
        activeGroups,
        revenueToday: money(Number(revenueTodayAgg._sum.amount ?? 0)),
        revenueMonth: money(Number(revenueMonthAgg._sum.amount ?? 0)),
        revenueRange: money(Number(revenueRangeAgg._sum.amount ?? 0)),
        totalDebt: debt(Math.max(0, Number(debtAgg._sum.finalPrice ?? 0) - Number(debtAgg._sum.paidAmount ?? 0))),
        totalRevenue: money(Number(paidAgg._sum.amount ?? 0)),
        lessonsToday,
        paymentsToday: money(paymentsTodayCount),
        paymentsMonth: money(paymentsMonthCount),
        debtorsCount: debt(Number(debtorsRaw[0]?.count ?? 0)),
      },
      charts: {
        revenueByMonth: canSeeMoney ? fillMonths(revenueSeries, 'amount') : [],
        revenueByDay: Array.from({ length: 7 }, (_, i) => {
          const day = calendarDay(tz, i - 6).toISOString().slice(0, 10);
          const row = revenueDaily.find((r) => r.day === day);
          return { day, value: money(Number(row?.amount ?? 0)) };
        }),
        revenueByMethod: (canSeeMoney ? revenueByMethod : []).map((m) => ({ method: m.method, amount: Number(m._sum.amount ?? 0) })),
        newStudentsByMonth: fillMonths(studentsSeries, 'count'),
        leadFunnel: {
          NEW: funnelMap.get('NEW') ?? 0,
          CONTACTED: funnelMap.get('CONTACTED') ?? 0,
          INTERESTED: funnelMap.get('INTERESTED') ?? 0,
          TRIAL: funnelMap.get('TRIAL') ?? 0,
          NEGOTIATION: funnelMap.get('NEGOTIATION') ?? 0,
          ENROLLED: enrolledLeads,
          LOST: funnelMap.get('LOST') ?? 0,
        },
        conversionRate: percent(enrolledLeads, totalLeads),
        attendanceRate: percent(attPresent, attTotal),
        coursePopularity: coursePopularity.map((c) => ({ courseId: c.courseId, enrollments: c._count._all })),
      },
      lists: {
        upcomingLessons: upcomingLessons.map((l) => ({
          id: l.id,
          date: l.date,
          startTime: l.startTime,
          endTime: l.endTime,
          groupName: l.group.name,
          courseName: l.group.course?.name,
          teacherName: l.group.teacher?.fullName,
          roomName: l.group.room?.name,
        })),
        recentPayments: (canSeeMoney ? recentPayments : []).map((p) => ({
          id: p.id,
          amount: Number(p.amount),
          method: p.method,
          paidAt: p.paidAt,
          studentName: p.student.fullName,
          courseName: p.enrollment.course?.name,
        })),
        // Lead contacts only for roles that may read leads (not cashiers).
        recentLeads: (canReadLeads ? recentLeads : []).map((l) => ({
          id: l.id,
          fullName: l.fullName,
          phone: l.phone,
          status: l.status,
          source: l.source,
          courseName: l.course?.name,
          managerName: l.assignedTo?.fullName,
          createdAt: l.createdAt,
        })),
        topCourses: topCoursesRaw.map((c) => ({
          id: c.id,
          name: c.name,
          enrollments: c._count.enrollments,
        })),
        rooms: rooms.map((r) => {
          const roomToday = roomLessonsToday.filter((l) => l.roomId === r.id);
          const now = roomToday.find((l) => l.startTime <= nowHm && nowHm < l.endTime);
          const next = roomToday.find((l) => l.startTime > nowHm);
          const teachers = new Map<string, string>();
          for (const g of r.groups) if (g.teacher) teachers.set(g.teacher.id, g.teacher.fullName);
          return {
            id: r.id,
            name: r.name,
            capacity: r.capacity,
            students: r.groups.reduce((s, g) => s + g._count.enrollments, 0),
            teachers: [...teachers.values()],
            groups: r.groups.map((g) => ({
              id: g.id,
              name: g.name,
              color: g.color,
              courseName: g.course?.name,
              teacherName: g.teacher?.fullName,
              students: g._count.enrollments,
              days: g.days,
              startTime: g.startTime,
              endTime: g.endTime,
            })),
            lessonsToday: roomToday.length,
            now: now ? { groupId: now.group.id, groupName: now.group.name, startTime: now.startTime, endTime: now.endTime } : null,
            next: next ? { groupName: next.group.name, startTime: next.startTime } : null,
          };
        }),
      },
      students: {
        byStatus: Object.fromEntries(studentStatus.map((s) => [s.status, s._count._all])),
        newThisMonth: newStudentsMonth,
      },
      // Income = student payments + other income; expenses only with expenses.read (else null).
      finance: canSeeIncome
        ? {
            incomeMonth: Number(revenueMonthAgg._sum.amount ?? 0) + otherIncomeMonth,
            expenseMonth: canSeeExpenses ? Number(expenseMonthAgg?._sum.amount ?? 0) : null,
            byMonth: financeByMonth,
            byDay: financeByDay,
          }
        : null,
    });
  })
);


/** Longest list a card of the Operator dashboard shows. */
const LIST_LIMIT = 50;
/** "Absent" = missed a lesson within this many calendar days, today included. */
const ABSENT_DAYS = 7;

// GET /api/dashboard/operator — students, leads and the people to call today.
dashboardRouter.get(
  '/operator',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    if (!orgId) return ok(res, { error: 'Organization required' }, { status: 400 });

    const ownB = branchAnd(req);
    const viaStudent = branchVia(req, 'student');
    const viaGroup = branchVia(req, 'group');
    const canLeads = hasPermission(ctx, 'leads.read');
    const canDebts = hasPermission(ctx, 'debts.read');
    const canAttendance = hasPermission(ctx, 'attendance.read');

    const tz = await orgTimezone(orgId);
    const today = await orgToday(orgId);
    // nextContactAt is a timestamp: "due today" ends at the org's next local midnight.
    const todayEnd = zonedDayStart(tz, 1);

    // Operators: only their own + unassigned leads (lib/lead-scope.ts).
  const leadWhere = { organizationId: orgId, deletedAt: null, AND: leadAndList(req, ownB) };
    // To call: not called yet (NEW), or a follow-up that is due today or overdue.
    const callWhere = {
      organizationId: orgId,
      deletedAt: null,
      status: { notIn: ['ENROLLED', 'LOST'] as ('ENROLLED' | 'LOST')[] },
      AND: [
        ...(((ownB as { AND?: object[] }).AND ?? []) as object[]),
        { OR: [{ status: 'NEW' as const }, { nextContactAt: { lt: todayEnd } }] },
      ],
    };

    const [studentsActive, studentsFrozen, leadsTotal, callsTotal, calls, leads, debts, absences] = await Promise.all([
      prisma.student.count({ where: { organizationId: orgId, deletedAt: null, status: 'ACTIVE', ...ownB } }),
      prisma.student.count({ where: { organizationId: orgId, deletedAt: null, status: 'FROZEN', ...ownB } }),
      canLeads ? prisma.lead.count({ where: leadWhere }) : 0,
      canLeads ? prisma.lead.count({ where: callWhere }) : 0,
      canLeads
        ? prisma.lead.findMany({
            where: callWhere,
            select: { id: true, fullName: true, phone: true, status: true, nextContactAt: true, course: { select: { name: true } } },
            orderBy: [{ nextContactAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
            take: LIST_LIMIT,
          })
        : [],
      canLeads
        ? prisma.lead.findMany({
            where: leadWhere,
            select: { id: true, fullName: true, phone: true, status: true, createdAt: true, course: { select: { name: true } } },
            orderBy: { createdAt: 'desc' },
            take: LIST_LIMIT,
          })
        : [],
      canDebts
        ? prisma.enrollment.findMany({
            where: {
              organizationId: orgId,
              status: 'ACTIVE',
              finalPrice: { gt: 0 },
              paidAmount: { lt: prisma.enrollment.fields.finalPrice },
              student: { deletedAt: null },
              AND: [viaStudent],
            },
            select: { finalPrice: true, paidAmount: true, student: { select: { id: true, fullName: true, phone: true } } },
          })
        : [],
      canAttendance
        ? prisma.attendance.findMany({
            where: {
              organizationId: orgId,
              status: 'ABSENT',
              student: { deletedAt: null },
              lesson: { date: { gte: addCalendarDays(today, 1 - ABSENT_DAYS), lte: today }, ...viaGroup },
            },
            select: {
              student: { select: { id: true, fullName: true, phone: true, parentPhone: true } },
              lesson: { select: { date: true, group: { select: { name: true } } } },
            },
            orderBy: { lesson: { date: 'desc' } },
          })
        : [],
    ]);

    // One row per student: a student may owe for several courses or miss several lessons.
    const debtors = new Map<string, { id: string; fullName: string; phone: string; debt: number }>();
    for (const e of debts) {
      const row = debtors.get(e.student.id) ?? { ...e.student, debt: 0 };
      row.debt += Number(e.finalPrice) - Number(e.paidAmount);
      debtors.set(row.id, row);
    }
    const absent = new Map<string, { id: string; fullName: string; phone: string; parentPhone: string | null; missed: number; lastDate: Date; group: string }>();
    for (const a of absences) {
      // newest first, so the first row seen holds the last missed lesson
      const row = absent.get(a.student.id) ?? { ...a.student, missed: 0, lastDate: a.lesson.date, group: a.lesson.group.name };
      row.missed += 1;
      absent.set(row.id, row);
    }

    ok(res, {
      students: { total: studentsActive, frozen: studentsFrozen },
      leads: { total: leadsTotal, items: leads },
      calls: { total: callsTotal, items: calls },
      debtors: {
        total: debtors.size,
        sum: [...debtors.values()].reduce((s, d) => s + d.debt, 0),
        items: [...debtors.values()].sort((a, b) => b.debt - a.debt).slice(0, LIST_LIMIT),
      },
      absent: { days: ABSENT_DAYS, total: absent.size, items: [...absent.values()].slice(0, LIST_LIMIT) },
    });
  })
);

const toMin = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

// GET /api/dashboard/rahbar — the owner's five headline cards with their drill-downs.
dashboardRouter.get(
  '/rahbar',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    if (!orgId) return ok(res, { error: 'Organization required' }, { status: 400 });

    const scope = branchScopeOf(req);
    const ownB = branchAnd(req);
    const viaStudent = branchVia(req, 'student');
    const OPEN_GROUP = ['RECRUITING', 'ACTIVE'] as const;

    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { workStart: true, workEnd: true, lessonMinutes: true },
    });
    const workStart = org?.workStart ?? '09:00';
    const workEnd = org?.workEnd ?? '21:00';
    const lessonMinutes = org?.lessonMinutes ?? 120;
    const slotsPerDay = Math.max(1, Math.floor((toMin(workEnd) - toMin(workStart)) / lessonMinutes));

    const [rooms, studentsActive, studentsFrozen, enrollGroups, leadsByStatus, courses, openGroups, teachers] = await Promise.all([
      prisma.room.findMany({ where: { organizationId: orgId, ...ownB }, select: { id: true, name: true, capacity: true } }),
      prisma.student.count({ where: { organizationId: orgId, deletedAt: null, status: 'ACTIVE', ...ownB } }),
      prisma.student.count({ where: { organizationId: orgId, deletedAt: null, status: 'FROZEN', ...ownB } }),
      prisma.enrollment.groupBy({
        by: ['groupId'],
        where: { organizationId: orgId, status: 'ACTIVE', groupId: { not: null }, student: { deletedAt: null, status: 'ACTIVE' }, ...viaStudent },
        _count: { _all: true },
      }),
      prisma.lead.groupBy({ by: ['status'], where: { organizationId: orgId, deletedAt: null, ...ownB }, _count: { _all: true } }),
      prisma.course.findMany({
        where: { organizationId: orgId, deletedAt: null },
        select: { id: true, name: true, status: true, _count: { select: { groups: { where: { deletedAt: null, status: { in: [...OPEN_GROUP] }, ...ownB } } } } },
        orderBy: { name: 'asc' },
      }),
      prisma.group.findMany({
        where: { organizationId: orgId, deletedAt: null, status: { in: [...OPEN_GROUP] }, ...ownB },
        select: { id: true, name: true, color: true, status: true, maxStudents: true, course: { select: { name: true } }, teacher: { select: { fullName: true } } },
        orderBy: { name: 'asc' },
      }),
      prisma.teacher.findMany({
        where: {
          organizationId: orgId,
          deletedAt: null,
          status: 'ACTIVE',
          // without a pick, teachers not tied to any branch are everybody's, like other shared records
          ...(scope
            ? scope.includeUnassigned
              ? { OR: [{ branches: { some: { branchId: { in: scope.ids } } } }, { branches: { none: {} } }] }
              : { branches: { some: { branchId: { in: scope.ids } } } }
            : {}),
        },
        select: {
          id: true,
          fullName: true,
          specialization: true,
          groups: { where: { deletedAt: null, status: { in: [...OPEN_GROUP] } }, select: { id: true, course: { select: { name: true } } } },
        },
        orderBy: { fullName: 'asc' },
      }),
    ]);

    // ── Capacity: seats per lesson slot × slots per day; one group fits one room per slot
    const seats = rooms.reduce((sum, r) => sum + (r.capacity ?? 0) * slotsPerDay, 0);
    const maxGroups = rooms.length * slotsPerDay;
    const roomsWithoutCapacity = rooms.filter((r) => !r.capacity).length;

    // ── Students by group
    const perGroup = new Map(enrollGroups.map((e) => [e.groupId as string, e._count._all]));
    const groupRows = openGroups.map((g) => ({
      id: g.id,
      name: g.name,
      color: g.color,
      course: g.course.name,
      teacher: g.teacher?.fullName ?? null,
      status: g.status,
      students: perGroup.get(g.id) ?? 0,
      max: g.maxStudents,
    }));

    // ── Leads: how many more are needed to fill the free seats
    const byStatus: Record<string, number> = {};
    for (const l of leadsByStatus) byStatus[l.status] = l._count._all;
    const leadsTotal = Object.values(byStatus).reduce((a, b) => a + b, 0);
    const enrolled = byStatus.ENROLLED ?? 0;
    const inProgress = leadsTotal - enrolled - (byStatus.LOST ?? 0);
    const conversion = leadsTotal >= 10 && enrolled > 0 ? enrolled / leadsTotal : 0.3;
    const freeSeats = Math.max(0, seats - studentsActive);
    const leadsNeeded = seats > 0 ? Math.ceil(freeSeats / conversion) : 0;

    // ── Money: the main cash desk (all time) and this month's income / expenses
    const ctxUser = req.user!;
    const canMoney = hasPermission(ctxUser, 'payments.read');
    const canExpenses = canMoney && hasPermission(ctxUser, 'expenses.read');
    const canSalary = hasPermission(ctxUser, 'teachers.salary');
    const monthFrom = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const branchOnly = scope ? { branchId: { in: scope.ids } } : {};
    const payWhere = { organizationId: orgId, deletedAt: null, ...viaStudent };
    const incWhere = { organizationId: orgId, deletedAt: null, ...branchOnly };
    const expWhere = {
      organizationId: orgId,
      deletedAt: null,
      ...branchOnly,
      ...(canSalary ? {} : { payeeType: { notIn: ['TEACHER', 'STAFF'] as ('TEACHER' | 'STAFF')[] }, category: { isSalary: false } }),
    };
    const num = (v: unknown) => Number(v ?? 0);
    type MethodSum = { method: string; _sum: { amount: unknown } };
    const methodMap = (rows: MethodSum[]) => new Map(rows.map((r) => [r.method, num(r._sum.amount)]));

    type ExpenseCat = { id: string; name: string; color: string | null; amount: number };
    type FinanceOut = {
      balance: number;
      byMethod: { method: string; amount: number }[];
      income: { month: number; students: number; other: number; bySource: { source: string; amount: number }[] };
      expense: { month: number; byCategory: ExpenseCat[] } | null;
    };
    let finance = null as FinanceOut | null;

    if (canMoney) {
      const [payAll, incAll, expAll, payMonth, incMonthBySource, expMonthByCat] = await Promise.all([
        prisma.payment.groupBy({ by: ['method'], where: payWhere, _sum: { amount: true } }),
        prisma.income.groupBy({ by: ['method'], where: incWhere, _sum: { amount: true } }),
        canExpenses ? prisma.expense.groupBy({ by: ['method'], where: expWhere, _sum: { amount: true } }) : Promise.resolve([] as MethodSum[]),
        prisma.payment.aggregate({ where: { ...payWhere, paidAt: { gte: monthFrom } }, _sum: { amount: true } }),
        prisma.income.groupBy({ by: ['source'], where: { ...incWhere, paidAt: { gte: monthFrom } }, _sum: { amount: true } }),
        canExpenses
          ? prisma.expense.groupBy({ by: ['categoryId'], where: { ...expWhere, paidAt: { gte: monthFrom } }, _sum: { amount: true } })
          : Promise.resolve([] as { categoryId: string; _sum: { amount: unknown } }[]),
      ]);

      const pm = methodMap(payAll as MethodSum[]);
      const im = methodMap(incAll as MethodSum[]);
      const em = methodMap(expAll as MethodSum[]);
      const methods = ['CASH', 'CARD', 'TRANSFER', 'OTHER'];
      const byMethod = methods.map((m) => ({ method: m, amount: (pm.get(m) ?? 0) + (im.get(m) ?? 0) - (em.get(m) ?? 0) }));
      const balance = byMethod.reduce((s, m) => s + m.amount, 0);

      const studentsMonth = num(payMonth._sum.amount);
      const otherBySource = incMonthBySource
        .map((r) => ({ source: r.source, amount: num(r._sum.amount) }))
        .filter((r) => r.amount > 0)
        .sort((a, b) => b.amount - a.amount);
      const otherMonth = otherBySource.reduce((s, r) => s + r.amount, 0);

      let expense: FinanceOut['expense'] = null;
      if (canExpenses) {
        const cats = await prisma.expenseCategory.findMany({
          where: { id: { in: expMonthByCat.map((r) => r.categoryId) } },
          select: { id: true, name: true, color: true },
        });
        const catMap = new Map(cats.map((c) => [c.id, c]));
        const byCategory = expMonthByCat
          .map((r) => ({
            id: r.categoryId,
            name: catMap.get(r.categoryId)?.name ?? '—',
            color: catMap.get(r.categoryId)?.color ?? null,
            amount: num(r._sum.amount),
          }))
          .filter((r) => r.amount > 0)
          .sort((a, b) => b.amount - a.amount);
        expense = { month: byCategory.reduce((s, r) => s + r.amount, 0), byCategory };
      }

      finance = {
        balance,
        byMethod,
        income: { month: studentsMonth + otherMonth, students: studentsMonth, other: otherMonth, bySource: otherBySource },
        expense,
      };
    }

    ok(res, {
      finance,
      work: { start: workStart, end: workEnd, lessonMinutes, slotsPerDay },
      students: {
        total: studentsActive,
        frozen: studentsFrozen,
        capacity: seats,
        percent: seats > 0 ? Math.min(100, Math.round((studentsActive / seats) * 100)) : 0,
        freeSeats,
        rooms: rooms.length,
        roomsWithoutCapacity,
        groups: groupRows,
      },
      leads: {
        total: leadsTotal,
        byStatus,
        inProgress,
        conversionPercent: Math.round(conversion * 100),
        needed: leadsNeeded,
        toFind: Math.max(0, leadsNeeded - inProgress),
        percent: leadsNeeded > 0 ? Math.min(100, Math.round((inProgress / leadsNeeded) * 100)) : seats > 0 ? 100 : 0,
      },
      courses: {
        total: courses.length,
        active: courses.filter((c) => c.status === 'ACTIVE').length,
        items: courses.map((c) => ({ id: c.id, name: c.name, status: c.status, groups: c._count.groups })),
      },
      groups: {
        total: groupRows.length,
        recruiting: groupRows.filter((g) => g.status === 'RECRUITING').length,
        active: groupRows.filter((g) => g.status === 'ACTIVE').length,
        maxGroups,
        percent: maxGroups > 0 ? Math.min(100, Math.round((groupRows.length / maxGroups) * 100)) : 0,
        items: groupRows,
      },
      teachers: {
        total: teachers.length,
        items: teachers.map((t) => ({
          id: t.id,
          fullName: t.fullName,
          subjects: t.specialization ? [t.specialization] : [...new Set(t.groups.map((g) => g.course.name))],
          groups: t.groups.length,
        })),
      },
    });
  })
);

// GET /api/dashboard/admin — what a branch Admin has to act on: courses that are
// ending or should be opened, and how the incoming enquiries are being answered.
dashboardRouter.get(
  '/admin',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    if (!orgId) return ok(res, { error: 'Organization required' }, { status: 400 });

    const ownB = branchAnd(req);
    const now = new Date();
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    // Operators: only their own + unassigned leads (lib/lead-scope.ts).
  const leadWhere = { organizationId: orgId, deletedAt: null, AND: leadAndList(req, ownB) };
    const openLead = { status: { notIn: ['ENROLLED', 'LOST'] as ('ENROLLED' | 'LOST')[] } };

    const [groups, courses, demand, monthBySource, todayBySource, waitingBySource, clientToday] = await Promise.all([
      prisma.group.findMany({
        where: { organizationId: orgId, deletedAt: null, status: { in: ['RECRUITING', 'ACTIVE'] }, ...ownB },
        select: {
          id: true, name: true, color: true, status: true, startDate: true, endDate: true, maxStudents: true, courseId: true,
          course: { select: { name: true, durationMonths: true } },
          teacher: { select: { fullName: true } },
          _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } },
        },
      }),
      prisma.course.findMany({ where: { organizationId: orgId, deletedAt: null, status: 'ACTIVE' }, select: { id: true, name: true } }),
      prisma.lead.groupBy({ by: ['courseId'], where: { ...leadWhere, ...openLead, courseId: { not: null } }, _count: { _all: true } }),
      prisma.lead.groupBy({ by: ['source'], where: { ...leadWhere, createdAt: { gte: monthStart } }, _count: { _all: true } }),
      prisma.lead.groupBy({ by: ['source'], where: { ...leadWhere, createdAt: { gte: dayStart } }, _count: { _all: true } }),
      prisma.lead.groupBy({ by: ['source'], where: { ...leadWhere, awaitingResponseSince: { not: null } }, _count: { _all: true } }),
      prisma.leadActivity.count({ where: { type: 'CLIENT', createdAt: { gte: dayStart }, lead: leadWhere } }),
    ]);

    // a group's end is its own date, or its start plus the length of the course
    const endOf = (g: (typeof groups)[number]) => {
      if (g.endDate) return g.endDate;
      if (!g.course.durationMonths) return null;
      const end = new Date(g.startDate);
      end.setMonth(end.getMonth() + g.course.durationMonths);
      return end;
    };
    const row = (g: (typeof groups)[number]) => ({
      id: g.id, name: g.name, color: g.color, course: g.course.name, teacher: g.teacher?.fullName ?? null,
      students: g._count.enrollments, max: g.maxStudents,
    });
    const ending = groups
      .filter((g) => g.status === 'ACTIVE')
      .flatMap((g) => {
        const end = endOf(g);
        const daysLeft = end ? Math.ceil((end.getTime() - dayStart.getTime()) / 86_400_000) : null;
        return end && daysLeft !== null && daysLeft <= 45 ? [{ ...row(g), endDate: end, daysLeft }] : [];
      })
      .sort((a, b) => a.daysLeft - b.daysLeft);
    const recruiting = groups
      .filter((g) => g.status === 'RECRUITING')
      .map((g) => ({ ...row(g), startDate: g.startDate }))
      .sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
    // people are waiting for a course that has no group collecting students
    const collecting = new Set(groups.filter((g) => g.status === 'RECRUITING').map((g) => g.courseId));
    const waitingFor = new Map(demand.map((d) => [d.courseId as string, d._count._all]));
    const needed = courses
      .filter((c) => !collecting.has(c.id) && waitingFor.has(c.id))
      .map((c) => ({ id: c.id, name: c.name, leads: waitingFor.get(c.id)! }))
      .sort((a, b) => b.leads - a.leads);

    const count = (rows: { source: string; _count: { _all: number } }[], source: string) => rows.find((r) => r.source === source)?._count._all ?? 0;
    const sources = [...new Set([...monthBySource, ...waitingBySource].map((r) => r.source))];
    const channels = sources
      .map((source) => ({ source, month: count(monthBySource, source), today: count(todayBySource, source), waiting: count(waitingBySource, source) }))
      .sort((a, b) => b.month - a.month);

    // ── What has to be done today ──
    const tz = await orgTimezone(orgId);
    const today = await orgToday(orgId); // calendar day, as Lesson.date is stored
    const plusDays = (n: number) => new Date(today.getTime() + n * 86_400_000);
    const todayFrom = zonedInstant(today, '00:00', tz);
    const todayTo = zonedInstant(plusDays(1), '00:00', tz);
    const clock = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
    const viaStudent = branchVia(req, 'student');
    const viaGroup = branchVia(req, 'group');
    const scope = branchScopeOf(req);
    const branchOnly = scope ? { branchId: { in: scope.ids } } : {};
    const leadRow = {
      id: true, fullName: true, phone: true, createdAt: true, nextContactAt: true, course: { select: { name: true } },
    } as const;
    const callWhere = { ...leadWhere, ...openLead, nextContactAt: { lt: todayTo } };
    const freshWhere = { ...leadWhere, status: 'NEW' as const };
    const trialWhere = { ...leadWhere, status: 'TRIAL' as const };
    const canSalary = hasPermission(req.user!, 'teachers.salary');

    const [calls, callsTotal, fresh, freshTotal, trials, trialsTotal, owing, absent, lessons, paidIn, otherIn, spent] = await Promise.all([
      prisma.lead.findMany({ where: callWhere, select: leadRow, orderBy: { nextContactAt: 'asc' }, take: 20 }),
      prisma.lead.count({ where: callWhere }),
      prisma.lead.findMany({ where: freshWhere, select: leadRow, orderBy: { createdAt: 'asc' }, take: 20 }),
      prisma.lead.count({ where: freshWhere }),
      prisma.lead.findMany({ where: trialWhere, select: leadRow, orderBy: { nextContactAt: 'asc' }, take: 20 }),
      prisma.lead.count({ where: trialWhere }),
      prisma.enrollment.findMany({
        where: { organizationId: orgId, status: 'ACTIVE', paidAmount: { lt: prisma.enrollment.fields.finalPrice }, ...viaStudent },
        select: { finalPrice: true, paidAmount: true, endDate: true, student: { select: { id: true, fullName: true, phone: true } }, course: { select: { name: true } }, group: { select: { name: true } } },
      }),
      prisma.attendance.findMany({
        where: { organizationId: orgId, status: 'ABSENT', lesson: { date: { gte: plusDays(-7), lte: today }, ...viaGroup } },
        select: {
          id: true,
          student: { select: { id: true, fullName: true, phone: true, parentPhone: true } },
          lesson: { select: { date: true, group: { select: { name: true } } } },
        },
        orderBy: { lesson: { date: 'desc' } },
        take: 200,
      }),
      // lessons going on right now that nobody has marked yet
      prisma.lesson.findMany({
        where: { organizationId: orgId, date: today, startTime: { lte: clock }, endTime: { gt: clock }, status: { not: 'CANCELLED' }, attendances: { none: {} }, ...viaGroup },
        select: { id: true, date: true, startTime: true, endTime: true, group: { select: { id: true, name: true, teacher: { select: { fullName: true } } } } },
        orderBy: { startTime: 'asc' },
      }),
      prisma.payment.aggregate({ where: { organizationId: orgId, deletedAt: null, paidAt: { gte: todayFrom, lt: todayTo }, ...viaStudent }, _sum: { amount: true } }),
      prisma.income.aggregate({ where: { organizationId: orgId, deletedAt: null, paidAt: { gte: todayFrom, lt: todayTo }, ...branchOnly }, _sum: { amount: true } }),
      prisma.expense.aggregate({
        where: {
          organizationId: orgId, deletedAt: null, paidAt: { gte: todayFrom, lt: todayTo }, ...branchOnly,
          ...(canSalary ? {} : { payeeType: { notIn: ['TEACHER', 'STAFF'] as ('TEACHER' | 'STAFF')[] }, category: { isSalary: false } }),
        },
        _sum: { amount: true },
      }),
    ]);

    // one line per student who owes: overdue courses first, then the biggest debts
    const debts = new Map<string, { id: string; fullName: string; phone: string; course: string; groups: string[]; debt: number; overdue: boolean }>();
    for (const e of owing) {
      const debt = Number(e.finalPrice) - Number(e.paidAmount);
      const row = debts.get(e.student.id) ?? { ...e.student, course: e.course.name, groups: [], debt: 0, overdue: false };
      if (e.group && !row.groups.includes(e.group.name)) row.groups.push(e.group.name);
      row.debt += debt;
      row.overdue ||= e.endDate !== null && e.endDate < today;
      debts.set(e.student.id, row);
    }
    const debtors = [...debts.values()].sort((a, b) => Number(b.overdue) - Number(a.overdue) || b.debt - a.debt);

    const unmarked = lessons;
    const seats = groups
      .filter((g) => g.maxStudents !== null && g.maxStudents > g._count.enrollments)
      .map((g) => ({ ...row(g), free: g.maxStudents! - g._count.enrollments }))
      .sort((a, b) => b.free - a.free);

    ok(res, {
      todo: {
        calls: { total: callsTotal, items: calls.map((l) => ({ ...l, late: l.nextContactAt! < todayFrom })) },
        fresh: { total: freshTotal, items: fresh },
        trials: { total: trialsTotal, items: trials.map((l) => ({ ...l, today: l.nextContactAt !== null && l.nextContactAt >= todayFrom && l.nextContactAt < todayTo })) },
        debtors: { total: debtors.length, sum: debtors.reduce((n, d) => n + d.debt, 0), items: debtors.slice(0, 200) },
        absent: { total: absent.length, items: absent.map((a) => ({ id: a.id, student: a.student, group: a.lesson.group.name, date: a.lesson.date })) },
        unmarked: { total: unmarked.length, items: unmarked.slice(0, 100) },
      },
      seats,
      money: { income: Number(paidIn._sum.amount ?? 0) + Number(otherIn._sum.amount ?? 0), expense: Number(spent._sum.amount ?? 0) },
      ending,
      recruiting,
      needed,
      messages: {
        today: channels.reduce((n, c) => n + c.today, 0),
        month: channels.reduce((n, c) => n + c.month, 0),
        waiting: channels.reduce((n, c) => n + c.waiting, 0),
        clientToday,
        channels,
      },
    });
  })
);
