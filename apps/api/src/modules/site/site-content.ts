import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { slugify } from '@edu-crm/shared';
import { prisma } from '../../lib/prisma';
import { asyncHandler, ok, created, requireOrgId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { BadRequestError, ConflictError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { revalidateSite } from '../../lib/site-revalidate';
import { queueDeliveries, runPublisher } from '../../lib/post-publisher';
import { intOrNull, line, slug, socials, text, translations, url } from './common';

export const siteContentRouter = Router();

function json(v: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull | undefined {
  if (v === undefined) return undefined;
  return v === null ? Prisma.DbNull : (v as Prisma.InputJsonValue);
}

const position = z.coerce.number().int().min(0).max(10000).optional();

// ─────────────────────────── Mentors ───────────────────────────

const mentorSchema = z.object({
  fullName: line(2, 120),
  teacherId: z.string().cuid().nullish(),
  slug: slug.nullish(),
  photoUrl: url,
  title: text(200),
  experienceYears: intOrNull(80),
  bio: text(4000),
  socials,
  showOnSite: z.boolean().optional(),
  position,
  translations,
});

async function assertTeacher(orgId: string, teacherId: string | null | undefined, mentorId?: string) {
  if (!teacherId) return;
  const t = await prisma.teacher.findFirst({ where: { id: teacherId, organizationId: orgId, deletedAt: null }, select: { id: true } });
  if (!t) throw new BadRequestError('Teacher not found');
  const taken = await prisma.mentorProfile.findFirst({ where: { teacherId, id: mentorId ? { not: mentorId } : undefined }, select: { fullName: true } });
  if (taken) throw new ConflictError(`This teacher already has a mentor profile ("${taken.fullName}")`);
}

async function mentorSlug(orgId: string, wanted: string | null | undefined, fullName: string, exceptId?: string): Promise<string> {
  const free = async (s: string) =>
    !(await prisma.mentorProfile.findFirst({ where: { organizationId: orgId, slug: s, id: exceptId ? { not: exceptId } : undefined }, select: { id: true } }));
  if (wanted) {
    if (!(await free(wanted))) throw new ConflictError('This address is already used by another mentor');
    return wanted;
  }
  const root = slugify(fullName) || 'mentor';
  for (let i = 0; i < 50; i++) {
    const s = i === 0 ? root : `${root}-${i + 1}`;
    if (await free(s)) return s;
  }
  return `${root}-${Date.now()}`;
}

siteContentRouter.get(
  '/mentors',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const rows = await prisma.mentorProfile.findMany({
      where: { organizationId: orgId, deletedAt: null },
      include: {
        teacher: { select: { id: true, fullName: true, avatarUrl: true } },
        courses: { include: { course: { select: { id: true, name: true } } } },
      },
      orderBy: [{ position: 'asc' }, { fullName: 'asc' }],
    });
    ok(res, rows.map((m) => ({ ...m, courses: m.courses.map((c) => c.course) })));
  })
);

/** CRM teachers not linked to a mentor profile yet (for the "link" picker). */
siteContentRouter.get(
  '/mentors/teachers',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const rows = await prisma.teacher.findMany({
      where: { organizationId: orgId, deletedAt: null },
      select: { id: true, fullName: true, avatarUrl: true, specialization: true, experienceYears: true, mentorProfile: { select: { id: true } } },
      orderBy: { fullName: 'asc' },
    });
    ok(res, rows.map(({ mentorProfile, ...t }) => ({ ...t, mentorId: mentorProfile?.id ?? null })));
  })
);

siteContentRouter.post(
  '/mentors',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const input = mentorSchema.parse(req.body);
    await assertTeacher(orgId, input.teacherId);
    const m = await prisma.mentorProfile.create({
      data: { ...input, organizationId: orgId, slug: await mentorSlug(orgId, input.slug, input.fullName), socials: json(input.socials), translations: json(input.translations) },
    });
    revalidateSite(orgId);
    created(res, m, 'Mentor added');
  })
);

siteContentRouter.patch(
  '/mentors/:id',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const m = await prisma.mentorProfile.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!m) throw new NotFoundError('Mentor not found');
    const input = mentorSchema.partial().parse(req.body);
    if (input.teacherId !== undefined) await assertTeacher(orgId, input.teacherId, m.id);
    if (input.slug) input.slug = await mentorSlug(orgId, input.slug, m.fullName, m.id);
    const updated = await prisma.mentorProfile.update({
      where: { id: m.id },
      data: { ...input, socials: json(input.socials), translations: json(input.translations) },
    });
    revalidateSite(orgId);
    ok(res, updated, { message: 'Saved' });
  })
);

