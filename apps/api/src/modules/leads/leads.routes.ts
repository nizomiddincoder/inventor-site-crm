import { TRIAL_LESSONS, announceTrial, finishTrials, heldLessons } from '../../lib/trials';
import { assertLimit } from '../../lib/plan';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, parsePagination, toMeta, resolveOrganizationId, requireOrgId, parseDate, optionalDate } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { NotFoundError, BadRequestError, ForbiddenError } from '../../lib/errors';
import { hasPermission } from '../../types';
import { logActivity } from '../../lib/audit';
import { notifyNewLead } from '../../lib/notifications';
import { sendCsv } from '../../lib/csv';
import { addBranchFilter, assertBranch, assertBranchAccess, branchForCreate } from '../../lib/branch';
import { assertOwnLead, ownLeadsCondition } from '../../lib/lead-scope';
import type { Prisma } from '@prisma/client';
import { LEAD_PIPELINE, LeadSource, LeadStatus } from '@edu-crm/shared';

export const leadsRouter = Router();
leadsRouter.use(requirePermission('leads.read'));

const phoneSchema = z
  .string()
  .trim()
  .min(7, 'Phone is too short')
  .max(20)
  .regex(/^[+0-9 ()-]+$/, 'Invalid phone number');

const leadCreateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: phoneSchema,
  telegramUsername: z.string().trim().max(60).optional().nullable(),
  region: z.string().trim().max(80).optional().nullable(),
  amount: z.coerce.number().nonnegative().max(999_999_999_999).optional().nullable(),
  courseId: z.string().cuid().optional().nullable(),
  source: z.nativeEnum(LeadSource).default(LeadSource.OTHER),
  assignedToId: z.string().cuid().optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  nextContactAt: z.string().datetime().optional().nullable(),
  branchId: z.string().trim().max(40).optional().nullable(),
});

const leadUpdateSchema = leadCreateSchema.partial();

/** A new card may start in any open stage; enrolled / lost are reached later. */
const newLeadStatus = z.enum(['NEW', 'CONTACTED', 'INTERESTED', 'TRIAL', 'NEGOTIATION']).default('NEW');

const importSchema = z.object({
  rows: z.array(z.record(z.string(), z.string().max(2000))).min(1).max(1000),
});

const activitySchema = z.object({
  type: z.enum(['NOTE', 'CALL', 'CLIENT']),
  message: z.string().trim().min(1).max(2000),
});

function buildWhere(ctxOrganizationId: string | undefined, query: Record<string, unknown>) {
  const where: Record<string, unknown> = { organizationId: ctxOrganizationId, deletedAt: null };
  const status = query.status;
  if (typeof status === 'string' && status) {
    where.status = status;
  } else if (Array.isArray(status) && status.length) {
    where.status = { in: status };
  }
  if (typeof query.source === 'string' && query.source) where.source = query.source;
  if (typeof query.assignedToId === 'string' && query.assignedToId) {
    where.assignedToId = query.assignedToId === 'unassigned' ? null : query.assignedToId;
  }
  if (typeof query.courseId === 'string' && query.courseId) where.courseId = query.courseId;
  if (typeof query.q === 'string' && query.q.trim()) {
    const q = query.q.trim();
    where.OR = [
      { fullName: { contains: q, mode: 'insensitive' } },
      { phone: { contains: q } },
      { telegramUsername: { contains: q, mode: 'insensitive' } },
    ];
  }
  if (query.from || query.to) {
    where.createdAt = {
      ...(query.from ? { gte: parseDate(query.from) } : {}),
      ...(query.to ? { lte: parseDate(query.to) } : {}),
    };
  }
  // Follow-ups planned in a window (dashboard calendar): nextContactFrom ≤ nextContactAt < nextContactTo.
  const ncFrom = typeof query.nextContactFrom === 'string' ? query.nextContactFrom : '';
  const ncTo = typeof query.nextContactTo === 'string' ? query.nextContactTo : '';
  if (ncFrom || ncTo) {
    where.nextContactAt = {
      ...(ncFrom ? { gte: parseDate(ncFrom) } : {}),
      ...(ncTo ? { lt: parseDate(ncTo) } : {}),
    };
  }
  return where;
}

