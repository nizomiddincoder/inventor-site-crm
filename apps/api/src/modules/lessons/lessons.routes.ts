import { Router, type Request } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, asyncHandler, resolveOrganizationId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { MAX_QUESTIONS, MIN_QUESTIONS, materialFromRequest, materialUpload, quizSchema, removeMaterialFile } from '../../lib/material-files';
import { BadRequestError, ConflictError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { addBranchFilter } from '../../lib/branch';
import { orgToday } from '../../lib/org-time';
import { lessonNumbersForGroups, planForLesson, planSummaries } from '../../lib/course-plan';

/**
 * Lesson content written by the teacher / mentor on the web: materials (text or
 * a file) and the lesson quiz. Students receive them from the Telegram bot
 * (apps/bot/src/materials) — the bot's "📤 Yuborish" button reads these rows.
 *
 * Access: `materials.write` (TEACHER, MANAGER, ORG_ADMIN, SUPER_ADMIN). A TEACHER
 * only sees and edits lessons of groups where they are the current teacher.
 */
export const lessonsRouter = Router();
lessonsRouter.use(requirePermission('materials.write'));

// ─────────────── Scope ───────────────

/** Lesson of this org the caller may edit; 404 otherwise (no existence leak). */
async function ownLesson(req: Request, id: string) {
  const ctx = req.user!;
  const orgId = resolveOrganizationId(ctx, req.query.organizationId);
  const group: Record<string, unknown> = { deletedAt: null };
  if (ctx.role === 'TEACHER') group.teacherId = ctx.teacherId ?? '__none__';
  addBranchFilter(group, req);
  const lesson = await prisma.lesson.findFirst({
    where: { id, organizationId: orgId, group },
    include: { group: { select: { id: true, name: true, teacherId: true } } },
  });
  if (!lesson) throw new NotFoundError('Lesson not found');
  return lesson;
}

// ─────────────── Read ───────────────

// GET /api/lessons?from=YYYY-MM-DD&to=YYYY-MM-DD&groupId — the caller's lessons with material/quiz status.
// Default window: 14 days back … 28 days ahead (org timezone).
const dayParam = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();
lessonsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const q = z.object({ from: dayParam, to: dayParam, groupId: z.string().optional() }).parse(req.query);
    const from = q.from ? new Date(`${q.from}T00:00:00.000Z`) : await orgToday(orgId, -14);
    const to = q.to ? new Date(`${q.to}T00:00:00.000Z`) : await orgToday(orgId, 28);
    if (to < from || to.getTime() - from.getTime() > 120 * 86_400_000) throw new BadRequestError('Invalid date range');

    const group: Record<string, unknown> = { deletedAt: null };
    if (ctx.role === 'TEACHER') group.teacherId = ctx.teacherId ?? '__none__';
    if (q.groupId) group.id = q.groupId;
    addBranchFilter(group, req);

    const lessons = await prisma.lesson.findMany({
      where: { organizationId: orgId, date: { gte: from, lte: to }, status: { not: 'CANCELLED' }, group },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
      take: 500,
      select: {
        id: true,
        date: true,
        startTime: true,
        endTime: true,
        topic: true,
        status: true,
        groupId: true,
        contentSentAt: true,
        group: { select: { id: true, name: true, color: true, courseId: true, course: { select: { name: true } } } },
        _count: { select: { materials: true } },
        quiz: { select: { status: true, deliveredAt: true, _count: { select: { questions: true } } } },
      },
    });
    // Course plan: lesson N of the group gets plan item N.
    const numbers = await lessonNumbersForGroups(lessons.map((l) => l.groupId));
    const plans = await planSummaries(lessons.map((l) => l.group.courseId));
    ok(
      res,
      lessons.map(({ _count, quiz, ...l }) => {
        const number = numbers.get(l.id) ?? null;
        return {
          ...l,
          materialsCount: _count.materials,
          quiz: quiz ? { status: quiz.status, delivered: !!quiz.deliveredAt, questions: quiz._count.questions } : null,
          number,
          plan: number ? plans.get(`${l.group.courseId}:${number}`) ?? null : null,
        };
      })
    );
  })
);

