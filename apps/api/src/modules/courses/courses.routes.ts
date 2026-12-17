import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, parsePagination, toMeta, resolveOrganizationId, requireOrgId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { sendCsv } from '../../lib/csv';
import { CourseStatus } from '@edu-crm/shared';

export const coursesRouter = Router();
coursesRouter.use(requirePermission('courses.read'));

const courseSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().max(2000).optional().nullable(),
  category: z.string().trim().max(60).optional().nullable(),
  price: z.coerce.number().nonnegative(),
  durationMonths: z.coerce.number().int().positive().optional().nullable(),
  lessonsCount: z.coerce.number().int().positive().optional().nullable(),
  lessonDuration: z.coerce.number().int().positive().optional().nullable(),
  status: z.nativeEnum(CourseStatus).optional(),
});

function buildWhere(query: Record<string, unknown>, organizationId: string | undefined) {
  const where: Record<string, unknown> = { organizationId, deletedAt: null };
  if (typeof query.status === 'string' && query.status) where.status = query.status;
  if (typeof query.q === 'string' && query.q.trim()) {
    where.OR = [
      { name: { contains: query.q.trim(), mode: 'insensitive' } },
      { category: { contains: query.q.trim(), mode: 'insensitive' } },
    ];
  }
  return where;
}

coursesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const { page, limit, skip, take } = parsePagination(req.query);
    const where = buildWhere(req.query, orgId);
    const [total, courses] = await Promise.all([
      prisma.course.count({ where }),
      prisma.course.findMany({
        where,
        include: {
          _count: {
            select: {
              groups: { where: { deletedAt: null } },
              enrollments: { where: { status: 'ACTIVE' } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
    ]);
    ok(
      res,
      courses.map((c) => ({ ...c, price: Number(c.price), groupsCount: c._count.groups, studentsCount: c._count.enrollments, _count: undefined })),
      { meta: toMeta(total, page, limit) }
    );
  })
);

coursesRouter.get(
  '/export',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const courses = await prisma.course.findMany({
      where: buildWhere(req.query, orgId),
      include: { _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } } },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    sendCsv(res, 'courses', ['Name', 'Category', 'Price', 'Lessons', 'Active students', 'Status'], courses.map((c) => [
      c.name, c.category, Number(c.price), c.lessonsCount, c._count.enrollments, c.status,
    ]));
  })
);

coursesRouter.post(
  '/',
  requirePermission('courses.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const input = courseSchema.parse(req.body);
    const course = await prisma.course.create({
      data: { organizationId: orgId, ...input, description: input.description || null, category: input.category || null },
    });
    await logActivity(req.user!, { action: 'course.created', entityType: 'Course', entityId: course.id }, req.ip ?? undefined);
    created(res, { ...course, price: Number(course.price) }, 'Course created');
  })
);

async function getOrgCourse(orgId: string | undefined, id: string) {
  const course = await prisma.course.findFirst({ where: { id, organizationId: orgId, deletedAt: null } });
  if (!course) throw new NotFoundError('Course not found');
  return course;
}

coursesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    await getOrgCourse(orgId, req.params.id);
    const course = await prisma.course.findUnique({
      where: { id: req.params.id },
      include: {
        groups: {
          where: { deletedAt: null },
          include: {
            teacher: { select: { id: true, fullName: true } },
            _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } },
          },
          orderBy: { createdAt: 'desc' },
        },
        _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } },
      },
    });
    const revenue = await prisma.payment.aggregate({
      where: { organizationId: orgId, deletedAt: null, enrollment: { courseId: req.params.id } },
      _sum: { amount: true },
    });
    ok(res, {
      ...course,
      price: Number(course!.price),
      studentsCount: course!._count.enrollments,
      revenue: Number(revenue._sum.amount ?? 0),
    });
  })
);

coursesRouter.patch(
  '/:id',
  requirePermission('courses.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const existing = await getOrgCourse(orgId, req.params.id);
    const input = courseSchema.partial().parse(req.body);
    const course = await prisma.course.update({
      where: { id: existing.id },
      data: {
        ...input,
        description: input.description === undefined ? undefined : input.description || null,
        category: input.category === undefined ? undefined : input.category || null,
      },
    });
    await logActivity(req.user!, { action: 'course.updated', entityType: 'Course', entityId: course.id }, req.ip ?? undefined);
    ok(res, { ...course, price: Number(course.price) }, { message: 'Course updated' });
  })
);

coursesRouter.delete(
  '/:id',
  requirePermission('courses.write'),
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const existing = await getOrgCourse(orgId, req.params.id);
    await prisma.course.update({ where: { id: existing.id }, data: { deletedAt: new Date(), status: 'INACTIVE' } });
    await logActivity(req.user!, { action: 'course.deleted', entityType: 'Course', entityId: existing.id }, req.ip ?? undefined);
    ok(res, { deleted: true }, { message: 'Course deleted' });
  })
);
