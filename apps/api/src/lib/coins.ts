import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { zonedInstant } from '@edu-crm/shared';
import { prisma } from './prisma';
import { orgTimezone, orgToday } from './org-time';
import { BadRequestError, NotFoundError } from './errors';
import { coinDiscount, computeWallet, type Wallet, type WalletCourse } from './coin-wallet';

/**
 * Coins (gamification).
 *
 * Ledger: CoinTransaction rows, a student's balance = SUM(amount).
 *  - ATTENDANCE / QUIZ rows are not written by the attendance or quiz code (web,
 *    bot, QR — several places): `syncCoins()` finds attendance records and finished
 *    quiz attempts that have no ledger row yet (or whose attendance status changed)
 *    and writes them. It is idempotent (unique organizationId+sourceKey) and runs
 *    before anything shows balances or the leaderboard.
 *  - A row's createdAt is the time of the event (lesson start / quiz finish), so
 *    "this month" in the leaderboard means coins earned for this month's lessons.
 *  - Rules (Organization.coinSettings) apply to new rows; a rule change does not
 *    rewrite coins already given. An attendance status change does re-price its row.
 *  - PURCHASE (−price) / REFUND (+price) come from the gift shop, MANUAL from staff.
 *  - The system is off until the Admin switches it on.
 *  - Coins live by the quarters of the course they were earned on, with bonuses and
 *    levels, and can be turned into a discount: see `coin-wallet.ts`.
 */

export interface CoinSettings {
  enabled: boolean;
  /** "YYYY-MM-DD": lessons / quizzes before this day earn nothing. null = all history. */
  startDate: string | null;
  present: number;
  late: number;
  excused: number;
  quizPassed: number;
  /** Bonus on top of quizPassed for a 100% result. */
  quizPerfect: number;
  /** Share of the possible coins that earns a quarter's bonus. */
  targetPercent: number;
  bonusPercent: number;
  /** What each level adds to the coins earned after it. */
  stepPercent: number;
  maxLevel: number;
  /** How long the last quarter's coins live after the course. */
  graceDays: number;
  /** So'm one coin takes off a course price. */
  coinValue: number;
  /** The most of a course price coins may cover. */
  maxDiscountPercent: number;
}

export const DEFAULT_COIN_SETTINGS: CoinSettings = {
  enabled: false,
  startDate: null,
  present: 10,
  late: 5,
  excused: 0,
  quizPassed: 20,
  quizPerfect: 10,
  targetPercent: 80,
  bonusPercent: 10,
  stepPercent: 10,
  maxLevel: 3,
  graceDays: 30,
  coinValue: 100,
  maxDiscountPercent: 5,
};

const amount = z.coerce.number().int().min(0).max(1000);

export const coinSettingsSchema = z.object({
  enabled: z.boolean(),
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the YYYY-MM-DD date format')
    .nullable(),
  present: amount,
  late: amount,
  excused: amount,
  quizPassed: amount,
  quizPerfect: amount,
  targetPercent: z.coerce.number().int().min(1).max(100).default(80),
  bonusPercent: z.coerce.number().int().min(0).max(100).default(10),
  stepPercent: z.coerce.number().int().min(0).max(100).default(10),
  maxLevel: z.coerce.number().int().min(0).max(10).default(3),
  graceDays: z.coerce.number().int().min(0).max(365).default(30),
  coinValue: z.coerce.number().int().min(0).max(100_000).default(100),
  maxDiscountPercent: z.coerce.number().int().min(0).max(100).default(5),
});

/** Stored JSON → full settings (unknown / broken values fall back to the defaults). */
export function coinSettingsOf(value: Prisma.JsonValue | null | undefined): CoinSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ...DEFAULT_COIN_SETTINGS };
  const parsed = coinSettingsSchema.partial().safeParse(value);
  return { ...DEFAULT_COIN_SETTINGS, ...(parsed.success ? parsed.data : {}) };
}

export async function getCoinSettings(organizationId: string): Promise<CoinSettings> {
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { coinSettings: true } });
  return coinSettingsOf(org?.coinSettings);
}

