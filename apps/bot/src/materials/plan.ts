import type { Api } from 'grammy';
import type { MaterialKind, Prisma } from '@prisma/client';
import { calendarDay } from '@edu-crm/shared';
import { prisma, logger } from '../db';
import type { RateLimiter } from '../broadcast/rate-limit';
import { hhmmToMinutes, localMinutes } from '../payments/schedule';
import { MIN_QUESTIONS } from './quiz-parse';
import { lessonRecipients, markQuizDelivered } from './service';
import { deliverToStudents, quizInvite, type DeliveryResult } from './send';

/**
 * Course lesson plan (CoursePlanItem, edited on the web): item N belongs to the
 * N-th non-cancelled lesson of each group of the course (by date + start time).
 * Same numbering as apps/api/src/lib/course-plan.ts — keep both in step.
 *
 * What a lesson sends: the plan item's materials, then the lesson's own extra
 * materials (LessonMaterial); the quiz is the lesson's own Quiz, or a copy of
 * the plan item's questions made on first delivery.
 */

/** Fields needed to send a material — LessonMaterial and CoursePlanMaterial both fit. */
export interface SendableMaterial {
  id: string;
  kind: MaterialKind;
  text: string | null;
  entities?: Prisma.JsonValue | null;
  fileId?: string | null;
  storagePath: string | null;
  fileName: string | null;
}

type LessonRef = { id: string; organizationId: string; groupId: string; status: string };

export async function lessonNumber(lesson: { id: string; groupId: string; status: string }): Promise<number | null> {
  if (lesson.status === 'CANCELLED') return null;
  const lessons = await prisma.lesson.findMany({
    where: { groupId: lesson.groupId, status: { not: 'CANCELLED' } },
    select: { id: true },
    orderBy: [{ date: 'asc' }, { startTime: 'asc' }, { id: 'asc' }],
  });
  const i = lessons.findIndex((l) => l.id === lesson.id);
  return i < 0 ? null : i + 1;
}

export async function planItemFor(lesson: { id: string; groupId: string; status: string }) {
  const number = await lessonNumber(lesson);
  if (!number) return null;
  const group = await prisma.group.findUnique({ where: { id: lesson.groupId }, select: { courseId: true } });
  if (!group) return null;
  return prisma.coursePlanItem.findUnique({
    where: { courseId_position: { courseId: group.courseId, position: number } },
    include: {
      materials: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
      questions: { orderBy: { position: 'asc' } },
    },
  });
}

/** Plan materials first, then the lesson's own extras. */
export async function effectiveMaterials(lesson: { id: string; groupId: string; status: string }): Promise<SendableMaterial[]> {
  const [item, own] = await Promise.all([
    planItemFor(lesson),
    prisma.lessonMaterial.findMany({ where: { lessonId: lesson.id }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] }),
  ]);
  return [...(item?.materials ?? []), ...own];
}

/**
 * The lesson's quiz. Without its own quiz, a plan item with enough questions is
 * copied into a PUBLISHED Quiz (attempts need a Quiz row). Later plan edits do
 * not touch quizzes already created.
 */
export async function ensurePlanQuiz(lesson: LessonRef) {
  const existing = await prisma.quiz.findUnique({ where: { lessonId: lesson.id }, include: { _count: { select: { questions: true } } } });
  if (existing) return existing;
  const item = await planItemFor(lesson);
  if (!item || item.questions.length < MIN_QUESTIONS) return null;
  try {
    return await prisma.quiz.create({
      data: {
        organizationId: lesson.organizationId,
        lessonId: lesson.id,
        passPercent: item.passPercent,
        status: 'PUBLISHED',
        publishedAt: new Date(),
        questions: {
          create: item.questions.map((q, i) => ({ position: i, text: q.text, options: q.options, correctIndex: q.correctIndex })),
        },
      },
      include: { _count: { select: { questions: true } } },
    });
  } catch {
    // Created concurrently (unique lessonId) — use that one.
    return prisma.quiz.findUnique({ where: { lessonId: lesson.id }, include: { _count: { select: { questions: true } } } });
  }
}

export type DeliverOutcome =
  | { ok: true; result: DeliveryResult; recipients: number; materials: number; quiz: boolean }
  | { ok: false; reason: 'nothing' | 'draft_quiz' | 'no_recipients' };

/** Send a lesson's content (plan + own) to its students; marks Lesson.contentSentAt. */
export async function deliverLesson(input: {
  api: Api;
  limiter: RateLimiter;
  lesson: LessonRef & { date: Date; startTime: string; group: { name: string } };
  crmUrl?: string;
  deadlineHours: number;
  timeZone: string;
  onStart?: (recipients: number) => void;
}): Promise<DeliverOutcome> {
  const { lesson } = input;
  const [materials, quiz] = await Promise.all([effectiveMaterials(lesson), ensurePlanQuiz(lesson)]);
  if (quiz?.status === 'DRAFT' && quiz._count.questions > 0) return { ok: false, reason: 'draft_quiz' };
  if (!materials.length && quiz?.status !== 'PUBLISHED') return { ok: false, reason: 'nothing' };
  const recipients = await lessonRecipients(lesson);
  if (!recipients.length) return { ok: false, reason: 'no_recipients' };
  const delivered = await markQuizDelivered(lesson.id, input.deadlineHours);
  const invite = delivered && delivered.status === 'PUBLISHED' ? quizInvite(delivered, delivered._count.questions, input.timeZone) : null;
  await prisma.lesson.update({ where: { id: lesson.id }, data: { contentSentAt: new Date() } });
  input.onStart?.(recipients.length);
  const result = await deliverToStudents({
    api: input.api,
    limiter: input.limiter,
    recipients,
    lesson,
    materials,
    invite,
    crmUrl: input.crmUrl,
  });
  return { ok: true, result, recipients: recipients.length, materials: materials.length, quiz: Boolean(invite) };
}

/**
 * Every minute: today's lessons (org timezone) whose end time has passed and
 * whose content was not sent yet get it automatically. Claimed with
 * `contentSentAt` so a lesson is handled once (also when nothing is planned).
 */
export async function runPlanDelivery(
  org: { id: string; timezone: string },
  deps: { api: Api; limiter: RateLimiter; crmUrl?: string; deadlineHours: number },
  now = new Date()
): Promise<{ sent: number }> {
  const today = calendarDay(org.timezone);
  const minutesNow = localMinutes(now, org.timezone);
  const lessons = await prisma.lesson.findMany({
    where: { organizationId: org.id, date: today, status: { not: 'CANCELLED' }, contentSentAt: null, group: { deletedAt: null } },
    include: { group: { select: { name: true } } },
    take: 200,
  });
  let sent = 0;
  for (const lesson of lessons) {
    if (hhmmToMinutes(lesson.endTime) > minutesNow) continue;
    // Claim: once per lesson, also across bot restarts.
    const claimed = await prisma.lesson.updateMany({ where: { id: lesson.id, contentSentAt: null }, data: { contentSentAt: now } });
    if (claimed.count !== 1) continue;
    try {
      const out = await deliverLesson({ ...deps, lesson, timeZone: org.timezone });
      // Nothing planned yet / nobody linked: release the claim — content added later today still goes out.
      if (!out.ok) await prisma.lesson.updateMany({ where: { id: lesson.id }, data: { contentSentAt: null } });
      if (out.ok) {
        sent++;
        logger.info({ lessonId: lesson.id, ...out.result }, 'lesson content sent automatically');
      }
    } catch (err) {
      logger.error({ err, lessonId: lesson.id }, 'automatic lesson delivery failed');
    }
  }
  return { sent };
}

