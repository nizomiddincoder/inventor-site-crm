import { Router } from 'express';
import { prisma } from '../../lib/prisma';
import { ok, asyncHandler, resolveOrganizationId, parseDate } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { sendCsv } from '../../lib/csv';
import { percent, LABELS, LeadStatus } from '@edu-crm/shared';
import type { Request, Response } from 'express';
import { orgTimezone, orgToday } from '../../lib/org-time';
import { branchAnd, branchScopeOf, branchVia } from '../../lib/branch';
import { hasPermission } from '../../types';
import { zonedInstant } from '@edu-crm/shared';
import { monthCore, parseMonth } from '../../lib/teacher-stats';

export const reportsRouter = Router();
reportsRouter.use(requirePermission('reports.read'));

function rangeOf(req: Request): { from: Date; to: Date } {
  const now = new Date();
  const from = req.query.from ? parseDate(req.query.from) : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = req.query.to ? parseDate(req.query.to) : now;
  return { from, to };
}

type Period = 'day' | 'week' | 'month';
const BUCKETS: Record<Period, number> = { day: 14, week: 8, month: 12 };

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

// GET /api/reports/finance?period=day|week|month — money in, money out and the cash desk.
reportsRouter.get(
  '/finance',
  requirePermission('payments.read'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const period: Period = req.query.period === 'week' || req.query.period === 'month' ? req.query.period : 'day';
    const scope = branchScopeOf(req);
    const branchOnly = scope ? { branchId: { in: scope.ids } } : {};
    const canExpenses = hasPermission(req.user!, 'expenses.read');
    const canSalary = hasPermission(req.user!, 'teachers.salary');

    // ── the periods, newest first, as calendar days of the centre ──
    const today = await orgToday(orgId);
    const startOf = (d: Date) =>
      period === 'day' ? d : period === 'week' ? addDays(d, -((d.getUTCDay() + 6) % 7)) : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
    const buckets: { key: string; from: Date; to: Date }[] = [];
    let cursor = startOf(today);
    for (let i = 0; i < BUCKETS[period]; i++) {
      const to = period === 'day' ? cursor : period === 'week' ? addDays(cursor, 6) : new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0));
      buckets.push({ key: isoDay(cursor), from: cursor, to });
      cursor = startOf(addDays(cursor, -1));
    }
    // a day's margin covers the time zone; rows outside the periods are dropped below
    const since = addDays(buckets[buckets.length - 1]!.from, -1);

    const tz = await orgTimezone(orgId);
    const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    const keyOf = (at: Date) => isoDay(startOf(new Date(`${dayFormat.format(at)}T00:00:00.000Z`)));

    const payWhere = { organizationId: orgId, deletedAt: null, ...branchVia(req, 'student') };
    const incWhere = { organizationId: orgId, deletedAt: null, ...branchOnly };
    const expWhere = {
      organizationId: orgId,
      deletedAt: null,
      ...branchOnly,
      // salaries stay hidden from roles that may not see them
      ...(canSalary ? {} : { payeeType: { notIn: ['TEACHER', 'STAFF'] as ('TEACHER' | 'STAFF')[] }, category: { isSalary: false } }),
    };

    const [payments, incomes, expenses, payAll, incAll, expAll] = await Promise.all([
      prisma.payment.findMany({
        where: { ...payWhere, paidAt: { gte: since } },
        select: { amount: true, method: true, paidAt: true, enrollment: { select: { course: { select: { name: true } } } } },
      }),
      prisma.income.findMany({ where: { ...incWhere, paidAt: { gte: since } }, select: { amount: true, method: true, paidAt: true, source: true } }),
      canExpenses
        ? prisma.expense.findMany({
            where: { ...expWhere, paidAt: { gte: since } },
            select: { amount: true, paidAt: true, payeeName: true, isAdvance: true, category: { select: { name: true, isSalary: true } } },
          })
        : Promise.resolve([]),
      prisma.payment.groupBy({ by: ['method'], where: payWhere, _sum: { amount: true } }),
      prisma.income.groupBy({ by: ['method'], where: incWhere, _sum: { amount: true } }),
      canExpenses ? prisma.expense.groupBy({ by: ['method'], where: expWhere, _sum: { amount: true } }) : Promise.resolve([]),
    ]);

    type Bucket = { income: number; count: number; expense: number; sources: Map<string, number>; methods: Map<string, number>; courses: Map<string, number>; categories: Map<string, number>; salaries: Map<string, number>; advances: Map<string, number> };
    const data = new Map<string, Bucket>(buckets.map((b) => [b.key, { income: 0, count: 0, expense: 0, sources: new Map(), methods: new Map(), courses: new Map(), categories: new Map(), salaries: new Map(), advances: new Map() }]));
    const add = (map: Map<string, number>, key: string, amount: number) => map.set(key, (map.get(key) ?? 0) + amount);
    for (const p of payments) {
      const b = data.get(keyOf(p.paidAt));
      if (!b) continue;
      const amount = Number(p.amount);
      b.income += amount;
      b.count += 1;
      add(b.methods, p.method, amount);
      add(b.courses, p.enrollment.course?.name ?? '—', amount);
    }
    for (const p of incomes) {
      const b = data.get(keyOf(p.paidAt));
      if (!b) continue;
      b.income += Number(p.amount);
      b.count += 1;
      // money that is not a student's payment, by where it came from
      add(b.sources, p.source, Number(p.amount));
      add(b.methods, p.method, Number(p.amount));
    }
    for (const e of expenses) {
      const b = data.get(keyOf(e.paidAt));
      if (!b) continue;
      b.expense += Number(e.amount);
      // salaries and advances are listed by who received them, everything else by category
      if (e.category?.isSalary) add(e.isAdvance ? b.advances : b.salaries, e.payeeName, Number(e.amount));
      else add(b.categories, e.category?.name ?? '—', Number(e.amount));
    }

    // ── the cash desk, all time ──
    const sums = (rows: { method: string; _sum: { amount: unknown } }[]) => new Map(rows.map((r) => [r.method, Number(r._sum.amount ?? 0)]));
    const [pm, im, em] = [sums(payAll), sums(incAll), sums(expAll)];
    const byMethod = ['CASH', 'CARD', 'TRANSFER', 'OTHER'].map((method) => ({ method, amount: (pm.get(method) ?? 0) + (im.get(method) ?? 0) - (em.get(method) ?? 0) }));

    const list = (map: Map<string, number>) => [...map.entries()].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
    ok(res, {
      period,
      cash: { total: byMethod.reduce((s, m) => s + m.amount, 0), byMethod },
      showsExpenses: canExpenses,
      buckets: buckets.map((b) => {
        const d = data.get(b.key)!;
        return { key: b.key, from: isoDay(b.from), to: isoDay(b.to), income: d.income, count: d.count, expense: d.expense, sources: list(d.sources), methods: list(d.methods), courses: list(d.courses), categories: list(d.categories), salaries: list(d.salaries), advances: list(d.advances) };
      }),
    });
  })
);

