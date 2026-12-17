import { prisma } from './prisma';
import { ConflictError, BadRequestError } from './errors';
import { addCalendarDays, isValidTimeString, timeToMinutes, utcCalendarDay } from '@edu-crm/shared';
import { orgToday } from './org-time';

export interface LessonSlot {
  date: Date;
  startTime: string;
  endTime: string;
  teacherId?: string | null;
  roomId?: string | null;
  groupId?: string | null;
}

/**
 * Collision rules (same organization, non-cancelled lessons, same date):
 *  - a teacher cannot teach two groups at once
 *  - a room cannot host two groups at once
 *  - the same group cannot have two lessons at once
 */
export async function assertNoCollision(
  organizationId: string | undefined,
  slot: LessonSlot,
  excludeLessonId?: string
): Promise<void> {
  if (!isValidTimeString(slot.startTime) || !isValidTimeString(slot.endTime)) {
    throw new BadRequestError('Time must be in 24-hour HH:mm format');
  }
  if (timeToMinutes(slot.endTime) <= timeToMinutes(slot.startTime)) {
    throw new BadRequestError('End time must be after start time');
  }

  // Lesson.date is a calendar day (UTC midnight) — compare by that, never by
  // server-local midnight (see packages/shared/src/dates.ts).
  const day = utcCalendarDay(slot.date);

  const sameDay = await prisma.lesson.findMany({
    where: {
      organizationId,
      date: day,
      status: { not: 'CANCELLED' },
      ...(excludeLessonId ? { id: { not: excludeLessonId } } : {}),
    },
    select: {
      id: true,
      startTime: true,
      endTime: true,
      groupId: true,
      teacherId: true,
      roomId: true,
    },
  });

  const overlaps = (other: { startTime: string; endTime: string }): boolean =>
    slot.startTime < other.endTime && other.startTime < slot.endTime;

  for (const other of sameDay) {
    if (!overlaps(other)) continue;
    if (slot.groupId && other.groupId === slot.groupId) {
      throw new ConflictError('This group already has a lesson at that time');
    }
    if (slot.teacherId && other.teacherId === slot.teacherId) {
      throw new ConflictError('The teacher already has a lesson at that time');
    }
    if (slot.roomId && other.roomId === slot.roomId) {
      throw new ConflictError('The room is already booked at that time');
    }
  }
}

/**
 * Expand a group's weekly template (days + start/end time) into lessons.
 * Skips occurrences that would collide or already exist. Returns created
 * and skipped counts.
 */
export async function generateLessonsForGroup(
  group: {
    id: string;
    organizationId: string;
    teacherId: string | null;
    roomId: string | null;
    days: number[];
    startTime: string;
    endTime: string;
    startDate: Date;
  },
  weeks: number,
  from?: Date
): Promise<{ created: number; skipped: number }> {
  if (!group.days.length) {
    throw new BadRequestError('Group has no scheduled days');
  }
  // Everything below is in calendar days (UTC midnight), independent of the
  // server timezone: "today" is today in the organization's timezone.
  const today = await orgToday(group.organizationId);
  const groupStart = utcCalendarDay(group.startDate);
  // Explicit `from` (seed/backfill) wins; otherwise start from max(today, group start).
  const base = from ? utcCalendarDay(from) : today;
  const effectiveStart = groupStart > base ? groupStart : base;

  let created = 0;
  let skipped = 0;

  const totalDays = weeks * 7;
  for (let i = 0; i < totalDays; i++) {
    const date = addCalendarDays(effectiveStart, i);
    if (!group.days.includes(date.getUTCDay())) continue;

    const existing = await prisma.lesson.findFirst({
      where: { organizationId: group.organizationId, groupId: group.id, date },
      select: { id: true },
    });
    if (existing) {
      skipped++;
      continue;
    }
    try {
      await assertNoCollision(group.organizationId, {
        date,
        startTime: group.startTime,
        endTime: group.endTime,
        teacherId: group.teacherId,
        roomId: group.roomId,
        groupId: group.id,
      });
    } catch {
      skipped++;
      continue;
    }
    await prisma.lesson.create({
      data: {
        organizationId: group.organizationId,
        groupId: group.id,
        teacherId: group.teacherId,
        roomId: group.roomId,
        date,
        startTime: group.startTime,
        endTime: group.endTime,
      },
    });
    created++;
  }
  return { created, skipped };
}