siteContentRouter.delete(
  '/mentors/:id',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const m = await prisma.mentorProfile.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!m) throw new NotFoundError('Mentor not found');
    await prisma.$transaction([
      prisma.courseMentor.deleteMany({ where: { mentorId: m.id } }),
      // free the teacher link so a new profile can be made for them
      prisma.mentorProfile.update({ where: { id: m.id }, data: { deletedAt: new Date(), teacherId: null, showOnSite: false } }),
    ]);
    revalidateSite(orgId);
    ok(res, { id: m.id }, { message: 'Deleted' });
  })
);

// ─────────────────────────── News (posts) ───────────────────────────

const postSchema = z.object({
  title: line(2, 200),
  slug: slug.nullish(),
  body: z.string().max(50000).transform((v) => text(50000).parse(v) ?? ''),
  excerpt: text(500),
  images: z.array(url.transform((v) => v ?? '')).max(10).optional(),
  category: text(60),
  status: z.enum(['DRAFT', 'SCHEDULED', 'PUBLISHED']).optional(),
  publishAt: z.coerce.date().nullish(),
  channels: z.array(z.enum(['SITE', 'TELEGRAM', 'INSTAGRAM'])).max(3).optional(),
  telegramChannelId: z.string().cuid().nullish(),
  instagramMediaType: z.enum(['IMAGE', 'CAROUSEL', 'REELS']).nullish(),
  videoUrl: url,
  seoTitle: text(160),
  seoDescription: text(320),
  translations,
});

async function uniquePostSlug(orgId: string, base: string, exceptId?: string): Promise<string> {
  const root = base || 'yangilik';
  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? root : `${root}-${i + 1}`;
    const clash = await prisma.post.findFirst({ where: { organizationId: orgId, slug: candidate, id: exceptId ? { not: exceptId } : undefined }, select: { id: true } });
    if (!clash) return candidate;
  }
  return `${root}-${Date.now()}`;
}

siteContentRouter.get(
  '/posts',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const rows = await prisma.post.findMany({
      where: { organizationId: orgId, deletedAt: null },
      include: { deliveries: true },
      orderBy: [{ createdAt: 'desc' }],
      take: 300,
    });
    ok(res, rows);
  })
);

siteContentRouter.get(
  '/posts/:id',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const p = await prisma.post.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null }, include: { deliveries: true } });
    if (!p) throw new NotFoundError('Post not found');
    ok(res, p);
  })
);

function publishFields(status: string | undefined, publishAt: Date | null | undefined, current?: { publishedAt: Date | null }) {
  if (status === 'PUBLISHED') return { status: 'PUBLISHED' as const, publishedAt: current?.publishedAt ?? new Date() };
  if (status === 'SCHEDULED') {
    if (!publishAt) throw new BadRequestError('Choose the publication time');
    return { status: 'SCHEDULED' as const, publishAt };
  }
  if (status === 'DRAFT') return { status: 'DRAFT' as const };
  return {};
}

siteContentRouter.post(
  '/posts',
  requirePermission('content.publish'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const input = postSchema.parse(req.body);
    const { status, publishAt, translations: tr, ...rest } = input;
    const post = await prisma.post.create({
      data: {
        ...rest,
        organizationId: orgId,
        slug: await uniquePostSlug(orgId, input.slug ?? slugify(input.title)),
        images: (input.images ?? []).filter(Boolean),
        translations: json(tr),
        publishAt: publishAt ?? null,
        createdById: req.user!.id,
        ...publishFields(status ?? 'DRAFT', publishAt),
      },
    });
    await logActivity(req.user!, { action: 'site.post.created', entityType: 'Post', entityId: post.id }, req.ip);
    revalidateSite(orgId, [`post:${post.slug}`]);
    if (post.status === 'PUBLISHED') {
      await queueDeliveries(post.id);
      void runPublisher();
    }
    created(res, post, 'Saved');
  })
);

siteContentRouter.patch(
  '/posts/:id',
  requirePermission('content.publish'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const p = await prisma.post.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!p) throw new NotFoundError('Post not found');
    const input = postSchema.partial().parse(req.body);
    const { status, publishAt, translations: tr, slug: newSlug, images, ...rest } = input;
    const updated = await prisma.post.update({
      where: { id: p.id },
      data: {
        ...rest,
        ...(newSlug ? { slug: await uniquePostSlug(orgId, newSlug, p.id) } : {}),
        ...(images ? { images: images.filter(Boolean) } : {}),
        translations: json(tr),
        ...(publishAt !== undefined ? { publishAt } : {}),
        ...publishFields(status, publishAt ?? p.publishAt, p),
      },
    });
    revalidateSite(orgId, [`post:${updated.slug}`, `post:${p.slug}`]);
    if (updated.status === 'PUBLISHED') {
      await queueDeliveries(updated.id);
      void runPublisher();
    }
    ok(res, updated, { message: 'Saved' });
  })
);