/** Start of the current month in the organization's time zone. */
export async function coinMonthStart(organizationId: string): Promise<Date> {
  const [today, tz] = await Promise.all([orgToday(organizationId), orgTimezone(organizationId)]);
  return zonedInstant(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)), '00:00', tz);
}

const DAY = 86_400_000;
type Db = Prisma.TransactionClient;

/** The quarterly wallet of each student. */
export async function loadWallets(organizationId: string, studentIds: string[], tx: Db = prisma): Promise<Map<string, Wallet>> {
  const wallets = new Map<string, Wallet>();
  if (!studentIds.length) return wallets;
  const [rules, tz, enrollments, rows] = await Promise.all([
    getCoinSettings(organizationId),
    orgTimezone(organizationId),
    tx.enrollment.findMany({
      where: { organizationId, studentId: { in: studentIds }, groupId: { not: null } },
      select: { id: true, studentId: true, groupId: true, group: { select: { startDate: true, endDate: true } }, course: { select: { durationMonths: true } } },
    }),
    tx.coinTransaction.findMany({
      where: { organizationId, studentId: { in: studentIds }, NOT: { amount: 0 } },
      select: { studentId: true, amount: true, createdAt: true, kind: true, sourceKey: true },
    }),
  ]);
  const [attendance, quizzes, attempts] = await Promise.all([
    tx.attendance.findMany({
      where: { enrollmentId: { in: enrollments.map((e) => e.id) }, lesson: { status: { not: 'CANCELLED' } } },
      select: { id: true, enrollmentId: true, status: true, lesson: { select: { date: true, startTime: true } } },
    }),
    tx.quiz.findMany({
      where: { organizationId, deliveredAt: { not: null }, lesson: { groupId: { in: enrollments.map((e) => e.groupId!) } } },
      select: { deliveredAt: true, lesson: { select: { groupId: true } } },
    }),
    tx.quizAttempt.findMany({
      where: { id: { in: rows.filter((r) => r.sourceKey?.startsWith('quiz:')).map((r) => r.sourceKey!.slice(5)) } },
      select: { id: true, quiz: { select: { lesson: { select: { groupId: true } } } } },
    }),
  ]);

  const dayOf = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const attendanceEnrollment = new Map(attendance.map((a) => [a.id, a.enrollmentId]));
  const attemptGroup = new Map(attempts.map((a) => [a.id, a.quiz.lesson.groupId]));
  const now = new Date();

  for (const studentId of studentIds) {
    const own = enrollments.filter((e) => e.studentId === studentId);
    const courses: WalletCourse[] = own.map((e) => {
      const start = dayOf(e.group!.startDate);
      const end = e.group!.endDate
        ? dayOf(e.group!.endDate)
        : new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + (e.course.durationMonths ?? 3), start.getUTCDate()));
      const from = zonedInstant(start, '00:00', tz);
      return {
        enrollmentId: e.id,
        from,
        to: new Date(Math.max(zonedInstant(end, '00:00', tz).getTime() + DAY, from.getTime() + 4 * DAY)),
        lessons: attendance.filter((a) => a.enrollmentId === e.id).map((a) => ({ at: zonedInstant(a.lesson.date, a.lesson.startTime, tz), status: a.status })),
        quizzes: quizzes.filter((q) => q.lesson.groupId === e.groupId).map((q) => q.deliveredAt!),
      };
    });
    const ledger = rows
      .filter((r) => r.studentId === studentId)
      .map((r) => {
        let enrollmentId: string | null = null;
        if (r.sourceKey?.startsWith('att:')) enrollmentId = attendanceEnrollment.get(r.sourceKey.slice(4)) ?? null;
        else if (r.sourceKey?.startsWith('quiz:')) enrollmentId = own.find((e) => e.groupId === attemptGroup.get(r.sourceKey!.slice(5)))?.id ?? null;
        return { amount: r.amount, at: r.createdAt, kind: r.kind, enrollmentId };
      });
    wallets.set(studentId, computeWallet(rules, courses, ledger, now));
  }
  return wallets;
}