// GET /api/lessons/:id — lesson, its materials and quiz
lessonsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const lesson = await ownLesson(req, req.params.id);
    const [materials, quiz] = await Promise.all([
      prisma.lessonMaterial.findMany({ where: { lessonId: lesson.id }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] }),
      prisma.quiz.findUnique({
        where: { lessonId: lesson.id },
        include: { questions: { orderBy: { position: 'asc' } }, _count: { select: { attempts: true } } },
      }),
    ]);
    const plan = await planForLesson(lesson);
    ok(res, {
      id: lesson.id,
      date: lesson.date,
      startTime: lesson.startTime,
      endTime: lesson.endTime,
      topic: lesson.topic,
      status: lesson.status,
      group: lesson.group,
      contentSentAt: lesson.contentSentAt,
      plan: plan
        ? {
            number: plan.number,
            courseId: plan.courseId,
            item: plan.item
              ? {
                  id: plan.item.id,
                  title: plan.item.title,
                  description: plan.item.description,
                  passPercent: plan.item.passPercent,
                  questions: plan.item.questions.length,
                  materials: plan.item.materials.map((m) => ({ id: m.id, kind: m.kind, text: m.text, fileName: m.fileName, fileSize: m.fileSize, mimeType: m.mimeType, url: m.storagePath, createdAt: m.createdAt })),
                }
              : null,
          }
        : null,
      materials: materials.map((m) => ({
        id: m.id,
        kind: m.kind,
        text: m.text,
        fileName: m.fileName,
        fileSize: m.fileSize,
        mimeType: m.mimeType,
        // Bot-sent files have no URL here; web uploads can be opened.
        url: m.storagePath,
        createdAt: m.createdAt,
      })),
      quiz: quiz
        ? {
            id: quiz.id,
            status: quiz.status,
            passPercent: quiz.passPercent,
            deliveredAt: quiz.deliveredAt,
            closesAt: quiz.closesAt,
            attempts: quiz._count.attempts,
            questions: quiz.questions.map((q) => ({ text: q.text, options: q.options, correctIndex: q.correctIndex })),
          }
        : null,
    });
  })
);

// ─────────────── Materials ───────────────

// POST /api/lessons/:id/materials — JSON {text} or multipart `file` (+ optional `text` caption)
lessonsRouter.post(
  '/:id/materials',
  (req, res, next) => {
    if (req.is('multipart/form-data')) {
      materialUpload.single('file')(req, res, next);
    } else {
      next();
    }
  },
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const lesson = await ownLesson(req, req.params.id);
    const count = await prisma.lessonMaterial.count({ where: { lessonId: lesson.id } });
    if (count >= 30) throw new ConflictError('Ko‘pi bilan 30 ta material');

    const data = await materialFromRequest(req);

    const material = await prisma.lessonMaterial.create({
      data: {
        organizationId: lesson.organizationId,
        lessonId: lesson.id,
        position: count,
        createdByUserId: ctx.id,
        ...data,
      } as Parameters<typeof prisma.lessonMaterial.create>[0]['data'],
    });
    await logActivity(ctx, { action: 'material.added', entityType: 'Lesson', entityId: lesson.id, meta: { kind: material.kind } }, req.ip ?? undefined);
    created(res, { id: material.id, kind: material.kind }, 'Material added');
  })
);

// DELETE /api/lessons/:id/materials/:materialId
lessonsRouter.delete(
  '/:id/materials/:materialId',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const lesson = await ownLesson(req, req.params.id);
    const material = await prisma.lessonMaterial.findFirst({ where: { id: req.params.materialId, lessonId: lesson.id } });
    if (!material) throw new NotFoundError('Material not found');
    await prisma.lessonMaterial.delete({ where: { id: material.id } });
    await removeMaterialFile(material.storagePath);
    await logActivity(ctx, { action: 'material.deleted', entityType: 'Lesson', entityId: lesson.id }, req.ip ?? undefined);
    ok(res, { deleted: true }, { message: 'Material deleted' });
  })
);