// GET /api/reports/payroll?month=YYYY-MM — who was paid how much: salaries and advances.
reportsRouter.get(
  '/payroll',
  requirePermission('teachers.salary'),
  requirePermission('expenses.read'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const scope = branchScopeOf(req);
    const tz = await orgTimezone(orgId);
    const month = parseMonth(req.query.month, await orgToday(orgId));
    const paidAt = { gte: zonedInstant(month.from, '00:00', tz), lt: zonedInstant(month.to, '00:00', tz) };

    const [teachers, staff, payouts] = await Promise.all([
      prisma.teacher.findMany({
        where: { organizationId: orgId, deletedAt: null },
        select: { id: true, organizationId: true, userId: true, fullName: true, specialization: true, status: true, salaryType: true, salaryAmount: true, branches: { select: { branchId: true } } },
      }),
      prisma.user.findMany({
        where: { organizationId: orgId, deletedAt: null, role: { notIn: ['STUDENT', 'GUEST', 'SUPER_ADMIN', 'TEACHER'] } },
        select: { id: true, fullName: true, role: true, status: true },
      }),
      prisma.expense.findMany({
        where: { organizationId: orgId, deletedAt: null, paidAt, category: { isSalary: true }, ...(scope ? { branchId: { in: scope.ids } } : {}) },
        select: { id: true, amount: true, paidAt: true, method: true, isAdvance: true, note: true, receiptNo: true, teacherId: true, payeeUserId: true, payeeName: true },
        orderBy: { paidAt: 'desc' },
      }),
    ]);

    type Person = { key: string; type: 'TEACHER' | 'STAFF' | 'OTHER'; id: string | null; name: string; position: string | null; accrued: number | null; salary: number; advance: number; payments: unknown[] };
    const people = new Map<string, Person>();
    const person = (p: Pick<Person, 'key' | 'type' | 'id' | 'name' | 'position' | 'accrued'>) => {
      const row = people.get(p.key) ?? { ...p, salary: 0, advance: 0, payments: [] };
      people.set(p.key, row);
      return row;
    };

    const teacherByUser = new Map(teachers.filter((t) => t.userId).map((t) => [t.userId!, t.id]));
    const teacherById = new Map(teachers.map((t) => [t.id, t]));
    const paidTeachers = new Set(payouts.map((e) => e.teacherId ?? (e.payeeUserId ? teacherByUser.get(e.payeeUserId) : undefined)));
    // what each teacher has earned this month, by the salary set on their card
    await Promise.all(
      teachers
        .filter((t) => paidTeachers.has(t.id) || (t.status === 'ACTIVE' && (!scope || !t.branches.length || t.branches.some((b) => scope.ids.includes(b.branchId)))))
        .map(async (t) => {
          const accrued = t.salaryAmount === null ? null : (await monthCore(t, month, tz)).salary.accrued;
          person({ key: `t:${t.id}`, type: 'TEACHER', id: t.id, name: t.fullName, position: t.specialization, accrued });
        }),
    );
    const paidStaff = new Set(payouts.map((e) => e.payeeUserId));
    for (const u of staff) {
      if (teacherByUser.has(u.id)) continue;
      // the owner and dismissed staff appear only when something was paid to them
      if (!paidStaff.has(u.id) && (u.role === 'ORG_ADMIN' || u.status !== 'ACTIVE' || scope)) continue;
      person({ key: `u:${u.id}`, type: 'STAFF', id: u.id, name: u.fullName, position: u.role, accrued: null });
    }

    for (const e of payouts) {
      const teacherId = e.teacherId ?? (e.payeeUserId ? teacherByUser.get(e.payeeUserId) : undefined);
      const teacher = teacherId ? teacherById.get(teacherId) : undefined;
      const row = teacher
        ? people.get(`t:${teacher.id}`)!
        : (e.payeeUserId && people.get(`u:${e.payeeUserId}`)) || person({ key: `n:${e.payeeName}`, type: 'OTHER', id: null, name: e.payeeName, position: null, accrued: null });
      const amount = Number(e.amount);
      if (e.isAdvance) row.advance += amount;
      else row.salary += amount;
      row.payments.push({ id: e.id, paidAt: e.paidAt, amount, method: e.method, isAdvance: e.isAdvance, note: e.note, receiptNo: e.receiptNo });
    }

    const rows = [...people.values()]
      .map((p) => ({ ...p, total: p.salary + p.advance, balance: p.accrued === null ? null : Math.round((p.accrued - p.salary - p.advance) * 100) / 100 }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
    const salary = rows.reduce((s, r) => s + r.salary, 0);
    const advance = rows.reduce((s, r) => s + r.advance, 0);
    ok(res, { month: month.key, salary, advance, total: salary + advance, paidPeople: rows.filter((r) => r.total > 0).length, rows });
  })
);

// GET /api/reports/revenue?from&to&format=csv
reportsRouter.get(
  '/revenue',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const { from, to } = rangeOf(req);
    const payments = await prisma.payment.findMany({
      where: { organizationId: orgId, deletedAt: null, paidAt: { gte: from, lte: to } },
      select: { amount: true, method: true, paidAt: true, student: { select: { fullName: true } }, enrollment: { select: { course: { select: { name: true } } } } },
      orderBy: { paidAt: 'asc' },
      take: 20000,
    });

    if (req.query.format === 'csv') {
      return sendCsv(res, 'revenue-report', ['Date', 'Student', 'Course', 'Amount', 'Method'], payments.map((p) => [
        p.paidAt.toISOString().slice(0, 10), p.student.fullName, p.enrollment.course?.name, Number(p.amount), p.method,
      ]));
    }

    const byDay = new Map<string, number>();
    const byMethod = new Map<string, number>();
    const byCourse = new Map<string, number>();
    let total = 0;
    for (const p of payments) {
      const key = p.paidAt.toISOString().slice(0, 10);
      const amount = Number(p.amount);
      byDay.set(key, (byDay.get(key) ?? 0) + amount);
      byMethod.set(p.method, (byMethod.get(p.method) ?? 0) + amount);
      const course = p.enrollment.course?.name ?? 'Other';
      byCourse.set(course, (byCourse.get(course) ?? 0) + amount);
      total += amount;
    }
    ok(res, {
      from,
      to,
      total,
      count: payments.length,
      byDay: [...byDay.entries()].map(([date, amount]) => ({ date, amount })),
      byMethod: [...byMethod.entries()].map(([method, amount]) => ({ method, amount })),
      byCourse: [...byCourse.entries()].map(([course, amount]) => ({ course, amount })).sort((a, b) => b.amount - a.amount),
    });
  })
);

