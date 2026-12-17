import { prisma } from './prisma';

/**
 * Course lesson plan (CoursePlanItem): item N belongs to the N-th lesson of a
 * group of that course. Lessons are numbered by date + start time; cancelled
 * lessons are skipped, so a cancelled class does not "eat" a plan item.
 * The same rule lives in the bot (apps/bot/src/materials/plan.ts) — keep both in step.
 */

/** lessonId → 1-based lesson number, for every non-cancelled lesson of the given groups. */
export async function lessonNumbersForGroups(groupIds: string[]): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (!groupIds.length) return result;
  const lessons = await prisma.lesson.findMany({
    where: { groupId: { in: [...new Set(groupIds)] }, status: { not: 'CANCELLED' } },
    select: { id: true, groupId: true },
    orderBy: [{ groupId: 'asc' }, { date: 'asc' }, { startTime: 'asc' }, { id: 'asc' }],
  });
  const counters = new Map<string, number>();
  for (const l of lessons) {
    const n = (counters.get(l.groupId) ?? 0) + 1;
    counters.set(l.groupId, n);
    result.set(l.id, n);
  }
  return result;
}

const planItemInclude = {
  materials: { orderBy: [{ position: 'asc' as const }, { createdAt: 'asc' as const }] },
  questions: { orderBy: { position: 'asc' as const } },
};

/** The plan item for one lesson (null: cancelled lesson, no course plan, or plan shorter than the course). */
export async function planForLesson(lesson: { id: string; groupId: string; status: string }) {
  if (lesson.status === 'CANCELLED') return null;
  const group = await prisma.group.findUnique({ where: { id: lesson.groupId }, select: { courseId: true } });
  if (!group) return null;
  const number = (await lessonNumbersForGroups([lesson.groupId])).get(lesson.id);
  if (!number) return null;
  const item = await prisma.coursePlanItem.findUnique({
    where: { courseId_position: { courseId: group.courseId, position: number } },
    include: planItemInclude,
  });
  return { number, courseId: group.courseId, item };
}

/** Plan items (title + counts) by course and position, for lesson lists. */
export async function planSummaries(courseIds: string[]) {
  const items = await prisma.coursePlanItem.findMany({
    where: { courseId: { in: [...new Set(courseIds)] } },
    select: { courseId: true, position: true, title: true, _count: { select: { materials: true, questions: true } } },
  });
  return new Map(items.map((i) => [`${i.courseId}:${i.position}`, { title: i.title, materials: i._count.materials, questions: i._count.questions }]));
}