/** courseId / assignedToId must point at rows of the lead's own organization. */
async function assertLeadRefs(organizationId: string, refs: { courseId?: string | null; assignedToId?: string | null }) {
  if (refs.courseId) {
    const course = await prisma.course.findFirst({ where: { id: refs.courseId, organizationId, deletedAt: null }, select: { id: true } });
    if (!course) throw new NotFoundError('Course not found');
  }
  if (refs.assignedToId) {
    const user = await prisma.user.findFirst({ where: { id: refs.assignedToId, organizationId, deletedAt: null }, select: { id: true } });
    if (!user) throw new NotFoundError('Assigned user not found');
  }
}

/**
 * Which leads the user may see: those of their branches; without `leads.all`
 * (operators) only the ones assigned to them plus new, unassigned ones.
 */
function leadScope(where: Record<string, unknown>, req: import('express').Request) {
  addBranchFilter(where, req);
  const own = ownLeadsCondition(req);
  if (own) where.AND = [...((where.AND as unknown[]) ?? []), own];
  return where;
}

/** Single lead: same rules as the lists. */
function assertLeadAccess(req: import('express').Request, lead: { branchId: string | null; assignedToId: string | null }) {
  assertBranchAccess(req, lead.branchId);
  assertOwnLead(req, lead);
}

/**
 * A lead's number inside its centre: its place in the order leads arrived.
 * Deleted leads keep their place, so a number never moves to another lead.
 */
async function withNumbers<T extends { id: string }>(leads: T[]): Promise<(T & { number: number })[]> {
  if (leads.length === 0) return [];
  const ids = leads.map((l) => l.id);
  const rows = await prisma.$queryRaw<{ id: string; number: number }[]>`
    SELECT id, number FROM (
      SELECT id, (ROW_NUMBER() OVER (PARTITION BY "organizationId" ORDER BY "createdAt", id))::int AS number
      FROM "Lead"
      WHERE "organizationId" IN (SELECT DISTINCT "organizationId" FROM "Lead" WHERE id = ANY(${ids}))
    ) numbered
    WHERE id = ANY(${ids})`;
  const byId = new Map(rows.map((r) => [r.id, r.number]));
  return leads.map((l) => ({ ...l, number: byId.get(l.id) ?? 0 }));
}

const SORT_FIELDS =['createdAt', 'fullName', 'status', 'lastContactAt'] as const;

// GET /api/leads
leadsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const { page, limit, skip, take } = parsePagination(req.query);
    const where = leadScope(buildWhere(orgId, req.query), req);

    const sortField = SORT_FIELDS.includes(String(req.query.sortBy) as never)
      ? String(req.query.sortBy)
      : 'createdAt';
    const sortOrder = req.query.sortOrder === 'asc' ? 'asc' : 'desc';

    const [total, items] = await Promise.all([
      prisma.lead.count({ where }),
      prisma.lead.findMany({
        where,
        include: {
          course: { select: { id: true, name: true, price: true } },
          assignedTo: { select: { id: true, fullName: true } },
        },
        orderBy: { [sortField]: sortOrder },
        skip,
        take,
      }),
    ]);
    ok(res, await withNumbers(items), { meta: toMeta(total, page, limit) });
  })
);

