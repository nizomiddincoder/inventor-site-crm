import type { MaterialKind, Prisma, TelegramAccount } from '@prisma/client';
import { addCalendarDays, calendarDay } from '@edu-crm/shared';
import { prisma } from '../db';
import { MAX_QUESTIONS, MIN_QUESTIONS, scoreAnswers, shuffledOrder, type ParsedQuestion } from './quiz-parse';

/** QuizAttempt.optionOrder (JSON) → per question: shown index → original option index. */
export function optionOrderOf(value: Prisma.JsonValue | null | undefined): number[][] {
  return Array.isArray(value) ? value.map((o) => (Array.isArray(o) ? o.map(Number) : [])) : [];
}

/**
 * Lesson materials & quizzes — database side (no Telegram calls here).
 * Access rules:
 *  - MENTOR: lessons of groups whose CURRENT teacher is the mentor;
 *  - ADMIN:  any lesson of the organization;
 *  - STUDENT: lessons of groups where the student has an ACTIVE enrollment.
 */

export interface MaterialInput {
  kind: MaterialKind;
  text?: string | null;
  entities?: unknown;
  fileId?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  mimeType?: string | null;
}

const lessonInclude = { group: { select: { id: true, name: true, teacherId: true } } } satisfies Prisma.LessonInclude;

export async function staffLesson(organizationId: string, account: TelegramAccount, lessonId: string) {
  return prisma.lesson.findFirst({
    where: {
      id: lessonId,
      organizationId,
      group: {
        deletedAt: null,
        ...(account.role === 'MENTOR' ? { teacherId: account.teacherId ?? '__none__' } : {}),
      },
    },
    include: lessonInclude,
  });
}

export async function staffGroups(organizationId: string, account: TelegramAccount) {
  return prisma.group.findMany({
    where: {
      organizationId,
      deletedAt: null,
      status: { in: ['RECRUITING', 'ACTIVE'] },
      ...(account.role === 'MENTOR' ? { teacherId: account.teacherId ?? '__none__' } : {}),
    },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
    take: 30,
  });
}

/** Lessons of a group from 14 days ago to 7 days ahead (org timezone), newest first. */
export async function groupLessons(organizationId: string, groupId: string, timeZone: string) {
  const today = calendarDay(timeZone);
  return prisma.lesson.findMany({
    where: {
      organizationId,
      groupId,
      status: { not: 'CANCELLED' },
      date: { gte: addCalendarDays(today, -14), lte: addCalendarDays(today, 7) },
    },
    include: { _count: { select: { materials: true } }, quiz: { select: { status: true } } },
    orderBy: [{ date: 'desc' }, { startTime: 'desc' }],
    take: 20,
  });
}

export async function listMaterials(lessonId: string) {
  return prisma.lessonMaterial.findMany({ where: { lessonId }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] });
}

export async function addMaterial(
  lesson: { id: string; organizationId: string },
  input: MaterialInput,
  createdByUserId: string | null
) {
  const count = await prisma.lessonMaterial.count({ where: { lessonId: lesson.id } });
  return prisma.lessonMaterial.create({
    data: {
      organizationId: lesson.organizationId,
      lessonId: lesson.id,
      kind: input.kind,
      text: input.text ?? null,
      entities: input.entities ? (input.entities as object) : undefined,
      fileId: input.fileId ?? null,
      fileName: input.fileName ?? null,
      fileSize: input.fileSize ?? null,
      mimeType: input.mimeType ?? null,
      position: count,
      createdByUserId,
    },
  });
}

export async function clearMaterials(lessonId: string): Promise<number> {
  return (await prisma.lessonMaterial.deleteMany({ where: { lessonId } })).count;
}

// ─────────────── Quiz building ───────────────

export async function quizOf(lessonId: string) {
  return prisma.quiz.findUnique({
    where: { lessonId },
    include: { questions: { orderBy: { position: 'asc' } }, _count: { select: { attempts: true } } },
  });
}