/** Send a failed / not yet sent channel copy again (resets the attempt counter). */
siteContentRouter.post(
  '/posts/:id/deliveries/:channel/retry',
  requirePermission('content.publish'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const p = await prisma.post.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!p) throw new NotFoundError('Post not found');
    if (p.status !== 'PUBLISHED') throw new BadRequestError('Publish the post first');
    const channel = String(req.params.channel).toUpperCase();
    if (!['TELEGRAM', 'INSTAGRAM'].includes(channel) || !p.channels.includes(channel)) throw new BadRequestError('Channel is not selected for this post');
    await prisma.postDelivery.upsert({
      where: { postId_channel: { postId: p.id, channel } },
      create: { postId: p.id, channel },
      update: { status: 'PENDING', attempts: 0, error: null, lockedAt: null },
    });
    await runPublisher();
    const d = await prisma.postDelivery.findUnique({ where: { postId_channel: { postId: p.id, channel } } });
    ok(res, d);
  })
);

siteContentRouter.delete(
  '/posts/:id',
  requirePermission('content.publish'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const p = await prisma.post.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!p) throw new NotFoundError('Post not found');
    await prisma.post.update({ where: { id: p.id }, data: { deletedAt: new Date() } });
    revalidateSite(orgId, [`post:${p.slug}`]);
    ok(res, { id: p.id }, { message: 'Deleted' });
  })
);

// ─────────────────────────── Testimonials ───────────────────────────

const testimonialSchema = z.object({
  authorName: line(2, 120),
  courseId: z.string().cuid().nullish(),
  text: line(5, 3000),
  rating: z.coerce.number().int().min(1).max(5).nullish(),
  photoUrl: url,
  videoUrl: url,
  workplace: text(200),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
  position,
  translations,
});

siteContentRouter.get(
  '/testimonials',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const status = typeof req.query.status === 'string' && ['PENDING', 'APPROVED', 'REJECTED'].includes(req.query.status) ? req.query.status : undefined;
    const rows = await prisma.testimonial.findMany({
      where: { organizationId: orgId, deletedAt: null, ...(status ? { status: status as 'PENDING' } : {}) },
      include: { course: { select: { id: true, name: true } }, student: { select: { id: true, fullName: true } } },
      orderBy: [{ status: 'asc' }, { position: 'asc' }, { createdAt: 'desc' }],
    });
    ok(res, rows);
  })
);

siteContentRouter.post(
  '/testimonials',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const input = testimonialSchema.parse(req.body);
    const row = await prisma.testimonial.create({
      data: { ...input, organizationId: orgId, source: 'STAFF', status: input.status ?? 'APPROVED', translations: json(input.translations) },
    });
    revalidateSite(orgId);
    created(res, row, 'Saved');
  })
);

siteContentRouter.patch(
  '/testimonials/:id',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const row = await prisma.testimonial.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!row) throw new NotFoundError('Review not found');
    const input = testimonialSchema.partial().parse(req.body);
    const updated = await prisma.testimonial.update({ where: { id: row.id }, data: { ...input, translations: json(input.translations) } });
    if (input.status && input.status !== row.status) {
      await logActivity(req.user!, { action: `site.testimonial.${input.status.toLowerCase()}`, entityType: 'Testimonial', entityId: row.id }, req.ip);
    }
    revalidateSite(orgId);
    ok(res, updated, { message: 'Saved' });
  })
);

siteContentRouter.delete(
  '/testimonials/:id',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const row = await prisma.testimonial.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!row) throw new NotFoundError('Review not found');
    await prisma.testimonial.update({ where: { id: row.id }, data: { deletedAt: new Date() } });
    revalidateSite(orgId);
    ok(res, { id: row.id }, { message: 'Deleted' });
  })
);

// ─────────────────────────── Gallery ───────────────────────────

const gallerySchema = z.object({
  kind: z.enum(['CLASSROOM', 'CERTIFICATE', 'EVENT']).optional(),
  imageUrl: url.refine((v) => v !== null, 'Image is required'),
  caption: text(300),
  showOnSite: z.boolean().optional(),
  position,
  translations,
});