export async function loadWallet(organizationId: string, studentId: string, tx: Db = prisma): Promise<Wallet> {
  return (await loadWallets(organizationId, [studentId], tx)).get(studentId)!;
}

export function attendanceCoins(s: CoinSettings, status: string): number {
  if (status === 'PRESENT') return s.present;
  if (status === 'LATE') return s.late;
  if (status === 'EXCUSED') return s.excused;
  return 0;
}

export function quizCoins(s: CoinSettings, attempt: { passed: boolean; percent: number }): number {
  if (!attempt.passed) return 0;
  return s.quizPassed + (attempt.percent >= 100 ? s.quizPerfect : 0);
}

/** Write the missing / outdated ATTENDANCE and QUIZ ledger rows (one student, or the whole organization). */
export async function syncCoins(organizationId: string, studentId?: string): Promise<void> {
  const s = await getCoinSettings(organizationId);
  if (!s.enabled) return;
  const tz = await orgTimezone(organizationId);
  const startDay = s.startDate ? new Date(`${s.startDate}T00:00:00Z`) : null;

  // ── Attendance: new records, and records whose status changed since they were priced.
  const attStudent = studentId ? Prisma.sql` AND a."studentId" = ${studentId}` : Prisma.empty;
  const attDate = startDay ? Prisma.sql` AND l."date" >= ${startDay}::date` : Prisma.empty;
  const att = await prisma.$queryRaw<
    { id: string; studentId: string; status: string; date: Date; startTime: string; txId: string | null }[]
  >`
    SELECT a.id, a."studentId", a.status::text AS status, l."date", l."startTime", t.id AS "txId"
    FROM "Attendance" a
    JOIN "Lesson" l ON l.id = a."lessonId"
    LEFT JOIN "CoinTransaction" t ON t."organizationId" = a."organizationId" AND t."sourceKey" = 'att:' || a.id
    WHERE a."organizationId" = ${organizationId}${attStudent}${attDate}
      AND l.status <> 'CANCELLED'
      AND (t.id IS NULL OR t."sourceState" IS DISTINCT FROM a.status::text)
    LIMIT 5000`;

  const newAtt = att.filter((r) => !r.txId);
  if (newAtt.length) {
    await prisma.coinTransaction.createMany({
      data: newAtt.map((r) => ({
        organizationId,
        studentId: r.studentId,
        amount: attendanceCoins(s, r.status),
        kind: 'ATTENDANCE' as const,
        sourceKey: `att:${r.id}`,
        sourceState: r.status,
        createdAt: zonedInstant(r.date, r.startTime, tz),
      })),
      skipDuplicates: true,
    });
  }
  for (const r of att.filter((x) => x.txId)) {
    await prisma.coinTransaction.update({
      where: { id: r.txId! },
      data: { amount: attendanceCoins(s, r.status), sourceState: r.status },
    });
  }

  // Attendance removed (lesson deleted / cancelled): its coins go back to 0.
  const txStudent = studentId ? Prisma.sql` AND t."studentId" = ${studentId}` : Prisma.empty;
  await prisma.$executeRaw`
    UPDATE "CoinTransaction" t SET amount = 0, "sourceState" = 'REMOVED', "updatedAt" = NOW()
    WHERE t."organizationId" = ${organizationId}${txStudent}
      AND t.kind = 'ATTENDANCE' AND t.amount <> 0
      AND NOT EXISTS (
        SELECT 1 FROM "Attendance" a JOIN "Lesson" l ON l.id = a."lessonId"
        WHERE a.id = substring(t."sourceKey" from 5) AND l.status <> 'CANCELLED'
      )`;

  // ── Quizzes: finished attempts without a ledger row (an attempt never changes after finishing).
  const qStudent = studentId ? Prisma.sql` AND q."studentId" = ${studentId}` : Prisma.empty;
  const qDate = startDay ? Prisma.sql` AND q."finishedAt" >= ${zonedInstant(startDay, '00:00', tz)}` : Prisma.empty;
  const quizzes = await prisma.$queryRaw<{ id: string; studentId: string; passed: boolean; percent: number; finishedAt: Date }[]>`
    SELECT q.id, q."studentId", q.passed, q.percent, q."finishedAt"
    FROM "QuizAttempt" q
    LEFT JOIN "CoinTransaction" t ON t."organizationId" = q."organizationId" AND t."sourceKey" = 'quiz:' || q.id
    WHERE q."organizationId" = ${organizationId}${qStudent}${qDate}
      AND q."finishedAt" IS NOT NULL AND t.id IS NULL
    LIMIT 5000`;
  if (quizzes.length) {
    await prisma.coinTransaction.createMany({
      data: quizzes.map((q) => ({
        organizationId,
        studentId: q.studentId,
        amount: quizCoins(s, q),
        kind: 'QUIZ' as const,
        sourceKey: `quiz:${q.id}`,
        sourceState: q.passed ? 'PASSED' : 'FAILED',
        createdAt: q.finishedAt,
      })),
      skipDuplicates: true,
    });
  }
}

