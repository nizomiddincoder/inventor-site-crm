import { Router, type Request } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, resolveOrganizationId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { ConflictError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { materialFromRequest, materialUpload, quizSchema, removeMaterialFile } from '../../lib/material-files';

/**
 * Course lesson plan — materials and quizzes written once per course
 * (item N = the N-th lesson of every group of the course; lib/course-plan.ts).
 * The bot sends them to students lesson by lesson (apps/bot/src/materials/plan.ts).
 *
 * Access: `materials.write`. A TEACHER edits only courses they teach (a group
 * of the course with them as teacher); MANAGER / ORG_ADMIN any course.
 */
export const coursePlansRouter = Router();
coursePlansRouter.use(requirePermission('materials.write'));

const MAX_ITEMS = 300;
const MAX_MATERIALS = 30;

function teacherCourseFilter(req: Request) {
  const ctx = req.user!;
  return ctx.role === 'TEACHER' ? { groups: { some: { teacherId: ctx.teacherId ?? '__none__', deletedAt: null } } } : {};
}

async function ownCourse(req: Request, courseId: string) {
  const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
  const course = await prisma.course.findFirst({
    where: { id: courseId, organizationId: orgId, deletedAt: null, ...teacherCourseFilter(req) },
    select: { id: true, name: true, organizationId: true, lessonsCount: true },
  });
  if (!course) throw new NotFoundError('Course not found');
  return course;
}

async function ownItem(req: Request, itemId: string) {
  const item = await prisma.coursePlanItem.findUnique({ where: { id: itemId } });
  if (!item) throw new NotFoundError('Plan item not found');
  await ownCourse(req, item.courseId);
  return item;
}

function itemView(i: {
  id: string;
  position: number;
  title: string;
  description: string | null;
  passPercent: number;
  materials: { id: string; kind: string; text: string | null; fileName: string | null; fileSize: number | null; mimeType: string | null; storagePath: string | null; createdAt: Date }[];
  questions: { text: string; options: string[]; correctIndex: number }[];
}) {
  return {
    id: i.id,
    position: i.position,
    title: i.title,
    description: i.description,
    passPercent: i.passPercent,
    materials: i.materials.map((m) => ({
      id: m.id,
      kind: m.kind,
      text: m.text,
      fileName: m.fileName,
      fileSize: m.fileSize,
      mimeType: m.mimeType,
      url: m.storagePath,
      createdAt: m.createdAt,
    })),
    questions: i.questions.map((q) => ({ text: q.text, options: q.options, correctIndex: q.correctIndex })),
  };
}

const itemInclude = {
  materials: { orderBy: [{ position: 'asc' as const }, { createdAt: 'asc' as const }] },
  questions: { orderBy: { position: 'asc' as const } },
};

// GET /api/course-plans — courses the caller can plan, with plan size
coursePlansRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = resolveOrganizationId(req.user!, req.query.organizationId);
    const courses = await prisma.course.findMany({
      where: { organizationId: orgId, deletedAt: null, ...teacherCourseFilter(req) },
      select: {
        id: true,
        name: true,
        lessonsCount: true,
        status: true,
        _count: { select: { planItems: true, groups: { where: { deletedAt: null, status: { in: ['RECRUITING', 'ACTIVE'] } } } } },
      },
      orderBy: { name: 'asc' },
    });
    const filled = await prisma.coursePlanItem.groupBy({
      by: ['courseId'],
      where: { courseId: { in: courses.map((c) => c.id) }, OR: [{ materials: { some: {} } }, { questions: { some: {} } }] },
      _count: { _all: true },
    });
    const filledBy = new Map(filled.map((f) => [f.courseId, f._count._all]));
    ok(
      res,
      courses.map((c) => ({
        id: c.id,
        name: c.name,
        status: c.status,
        lessonsCount: c.lessonsCount,
        items: c._count.planItems,
        filledItems: filledBy.get(c.id) ?? 0,
        activeGroups: c._count.groups,
      }))
    );
  })
);

// GET /api/course-plans/:courseId — the whole plan
coursePlansRouter.get(
  '/:courseId',
  asyncHandler(async (req, res) => {
    const course = await ownCourse(req, req.params.courseId);
    const items = await prisma.coursePlanItem.findMany({ where: { courseId: course.id }, include: itemInclude, orderBy: { position: 'asc' } });
    ok(res, { course: { id: course.id, name: course.name, lessonsCount: course.lessonsCount }, items: items.map(itemView) });
  })
);

// POST /api/course-plans/:courseId/items — {title, description?} appends one lesson; {count} appends N empty ones
const newItemSchema = z.union([
  z.object({ title: z.string().trim().min(1).max(200), description: z.string().trim().max(2000).optional().nullable() }),
  z.object({ count: z.coerce.number().int().min(1).max(MAX_ITEMS) }),
]);
coursePlansRouter.post(
  '/:courseId/items',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const course = await ownCourse(req, req.params.courseId);
    const input = newItemSchema.parse(req.body);
    const last = await prisma.coursePlanItem.aggregate({ where: { courseId: course.id }, _max: { position: true } });
    const start = (last._max.position ?? 0) + 1;
    const rows =
      'count' in input
        ? Array.from({ length: input.count }, (_, i) => ({ position: start + i, title: `${start + i}-dars`, description: null }))
        : [{ position: start, title: input.title, description: input.description || null }];
    if (start - 1 + rows.length > MAX_ITEMS) throw new ConflictError(`Rejada ko‘pi bilan ${MAX_ITEMS} ta dars`);
    await prisma.coursePlanItem.createMany({
      data: rows.map((r) => ({ ...r, organizationId: course.organizationId, courseId: course.id })),
    });
    await logActivity(ctx, { action: 'course_plan.items_added', entityType: 'Course', entityId: course.id, meta: { count: rows.length } }, req.ip ?? undefined);
    created(res, { added: rows.length }, 'Plan updated');
  })
);