// GET /api/leads/overview — where the leads came from and where they stand.
leadsRouter.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const canMoney = hasPermission(req.user!, 'payments.read');

    // only what the user may see (their branches)
    const rows = await prisma.lead.findMany({
      where: leadScope({ organizationId: orgId, deletedAt: null }, req),
      select: { id: true, fullName: true, phone: true, source: true, status: true, amount: true, convertedStudentId: true, course: { select: { price: true } } },
      orderBy: { createdAt: 'desc' },
    });

    const studentIds = rows.map((l) => l.convertedStudentId).filter((v): v is string => Boolean(v));
    const paidRows =
      canMoney && studentIds.length
        ? await prisma.payment.groupBy({ by: ['studentId'], where: { organizationId: orgId, deletedAt: null, studentId: { in: studentIds } }, _sum: { amount: true } })
        : [];
    const paidBy = new Map(paidRows.map((r) => [r.studentId, Number(r._sum.amount ?? 0)]));

    // a stage's money: the price agreed at enrolment, else the expected amount, else the course price
    const dealRows =
      canMoney && studentIds.length
        ? await prisma.enrollment.groupBy({ by: ['studentId'], where: { organizationId: orgId, studentId: { in: studentIds } }, _sum: { finalPrice: true } })
        : [];
    const dealBy = new Map(dealRows.map((r) => [r.studentId, Number(r._sum.finalPrice ?? 0)]));
    const valueOf = (l: (typeof rows)[number]) =>
      l.convertedStudentId && dealBy.has(l.convertedStudentId) ? dealBy.get(l.convertedStudentId)! : Number(l.amount ?? l.course?.price ?? 0);
    const stages = LEAD_PIPELINE.map((status) => {
      const own = rows.filter((l) => l.status === status);
      return {
        status,
        count: own.length,
        value: canMoney ? own.reduce((s, l) => s + valueOf(l), 0) : null,
        latest: own.slice(0, 5).map((l) => ({ id: l.id, fullName: l.fullName, phone: l.phone })),
      };
    });

    const sources = Object.values(LeadSource)
      .map((source) => {
        const own = rows.filter((l) => l.source === source);
        const enrolled = own.filter((l) => l.status === 'ENROLLED' || l.convertedStudentId);
        return {
          source,
          leads: own.length,
          enrolled: enrolled.length,
          conversion: own.length ? Math.round((enrolled.length / own.length) * 100) : 0,
          paid: canMoney ? enrolled.reduce((s, l) => s + (l.convertedStudentId ? paidBy.get(l.convertedStudentId) ?? 0 : 0), 0) : null,
        };
      })
      .sort((a, b) => b.leads - a.leads);

    ok(res, { sources, stages });
  })
);

