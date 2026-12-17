import { zonedInstant } from '@edu-crm/shared';
import { prisma } from './prisma';
import { orgTimezone } from './org-time';

/**
 * A teacher's month: accrued salary (by the teacher card's salary type), salary
 * payouts already made (expenses linked to the teacher) and KPIs.
 *
 * Salary rules (Teacher.salaryType / salaryAmount):
 *  - FIXED   — salaryAmount per month;
 *  - HOURLY  — salaryAmount × hours of lessons conducted (status COMPLETED) in the month;
 *  - PERCENT — salaryAmount % of payments received in the month for enrollments
 *              in the teacher's current groups.
 * Lessons are attributed by Lesson.teacherId (who the lesson was planned for).
 */

export interface Month {
  key: string; // "2026-12"
  /** @db.Date bounds — [from, to) */
  from: Date;
  to: Date;
}

export function parseMonth(value: unknown, fallback: Date = new Date()): Month {
  const m = typeof value === 'string' ? /^(\d{4})-(\d{2})$/.exec(value) : null;
  const year = m ? Number(m[1]) : fallback.getUTCFullYear();
  const month = m ? Number(m[2]) - 1 : fallback.getUTCMonth();
  const from = new Date(Date.UTC(year, Math.min(Math.max(month, 0), 11), 1));
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  return { key: `${from.getUTCFullYear()}-${String(from.getUTCMonth() + 1).padStart(2, '0')}`, from, to };
}

export function shiftMonth(month: Month, delta: number): Month {
  const d = new Date(Date.UTC(month.from.getUTCFullYear(), month.from.getUTCMonth() + delta, 1));
  return parseMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
}