// ─────────────── Quiz ───────────────

// PUT /api/lessons/:id/quiz — save the whole question list (replaces it). Back to DRAFT.
lessonsRouter.put(
  '/:id/quiz',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const lesson = await ownLesson(req, req.params.id);
    const input = quizSchema.parse(req.body);
    const quiz = await prisma.quiz.findUnique({ where: { lessonId: lesson.id }, include: { _count: { select: { attempts: true } } } });
    if (quiz && quiz._count.attempts > 0) throw new ConflictError('Testni topshirishgan o‘quvchilar bor — o‘zgartirib bo‘lmaydi');
    if (quiz?.deliveredAt) throw new ConflictError('Test o‘quvchilarga yuborilgan — o‘zgartirib bo‘lmaydi');

    await prisma.$transaction(async (tx) => {
      const saved = quiz
        ? await tx.quiz.update({
            where: { id: quiz.id },
            data: { passPercent: input.passPercent, status: 'DRAFT', publishedAt: null },
          })
        : await tx.quiz.create({
            data: { organizationId: lesson.organizationId, lessonId: lesson.id, passPercent: input.passPercent, createdByUserId: ctx.id },
          });
      await tx.quizQuestion.deleteMany({ where: { quizId: saved.id } });
      if (input.questions.length) {
        await tx.quizQuestion.createMany({
          data: input.questions.map((q, i) => ({
            quizId: saved.id,
            position: i,
            text: q.text,
            options: q.options,
            correctIndex: q.correctIndex,
          })),
        });
      }
    });
    await logActivity(ctx, { action: 'quiz.saved', entityType: 'Lesson', entityId: lesson.id, meta: { questions: input.questions.length } }, req.ip ?? undefined);
    ok(res, { saved: true, questions: input.questions.length }, { message: 'Quiz saved' });
  })
);

// POST /api/lessons/:id/quiz/publish — ready for the bot's "📤 Yuborish"
lessonsRouter.post(
  '/:id/quiz/publish',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const lesson = await ownLesson(req, req.params.id);
    const quiz = await prisma.quiz.findUnique({ where: { lessonId: lesson.id }, include: { _count: { select: { questions: true } } } });
    if (!quiz) throw new NotFoundError('Quiz not found');
    if (quiz.deliveredAt) throw new ConflictError('Test allaqachon yuborilgan');
    const total = quiz._count.questions;
    if (total < MIN_QUESTIONS || total > MAX_QUESTIONS) {
      throw new BadRequestError(`Testda ${MIN_QUESTIONS} dan ${MAX_QUESTIONS} gacha savol bo‘lishi kerak (hozir ${total})`);
    }
    await prisma.quiz.update({ where: { id: quiz.id }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
    await logActivity(ctx, { action: 'quiz.published', entityType: 'Lesson', entityId: lesson.id, meta: { questions: total } }, req.ip ?? undefined);
    ok(res, { published: true, questions: total }, { message: 'Quiz published' });
  })
);

// DELETE /api/lessons/:id/quiz — only before anyone took it
lessonsRouter.delete(
  '/:id/quiz',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const lesson = await ownLesson(req, req.params.id);
    const quiz = await prisma.quiz.findUnique({ where: { lessonId: lesson.id }, include: { _count: { select: { attempts: true } } } });
    if (!quiz) throw new NotFoundError('Quiz not found');
    if (quiz._count.attempts > 0) throw new ConflictError('Testni topshirishgan o‘quvchilar bor — o‘chirib bo‘lmaydi');
    await prisma.quiz.delete({ where: { id: quiz.id } });
    await logActivity(ctx, { action: 'quiz.deleted', entityType: 'Lesson', entityId: lesson.id }, req.ip ?? undefined);
    ok(res, { deleted: true }, { message: 'Quiz deleted' });
  })
);
