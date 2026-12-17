import { Router, type Request } from 'express';
import { Prisma, type QuizAttempt } from '@prisma/client';
import { z } from 'zod';
import { zonedInstant } from '@edu-crm/shared';
import { prisma } from '../../lib/prisma';
import { ok, asyncHandler } from '../../lib/response';
import { BadRequestError, NotFoundError } from '../../lib/errors';
import { orgTimezone, orgToday } from '../../lib/org-time';
import { lessonNumbersForGroups, planForLesson, planSummaries } from '../../lib/course-plan';
import { MIN_QUESTIONS, optionOrderOf, scoreAnswers, shuffledOrder } from '../../lib/quiz';
import { syncCoins, getCoinSettings } from '../../lib/coins';
import { env } from '../../config/env';

/**
 * Student cabinet — lessons, materials and quizzes (the same content the bot sends).
 *
 *  GET  /api/portal/lessons                 lessons of the student's groups (past ~120 days + today)
 *  GET  /api/portal/lessons/:id             materials (plan + lesson's own) and quiz state
 *  POST /api/portal/lessons/:id/quiz        start / resume the quiz → current question
 *  POST /api/portal/quiz-attempts/:id/answer {index, option}
 *
 * Content opens when the lesson has ended (org time zone) or was already sent by the bot.
 * Quiz: one attempt (shared with the bot — unique quiz+student), options shuffled per student,
 * open until Quiz.closesAt; if the bot has not sent it yet, closesAt = lesson end + QUIZ_DEADLINE_HOURS.
 */
export const portalLearningRouter = Router();

type Student = { id: string; organizationId: string };

async function currentStudent(req: Request): Promise<Student> {
  const studentId = req.user!.studentId;
  if (!studentId) throw new NotFoundError('Student not found');
  const student = await prisma.student.findFirst({ where: { id: studentId, deletedAt: null }, select: { id: true, organizationId: true } });
  if (!student) throw new NotFoundError('Student not found');
  return student;
}

/** groupId → enrollment status (the best one when there are several). */
async function studentGroups(studentId: string): Promise<Map<string, string>> {
  const rows = await prisma.enrollment.findMany({
    where: { studentId, groupId: { not: null }, status: { in: ['ACTIVE', 'FROZEN', 'COMPLETED'] } },
    select: { groupId: true, status: true },
  });
  const map = new Map<string, string>();
  for (const r of rows) if (map.get(r.groupId!) !== 'ACTIVE') map.set(r.groupId!, r.status);
  return map;
}

const lessonSelect = {
  id: true,
  organizationId: true,
  groupId: true,
  date: true,
  startTime: true,
  endTime: true,
  topic: true,
  status: true,
  contentSentAt: true,
  group: { select: { name: true, color: true, courseId: true, course: { select: { name: true } }, teacher: { select: { fullName: true } } } },
} satisfies Prisma.LessonSelect;

type LessonRow = Prisma.LessonGetPayload<{ select: typeof lessonSelect }>;

function lessonTimes(lesson: { date: Date; endTime: string }, tz: string) {
  const endsAt = zonedInstant(lesson.date, lesson.endTime, tz);
  return { endsAt, ended: endsAt.getTime() <= Date.now() };
}

/** When the quiz stops accepting answers (stored value, else what the first opening will store). */
function quizClosesAt(quiz: { closesAt: Date | null } | null, endsAt: Date): Date {
  return quiz?.closesAt ?? new Date(endsAt.getTime() + env.QUIZ_DEADLINE_HOURS * 3600_000);
}

function materialView(m: {
  id: string; kind: string; text: string | null; fileName: string | null; fileSize: number | null;
  mimeType: string | null; storagePath: string | null; fileId?: string | null;
}) {
  return {
    id: m.id,
    kind: m.kind,
    text: m.text,
    fileName: m.fileName,
    fileSize: m.fileSize,
    mimeType: m.mimeType,
    url: m.storagePath,
    /** Sent from Telegram: the file lives only in the bot chat. */
    botOnly: !m.storagePath && !!m.fileId,
  };
}

async function loadLesson(student: Student, lessonId: string) {
  const lesson = await prisma.lesson.findFirst({
    where: { id: lessonId, organizationId: student.organizationId, status: { not: 'CANCELLED' } },
    select: lessonSelect,
  });
  if (!lesson) throw new NotFoundError('Lesson not found');
  const groups = await studentGroups(student.id);
  const enrollment = groups.get(lesson.groupId);
  if (!enrollment) throw new NotFoundError('Lesson not found');
  return { lesson, enrollment };
}