// GET /api/reports/leads?from&to&format=csv
reportsRouter.get(
  '/leads',
  // Contains lead names + phones: cashiers have reports.read but not leads.read.
  requirePermission('leads.read'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const { from, to } = rangeOf(req);

    const [funnel, bySource, createdSeries] = await Promise.all([
      prisma.lead.groupBy({ by: ['status'], where: { organizationId: orgId, deletedAt: null, createdAt: { gte: from, lte: to } }, _count: { _all: true } }),
      prisma.lead.groupBy({ by: ['source'], where: { organizationId: orgId, deletedAt: null, createdAt: { gte: from, lte: to } }, _count: { _all: true } }),
      prisma.lead.findMany({
        where: { organizationId: orgId, deletedAt: null, createdAt: { gte: from, lte: to } },
        select: { fullName: true, phone: true, source: true, status: true, course: { select: { name: true } }, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 5000,
      }),
    ]);

    if (req.query.format === 'csv') {
      return sendCsv(res, 'leads-report', ['Name', 'Phone', 'Source', 'Status', 'Course', 'Created'], createdSeries.map((l) => [
        l.fullName, l.phone, l.source, l.status, l.course?.name, l.createdAt.toISOString().slice(0, 10),
      ]));
    }

    const funnelMap = new Map(funnel.map((f) => [f.status, f._count._all]));
    const total = funnel.reduce((s, f) => s + f._count._all, 0);

    // How far the period's leads got: a trial, coming to it, paying, finishing the course.
    const cohort = { organizationId: orgId, deletedAt: null, createdAt: { gte: from, lte: to }, ...branchAnd(req) };
    const rows = await prisma.lead.findMany({
      where: cohort,
      select: { status: true, convertedStudentId: true, activities: { where: { toStatus: 'TRIAL' }, select: { id: true }, take: 1 } },
    });
    const students = rows.map((l) => l.convertedStudentId).filter((v): v is string => Boolean(v));
    const [came, paid, finished] = await Promise.all([
      prisma.attendance.findMany({ where: { studentId: { in: students }, status: { in: ['PRESENT', 'LATE'] } }, select: { studentId: true }, distinct: ['studentId'] }),
      prisma.payment.findMany({ where: { studentId: { in: students }, deletedAt: null }, select: { studentId: true }, distinct: ['studentId'] }),
      prisma.enrollment.findMany({ where: { studentId: { in: students }, status: { not: 'CANCELLED' }, group: { status: 'COMPLETED' } }, select: { studentId: true }, distinct: ['studentId'] }),
    ]);
    const paidIds = new Set(paid.map((p) => p.studentId));
    const journey = [
      { key: 'lead', count: rows.length },
      { key: 'trial', count: rows.filter((l) => l.status === 'TRIAL' || l.activities.length > 0).length },
      { key: 'came', count: came.length },
      { key: 'paid', count: paid.length },
      // finishing counts for those who paid
      { key: 'finished', count: finished.filter((e) => paidIds.has(e.studentId)).length },
    ];
    // money those leads brought in, for people who may see payments
    const revenue = hasPermission(req.user!, 'payments.read')
      ? Number((await prisma.payment.aggregate({ where: { studentId: { in: students }, deletedAt: null }, _sum: { amount: true } }))._sum.amount ?? 0)
      : null;
    ok(res, {
      journey,
      lost: rows.filter((l) => l.status === 'LOST').length,
      revenue,
      from,
      to,
      total,
      funnel: Object.values(LeadStatus).map((status) => ({
        status,
        label: LABELS.LeadStatus[status],
        count: funnelMap.get(status) ?? 0,
      })),
      conversionRate: percent(funnelMap.get('ENROLLED') ?? 0, total),
      bySource: bySource.map((s) => ({ source: s.source, count: s._count._all })).sort((a, b) => b.count - a.count),
    });
  })
);