siteContentRouter.get(
  '/gallery',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    ok(res, await prisma.galleryItem.findMany({ where: { organizationId: orgId, deletedAt: null }, orderBy: [{ kind: 'asc' }, { position: 'asc' }] }));
  })
);

siteContentRouter.post(
  '/gallery',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const input = gallerySchema.parse(req.body);
    const row = await prisma.galleryItem.create({
      data: { ...input, imageUrl: input.imageUrl!, organizationId: orgId, translations: json(input.translations) },
    });
    revalidateSite(orgId);
    created(res, row, 'Saved');
  })
);

siteContentRouter.patch(
  '/gallery/:id',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const row = await prisma.galleryItem.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!row) throw new NotFoundError('Photo not found');
    const input = gallerySchema.partial().parse(req.body);
    const updated = await prisma.galleryItem.update({
      where: { id: row.id },
      data: { ...input, imageUrl: input.imageUrl ?? undefined, translations: json(input.translations) },
    });
    revalidateSite(orgId);
    ok(res, updated, { message: 'Saved' });
  })
);

siteContentRouter.delete(
  '/gallery/:id',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const row = await prisma.galleryItem.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!row) throw new NotFoundError('Photo not found');
    await prisma.galleryItem.update({ where: { id: row.id }, data: { deletedAt: new Date() } });
    revalidateSite(orgId);
    ok(res, { id: row.id }, { message: 'Deleted' });
  })
);

// ─────────────────────────── FAQ ───────────────────────────

const faqSchema = z.object({
  courseId: z.string().cuid().nullish(),
  question: line(3, 300),
  answer: line(1, 4000),
  showOnSite: z.boolean().optional(),
  position,
  translations,
});

async function assertCourse(orgId: string, courseId: string | null | undefined) {
  if (!courseId) return;
  const c = await prisma.course.findFirst({ where: { id: courseId, organizationId: orgId, deletedAt: null }, select: { id: true } });
  if (!c) throw new BadRequestError('Course not found');
}

siteContentRouter.get(
  '/faqs',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    ok(
      res,
      await prisma.faq.findMany({
        where: { organizationId: orgId, deletedAt: null },
        include: { course: { select: { id: true, name: true } } },
        orderBy: [{ courseId: 'asc' }, { position: 'asc' }],
      })
    );
  })
);

siteContentRouter.post(
  '/faqs',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const input = faqSchema.parse(req.body);
    await assertCourse(orgId, input.courseId);
    const row = await prisma.faq.create({ data: { ...input, organizationId: orgId, translations: json(input.translations) } });
    revalidateSite(orgId);
    created(res, row, 'Saved');
  })
);

siteContentRouter.patch(
  '/faqs/:id',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const row = await prisma.faq.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!row) throw new NotFoundError('Question not found');
    const input = faqSchema.partial().parse(req.body);
    if (input.courseId !== undefined) await assertCourse(orgId, input.courseId);
    const updated = await prisma.faq.update({ where: { id: row.id }, data: { ...input, translations: json(input.translations) } });
    revalidateSite(orgId);
    ok(res, updated, { message: 'Saved' });
  })
);

siteContentRouter.delete(
  '/faqs/:id',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const row = await prisma.faq.findFirst({ where: { id: req.params.id, organizationId: orgId, deletedAt: null } });
    if (!row) throw new NotFoundError('Question not found');
    await prisma.faq.update({ where: { id: row.id }, data: { deletedAt: new Date() } });
    revalidateSite(orgId);
    ok(res, { id: row.id }, { message: 'Deleted' });
  })
);

// ─────────────────────────── "Why us" numbers ───────────────────────────

const statsSchema = z.object({
  stats: z
    .array(z.object({ value: line(1, 20), label: line(1, 80), translations }))
    .max(8),
});

siteContentRouter.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    ok(res, await prisma.siteStat.findMany({ where: { organizationId: orgId }, orderBy: { position: 'asc' } }));
  })
);

siteContentRouter.put(
  '/stats',
  requirePermission('site.write'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const { stats } = statsSchema.parse(req.body);
    await prisma.$transaction([
      prisma.siteStat.deleteMany({ where: { organizationId: orgId } }),
      prisma.siteStat.createMany({
        data: stats.map((s, i) => ({ organizationId: orgId, value: s.value, label: s.label, position: i, translations: (s.translations ?? undefined) as Prisma.InputJsonValue | undefined })),
      }),
    ]);
    revalidateSite(orgId);
    ok(res, { count: stats.length }, { message: 'Saved' });
  })
);
