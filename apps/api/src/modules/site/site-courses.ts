import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { SITE_CATEGORIES } from '@edu-crm/shared';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { asyncHandler, ok, created, requireOrgId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { ConflictError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { revalidateSite } from '../../lib/site-revalidate';
import { intOrNull, line, slug, text, translations, url } from './common';

export const siteCoursesRouter = Router();

/** What the site still lacks for a course (the "not filled in" widget). */
export function courseMissing(c: {
  price: Prisma.Decimal | number;
  showPrice: boolean;
  shortDescription: string | null;
  imageUrl: string | null;
  durationWeeks: number | null;
  scheduleText: string | null;
  slug: string | null;
  topicsCount: number;
  mentorsCount: number;
}): string[] {
  const out: string[] = [];
  if (!c.slug) out.push('slug');
  if (!c.showPrice || Number(c.price) <= 0) out.push('price');
  if (!c.shortDescription) out.push('shortDescription');
  if (!c.imageUrl) out.push('imageUrl');
  if (!c.durationWeeks) out.push('durationWeeks');
  if (!c.scheduleText) out.push('scheduleText');
  if (c.topicsCount === 0) out.push('curriculum');
  if (c.mentorsCount === 0) out.push('mentor');
  return out;
}

const paymentOptions = z
  .object({
    full: z.boolean().default(true),
    monthly: z.boolean().default(false),
    installments: z.boolean().default(false),
    monthlyPrice: z.coerce.number().nonnegative().nullish(),
    note: z.string().max(300).nullish(),
  })
  .nullish();

const courseSiteSchema = z.object({
  name: line(2, 120).optional(),
  price: z.coerce.number().nonnegative().optional(),
  showPrice: z.boolean().optional(),
  slug: slug.nullish(),
  shortDescription: text(400),
  fullDescription: text(20000),
  imageUrl: url,
  siteCategory: z.enum(SITE_CATEGORIES).nullish(),
  hoursPractical: intOrNull(2000),
  hoursTheory: intOrNull(2000),
  durationWeeks: intOrNull(520),
  scheduleText: text(200),
  format: z.enum(['OFFLINE', 'ONLINE', 'HYBRID']).nullish(),
  paymentOptions,
  discountText: text(200),
  audience: text(2000),
  outcomes: text(4000),
  hasCertificate: z.boolean().optional(),
  siteStatus: z.enum(['OPEN', 'CLOSED', 'SOON']).optional(),
  showOnSite: z.boolean().optional(),
  sitePosition: z.coerce.number().int().min(0).max(10000).optional(),
  legacyPaths: z.array(z.string().trim().regex(/^\/[\w./-]*$/).max(200)).max(20).optional(),
  seoTitle: text(160),
  seoDescription: text(320),
  ogImageUrl: url,
  translations,
});

const moduleSchema = z.object({
  name: line(2, 120),
  slug: slug.nullish(),
  description: text(2000),
  hoursPractical: intOrNull(2000),
  hoursTheory: intOrNull(2000),
  durationWeeks: intOrNull(520),
  price: z.coerce.number().nonnegative().nullish(),
  showPrice: z.boolean().optional(),
  position: z.coerce.number().int().min(0).max(1000).optional(),
  translations,
});

export const topicsSchema = z.object({
  moduleId: z.string().cuid().nullable(),
  topics: z
    .array(z.object({ title: line(1, 300), details: text(2000), translations }))
    .max(200),
});

function json(v: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull | undefined {
  if (v === undefined) return undefined;
  return v === null ? Prisma.DbNull : (v as Prisma.InputJsonValue);
}

async function getCourse(orgId: string, id: string) {
  const course = await prisma.course.findFirst({ where: { id, organizationId: orgId, deletedAt: null } });
  if (!course) throw new NotFoundError('Course not found');
  return course;
}

siteCoursesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const rows = await prisma.course.findMany({
      where: { organizationId: orgId, deletedAt: null },
      include: {
        _count: { select: { topics: true, mentors: true, modules: { where: { deletedAt: null } } } },
      },
      orderBy: [{ showOnSite: 'desc' }, { sitePosition: 'asc' }, { name: 'asc' }],
    });
    ok(
      res,
      rows.map(({ _count, ...c }) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        status: c.status,
        price: Number(c.price),
        showPrice: c.showPrice,
        siteCategory: c.siteCategory,
        siteStatus: c.siteStatus,
        showOnSite: c.showOnSite,
        sitePosition: c.sitePosition,
        imageUrl: c.imageUrl,
        durationWeeks: c.durationWeeks,
        modulesCount: _count.modules,
        topicsCount: _count.topics,
        mentorsCount: _count.mentors,
        missing: courseMissing({ ...c, topicsCount: _count.topics, mentorsCount: _count.mentors }),
        updatedAt: c.updatedAt,
      }))
    );
  })
);

siteCoursesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const course = await prisma.course.findFirst({
      where: { id: req.params.id, organizationId: orgId, deletedAt: null },
      include: {
        modules: { where: { deletedAt: null }, orderBy: { position: 'asc' } },
        topics: { orderBy: [{ position: 'asc' }] },
        mentors: { orderBy: { position: 'asc' }, include: { mentor: { select: { id: true, fullName: true, photoUrl: true, title: true } } } },
        faqs: { where: { deletedAt: null }, orderBy: { position: 'asc' } },
      },
    });
    if (!course) throw new NotFoundError('Course not found');
    ok(res, {
      ...course,
      price: Number(course.price),
      modules: course.modules.map((m) => ({ ...m, price: m.price === null ? null : Number(m.price) })),
      mentors: course.mentors.map((cm) => cm.mentor),
      siteUrl: env.SITE_URL ?? null,
      missing: courseMissing({ ...course, topicsCount: course.topics.length, mentorsCount: course.mentors.length }),
    });
  })
);