/** Attempt → what the student sees (never the correct answers). */
async function attemptView(attempt: QuizAttempt, closesAt: Date | null) {
  if (attempt.finishedAt) {
    const s = await getCoinSettings(attempt.organizationId);
    const coinRow = await prisma.coinTransaction.findUnique({
      where: { organizationId_sourceKey: { organizationId: attempt.organizationId, sourceKey: `quiz:${attempt.id}` } },
      select: { amount: true },
    });
    return {
      attemptId: attempt.id,
      status: 'FINISHED' as const,
      total: attempt.total,
      index: attempt.total,
      closesAt,
      result: { score: attempt.score, total: attempt.total, percent: attempt.percent, passed: attempt.passed },
      coins: s.enabled && coinRow ? coinRow.amount : null,
    };
  }
  const question = await prisma.quizQuestion.findFirst({
    where: { quizId: attempt.quizId, position: attempt.currentIndex },
    select: { text: true, options: true },
  });
  const order = optionOrderOf(attempt.optionOrder)[attempt.currentIndex];
  const options = question
    ? order && order.length === question.options.length
      ? order.map((i) => question.options[i]!)
      : question.options
    : [];
  return {
    attemptId: attempt.id,
    status: 'IN_PROGRESS' as const,
    total: attempt.total,
    index: attempt.currentIndex,
    closesAt,
    question: question ? { text: question.text, options } : null,
  };
}

// ─────────────────────────────── GET /lessons ───────────────────────────────
portalLearningRouter.get(
  '/lessons',
  asyncHandler(async (req, res) => {
    const student = await currentStudent(req);
    const groups = await studentGroups(student.id);
    const groupIds = [...groups.keys()];
    if (!groupIds.length) return ok(res, []);

    const tz = await orgTimezone(student.organizationId);
    const today = await orgToday(student.organizationId);
    const from = new Date(today.getTime() - 120 * 86_400_000);
    const lessons = await prisma.lesson.findMany({
      where: { groupId: { in: groupIds }, status: { not: 'CANCELLED' }, date: { gte: from, lte: today } },
      orderBy: [{ date: 'desc' }, { startTime: 'desc' }],
      take: 150,
      select: {
        ...lessonSelect,
        _count: { select: { materials: true } },
        quiz: {
          select: {
            id: true, status: true, closesAt: true, passPercent: true,
            _count: { select: { questions: true } },
            attempts: { where: { studentId: student.id }, select: { finishedAt: true, percent: true, passed: true, currentIndex: true, total: true } },
          },
        },
      },
    });

    const numbers = await lessonNumbersForGroups(groupIds);
    const plans = await planSummaries(lessons.map((l) => l.group.courseId));
    const attendance = await prisma.attendance.findMany({
      where: { studentId: student.id, lessonId: { in: lessons.map((l) => l.id) } },
      select: { lessonId: true, status: true },
    });
    const attendanceBy = new Map(attendance.map((a) => [a.lessonId, a.status]));

    const rows = lessons.map((l) => {
      const { endsAt, ended } = lessonTimes(l, tz);
      const open = ended || !!l.contentSentAt;
      const number = numbers.get(l.id) ?? null;
      const plan = number ? plans.get(`${l.group.courseId}:${number}`) ?? null : null;
      const quizQuestions = l.quiz ? (l.quiz.status === 'PUBLISHED' ? l.quiz._count.questions : 0) : plan?.questions ?? 0;
      const hasQuiz = quizQuestions >= MIN_QUESTIONS;
      const attempt = l.quiz?.attempts[0] ?? null;
      const closesAt = hasQuiz ? quizClosesAt(l.quiz, endsAt) : null;
      let quizState: 'NONE' | 'LOCKED' | 'AVAILABLE' | 'IN_PROGRESS' | 'DONE' | 'CLOSED' = 'NONE';
      if (hasQuiz) {
        if (attempt?.finishedAt) quizState = 'DONE';
        else if (!open) quizState = 'LOCKED';
        else if (closesAt && closesAt.getTime() <= Date.now()) quizState = 'CLOSED';
        else quizState = attempt ? 'IN_PROGRESS' : 'AVAILABLE';
      }
      return {
        id: l.id,
        date: l.date,
        startTime: l.startTime,
        endTime: l.endTime,
        topic: l.topic,
        number,
        planTitle: plan?.title ?? null,
        group: { id: l.groupId, name: l.group.name, color: l.group.color, course: l.group.course.name },
        open,
        materials: l._count.materials + (plan?.materials ?? 0),
        attendance: attendanceBy.get(l.id) ?? null,
        quiz: hasQuiz
          ? {
              state: quizState,
              closesAt,
              questions: quizQuestions,
              result: attempt?.finishedAt ? { percent: attempt.percent, passed: attempt.passed } : null,
            }
          : null,
      };
    });
    ok(res, rows);
  })
);

