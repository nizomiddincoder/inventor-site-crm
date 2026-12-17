import type { AuthContext } from '../types';

/**
 * TEACHER users only see their own groups. A TEACHER without a teacher profile
 * owns nothing — never treat a missing teacherId as "no restriction"
 * (the old `ctx.teacherId && …` checks did exactly that).
 */
export function isTeacher(ctx: AuthContext): boolean {
  return ctx.role === 'TEACHER';
}

/** true when ctx may see/manage a group whose teacher is `groupTeacherId`. */
export function ownsGroup(ctx: AuthContext, groupTeacherId: string | null | undefined): boolean {
  if (!isTeacher(ctx)) return true;
  return Boolean(ctx.teacherId) && groupTeacherId === ctx.teacherId;
}

/** Prisma `Group` where-fragment for the teacher restriction ({} for other roles). */
export function teacherGroupWhere(ctx: AuthContext): { teacherId?: string } {
  if (!isTeacher(ctx)) return {};
  return { teacherId: ctx.teacherId ?? '__none__' };
}
