import { Router } from 'express';
import { prisma } from '../../lib/prisma';
import { ok, asyncHandler, parsePagination, toMeta, resolveOrganizationId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { NotFoundError } from '../../lib/errors';
import type { AuthContext } from '../../types';

/**
 * Lesson quiz results (quizzes are built and taken in the Telegram bot —
 * apps/bot/src/materials). Read-only here. Same visibility as attendance:
 * teachers only see quizzes of their own groups.
 */
export const quizzesRouter = Router();
quizzesRouter.use(requirePermission('attendance.read'));

/** Teacher → only their groups; a TEACHER without a teacher profile sees nothing. */
function groupScope(ctx: AuthContext): Record<string, unknown> {
  if (ctx.role !== 'TEACHER') return {};
  return { teacherId: ctx.teacherId ?? '__none__' };
}

// GET /api/quizzes?groupId&page&limit — published quizzes with summary stats
quizzesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const { page, limit, skip, take } = parsePagination(req.query);
    const where = {
      organizationId: orgId,
      status: 'PUBLISHED' as const,
      lesson: {
        group: {
          deletedAt: null,
          ...groupScope(ctx),
          ...(typeof req.query.groupId === 'string' && req.query.groupId ? { id: req.query.groupId } : {}),
        },
      },
    };
    const [total, quizzes] = await Promise.all([
      prisma.quiz.count({ where }),
      prisma.quiz.findMany({
        where,
        include: {
          lesson: { select: { id: true, date: true, startTime: true, group: { select: { id: true, name: true } } } },
          _count: { select: { questions: true } },
        },
        orderBy: [{ lesson: { date: 'desc' } }, { createdAt: 'desc' }],
        skip,
        take,
      }),
    ]);

    const quizIds = quizzes.map((q) => q.id);
    const groupIds = [...new Set(quizzes.map((q) => q.lesson.group.id))];
    const [attempts, enrolled] = await Promise.all([
      prisma.quizAttempt.findMany({
        where: { quizId: { in: quizIds }, finishedAt: { not: null } },
        select: { quizId: true, passed: true, percent: true },
      }),
      prisma.enrollment.groupBy({
        by: ['groupId'],
        where: { groupId: { in: groupIds }, status: 'ACTIVE' },
        _count: { _all: true },
      }),
    ]);
    const enrolledBy = new Map(enrolled.map((e) => [e.groupId, e._count._all]));

    ok(
      res,
      quizzes.map((q) => {
        const done = attempts.filter((a) => a.quizId === q.id);
        const passed = done.filter((a) => a.passed).length;
        const students = enrolledBy.get(q.lesson.group.id) ?? 0;
        return {
          id: q.id,
          lesson: q.lesson,
          questionsCount: q._count.questions,
          passPercent: q.passPercent,
          deliveredAt: q.deliveredAt,
          closesAt: q.closesAt,
          students,
          finished: done.length,
          passed,
          failed: done.length - passed,
          notTaken: Math.max(0, students - done.length),
          averagePercent: done.length ? Math.round(done.reduce((s, a) => s + a.percent, 0) / done.length) : 0,
        };
      }),
      { meta: toMeta(total, page, limit) }
    );
  })
);

// GET /api/quizzes/:id — per-student results and per-question correct rate
quizzesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = req.user!;
    const orgId = resolveOrganizationId(ctx, req.query.organizationId);
    const quiz = await prisma.quiz.findFirst({
      where: { id: req.params.id, organizationId: orgId, lesson: { group: { deletedAt: null, ...groupScope(ctx) } } },
      include: {
        lesson: {
          select: {
            id: true, date: true, startTime: true, endTime: true, groupId: true,
            group: { select: { id: true, name: true, teacher: { select: { id: true, fullName: true } } } },
          },
        },
        questions: { orderBy: { position: 'asc' } },
        attempts: { include: { student: { select: { id: true, fullName: true, phone: true } } } },
      },
    });
    if (!quiz) throw new NotFoundError('Quiz not found');

    const enrolled = await prisma.enrollment.findMany({
      where: { groupId: quiz.lesson.groupId, status: 'ACTIVE' },
      include: { student: { select: { id: true, fullName: true, phone: true } } },
    });
    const attemptBy = new Map(quiz.attempts.map((a) => [a.studentId, a]));
    const rows = new Map<string, unknown>();
    for (const e of enrolled) {
      const a = attemptBy.get(e.studentId);
      rows.set(e.studentId, {
        student: e.student,
        status: !a ? 'NOT_TAKEN' : !a.finishedAt ? 'IN_PROGRESS' : a.passed ? 'PASSED' : 'FAILED',
        score: a?.score ?? null,
        total: a?.total ?? quiz.questions.length,
        percent: a?.finishedAt ? a.percent : null,
        finishedAt: a?.finishedAt ?? null,
      });
    }
    // Students who took it but have since left the group are still shown.
    for (const a of quiz.attempts) {
      if (rows.has(a.studentId)) continue;
      rows.set(a.studentId, {
        student: a.student,
        status: !a.finishedAt ? 'IN_PROGRESS' : a.passed ? 'PASSED' : 'FAILED',
        score: a.score,
        total: a.total,
        percent: a.finishedAt ? a.percent : null,
        finishedAt: a.finishedAt,
      });
    }

    const finished = quiz.attempts.filter((a) => a.finishedAt);
    const questions = quiz.questions.map((q) => {
      const answered = finished.filter((a) => a.answers[q.position] !== undefined);
      const correct = answered.filter((a) => a.answers[q.position] === q.correctIndex).length;
      return {
        position: q.position,
        text: q.text,
        options: q.options,
        correctIndex: q.correctIndex,
        correctRate: answered.length ? Math.round((correct / answered.length) * 100) : null,
      };
    });

    ok(res, {
      id: quiz.id,
      status: quiz.status,
      passPercent: quiz.passPercent,
      deliveredAt: quiz.deliveredAt,
      closesAt: quiz.closesAt,
      lesson: quiz.lesson,
      questions,
      results: [...rows.values()].sort((a, b) =>
        (a as { student: { fullName: string } }).student.fullName.localeCompare((b as { student: { fullName: string } }).student.fullName)
      ),
    });
  })
);