/** Start (or restart) building: an empty DRAFT. Refused once students have attempts. */
export async function startQuizDraft(
  lesson: { id: string; organizationId: string },
  passPercent: number,
  createdByUserId: string | null
): Promise<{ ok: true; quizId: string } | { ok: false; reason: 'has_attempts' }> {
  const existing = await quizOf(lesson.id);
  if (existing && existing._count.attempts > 0) return { ok: false, reason: 'has_attempts' };
  if (existing) {
    await prisma.$transaction([
      prisma.quizQuestion.deleteMany({ where: { quizId: existing.id } }),
      prisma.quiz.update({
        where: { id: existing.id },
        data: { status: 'DRAFT', publishedAt: null, passPercent, deliveredAt: null, closesAt: null, reportSentAt: null },
      }),
    ]);
    return { ok: true, quizId: existing.id };
  }
  const quiz = await prisma.quiz.create({
    data: { organizationId: lesson.organizationId, lessonId: lesson.id, passPercent, createdByUserId },
  });
  return { ok: true, quizId: quiz.id };
}

/** Append parsed questions (up to MAX_QUESTIONS). Returns how many were added and the new total. */
export async function addQuestions(quizId: string, questions: ParsedQuestion[]): Promise<{ added: number; total: number }> {
  return prisma.$transaction(async (tx) => {
    const quiz = await tx.quiz.findUniqueOrThrow({ where: { id: quizId }, select: { status: true } });
    if (quiz.status !== 'DRAFT') throw new Error('quiz is not a draft');
    const current = await tx.quizQuestion.count({ where: { quizId } });
    const room = Math.max(0, MAX_QUESTIONS - current);
    const toAdd = questions.slice(0, room);
    if (toAdd.length) {
      await tx.quizQuestion.createMany({
        data: toAdd.map((q, i) => ({ quizId, position: current + i, text: q.text, options: q.options, correctIndex: q.correctIndex })),
      });
    }
    return { added: toAdd.length, total: current + toAdd.length };
  });
}