export async function coinBalance(organizationId: string, studentId: string, tx: Db = prisma): Promise<number> {
  return (await loadWallet(organizationId, studentId, tx)).balance;
}

/** Kinds that count as "earned" for the leaderboard (spending in the shop does not lower a rank). */
export const EARNED_KINDS = ['ATTENDANCE', 'QUIZ', 'MANUAL'] as const;

export interface LeaderRow {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  earned: number;
  balance: number;
}

/**
 * Students ranked by coins earned since `from` (null = all time).
 * `where` is extra SQL on the student alias `s` (branch, group, search…), starting with " AND".
 */
export async function leaderboard(
  organizationId: string,
  opts: { from: Date | null; where?: Prisma.Sql; limit?: number; offset?: number }
): Promise<{ rows: LeaderRow[]; total: number }> {
  const from = opts.from;
  const extra = opts.where ?? Prisma.empty;
  const earnedFilter = from
    ? Prisma.sql`t.kind IN ('ATTENDANCE', 'QUIZ', 'MANUAL') AND t."createdAt" >= ${from}`
    : Prisma.sql`t.kind IN ('ATTENDANCE', 'QUIZ', 'MANUAL')`;
  const ranked = await prisma.$queryRaw<Omit<LeaderRow, 'balance'>[]>`
    SELECT s.id, s."fullName", s."avatarUrl",
      COALESCE(SUM(t.amount) FILTER (WHERE ${earnedFilter}), 0)::int AS earned
    FROM "Student" s
    LEFT JOIN "CoinTransaction" t ON t."studentId" = s.id AND t."organizationId" = s."organizationId"
    WHERE s."organizationId" = ${organizationId} AND s."deletedAt" IS NULL AND s.status IN ('ACTIVE', 'FROZEN')${extra}
    GROUP BY s.id
    ORDER BY earned DESC, s."fullName" ASC
    LIMIT ${opts.limit ?? 50} OFFSET ${opts.offset ?? 0}`;
  const [{ count }] = await prisma.$queryRaw<{ count: number }[]>`
    SELECT COUNT(*)::int AS count FROM "Student" s
    WHERE s."organizationId" = ${organizationId} AND s."deletedAt" IS NULL AND s.status IN ('ACTIVE', 'FROZEN')${extra}`;
  const wallets = await loadWallets(organizationId, ranked.map((r) => r.id));
  return { rows: ranked.map((r) => ({ ...r, balance: wallets.get(r.id)?.balance ?? 0 })), total: count };
}

/** SQL: the student has an ACTIVE enrollment in the group. */
export function inGroupSql(groupId: string): Prisma.Sql {
  return Prisma.sql` AND EXISTS (SELECT 1 FROM "Enrollment" e WHERE e."studentId" = s.id AND e."groupId" = ${groupId} AND e.status = 'ACTIVE')`;
}

/** Nothing is awarded or spent until the system is switched on. */
export async function assertCoinsOn(organizationId: string): Promise<void> {
  if (!(await getCoinSettings(organizationId)).enabled) throw new BadRequestError('The coin system is not switched on');
}