// ─────────────────────────────── GET /lessons/:id ───────────────────────────────
portalLearningRouter.get(
  '/lessons/:id',
  asyncHandler(async (req, res) => {
    const student = await currentStudent(req);
    const { lesson } = await loadLesson(student, req.params.id);
    const tz = await orgTimezone(student.organizationId);
    const { endsAt, ended } = lessonTimes(lesson, tz);
    const open = ended || !!lesson.contentSentAt;

    const [plan, own, quiz] = await Promise.all([
      planForLesson(lesson),
      prisma.lessonMaterial.findMany({ where: { lessonId: lesson.id }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] }),
      prisma.quiz.findUnique({
        where: { lessonId: lesson.id },
        select: {
          id: true, status: true, closesAt: true, passPercent: true,
          _count: { select: { questions: true } },
          attempts: { where: { studentId: student.id } },
        },
      }),
    ]);

    const materials = open ? [...(plan?.item?.materials ?? []), ...own].map(materialView) : [];
    const planQuestions = plan?.item?.questions.length ?? 0;
    const questions = quiz ? (quiz.status === 'PUBLISHED' ? quiz._count.questions : 0) : planQuestions;
    const hasQuiz = questions >= MIN_QUESTIONS;
    const closesAt = hasQuiz ? quizClosesAt(quiz, endsAt) : null;
    const attempt = quiz?.attempts[0] ?? null;

    ok(res, {
      id: lesson.id,
      date: lesson.date,
      startTime: lesson.startTime,
      endTime: lesson.endTime,
      topic: lesson.topic,
      number: plan?.number ?? null,
      plan: plan?.item ? { title: plan.item.title, description: plan.item.description } : null,
      group: { id: lesson.groupId, name: lesson.group.name, color: lesson.group.color, course: lesson.group.course.name, teacher: lesson.group.teacher?.fullName ?? null },
      open,
      opensAt: open ? null : endsAt,
      materials,
      quiz: hasQuiz
        ? {
            questions,
            passPercent: quiz?.passPercent ?? plan?.item?.passPercent ?? 60,
            closesAt,
            closed: !!closesAt && closesAt.getTime() <= Date.now(),
            attempt: attempt ? await attemptView(attempt, closesAt) : null,
          }
        : null,
    });
  })
);

/** Copy the lesson plan's questions into a published quiz (same as the bot's ensurePlanQuiz). */
async function ensureQuiz(lesson: LessonRow) {
  const existing = await prisma.quiz.findUnique({ where: { lessonId: lesson.id } });
  if (existing) return existing;
  const plan = await planForLesson(lesson);
  const item = plan?.item;
  if (!item || item.questions.length < MIN_QUESTIONS) return null;
  try {
    return await prisma.quiz.create({
      data: {
        organizationId: lesson.organizationId,
        lessonId: lesson.id,
        passPercent: item.passPercent,
        status: 'PUBLISHED',
        publishedAt: new Date(),
        questions: { create: item.questions.map((q, i) => ({ position: i, text: q.text, options: q.options, correctIndex: q.correctIndex })) },
      },
    });
  } catch {
    return prisma.quiz.findUnique({ where: { lessonId: lesson.id } });
  }
}