// GET /api/reports/attendance?from&to&format=csv
reportsRouter.get(
  '/attendance',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const { from, to } = rangeOf(req);

    const filter: Record<string, unknown> = {
      organizationId: orgId,
      lesson: { date: { gte: from, lte: to } },
    };
    if (ctx.role === 'TEACHER' && ctx.teacherId) {
      filter.lesson = { ...(filter.lesson as object), teacherId: ctx.teacherId };
    }

    const rows = await prisma.attendance.findMany({
      where: filter,
      select: {
        status: true,
        student: { select: { id: true, fullName: true } },
        lesson: { select: { group: { select: { id: true, name: true } } } },
      },
      take: 20000,
    });

    if (req.query.format === 'csv') {
      return sendCsv(res, 'attendance-report', ['Student', 'Group', 'Status'], rows.map((r) => [
        r.student.fullName, r.lesson.group?.name, r.status,
      ]));
    }

    const total = rows.length;
    const present = rows.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length;
    const statusCounts: Record<string, number> = {};
    for (const r of rows) statusCounts[r.status] = (statusCounts[r.status] ?? 0) + 1;

    const groupMap = new Map<string, { name: string; total: number; present: number }>();
    const studentMap = new Map<string, { name: string; total: number; present: number }>();
    for (const r of rows) {
      if (r.lesson.group) {
        const g = groupMap.get(r.lesson.group.id) ?? { name: r.lesson.group.name, total: 0, present: 0 };
        g.total++;
        if (r.status === 'PRESENT' || r.status === 'LATE') g.present++;
        groupMap.set(r.lesson.group.id, g);
      }
      const s = studentMap.get(r.student.id) ?? { name: r.student.fullName, total: 0, present: 0 };
      s.total++;
      if (r.status === 'PRESENT' || r.status === 'LATE') s.present++;
      studentMap.set(r.student.id, s);
    }

    ok(res, {
      from,
      to,
      overall: percent(present, total),
      byStatus: statusCounts,
      byGroup: [...groupMap.entries()].map(([id, g]) => ({ id, name: g.name, total: g.total, percentage: percent(g.present, g.total) })).sort((a, b) => b.percentage - a.percentage),
      students: [...studentMap.entries()]
        .map(([id, s]) => ({ id, name: s.name, total: s.total, percentage: percent(s.present, s.total) }))
        .sort((a, b) => a.percentage - b.percentage)
        .slice(0, 20),
    });
  })
);