function minutesBetween(start: string, end: string): number {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const diff = (eh! * 60 + em!) - (sh! * 60 + sm!);
  return diff > 0 ? diff : 0;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

type TeacherRow = { id: string; organizationId: string; salaryType: string; salaryAmount: unknown };

export async function monthCore(teacher: TeacherRow, month: Month, tz: string) {
  const orgId = teacher.organizationId;
  const lessonWhere = { organizationId: orgId, teacherId: teacher.id, date: { gte: month.from, lt: month.to } };
  const instantFrom = zonedInstant(month.from, '00:00', tz);
  const instantTo = zonedInstant(month.to, '00:00', tz);

  const [lessons, attendance] = await Promise.all([
    prisma.lesson.findMany({ where: lessonWhere, select: { status: true, startTime: true, endTime: true } }),
    prisma.attendance.groupBy({
      by: ['status'],
      where: { lesson: lessonWhere },
      _count: { _all: true },
    }),
  ]);

  const conducted = lessons.filter((l) => l.status === 'COMPLETED');
  const minutes = conducted.reduce((s, l) => s + minutesBetween(l.startTime, l.endTime), 0);
  const hours = round2(minutes / 60);
  const att = Object.fromEntries(attendance.map((a) => [a.status, a._count._all])) as Record<string, number>;
  const attTotal = Object.values(att).reduce((s, n) => s + n, 0);
  const attendanceRate = attTotal ? Math.round((((att.PRESENT ?? 0) + (att.LATE ?? 0)) / attTotal) * 100) : null;

  const rate = teacher.salaryAmount === null || teacher.salaryAmount === undefined ? 0 : Number(teacher.salaryAmount);
  let base: number | null = null;
  let accrued = 0;
  if (teacher.salaryType === 'FIXED') {
    accrued = rate;
  } else if (teacher.salaryType === 'HOURLY') {
    base = hours;
    accrued = rate * hours;
  } else if (teacher.salaryType === 'PERCENT') {
    const revenue = await prisma.payment.aggregate({
      where: {
        organizationId: orgId,
        deletedAt: null,
        paidAt: { gte: instantFrom, lt: instantTo },
        enrollment: { group: { teacherId: teacher.id } },
      },
      _sum: { amount: true },
    });
    base = Number(revenue._sum.amount ?? 0);
    accrued = (base * rate) / 100;
  }

  return {
    lessons,
    conducted: conducted.length,
    hours,
    att,
    attTotal,
    attendanceRate,
    salary: { rate, base, accrued: round2(accrued) },
    instantFrom,
    instantTo,
  };
}

export async function teacherMonthStats(teacher: TeacherRow & { fullName: string }, month: Month, includeSalary: boolean) {
  const orgId = teacher.organizationId;
  const tz = await orgTimezone(orgId);
  const core = await monthCore(teacher, month, tz);
  const myGroups = { organizationId: orgId, teacherId: teacher.id, deletedAt: null };

  const [groups, activeStudents, newStudents, materials, quizzes, attempts, payouts] = await Promise.all([
    prisma.group.count({ where: { ...myGroups, status: { in: ['RECRUITING', 'ACTIVE'] } } }),
    prisma.enrollment.count({ where: { status: 'ACTIVE', group: myGroups } }),
    prisma.enrollment.count({ where: { group: myGroups, createdAt: { gte: core.instantFrom, lt: core.instantTo } } }),
    prisma.lessonMaterial.count({ where: { lesson: { organizationId: orgId, teacherId: teacher.id, date: { gte: month.from, lt: month.to } } } }),
    prisma.quiz.count({
      where: { lesson: { organizationId: orgId, teacherId: teacher.id, date: { gte: month.from, lt: month.to } }, deliveredAt: { not: null } },
    }),
    prisma.quizAttempt.aggregate({
      where: {
        organizationId: orgId,
        finishedAt: { gte: core.instantFrom, lt: core.instantTo },
        quiz: { lesson: { teacherId: teacher.id } },
      },
      _avg: { percent: true },
      _count: { _all: true },
    }),
    includeSalary
      ? prisma.expense.findMany({
          where: { organizationId: orgId, teacherId: teacher.id, deletedAt: null, paidAt: { gte: core.instantFrom, lt: core.instantTo } },
          select: { id: true, amount: true, paidAt: true, method: true, description: true, receiptNo: true },
          orderBy: { paidAt: 'asc' },
        })
      : Promise.resolve([]),
  ]);
  const passed = await prisma.quizAttempt.count({
    where: {
      organizationId: orgId,
      passed: true,
      finishedAt: { gte: core.instantFrom, lt: core.instantTo },
      quiz: { lesson: { teacherId: teacher.id } },
    },
  });

  // Six-month trend (oldest first) — lessons, attendance and accrued salary.
  const trend = [];
  for (let i = 5; i >= 0; i--) {
    const m = shiftMonth(month, -i);
    const c = i === 0 ? core : await monthCore(teacher, m, tz);
    trend.push({ month: m.key, lessons: c.conducted, attendanceRate: c.attendanceRate, ...(includeSalary ? { accrued: c.salary.accrued } : {}) });
  }

  const paid = round2(payouts.reduce((s, p) => s + Number(p.amount), 0));
  return {
    teacher: { id: teacher.id, fullName: teacher.fullName },
    month: month.key,
    salary: includeSalary
      ? {
          type: teacher.salaryType,
          rate: core.salary.rate,
          /** HOURLY: hours; PERCENT: revenue the percent is taken from; FIXED: null. */
          base: core.salary.base,
          accrued: core.salary.accrued,
          paid,
          balance: round2(core.salary.accrued - paid),
          payouts: payouts.map((p) => ({ ...p, amount: Number(p.amount) })),
        }
      : null,
    kpi: {
      groups,
      activeStudents,
      newStudents,
      lessonsPlanned: core.lessons.filter((l) => l.status !== 'CANCELLED').length,
      lessonsConducted: core.conducted,
      lessonsCancelled: core.lessons.filter((l) => l.status === 'CANCELLED').length,
      hours: core.hours,
      attendanceRate: core.attendanceRate,
      attendance: {
        present: core.att.PRESENT ?? 0,
        late: core.att.LATE ?? 0,
        absent: core.att.ABSENT ?? 0,
        excused: core.att.EXCUSED ?? 0,
      },
      materials,
      quizzes,
      quizAttempts: attempts._count._all,
      quizAverage: attempts._avg.percent === null ? null : Math.round(attempts._avg.percent),
      quizPassRate: attempts._count._all ? Math.round((passed / attempts._count._all) * 100) : null,
    },
    trend,
  };
}