// ─────────────────────────────── POST /lessons/:id/quiz ───────────────────────────────
portalLearningRouter.post(
  '/lessons/:id/quiz',
  asyncHandler(async (req, res) => {
    const student = await currentStudent(req);
    const { lesson, enrollment } = await loadLesson(student, req.params.id);
    const tz = await orgTimezone(student.organizationId);
    const { endsAt, ended } = lessonTimes(lesson, tz);
    if (!ended && !lesson.contentSentAt) throw new BadRequestError('The quiz opens after the lesson');

    let quiz = await ensureQuiz(lesson);
    if (!quiz || quiz.status !== 'PUBLISHED') throw new NotFoundError('This lesson has no quiz');

    const existing = await prisma.quizAttempt.findUnique({ where: { quizId_studentId: { quizId: quiz.id, studentId: student.id } } });
    if (existing) return ok(res, await attemptView(existing, quiz.closesAt ?? quizClosesAt(quiz, endsAt)));

    if (enrollment !== 'ACTIVE') throw new BadRequestError('Only active students of the group can take the quiz');

    // First opening anywhere (the bot has not sent it): start the answer window now.
    if (!quiz.deliveredAt) {
      await prisma.quiz.updateMany({
        where: { id: quiz.id, deliveredAt: null },
        data: { deliveredAt: new Date(), closesAt: quizClosesAt(null, endsAt) },
      });
      quiz = (await prisma.quiz.findUnique({ where: { id: quiz.id } }))!;
    }
    const closesAt = quiz.closesAt ?? quizClosesAt(null, endsAt);
    if (closesAt.getTime() <= Date.now()) throw new BadRequestError('The quiz is closed');

    const questions = await prisma.quizQuestion.findMany({ where: { quizId: quiz.id }, orderBy: { position: 'asc' }, select: { options: true } });
    if (questions.length < MIN_QUESTIONS) throw new NotFoundError('This lesson has no quiz');

    let attempt: QuizAttempt;
    try {
      attempt = await prisma.quizAttempt.create({
        data: {
          organizationId: student.organizationId,
          quizId: quiz.id,
          studentId: student.id,
          total: questions.length,
          optionOrder: questions.map((q) => shuffledOrder(q.options.length)),
        },
      });
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      attempt = (await prisma.quizAttempt.findUnique({ where: { quizId_studentId: { quizId: quiz.id, studentId: student.id } } }))!;
    }
    ok(res, await attemptView(attempt, closesAt));
  })
);

// ─────────────────────────────── POST /quiz-attempts/:id/answer ───────────────────────────────
const answerSchema = z.object({
  index: z.coerce.number().int().min(0),
  /** Option index as shown to the student (shuffled order). */
  option: z.coerce.number().int().min(0),
});

portalLearningRouter.post(
  '/quiz-attempts/:id/answer',
  asyncHandler(async (req, res) => {
    const student = await currentStudent(req);
    const body = answerSchema.parse(req.body);
    const attempt = await prisma.quizAttempt.findFirst({
      where: { id: req.params.id, studentId: student.id },
      include: { quiz: { select: { closesAt: true, passPercent: true } } },
    });
    if (!attempt) throw new NotFoundError('Quiz not found');
    const closesAt = attempt.quiz.closesAt;
    // Already answered (double click, another tab, the bot): just show where the attempt is.
    if (attempt.finishedAt || attempt.currentIndex !== body.index) return ok(res, await attemptView(attempt, closesAt));
    if (closesAt && closesAt.getTime() <= Date.now()) throw new BadRequestError('The quiz is closed');

    const question = await prisma.quizQuestion.findFirst({ where: { quizId: attempt.quizId, position: body.index }, select: { options: true } });
    if (!question) throw new NotFoundError('Question not found');
    if (body.option >= question.options.length) throw new BadRequestError('Invalid option');
    const order = optionOrderOf(attempt.optionOrder)[body.index];
    const original = order && order.length === question.options.length ? order[body.option]! : body.option;

    const claimed = await prisma.quizAttempt.updateMany({
      where: { id: attempt.id, currentIndex: body.index, finishedAt: null },
      data: { answers: { push: original }, currentIndex: { increment: 1 } },
    });
    let fresh = (await prisma.quizAttempt.findUnique({ where: { id: attempt.id } }))!;
    if (claimed.count === 1 && fresh.currentIndex >= fresh.total && !fresh.finishedAt) {
      const questions = await prisma.quizQuestion.findMany({ where: { quizId: attempt.quizId }, orderBy: { position: 'asc' }, select: { correctIndex: true } });
      const result = scoreAnswers(questions, fresh.answers, attempt.quiz.passPercent);
      await prisma.quizAttempt.updateMany({
        where: { id: attempt.id, finishedAt: null },
        data: { score: result.score, percent: result.percent, passed: result.passed, finishedAt: new Date() },
      });
      await syncCoins(student.organizationId, student.id);
      fresh = (await prisma.quizAttempt.findUnique({ where: { id: attempt.id } }))!;
    }
    ok(res, await attemptView(fresh, closesAt));
  })
);