export async function publishQuiz(quizId: string): Promise<{ ok: true; total: number } | { ok: false; total: number }> {
  const total = await prisma.quizQuestion.count({ where: { quizId } });
  if (total < MIN_QUESTIONS || total > MAX_QUESTIONS) return { ok: false, total };
  await prisma.quiz.update({ where: { id: quizId }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
  return { ok: true, total };
}

export async function deleteQuiz(lessonId: string): Promise<'deleted' | 'has_attempts' | 'none'> {
  const q = await quizOf(lessonId);
  if (!q) return 'none';
  if (q._count.attempts > 0) return 'has_attempts';
  await prisma.quiz.delete({ where: { id: q.id } });
  return 'deleted';
}

// ─────────────── Delivery ───────────────

/** Bot-linked students with an ACTIVE enrollment in the lesson's group. */
export async function lessonRecipients(lesson: { organizationId: string; groupId: string }) {
  const accounts = await prisma.telegramAccount.findMany({
    where: {
      organizationId: lesson.organizationId,
      role: 'STUDENT',
      student: { enrollments: { some: { groupId: lesson.groupId, status: 'ACTIVE' } } },
    },
    select: { chatId: true, studentId: true },
  });
  const seen = new Set<string>();
  return accounts.filter((a) => (seen.has(a.chatId.toString()) ? false : (seen.add(a.chatId.toString()), true)));
}

/** First delivery opens the quiz for `deadlineHours`; re-sending never extends it. */
export async function markQuizDelivered(lessonId: string, deadlineHours: number, now = new Date()) {
  await prisma.quiz.updateMany({
    where: { lessonId, status: 'PUBLISHED', deliveredAt: null },
    data: { deliveredAt: now, closesAt: new Date(now.getTime() + deadlineHours * 3600_000) },
  });
  return prisma.quiz.findUnique({ where: { lessonId }, include: { _count: { select: { questions: true } } } });
}

// ─────────────── Student side ───────────────

export async function studentLesson(organizationId: string, studentId: string, lessonId: string) {
  return prisma.lesson.findFirst({
    where: {
      id: lessonId,
      organizationId,
      group: { deletedAt: null, enrollments: { some: { studentId, status: 'ACTIVE' } } },
    },
    include: lessonInclude,
  });
}

/** Lessons of the student's groups (last 30 days) that have materials or a published quiz. */
export async function studentLessonsWithMaterials(organizationId: string, studentId: string, timeZone: string) {
  const today = calendarDay(timeZone);
  return prisma.lesson.findMany({
    where: {
      organizationId,
      date: { gte: addCalendarDays(today, -30), lte: today },
      group: { deletedAt: null, enrollments: { some: { studentId, status: 'ACTIVE' } } },
      // Own materials, a published quiz, or course-plan content already sent (Lesson.contentSentAt).
      OR: [{ materials: { some: {} } }, { quiz: { status: 'PUBLISHED' } }, { contentSentAt: { not: null } }],
    },
    include: { group: { select: { name: true } }, quiz: { select: { id: true, status: true } } },
    orderBy: [{ date: 'desc' }, { startTime: 'desc' }],
    take: 15,
  });
}

export type StartAttemptResult =
  | { ok: true; attemptId: string; finished: boolean; currentIndex: number; total: number; score: number; percent: number; passed: boolean }
  | { ok: false; reason: 'not_found' | 'not_published' | 'not_in_group' | 'not_open' | 'closed' };

export async function startOrResumeAttempt(
  organizationId: string,
  quizId: string,
  studentId: string,
  now = new Date()
): Promise<StartAttemptResult> {
  const quiz = await prisma.quiz.findFirst({
    where: { id: quizId, organizationId },
    include: { lesson: { select: { groupId: true } }, _count: { select: { questions: true } } },
  });
  if (!quiz) return { ok: false, reason: 'not_found' };
  if (quiz.status !== 'PUBLISHED') return { ok: false, reason: 'not_published' };
  const enrolled = await prisma.enrollment.count({
    where: { organizationId, studentId, groupId: quiz.lesson.groupId, status: 'ACTIVE' },
  });
  if (!enrolled) return { ok: false, reason: 'not_in_group' };

  const existing = await prisma.quizAttempt.findUnique({ where: { quizId_studentId: { quizId, studentId } } });
  if (existing) {
    // A finished attempt can always be viewed; an unfinished one only while open.
    if (!existing.finishedAt && quiz.closesAt && quiz.closesAt <= now) return { ok: false, reason: 'closed' };
    return {
      ok: true,
      attemptId: existing.id,
      finished: Boolean(existing.finishedAt),
      currentIndex: existing.currentIndex,
      total: existing.total,
      score: existing.score,
      percent: existing.percent,
      passed: existing.passed,
    };
  }
  if (!quiz.deliveredAt) return { ok: false, reason: 'not_open' };
  if (quiz.closesAt && quiz.closesAt <= now) return { ok: false, reason: 'closed' };

  // Every student gets the answer options in their own random order (harder to share answers).
  const questions = await prisma.quizQuestion.findMany({ where: { quizId }, orderBy: { position: 'asc' }, select: { options: true } });
  const optionOrder = questions.map((q) => shuffledOrder(q.options.length));
  const attempt = await prisma.quizAttempt.upsert({
    where: { quizId_studentId: { quizId, studentId } },
    create: { organizationId, quizId, studentId, total: quiz._count.questions, optionOrder },
    update: {},
  });
  return { ok: true, attemptId: attempt.id, finished: false, currentIndex: attempt.currentIndex, total: attempt.total, score: 0, percent: 0, passed: false };
}

export async function questionAt(quizId: string, position: number) {
  return prisma.quizQuestion.findUnique({ where: { quizId_position: { quizId, position } } });
}

export type AnswerResult =
  | { ok: true; finished: false; nextIndex: number; total: number }
  | { ok: true; finished: true; score: number; total: number; percent: number; passed: boolean; passPercent: number }
  | { ok: false; reason: 'not_found' | 'stale' | 'closed' };

/**
 * Record the answer to question `index` (only the current one — double taps
 * and old buttons are ignored). Finishing computes the score.
 */
export async function answerQuestion(
  attemptId: string,
  studentId: string,
  index: number,
  option: number,
  now = new Date()
): Promise<AnswerResult> {
  const attempt = await prisma.quizAttempt.findFirst({
    where: { id: attemptId, studentId },
    include: { quiz: { select: { id: true, closesAt: true, passPercent: true } } },
  });
  if (!attempt) return { ok: false, reason: 'not_found' };
  if (attempt.finishedAt || attempt.currentIndex !== index) return { ok: false, reason: 'stale' };
  // Buttons carry the shown position; store the original option index.
  const order = optionOrderOf(attempt.optionOrder)[index];
  if (order?.length) {
    if (option < 0 || option >= order.length) return { ok: false, reason: 'stale' };
    option = order[option]!;
  }
  if (attempt.quiz.closesAt && attempt.quiz.closesAt <= now) return { ok: false, reason: 'closed' };

  const claimed = await prisma.quizAttempt.updateMany({
    where: { id: attemptId, currentIndex: index, finishedAt: null },
    data: { answers: { push: option }, currentIndex: { increment: 1 } },
  });
  if (claimed.count !== 1) return { ok: false, reason: 'stale' };

  if (index + 1 < attempt.total) return { ok: true, finished: false, nextIndex: index + 1, total: attempt.total };

  const [fresh, questions] = await Promise.all([
    prisma.quizAttempt.findUniqueOrThrow({ where: { id: attemptId } }),
    prisma.quizQuestion.findMany({ where: { quizId: attempt.quizId }, orderBy: { position: 'asc' }, select: { correctIndex: true } }),
  ]);
  const s = scoreAnswers(questions, fresh.answers, attempt.quiz.passPercent);
  await prisma.quizAttempt.update({
    where: { id: attemptId },
    data: { score: s.score, total: s.total, percent: s.percent, passed: s.passed, finishedAt: now },
  });
  return { ok: true, finished: true, ...s, passPercent: attempt.quiz.passPercent };
}

// ─────────────── Results ───────────────

export interface QuizReport {
  quizId: string;
  lessonId: string;
  groupName: string;
  lessonDate: Date;
  passPercent: number;
  passed: { fullName: string; percent: number }[];
  failed: { fullName: string; percent: number; score: number; total: number }[];
  notTaken: { fullName: string }[];
  unfinished: { fullName: string }[];
}

export async function quizReport(quizId: string): Promise<QuizReport | null> {
  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    include: {
      lesson: { select: { id: true, date: true, groupId: true, group: { select: { name: true } } } },
      attempts: { include: { student: { select: { id: true, fullName: true } } } },
    },
  });
  if (!quiz) return null;
  const enrolled = await prisma.enrollment.findMany({
    where: { groupId: quiz.lesson.groupId, status: 'ACTIVE' },
    include: { student: { select: { id: true, fullName: true } } },
  });
  const byStudent = new Map(quiz.attempts.map((a) => [a.studentId, a]));
  const report: QuizReport = {
    quizId: quiz.id,
    lessonId: quiz.lesson.id,
    groupName: quiz.lesson.group.name,
    lessonDate: quiz.lesson.date,
    passPercent: quiz.passPercent,
    passed: [],
    failed: [],
    notTaken: [],
    unfinished: [],
  };
  for (const e of enrolled.sort((a, b) => a.student.fullName.localeCompare(b.student.fullName))) {
    const a = byStudent.get(e.studentId);
    if (!a) report.notTaken.push({ fullName: e.student.fullName });
    else if (!a.finishedAt) report.unfinished.push({ fullName: e.student.fullName });
    else if (a.passed) report.passed.push({ fullName: e.student.fullName, percent: a.percent });
    else report.failed.push({ fullName: e.student.fullName, percent: a.percent, score: a.score, total: a.total });
  }
  return report;
}