// GET /api/reports/debts?format=csv
reportsRouter.get(
  '/debts',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const enrollments = await prisma.enrollment.findMany({
      where: { organizationId: orgId, status: 'ACTIVE', finalPrice: { gt: 0 } },
      include: {
        student: { select: { id: true, fullName: true, phone: true } },
        course: { select: { name: true } },
        group: { select: { name: true } },
      },
      take: 10000,
    });
    const debtRows = enrollments
      .map((e) => ({ e, debt: Math.max(0, Number(e.finalPrice) - Number(e.paidAmount)) }))
      .filter((r) => r.debt > 0)
      .sort((a, b) => b.debt - a.debt);

    if (req.query.format === 'csv') {
      return sendCsv(res, 'debt-report', ['Student', 'Phone', 'Course', 'Group', 'Debt', 'Due date'], debtRows.map(({ e, debt }) => [
        e.student.fullName, e.student.phone, e.course?.name, e.group?.name, debt, e.endDate?.toISOString().slice(0, 10) ?? '',
      ]));
    }

    const byCourse = new Map<string, number>();
    for (const { e, debt } of debtRows) {
      const course = e.course?.name ?? 'Other';
      byCourse.set(course, (byCourse.get(course) ?? 0) + debt);
    }
    ok(res, {
      totalDebt: debtRows.reduce((s, r) => s + r.debt, 0),
      debtorsCount: debtRows.length,
      byCourse: [...byCourse.entries()].map(([course, debt]) => ({ course, debt })).sort((a, b) => b.debt - a.debt),
      topDebtors: debtRows.slice(0, 20).map(({ e, debt }) => ({
        studentId: e.student.id,
        studentName: e.student.fullName,
        phone: e.student.phone,
        course: e.course?.name,
        debt,
      })),
    });
  })
);