// GET /api/leads/kanban
leadsRouter.get(
  '/kanban',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const where = leadScope(buildWhere(orgId, req.query), req);
    const columnLimit = Math.min(200, Number.parseInt(String(req.query.limit ?? '50'), 10) || 50);

    const [counts, leads] = await Promise.all([
      prisma.lead.groupBy({ by: ['status'], where, _count: { _all: true } }),
      prisma.lead.findMany({
        where,
        include: {
          course: { select: { id: true, name: true, price: true } },
          assignedTo: { select: { id: true, fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const countMap = new Map(counts.map((c) => [c.status, c._count._all]));
    const numbered = await withNumbers(leads);
    const columns = LEAD_PIPELINE.map((status) => {
      const all = numbered.filter((l) => l.status === status);
      // The deal is worth the agreed amount, else the course price.
      const sum = all.reduce((s, l) => s + Number(l.amount ?? l.course?.price ?? 0), 0);
      return { status, total: countMap.get(status) ?? 0, sum, leads: all.slice(0, columnLimit) };
    });
    ok(res, columns);
  })
);

// GET /api/leads/export (CSV)
leadsRouter.get(
  '/export',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const where = leadScope(buildWhere(orgId, req.query), req);
    const leads = await prisma.lead.findMany({
      where,
      include: {
        course: { select: { name: true } },
        assignedTo: { select: { fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    sendCsv(res, 'leads', ['Full name', 'Phone', 'Telegram', 'Course', 'Source', 'Status', 'Manager', 'Created'], leads.map((l) => [
      l.fullName,
      l.phone,
      l.telegramUsername,
      l.course?.name,
      l.source,
      l.status,
      l.assignedTo?.fullName,
      l.createdAt.toISOString(),
    ]));
  })
);

// POST /api/leads
leadsRouter.post(
  '/',
  requirePermission('leads.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const input = leadCreateSchema.parse(req.body);
    const status = newLeadStatus.parse(req.body?.status);
    await assertLeadRefs(orgId, input);
    const branchId = branchForCreate(req, input.branchId);
    await assertBranch(orgId, branchId, req);
    const now = new Date();

    const lead = await prisma.lead.create({
      data: {
        organizationId: orgId,
        branchId,
        fullName: input.fullName,
        phone: input.phone,
        telegramUsername: input.telegramUsername || null,
        region: input.region || null,
        amount: input.amount ?? null,
        status,
        courseId: input.courseId || null,
        source: input.source,
        assignedToId: input.assignedToId || null,
        notes: input.notes || null,
        nextContactAt: input.nextContactAt ? parseDate(input.nextContactAt) : null,
        lastContactAt: now,
        activities: {
          create: {
            organizationId: orgId,
            userId: req.user!.id,
            type: 'CREATED',
            message: 'Lead created',
          },
        },
      },
      include: {
        course: { select: { id: true, name: true } },
        assignedTo: { select: { id: true, fullName: true } },
      },
    });

    await logActivity(req.user!, { action: 'lead.created', entityType: 'Lead', entityId: lead.id }, req.ip ?? undefined);
    await notifyNewLead(orgId, lead.fullName, lead.id);
    created(res, lead, 'Lead created');
  })
);

async function getOrgLead(orgId: string | undefined, id: string) {
  const lead = await prisma.lead.findFirst({
    where: { id, organizationId: orgId, deletedAt: null },
  });
  if (!lead) throw new NotFoundError('Lead not found');
  return lead;
}

// GET /api/leads/:id
leadsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    assertLeadAccess(req, await getOrgLead(orgId, req.params.id));
    const lead = await prisma.lead.findUnique({
      where: { id: req.params.id },
      include: {
        branch: { select: { id: true, name: true } },
        course: { select: { id: true, name: true } },
        assignedTo: { select: { id: true, fullName: true } },
        activities: {
          orderBy: { createdAt: 'desc' },
          include: { user: { select: { id: true, fullName: true } } },
        },
      },
    });
    ok(res, lead ? (await withNumbers([lead]))[0] : lead);
  })
);

// PATCH /api/leads/:id
leadsRouter.patch(
  '/:id',
  requirePermission('leads.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const existing = await getOrgLead(orgId, req.params.id);
    assertLeadAccess(req, existing);
    const input = leadUpdateSchema.parse(req.body);
    await assertLeadRefs(existing.organizationId, input);
    if (input.branchId) await assertBranch(existing.organizationId, input.branchId, req);

    const lead = await prisma.lead.update({
      where: { id: existing.id },
      data: {
        fullName: input.fullName,
        phone: input.phone,
        telegramUsername: input.telegramUsername === undefined ? undefined : input.telegramUsername || null,
        region: input.region === undefined ? undefined : input.region || null,
        amount: input.amount,
        courseId: input.courseId === undefined ? undefined : input.courseId || null,
        source: input.source,
        assignedToId: input.assignedToId === undefined ? undefined : input.assignedToId || null,
        notes: input.notes === undefined ? undefined : input.notes || null,
        nextContactAt: input.nextContactAt === undefined ? undefined : input.nextContactAt ? parseDate(input.nextContactAt) : null,
        branchId: input.branchId === undefined ? undefined : input.branchId || null,
      },
      include: {
        course: { select: { id: true, name: true } },
        assignedTo: { select: { id: true, fullName: true } },
      },
    });
    await logActivity(req.user!, { action: 'lead.updated', entityType: 'Lead', entityId: lead.id }, req.ip ?? undefined);
    ok(res, lead, { message: 'Lead updated' });
  })
);

// POST /api/leads/import — rows read from a spreadsheet by the browser.
leadsRouter.post(
  '/import',
  requirePermission('leads.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const { rows } = importSchema.parse(req.body);
    const branchId = branchForCreate(req, undefined);
    await assertBranch(orgId, branchId, req);

    const [courses, existing] = await Promise.all([
      prisma.course.findMany({ where: { organizationId: orgId, deletedAt: null }, select: { id: true, name: true } }),
      prisma.lead.findMany({ where: { organizationId: orgId, deletedAt: null }, select: { phone: true } }),
    ]);
    const courseIds = new Map(courses.map((c) => [c.name.trim().toLowerCase(), c.id]));
    const digits = (v: string) => v.replace(/\D/g, '');
    const seen = new Set(existing.map((l) => digits(l.phone)));

    const data: Prisma.LeadCreateManyInput[] = [];
    let duplicates = 0;
    let invalid = 0;
    for (const row of rows) {
      const fullName = (row.fullName ?? '').trim();
      const phone = phoneSchema.safeParse(row.phone ?? '');
      if (fullName.length < 2 || !phone.success) {
        invalid += 1;
        continue;
      }
      if (seen.has(digits(phone.data))) {
        duplicates += 1;
        continue;
      }
      seen.add(digits(phone.data));
      const source = String(row.source ?? '').trim().toUpperCase();
      const amount = Number(String(row.amount ?? '').replace(/[^\d.]/g, ''));
      data.push({
        organizationId: orgId,
        branchId,
        fullName: fullName.slice(0, 120),
        phone: phone.data,
        source: (Object.values(LeadSource) as string[]).includes(source) ? (source as LeadSource) : 'OTHER',
        courseId: courseIds.get((row.course ?? '').trim().toLowerCase()) ?? null,
        region: row.region?.trim().slice(0, 80) || null,
        amount: amount > 0 && amount < 1e12 ? amount : null,
        notes: row.notes?.trim() || null,
        lastContactAt: new Date(),
      });
    }
    if (data.length) await prisma.lead.createMany({ data });
    await logActivity(req.user!, { action: 'lead.imported', entityType: 'Lead', meta: { count: data.length } }, req.ip ?? undefined);
    ok(res, { imported: data.length, duplicates, invalid }, { message: 'Leads imported' });
  })
);

// PATCH /api/leads/:id/status — Kanban drag & drop
leadsRouter.patch(
  '/:id/status',
  requirePermission('leads.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const existing = await getOrgLead(orgId, req.params.id);
    assertLeadAccess(req, existing);
    const input = z
      .object({
        status: z.nativeEnum(LeadStatus),
        lostReason: z.string().trim().max(500).optional(),
      })
      .parse(req.body);

    if (input.status === 'ENROLLED') {
      throw new BadRequestError('Convert the lead to a student instead of setting ENROLLED manually');
    }
    // a trial student who does not stay is marked lost; their place in the group is freed
    const leavingTrial = Boolean(existing.convertedStudentId) && existing.status === 'TRIAL' && input.status === 'LOST';
    if (existing.convertedStudentId && !leavingTrial) {
      throw new BadRequestError('Lead has already been converted to a student');
    }
    if (input.status === 'TRIAL' && !existing.convertedStudentId) {
      throw new BadRequestError('Choose the group for the trial lessons');
    }
    if (input.status === 'LOST' && !input.lostReason && !existing.lostReason) {
      throw new BadRequestError('Lost reason is required when marking a lead as lost');
    }

    const lead = await prisma.lead.update({
      where: { id: existing.id },
      data: {
        status: input.status,
        lostReason: input.status === 'LOST' ? input.lostReason ?? existing.lostReason : null,
        lastContactAt: new Date(),
        awaitingResponseSince: null,
        activities: {
          create: {
            organizationId: existing.organizationId,
            userId: req.user!.id,
            type: 'STATUS_CHANGE',
            message: `Status changed: ${existing.status} -> ${input.status}`,
            fromStatus: existing.status,
            toStatus: input.status,
          },
        },
      },
      include: {
        course: { select: { id: true, name: true } },
        assignedTo: { select: { id: true, fullName: true } },
      },
    });
    if (leavingTrial) {
      await prisma.enrollment.updateMany({ where: { studentId: existing.convertedStudentId!, trial: true, status: 'ACTIVE' }, data: { status: 'CANCELLED' } });
      await prisma.student.update({ where: { id: existing.convertedStudentId! }, data: { status: 'LEFT' } });
    }
    await logActivity(
      req.user!,
      { action: 'lead.status_changed', entityType: 'Lead', entityId: lead.id, meta: { from: existing.status, to: input.status } },
      req.ip ?? undefined
    );
    ok(res, lead, { message: 'Status updated' });
  })
);

// POST /api/leads/:id/activities
leadsRouter.post(
  '/:id/activities',
  requirePermission('leads.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const existing = await getOrgLead(orgId, req.params.id);
    assertLeadAccess(req, existing);
    const input = activitySchema.parse(req.body);

    const [activity] = await prisma.$transaction([
      prisma.leadActivity.create({
        data: {
          organizationId: existing.organizationId,
          leadId: existing.id,
          userId: req.user!.id,
          type: input.type,
          message: input.message,
        },
      }),
      prisma.lead.update({
        where: { id: existing.id },
        // any staff action except noting the client's own words stops the response SLA
        data: {
          ...(input.type === 'CALL' ? { lastContactAt: new Date() } : {}),
          ...(input.type !== 'CLIENT' ? { awaitingResponseSince: null } : {}),
        },
      }),
    ]);
    created(res, activity, 'Activity added');
  })
);