// PATCH /api/course-plans/items/:itemId — title / description
const patchItemSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).optional().nullable(),
});
coursePlansRouter.patch(
  '/items/:itemId',
  asyncHandler(async (req, res) => {
    const item = await ownItem(req, req.params.itemId);
    const input = patchItemSchema.parse(req.body);
    await prisma.coursePlanItem.update({
      where: { id: item.id },
      data: { title: input.title, description: input.description === undefined ? undefined : input.description || null },
    });
    ok(res, { updated: true }, { message: 'Plan updated' });
  })
);

// POST /api/course-plans/items/:itemId/move — {direction: up|down} swaps with the neighbour
coursePlansRouter.post(
  '/items/:itemId/move',
  asyncHandler(async (req, res) => {
    const item = await ownItem(req, req.params.itemId);
    const { direction } = z.object({ direction: z.enum(['up', 'down']) }).parse(req.body);
    const target = item.position + (direction === 'up' ? -1 : 1);
    const other = await prisma.coursePlanItem.findUnique({ where: { courseId_position: { courseId: item.courseId, position: target } } });
    if (!other) return ok(res, { moved: false });
    await prisma.$transaction([
      prisma.coursePlanItem.update({ where: { id: item.id }, data: { position: -1 } }),
      prisma.coursePlanItem.update({ where: { id: other.id }, data: { position: item.position } }),
      prisma.coursePlanItem.update({ where: { id: item.id }, data: { position: target } }),
    ]);
    ok(res, { moved: true });
  })
);

// DELETE /api/course-plans/items/:itemId — later lessons move up by one
coursePlansRouter.delete(
  '/items/:itemId',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const item = await ownItem(req, req.params.itemId);
    const materials = await prisma.coursePlanMaterial.findMany({ where: { itemId: item.id }, select: { storagePath: true } });
    await prisma.$transaction(async (tx) => {
      await tx.coursePlanItem.delete({ where: { id: item.id } });
      const later = await tx.coursePlanItem.findMany({
        where: { courseId: item.courseId, position: { gt: item.position } },
        orderBy: { position: 'asc' },
        select: { id: true, position: true },
      });
      for (const l of later) await tx.coursePlanItem.update({ where: { id: l.id }, data: { position: l.position - 1 } });
    });
    for (const m of materials) await removeMaterialFile(m.storagePath);
    await logActivity(ctx, { action: 'course_plan.item_deleted', entityType: 'Course', entityId: item.courseId, meta: { position: item.position } }, req.ip ?? undefined);
    ok(res, { deleted: true }, { message: 'Plan updated' });
  })
);

// POST /api/course-plans/items/:itemId/materials — JSON {text} or multipart `file` (+ `text` caption)
coursePlansRouter.post(
  '/items/:itemId/materials',
  (req, res, next) => (req.is('multipart/form-data') ? materialUpload.single('file')(req, res, next) : next()),
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const item = await ownItem(req, req.params.itemId);
    const count = await prisma.coursePlanMaterial.count({ where: { itemId: item.id } });
    if (count >= MAX_MATERIALS) throw new ConflictError(`Ko‘pi bilan ${MAX_MATERIALS} ta material`);
    const data = await materialFromRequest(req);
    const material = await prisma.coursePlanMaterial.create({
      data: { itemId: item.id, position: count, createdByUserId: ctx.id, ...data },
    });
    await logActivity(ctx, { action: 'course_plan.material_added', entityType: 'Course', entityId: item.courseId, meta: { position: item.position, kind: material.kind } }, req.ip ?? undefined);
    created(res, { id: material.id, kind: material.kind }, 'Material added');
  })
);

coursePlansRouter.delete(
  '/items/:itemId/materials/:materialId',
  asyncHandler(async (req, res) => {
    const item = await ownItem(req, req.params.itemId);
    const material = await prisma.coursePlanMaterial.findFirst({ where: { id: req.params.materialId, itemId: item.id } });
    if (!material) throw new NotFoundError('Material not found');
    await prisma.coursePlanMaterial.delete({ where: { id: material.id } });
    await removeMaterialFile(material.storagePath);
    ok(res, { deleted: true }, { message: 'Material deleted' });
  })
);

// PUT /api/course-plans/items/:itemId/quiz — replaces the question list (0 = no quiz).
// Lessons already sent keep the copy they got; later lessons get the new version.
coursePlansRouter.put(
  '/items/:itemId/quiz',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const item = await ownItem(req, req.params.itemId);
    const input = quizSchema.parse(req.body);
    await prisma.$transaction([
      prisma.coursePlanItem.update({ where: { id: item.id }, data: { passPercent: input.passPercent } }),
      prisma.coursePlanQuestion.deleteMany({ where: { itemId: item.id } }),
      prisma.coursePlanQuestion.createMany({
        data: input.questions.map((q, i) => ({ itemId: item.id, position: i, text: q.text, options: q.options, correctIndex: q.correctIndex })),
      }),
    ]);
    await logActivity(ctx, { action: 'course_plan.quiz_saved', entityType: 'Course', entityId: item.courseId, meta: { position: item.position, questions: input.questions.length } }, req.ip ?? undefined);
    ok(res, { saved: true, questions: input.questions.length }, { message: 'Quiz saved' });
  })
);