siteCoursesRouter.patch(
  '/:id',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const course = await getCourse(orgId, req.params.id!);
    const input = courseSiteSchema.parse(req.body);
    if (input.slug) {
      const clash = await prisma.course.findFirst({
        where: { organizationId: orgId, slug: input.slug, id: { not: course.id }, deletedAt: null },
        select: { name: true },
      });
      if (clash) throw new ConflictError(`This address is already used by "${clash.name}"`);
    }
    const { paymentOptions: po, translations: tr, price, ...rest } = input;
    const updated = await prisma.course.update({
      where: { id: course.id },
      data: {
        ...rest,
        ...(price !== undefined ? { price: new Prisma.Decimal(price) } : {}),
        paymentOptions: json(po),
        translations: json(tr),
      },
    });
    await logActivity(req.user!, { action: 'site.course.updated', entityType: 'Course', entityId: course.id, meta: { fields: Object.keys(input) } }, req.ip);
    revalidateSite(orgId, [`course:${updated.slug ?? ''}`, ...(course.slug && course.slug !== updated.slug ? [`course:${course.slug}`] : [])]);
    ok(res, { ...updated, price: Number(updated.price) }, { message: 'Saved' });
  })
);

// ── Modules ──

siteCoursesRouter.post(
  '/:id/modules',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const course = await getCourse(orgId, req.params.id!);
    const input = moduleSchema.parse(req.body);
    const count = await prisma.courseModule.count({ where: { courseId: course.id, deletedAt: null } });
    const mod = await prisma.courseModule.create({
      data: {
        ...input,
        organizationId: orgId,
        courseId: course.id,
        position: input.position ?? count,
        price: input.price === undefined || input.price === null ? null : new Prisma.Decimal(input.price),
        translations: json(input.translations),
      },
    });
    revalidateSite(orgId, [`course:${course.slug ?? ''}`]);
    created(res, mod, 'Module added');
  })
);

siteCoursesRouter.patch(
  '/modules/:moduleId',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const mod = await prisma.courseModule.findFirst({ where: { id: req.params.moduleId, organizationId: orgId, deletedAt: null }, include: { course: true } });
    if (!mod) throw new NotFoundError('Module not found');
    const input = moduleSchema.partial().parse(req.body);
    const updated = await prisma.courseModule.update({
      where: { id: mod.id },
      data: {
        ...input,
        price: input.price === undefined ? undefined : input.price === null ? null : new Prisma.Decimal(input.price),
        translations: json(input.translations),
      },
    });
    revalidateSite(orgId, [`course:${mod.course.slug ?? ''}`]);
    ok(res, updated, { message: 'Saved' });
  })
);

siteCoursesRouter.delete(
  '/modules/:moduleId',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const mod = await prisma.courseModule.findFirst({ where: { id: req.params.moduleId, organizationId: orgId, deletedAt: null }, include: { course: true } });
    if (!mod) throw new NotFoundError('Module not found');
    // Soft delete: leads that applied for the module keep the reference.
    await prisma.courseModule.update({ where: { id: mod.id }, data: { deletedAt: new Date() } });
    revalidateSite(orgId, [`course:${mod.course.slug ?? ''}`]);
    ok(res, { id: mod.id }, { message: 'Deleted' });
  })
);

// ── Curriculum topics (replaced as a list per course / module) ──

export async function replaceTopics(orgId: string, courseId: string, input: z.infer<typeof topicsSchema>): Promise<number> {
  if (input.moduleId) {
    const mod = await prisma.courseModule.findFirst({ where: { id: input.moduleId, courseId, deletedAt: null }, select: { id: true } });
    if (!mod) throw new NotFoundError('Module not found');
  }
  await prisma.$transaction([
    prisma.curriculumTopic.deleteMany({ where: { courseId, moduleId: input.moduleId } }),
    prisma.curriculumTopic.createMany({
      data: input.topics.map((t, position) => ({
        organizationId: orgId,
        courseId,
        moduleId: input.moduleId,
        title: t.title,
        details: t.details ?? null,
        position,
        translations: (t.translations ?? undefined) as Prisma.InputJsonValue | undefined,
      })),
    }),
  ]);
  return input.topics.length;
}

siteCoursesRouter.put(
  '/:id/topics',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const course = await getCourse(orgId, req.params.id!);
    const n = await replaceTopics(orgId, course.id, topicsSchema.parse(req.body));
    revalidateSite(orgId, [`course:${course.slug ?? ''}`]);
    ok(res, { count: n }, { message: 'Saved' });
  })
);

// ── Mentors of a course ──

siteCoursesRouter.put(
  '/:id/mentors',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const course = await getCourse(orgId, req.params.id!);
    const { mentorIds } = z.object({ mentorIds: z.array(z.string().cuid()).max(20) }).parse(req.body);
    const found = await prisma.mentorProfile.findMany({ where: { id: { in: mentorIds }, organizationId: orgId, deletedAt: null }, select: { id: true } });
    const valid = mentorIds.filter((id) => found.some((f) => f.id === id));
    await prisma.$transaction([
      prisma.courseMentor.deleteMany({ where: { courseId: course.id } }),
      prisma.courseMentor.createMany({ data: valid.map((mentorId, position) => ({ courseId: course.id, mentorId, position })) }),
    ]);
    revalidateSite(orgId, [`course:${course.slug ?? ''}`]);
    ok(res, { mentorIds: valid }, { message: 'Saved' });
  })
);