// GET /api/leads/:id/trial-groups — the groups being collected that this lead could try
leadsRouter.get(
  '/:id/trial-groups',
  requirePermission('leads.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const lead = await getOrgLead(orgId, req.params.id);
    assertLeadAccess(req, lead);
    const groups = await prisma.group.findMany({
      where: {
        organizationId: lead.organizationId,
        deletedAt: null,
        status: 'RECRUITING',
        ...(lead.courseId ? { courseId: lead.courseId } : {}),
        ...(lead.branchId ? { OR: [{ branchId: lead.branchId }, { branchId: null }] } : {}),
        ...(req.user!.branchIds ? { AND: [{ OR: [{ branchId: { in: req.user!.branchIds } }, { branchId: null }] }] } : {}),
      },
      select: {
        id: true, name: true, organizationId: true, startDate: true, days: true, startTime: true, endTime: true, maxStudents: true,
        course: { select: { name: true } }, teacher: { select: { fullName: true } },
        _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } },
      },
      orderBy: { startDate: 'asc' },
    });
    ok(res, await Promise.all(groups.map(async (g) => ({ ...g, organizationId: undefined, _count: undefined, students: g._count.enrollments, held: await heldLessons(g), trialLessons: TRIAL_LESSONS }))));
  })
);

// POST /api/leads/:id/trial — the lead comes for the trial lessons of a group being collected
leadsRouter.post(
  '/:id/trial',
  requirePermission('leads.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const lead = await getOrgLead(orgId, req.params.id);
    assertLeadAccess(req, lead);
    if (lead.convertedStudentId) {
      throw new BadRequestError('Lead has already been converted to a student');
    }
    const { groupId: picked } = z.object({ groupId: z.string().cuid().optional() }).parse(req.body ?? {});
    // no group named: the course's group being collected that starts soonest and still has a seat
    let groupId = picked;
    if (!groupId && lead.courseId) {
      const open = await prisma.group.findMany({
        where: {
          organizationId: lead.organizationId,
          courseId: lead.courseId,
          deletedAt: null,
          status: 'RECRUITING',
          ...(lead.branchId ? { OR: [{ branchId: lead.branchId }, { branchId: null }] } : {}),
          ...(req.user!.branchIds ? { AND: [{ OR: [{ branchId: { in: req.user!.branchIds } }, { branchId: null }] }] } : {}),
        },
        select: { id: true, maxStudents: true, _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } } },
        orderBy: { startDate: 'asc' },
      });
      groupId = open.find((g) => g.maxStudents === null || g._count.enrollments < g.maxStudents)?.id;
    }
    if (!groupId) throw new BadRequestError('No group is being collected for this course');
    const group = await prisma.group.findFirst({
      where: { id: groupId, organizationId: lead.organizationId, deletedAt: null },
      include: { course: { select: { id: true, name: true, price: true } } },
    });
    if (!group) throw new NotFoundError('Group not found');
    assertBranchAccess(req, group.branchId);
    if (group.status !== 'RECRUITING') throw new BadRequestError('Trial lessons are only in a group that is still being collected');
    if (group.maxStudents !== null && (await prisma.enrollment.count({ where: { groupId: group.id, status: 'ACTIVE' } })) >= group.maxStudents) {
      throw new BadRequestError('Selected group is full');
    }
    // the deal's agreed amount counts only for the course it was agreed for
    const price = Number((lead.courseId === group.courseId ? lead.amount : null) ?? group.course.price);

    await assertLimit(lead.organizationId, 'students');
    const student = await prisma.$transaction(async (tx) => {
      const created = await tx.student.create({
        data: {
          organizationId: lead.organizationId,
          fullName: lead.fullName,
          phone: lead.phone,
          telegram: lead.telegramUsername,
          convertedFromLeadId: lead.id,
          branchId: group.branchId ?? lead.branchId,
        },
      });
      await tx.enrollment.create({
        data: {
          organizationId: lead.organizationId,
          studentId: created.id,
          courseId: group.courseId,
          groupId: group.id,
          startDate: new Date(),
          price,
          finalPrice: 0,
          trial: true,
        },
      });
      await tx.lead.update({
        where: { id: lead.id },
        data: {
          status: 'TRIAL',
          courseId: group.courseId,
          convertedStudentId: created.id,
          lastContactAt: new Date(),
          awaitingResponseSince: null,
          activities: {
            create: {
              organizationId: lead.organizationId,
              userId: req.user!.id,
              type: 'STATUS_CHANGE',
              message: `Trial lessons in ${group.name}`,
              fromStatus: lead.status,
              toStatus: 'TRIAL',
            },
          },
        },
      });
      // the lead's cabinet and bot chat become the student's, so the messages reach them
      await tx.user.updateMany({ where: { leadId: lead.id, role: 'GUEST' }, data: { role: 'STUDENT', studentId: created.id, leadId: null } });
      await tx.telegramAccount.updateMany({ where: { leadId: lead.id }, data: { role: 'STUDENT', studentId: created.id } });
      return created;
    });
    await logActivity(req.user!, { action: 'lead.trial', entityType: 'Student', entityId: student.id, meta: { leadId: lead.id, groupId: group.id } }, req.ip ?? undefined);
    announceTrial(group.id, student.id);
    // the group may already have held its lessons
    await finishTrials({ groupId: group.id });
    ok(res, { studentId: student.id, group: { id: group.id, name: group.name } }, { message: 'Added to the trial group', status: 201 });
  })
);

