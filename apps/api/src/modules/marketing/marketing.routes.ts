import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { asyncHandler, ok, optionalDate, requireOrgId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { npsScore } from '../../lib/feedback';

/**
 * Marketing report (reports.marketing: Admin and Rahbar) for a period (default: last 30 days):
 * leads per channel and UTM source with conversion, operator efficiency, interest per course,
 * first-response time, NPS, daily leads. Conversion = leads of the period that became students.
 */
export const marketingRouter = Router();

const DAY = 86_400_000;

marketingRouter.get(
  '/report',
  requirePermission('reports.marketing'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const to = optionalDate(req.query.to) ?? new Date();
    const toEnd = new Date(to.getTime() + (String(req.query.to ?? '').length === 10 ? DAY : 0)); // a date means "through that day"
    const from = optionalDate(req.query.from) ?? new Date(toEnd.getTime() - 30 * DAY);
    const where: Prisma.LeadWhereInput = { organizationId: orgId, deletedAt: null, createdAt: { gte: from, lt: toEnd } };
    const won: Prisma.LeadWhereInput = { OR: [{ status: 'ENROLLED' }, { convertedStudentId: { not: null } }] };

    const [total, enrolled, lost, bySource, wonBySource, byCourse, wonByCourse, byOperator, wonByOperator, lostByOperator, slaByOperator] = await Promise.all([
      prisma.lead.count({ where }),
      prisma.lead.count({ where: { ...where, ...won } }),
      prisma.lead.count({ where: { ...where, status: 'LOST' } }),
      prisma.lead.groupBy({ by: ['source'], where, _count: { _all: true } }),
      prisma.lead.groupBy({ by: ['source'], where: { ...where, ...won }, _count: { _all: true } }),
      prisma.lead.groupBy({ by: ['courseId'], where, _count: { _all: true } }),
      prisma.lead.groupBy({ by: ['courseId'], where: { ...where, ...won }, _count: { _all: true } }),
      prisma.lead.groupBy({ by: ['assignedToId'], where, _count: { _all: true } }),
      prisma.lead.groupBy({ by: ['assignedToId'], where: { ...where, ...won }, _count: { _all: true } }),
      prisma.lead.groupBy({ by: ['assignedToId'], where: { ...where, status: 'LOST' }, _count: { _all: true } }),
      prisma.lead.groupBy({ by: ['assignedToId'], where: { ...where, slaAlertedAt: { not: null } }, _count: { _all: true } }),
    ]);
    const count = <K extends string>(rows: ({ _count: { _all: number } } & Record<K, unknown>)[], key: K, value: unknown) => rows.find((r) => r[key] === value)?._count._all ?? 0;
    const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

    const channels = bySource
      .map((r) => ({ source: r.source, leads: r._count._all, enrolled: count(wonBySource, 'source', r.source), conversion: pct(count(wonBySource, 'source', r.source), r._count._all) }))
      .sort((a, b) => b.leads - a.leads);

    const utm = await prisma.$queryRaw<{ source: string | null; campaign: string | null; leads: bigint; enrolled: bigint }[]>`
      SELECT "utm"->>'source' AS source, "utm"->>'campaign' AS campaign, COUNT(*) AS leads,
             COUNT(*) FILTER (WHERE "status" = 'ENROLLED' OR "convertedStudentId" IS NOT NULL) AS enrolled
      FROM "Lead"
      WHERE "organizationId" = ${orgId} AND "deletedAt" IS NULL AND "createdAt" >= (${from}::timestamptz AT TIME ZONE 'UTC') AND "createdAt" < (${toEnd}::timestamptz AT TIME ZONE 'UTC') AND "utm" IS NOT NULL
      GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 30`;

    const courseNames = await prisma.course.findMany({ where: { organizationId: orgId, id: { in: byCourse.map((c) => c.courseId).filter((x): x is string => Boolean(x)) } }, select: { id: true, name: true } });
    const courses = byCourse
      .map((r) => ({
        courseId: r.courseId,
        name: courseNames.find((c) => c.id === r.courseId)?.name ?? null,
        leads: r._count._all,
        enrolled: count(wonByCourse, 'courseId', r.courseId),
        conversion: pct(count(wonByCourse, 'courseId', r.courseId), r._count._all),
      }))
      .sort((a, b) => b.leads - a.leads);

    // first answer: first staff activity (not CREATED / CLIENT) after the lead came in
    const firstResponse = await prisma.$queryRaw<{ assignedToId: string | null; avg_min: number | null; answered: bigint }[]>`
      SELECT l."assignedToId", AVG(EXTRACT(EPOCH FROM (f.first_at - l."createdAt")) / 60)::float AS avg_min, COUNT(f.first_at) AS answered
      FROM "Lead" l
      LEFT JOIN LATERAL (
        SELECT MIN(a."createdAt") AS first_at FROM "LeadActivity" a
        WHERE a."leadId" = l."id" AND a."userId" IS NOT NULL AND a."type"::text NOT IN ('CREATED', 'CLIENT')
      ) f ON TRUE
      WHERE l."organizationId" = ${orgId} AND l."deletedAt" IS NULL AND l."createdAt" >= (${from}::timestamptz AT TIME ZONE 'UTC') AND l."createdAt" < (${toEnd}::timestamptz AT TIME ZONE 'UTC')
      GROUP BY l."assignedToId"`;

    const users = await prisma.user.findMany({ where: { organizationId: orgId, id: { in: byOperator.map((o) => o.assignedToId).filter((x): x is string => Boolean(x)) } }, select: { id: true, fullName: true, role: true } });
    const operators = byOperator
      .map((r) => {
        const fr = firstResponse.find((f) => f.assignedToId === r.assignedToId);
        const enrolledN = count(wonByOperator, 'assignedToId', r.assignedToId);
        return {
          userId: r.assignedToId,
          name: users.find((u) => u.id === r.assignedToId)?.fullName ?? null,
          leads: r._count._all,
          enrolled: enrolledN,
          lost: count(lostByOperator, 'assignedToId', r.assignedToId),
          conversion: pct(enrolledN, r._count._all),
          slaMissed: count(slaByOperator, 'assignedToId', r.assignedToId),
          avgFirstResponseMin: fr?.avg_min !== null && fr?.avg_min !== undefined ? Math.round(fr.avg_min) : null,
        };
      })
      .sort((a, b) => b.leads - a.leads);

    const daily = await prisma.$queryRaw<{ day: Date; leads: bigint }[]>`
      SELECT date_trunc('day', "createdAt") AS day, COUNT(*) AS leads FROM "Lead"
      WHERE "organizationId" = ${orgId} AND "deletedAt" IS NULL AND "createdAt" >= (${from}::timestamptz AT TIME ZONE 'UTC') AND "createdAt" < (${toEnd}::timestamptz AT TIME ZONE 'UTC')
      GROUP BY 1 ORDER BY 1`;

    // NPS of the answers given in the period, overall and per course
    const answers = await prisma.surveyResponse.findMany({
      where: { organizationId: orgId, submittedAt: { gte: from, lt: toEnd }, nps: { not: null } },
      select: { nps: true, group: { select: { course: { select: { id: true, name: true } } } }, survey: { select: { course: { select: { id: true, name: true } } } } },
    });
    const perCourse = new Map<string, { name: string; scores: number[] }>();
    for (const a of answers) {
      const c = a.group?.course ?? a.survey.course;
      if (!c) continue;
      const e = perCourse.get(c.id) ?? { name: c.name, scores: [] };
      e.scores.push(a.nps!);
      perCourse.set(c.id, e);
    }
    const scores = answers.map((a) => a.nps!);
    const invited = await prisma.surveyResponse.count({ where: { organizationId: orgId, invitedAt: { gte: from, lt: toEnd } } });

    const conversations = await prisma.conversation.groupBy({ by: ['channel'], where: { organizationId: orgId, createdAt: { gte: from, lt: toEnd } }, _count: { _all: true } });

    ok(res, {
      from,
      to: toEnd,
      totals: { leads: total, enrolled, lost, conversion: pct(enrolled, total), slaMissed: slaByOperator.reduce((s, r) => s + r._count._all, 0) },
      channels,
      utm: utm.map((u) => ({ source: u.source, campaign: u.campaign, leads: Number(u.leads), enrolled: Number(u.enrolled), conversion: pct(Number(u.enrolled), Number(u.leads)) })),
      courses,
      operators,
      daily: daily.map((d) => ({ day: d.day.toISOString().slice(0, 10), leads: Number(d.leads) })),
      nps: {
        score: npsScore(scores),
        answers: scores.length,
        invited,
        promoters: scores.filter((s) => s >= 9).length,
        passives: scores.filter((s) => s >= 7 && s <= 8).length,
        detractors: scores.filter((s) => s <= 6).length,
        courses: [...perCourse.entries()].map(([id, v]) => ({ courseId: id, name: v.name, answers: v.scores.length, score: npsScore(v.scores) })),
      },
      conversations: conversations.map((c) => ({ channel: c.channel, count: c._count._all })),
    });
  })
);
