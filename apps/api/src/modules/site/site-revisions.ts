import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { NotificationType, Role, slugify } from '@edu-crm/shared';
import { prisma } from '../../lib/prisma';
import { asyncHandler, ok, created, requireOrgId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { revalidateSite } from '../../lib/site-revalidate';
import { notifyOrgRoles, notifyUser } from '../../lib/notifications';
import { intOrNull, socials, text, translations, url } from './common';
import { replaceTopics, topicsSchema } from './site-courses';

/**
 * Teachers do not edit the site directly: they send a revision of their own
 * mentor profile or of the curriculum of a course they teach, and an Admin
 * approves (applies) or rejects it.
 *
 *   MENTOR_PROFILE     entityId = Teacher.id   payload = mentorPayload
 *   COURSE_CURRICULUM  entityId = Course.id    payload = topicsSchema
 */
export const siteRevisionsRouter = Router();

const mentorPayload = z.object({
  photoUrl: url,
  title: text(200),
  experienceYears: intOrNull(80),
  bio: text(4000),
  socials,
  translations,
});

const submitSchema = z.discriminatedUnion('entityType', [
  z.object({ entityType: z.literal('MENTOR_PROFILE'), payload: mentorPayload }),
  z.object({ entityType: z.literal('COURSE_CURRICULUM'), entityId: z.string().cuid(), payload: topicsSchema }),
]);

/** Courses the teacher may propose a curriculum for: mentor of it, or teaches a group of it. */
async function teacherCourseIds(orgId: string, teacherId: string): Promise<string[]> {
  const [viaGroups, viaMentor] = await Promise.all([
    prisma.group.findMany({ where: { organizationId: orgId, teacherId, deletedAt: null }, select: { courseId: true }, distinct: ['courseId'] }),
    prisma.courseMentor.findMany({ where: { mentor: { teacherId, organizationId: orgId } }, select: { courseId: true } }),
  ]);
  return [...new Set([...viaGroups.map((g) => g.courseId), ...viaMentor.map((m) => m.courseId)])];
}

function teacherIdOf(req: { user?: { teacherId?: string | null } }): string {
  const id = req.user?.teacherId;
  if (!id) throw new ForbiddenError('Your account is not linked to a teacher profile');
  return id;
}

// ─────────────────────────── Teacher side ───────────────────────────

siteRevisionsRouter.get(
  '/me',
  requirePermission('mentor.self'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!);
    const teacherId = teacherIdOf(req);
    const courseIds = await teacherCourseIds(orgId, teacherId);
    const [teacher, mentor, courses, revisions] = await Promise.all([
      prisma.teacher.findFirst({ where: { id: teacherId, organizationId: orgId }, select: { id: true, fullName: true, avatarUrl: true } }),
      prisma.mentorProfile.findFirst({ where: { teacherId, organizationId: orgId, deletedAt: null } }),
      prisma.course.findMany({
        where: { id: { in: courseIds }, organizationId: orgId, deletedAt: null },
        select: {
          id: true,
          name: true,
          slug: true,
          showOnSite: true,
          modules: { where: { deletedAt: null }, orderBy: { position: 'asc' }, select: { id: true, name: true } },
          topics: { orderBy: { position: 'asc' }, select: { id: true, moduleId: true, title: true, details: true, translations: true } },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.contentRevision.findMany({
        where: { organizationId: orgId, submittedById: req.user!.id },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);
    ok(res, { teacher, mentor, courses, revisions });
  })
);

siteRevisionsRouter.post(
  '/me/revisions',
  requirePermission('mentor.self'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!);
    const teacherId = teacherIdOf(req);
    const input = submitSchema.parse(req.body);
    let entityId: string;
    if (input.entityType === 'MENTOR_PROFILE') {
      entityId = teacherId;
    } else {
      entityId = input.entityId;
      if (!(await teacherCourseIds(orgId, teacherId)).includes(entityId)) {
        throw new ForbiddenError('You can only edit the curriculum of your own courses');
      }
    }
    // One open proposal per thing: a new one replaces the previous pending one.
    const rev = await prisma.$transaction(async (tx) => {
      await tx.contentRevision.deleteMany({
        where: { organizationId: orgId, entityType: input.entityType, entityId, submittedById: req.user!.id, status: 'PENDING' },
      });
      return tx.contentRevision.create({
        data: { organizationId: orgId, entityType: input.entityType, entityId, payload: input.payload as Prisma.InputJsonValue, submittedById: req.user!.id },
      });
    });
    await logActivity(req.user!, { action: 'site.revision.submitted', entityType: input.entityType, entityId }, req.ip);
    void notifyApprovers(orgId, req.user!.fullName ?? '');
    created(res, rev, 'Sent for approval');
  })
);

async function notifyApprovers(orgId: string, who: string) {
  await notifyOrgRoles(orgId, [Role.ORG_ADMIN, Role.MANAGER], {
    type: NotificationType.SYSTEM,
    title: 'Sayt: tasdiqlash kutilmoqda',
    message: `${who} sayt uchun o‘zgartirish yubordi`,
    entityType: 'ContentRevision',
  });
}

// ─────────────────────────── Admin side ───────────────────────────

siteRevisionsRouter.get(
  '/revisions',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const status = req.query.status === 'ALL' ? undefined : ((req.query.status as string) || 'PENDING');
    const rows = await prisma.contentRevision.findMany({
      where: { organizationId: orgId, ...(status ? { status: status as 'PENDING' } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const userIds = [...new Set(rows.map((r) => r.submittedById))];
    const teacherIds = rows.filter((r) => r.entityType === 'MENTOR_PROFILE').map((r) => r.entityId);
    const courseIds = rows.filter((r) => r.entityType === 'COURSE_CURRICULUM').map((r) => r.entityId);
    const [users, mentors, courses] = await Promise.all([
      prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }),
      prisma.mentorProfile.findMany({ where: { teacherId: { in: teacherIds }, deletedAt: null }, include: { teacher: { select: { fullName: true } } } }),
      prisma.course.findMany({
        where: { id: { in: courseIds } },
        select: { id: true, name: true, modules: { select: { id: true, name: true } }, topics: { orderBy: { position: 'asc' }, select: { moduleId: true, title: true, details: true } } },
      }),
    ]);
    const teachers = await prisma.teacher.findMany({ where: { id: { in: teacherIds } }, select: { id: true, fullName: true } });
    ok(
      res,
      rows.map((r) => {
        const submittedBy = users.find((u) => u.id === r.submittedById)?.fullName ?? null;
        if (r.entityType === 'MENTOR_PROFILE') {
          const current = mentors.find((m) => m.teacherId === r.entityId) ?? null;
          return { ...r, submittedBy, title: teachers.find((t) => t.id === r.entityId)?.fullName ?? '—', current };
        }
        const course = courses.find((c) => c.id === r.entityId);
        const moduleId = (r.payload as { moduleId?: string | null }).moduleId ?? null;
        return {
          ...r,
          submittedBy,
          title: course ? `${course.name}${moduleId ? ` · ${course.modules.find((m) => m.id === moduleId)?.name ?? ''}` : ''}` : '—',
          current: course ? { topics: course.topics.filter((t) => t.moduleId === moduleId) } : null,
        };
      })
    );
  })
);

siteRevisionsRouter.post(
  '/revisions/:id/approve',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const rev = await prisma.contentRevision.findFirst({ where: { id: req.params.id, organizationId: orgId } });
    if (!rev) throw new NotFoundError('Revision not found');
    if (rev.status !== 'PENDING') throw new BadRequestError('This revision was already reviewed');
    const tags: string[] = [];

    if (rev.entityType === 'MENTOR_PROFILE') {
      const payload = mentorPayload.parse(rev.payload);
      const teacher = await prisma.teacher.findFirst({ where: { id: rev.entityId, organizationId: orgId, deletedAt: null } });
      if (!teacher) throw new NotFoundError('Teacher not found');
      const data = {
        ...payload,
        socials: payload.socials === undefined ? undefined : payload.socials === null ? Prisma.DbNull : (payload.socials as Prisma.InputJsonValue),
        translations: payload.translations === undefined ? undefined : payload.translations === null ? Prisma.DbNull : (payload.translations as Prisma.InputJsonValue),
      };
      const existing = await prisma.mentorProfile.findFirst({ where: { teacherId: teacher.id, deletedAt: null } });
      if (existing) {
        await prisma.mentorProfile.update({ where: { id: existing.id }, data });
      } else {
        let slug = slugify(teacher.fullName) || 'mentor';
        if (await prisma.mentorProfile.findFirst({ where: { organizationId: orgId, slug } })) slug = `${slug}-${teacher.id.slice(-4)}`;
        // New profiles stay hidden until the Admin turns them on.
        await prisma.mentorProfile.create({ data: { ...data, organizationId: orgId, teacherId: teacher.id, fullName: teacher.fullName, slug, showOnSite: false } });
      }
    } else if (rev.entityType === 'COURSE_CURRICULUM') {
      const payload = topicsSchema.parse(rev.payload);
      const course = await prisma.course.findFirst({ where: { id: rev.entityId, organizationId: orgId, deletedAt: null } });
      if (!course) throw new NotFoundError('Course not found');
      await replaceTopics(orgId, course.id, payload);
      tags.push(`course:${course.slug ?? ''}`);
    } else {
      throw new BadRequestError('Unknown revision type');
    }

    const updated = await prisma.contentRevision.update({
      where: { id: rev.id },
      data: { status: 'APPROVED', reviewedById: req.user!.id, reviewedAt: new Date() },
    });
    await logActivity(req.user!, { action: 'site.revision.approved', entityType: rev.entityType, entityId: rev.entityId }, req.ip);
    void notifyUser(orgId, rev.submittedById, { type: NotificationType.SYSTEM, title: 'Sayt: o‘zgartirishingiz tasdiqlandi', message: 'Endi saytda ko‘rinadi', entityType: 'ContentRevision', entityId: rev.id });
    revalidateSite(orgId, tags);
    ok(res, updated, { message: 'Approved' });
  })
);

siteRevisionsRouter.post(
  '/revisions/:id/reject',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const { note } = z.object({ note: z.string().trim().max(500).optional() }).parse(req.body ?? {});
    const rev = await prisma.contentRevision.findFirst({ where: { id: req.params.id, organizationId: orgId } });
    if (!rev) throw new NotFoundError('Revision not found');
    if (rev.status !== 'PENDING') throw new BadRequestError('This revision was already reviewed');
    const updated = await prisma.contentRevision.update({
      where: { id: rev.id },
      data: { status: 'REJECTED', reviewedById: req.user!.id, reviewedAt: new Date(), reviewNote: note || null },
    });
    await logActivity(req.user!, { action: 'site.revision.rejected', entityType: rev.entityType, entityId: rev.entityId }, req.ip);
    void notifyUser(orgId, rev.submittedById, { type: NotificationType.SYSTEM, title: 'Sayt: o‘zgartirish qaytarildi', message: note || 'Admin izoh qoldirmadi', entityType: 'ContentRevision', entityId: rev.id });
    ok(res, updated, { message: 'Rejected' });
  })
);