// POST /api/leads/:id/convert — Lead → Student
leadsRouter.post(
  '/:id/convert',
  requirePermission('leads.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const lead = await getOrgLead(orgId, req.params.id);
    assertLeadAccess(req, lead);
    if (lead.convertedStudentId) {
      throw new BadRequestError('Lead has already been converted to a student');
    }

    const input = z
      .object({
        courseId: z.string().cuid().optional(),
        groupId: z.string().cuid().optional().nullable(),
        price: z.coerce.number().nonnegative().optional(),
        discount: z.coerce.number().nonnegative().default(0),
        startDate: z.string().datetime().optional(),
      })
      .parse(req.body);

    const courseId = input.courseId ?? lead.courseId;
    if (!courseId) {
      throw new BadRequestError('A course is required to convert a lead');
    }
    const course = await prisma.course.findFirst({
      where: { id: courseId, organizationId: orgId, deletedAt: null },
    });
    if (!course) throw new NotFoundError('Course not found');

    let group: { id: string; courseId: string; maxStudents: number | null } | null = null;
    if (input.groupId) {
      group = await prisma.group.findFirst({
        where: { id: input.groupId, organizationId: orgId, deletedAt: null },
        select: { id: true, courseId: true, maxStudents: true },
      });
      if (!group) throw new NotFoundError('Group not found');
      if (group.courseId !== courseId) {
        throw new BadRequestError('Selected group belongs to a different course');
      }
      if (group.maxStudents !== null) {
        const count = await prisma.enrollment.count({
          where: { groupId: group.id, status: 'ACTIVE' },
        });
        if (count >= group.maxStudents) {
          throw new BadRequestError('Selected group is full');
        }
      }
    }

    const price = input.price ?? Number(course.price);
    const discount = Math.min(input.discount, price);
    const finalPrice = price - discount;
    const startDate = input.startDate ? parseDate(input.startDate) : new Date();

    await assertLimit(lead.organizationId, 'students');
    const result = await prisma.$transaction(async (tx) => {
      const student = await tx.student.create({
        data: {
          organizationId: lead.organizationId,
          fullName: lead.fullName,
          phone: lead.phone,
          telegram: lead.telegramUsername,
          convertedFromLeadId: lead.id,
          branchId: lead.branchId,
        },
      });
      const enrollment = await tx.enrollment.create({
        data: {
          organizationId: lead.organizationId,
          studentId: student.id,
          courseId,
          groupId: group?.id ?? null,
          startDate,
          price,
          discount,
          finalPrice,
        },
      });
      await tx.lead.update({
        where: { id: lead.id },
        data: {
          status: 'ENROLLED',
          convertedStudentId: student.id,
          activities: {
            create: {
              organizationId: lead.organizationId,
              userId: req.user!.id,
              type: 'CONVERTED',
              message: `Converted to student and enrolled in ${course.name}`,
            },
          },
        },
      });
      // The lead's guest cabinet (signed in from the Telegram bot) becomes the student cabinet.
      await tx.user.updateMany({
        where: { leadId: lead.id, role: 'GUEST' },
        data: { role: 'STUDENT', studentId: student.id, leadId: null },
      });
      return { student, enrollment };
    });

    await logActivity(
      req.user!,
      {
        action: 'lead.converted',
        entityType: 'Student',
        entityId: result.student.id,
        meta: { leadId: lead.id, courseId, groupId: group?.id ?? null },
      },
      req.ip ?? undefined
    );
    ok(res, { student: result.student, enrollment: result.enrollment }, { message: 'Lead converted to student', status: 201 });
  })
);