/** Buy a gift: checks the balance and stock, takes the coins. One purchase at a time per student. */
export async function redeemReward(organizationId: string, studentId: string, rewardId: string) {
  await assertCoinsOn(organizationId);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`coins:${studentId}`}))`;
    const reward = await tx.coinReward.findFirst({ where: { id: rewardId, organizationId, deletedAt: null, isActive: true } });
    if (!reward) throw new NotFoundError('Gift not found');
    const balance = await coinBalance(organizationId, studentId, tx);
    if (balance < reward.price) throw new BadRequestError('Not enough coins');
    if (reward.stock !== null) {
      const taken = await tx.coinReward.updateMany({ where: { id: reward.id, stock: { gt: 0 } }, data: { stock: { decrement: 1 } } });
      if (taken.count !== 1) throw new BadRequestError('This gift is out of stock');
    }
    const redemption = await tx.coinRedemption.create({
      data: { organizationId, studentId, rewardId: reward.id, rewardName: reward.name, price: reward.price },
    });
    await tx.coinTransaction.create({
      data: {
        organizationId,
        studentId,
        amount: -reward.price,
        kind: 'PURCHASE',
        sourceKey: `redeem:${redemption.id}`,
        note: reward.name,
      },
    });
    return { redemption, balance: balance - reward.price };
  });
}

/** The student's running courses, and what coins could take off each. */
export async function discountOptions(organizationId: string, studentId: string, balance: number, tx: Db = prisma) {
  const s = await getCoinSettings(organizationId);
  const enrollments = await tx.enrollment.findMany({
    where: { organizationId, studentId, status: 'ACTIVE', trial: false },
    select: { id: true, price: true, finalPrice: true, paidAmount: true, course: { select: { name: true } }, group: { select: { name: true } } },
  });
  const used = await tx.coinTransaction.groupBy({
    by: ['enrollmentId'],
    where: { organizationId, enrollmentId: { in: enrollments.map((e) => e.id) } },
    _sum: { discountAmount: true },
  });
  return enrollments.map((e) => ({
    enrollmentId: e.id,
    course: e.course.name,
    group: e.group?.name ?? null,
    debt: Math.max(0, Number(e.finalPrice) - Number(e.paidAmount)),
    ...coinDiscount({
      balance,
      price: Number(e.price),
      debt: Number(e.finalPrice) - Number(e.paidAmount),
      used: Number(used.find((u) => u.enrollmentId === e.id)?._sum.discountAmount ?? 0),
      coinValue: s.coinValue,
      maxPercent: s.maxDiscountPercent,
    }),
  }));
}

/** Turn coins into a discount on a course: as many as the limit, the debt and the balance allow. */
export async function applyCoinDiscount(organizationId: string, studentId: string, enrollmentId: string, createdById: string) {
  await assertCoinsOn(organizationId);
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`coins:${studentId}`}))`;
      // a payment arriving at the same moment waits, so the debt cannot go below zero
      await tx.$queryRaw`SELECT id FROM "Enrollment" WHERE id = ${enrollmentId} FOR UPDATE`;
      const balance = await coinBalance(organizationId, studentId, tx);
      const option = (await discountOptions(organizationId, studentId, balance, tx)).find((o) => o.enrollmentId === enrollmentId);
      if (!option) throw new NotFoundError('Enrollment not found');
      if (option.coins <= 0) throw new BadRequestError('No coin discount is available for this course');
      await tx.enrollment.update({ where: { id: enrollmentId }, data: { discount: { increment: option.value }, finalPrice: { decrement: option.value } } });
      await tx.coinTransaction.create({
        data: { organizationId, studentId, amount: -option.coins, kind: 'PURCHASE', enrollmentId, discountAmount: option.value, note: option.course, createdById },
      });
      return { course: option.course, coins: option.coins, value: option.value, balance: balance - option.coins };
    },
    { timeout: 20000 }
  );
}

/** "Ali Valiyev" → "Ali V." — names other students see in a leaderboard. */
export function shortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts[0]} ${parts[1]!.charAt(0)}.`;
}