// GET /api/reports/teachers?from&to&format=csv
reportsRouter.get(
  '/teachers',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const { from, to } = rangeOf(req);
    const teachers = await prisma.teacher.findMany({
      where: { organizationId: orgId, deletedAt: null },
      include: {
        groups: { where: { deletedAt: null }, include: { _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } } } },
      },
      take: 500,
    });

    const lessonCounts = await prisma.lesson.groupBy({
      by: ['teacherId'],
      where: { organizationId: orgId, date: { gte: from, lte: to }, status: 'COMPLETED' },
      _count: { _all: true },
    });
    const lessonMap = new Map(lessonCounts.map((l) => [l.teacherId, l._count._all]));

    if (req.query.format === 'csv') {
      return sendCsv(res, 'teacher-report', ['Teacher', 'Specialization', 'Groups', 'Students', 'Completed lessons'], teachers.map((t) => [
        t.fullName, t.specialization, t.groups.length,
        t.groups.reduce((s, g) => s + g._count.enrollments, 0),
        lessonMap.get(t.id) ?? 0,
      ]));
    }

    ok(res, {
      from,
      to,
      teachers: teachers
        .map((t) => ({
          id: t.id,
          name: t.fullName,
          specialization: t.specialization,
          groupsCount: t.groups.length,
          studentsCount: t.groups.reduce((s, g) => s + g._count.enrollments, 0),
          completedLessons: lessonMap.get(t.id) ?? 0,
        }))
        .sort((a, b) => b.studentsCount - a.studentsCount),
    });
  })
);

export {};