// POST /api/leads/bulk
leadsRouter.post(
  '/bulk',
  requirePermission('leads.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const input = z
      .object({
        ids: z.array(z.string().cuid()).min(1).max(200),
        action: z.enum(['status', 'assign', 'delete']),
        status: z.nativeEnum(LeadStatus).optional(),
        lostReason: z.string().max(500).optional(),
        assignedToId: z.string().cuid().nullable().optional(),
      })
      .parse(req.body);

    const scope = leadScope({ organizationId: orgId, deletedAt: null, id: { in: input.ids } }, req);

    if (input.action === 'delete') {
      if (!hasPermission(req.user!, 'leads.delete')) throw new ForbiddenError('Missing permission: leads.delete');
      const res2 = await prisma.lead.updateMany({
        where: scope,
        data: { deletedAt: new Date() },
      });
      await logActivity(req.user!, { action: 'lead.bulk_delete', entityType: 'Lead', meta: { count: res2.count } });
      return ok(res, { updated: res2.count }, { message: `${res2.count} leads deleted` });
    }

    if (input.action === 'status') {
      if (!input.status || input.status === 'ENROLLED') {
        throw new BadRequestError('Invalid bulk status');
      }
      const res2 = await prisma.lead.updateMany({
        // Converted leads stay ENROLLED.
        where: { ...scope, convertedStudentId: null },
        data: { status: input.status, lostReason: input.status === 'LOST' ? input.lostReason ?? null : null },
      });
      await logActivity(req.user!, { action: 'lead.bulk_status', entityType: 'Lead', meta: { count: res2.count, status: input.status } });
      return ok(res, { updated: res2.count }, { message: `${res2.count} leads updated` });
    }

    if (input.assignedToId) {
      // Bulk assign may span orgs only for super admins; the assignee must share the leads' org.
      const assignee = await prisma.user.findFirst({
        where: { id: input.assignedToId, deletedAt: null, organizationId: orgId ?? { not: null } },
        select: { organizationId: true },
      });
      if (!assignee) throw new NotFoundError('Assigned user not found');
      scope.organizationId = assignee.organizationId ?? undefined;
    }
    const res2 = await prisma.lead.updateMany({
      where: scope,
      data: { assignedToId: input.assignedToId ?? null },
    });
    await logActivity(req.user!, { action: 'lead.bulk_assign', entityType: 'Lead', meta: { count: res2.count } });
    ok(res, { updated: res2.count }, { message: `${res2.count} leads assigned` });
  })
);

// DELETE /api/leads/:id
leadsRouter.delete(
  '/:id',
  requirePermission('leads.delete'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const existing = await getOrgLead(orgId, req.params.id);
    assertLeadAccess(req, existing);
    await prisma.lead.update({
      where: { id: existing.id },
      data: { deletedAt: new Date() },
    });
    await logActivity(req.user!, { action: 'lead.deleted', entityType: 'Lead', entityId: existing.id }, req.ip ?? undefined);
    ok(res, { deleted: true }, { message: 'Lead deleted' });
  })
);
