import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { asyncHandler, ok, requireOrgId } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { BadRequestError, NotFoundError } from '../../lib/errors';
import { logActivity } from '../../lib/audit';
import { revalidateSite, siteOrganizationId } from '../../lib/site-revalidate';
import { saveImage } from '../uploads/uploads.routes';
import { courseMissing } from './site-courses';
import { requireAny, socials, text, translations, url } from './common';

export const siteAdminRouter = Router();

function json(v: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull | undefined {
  if (v === undefined) return undefined;
  return v === null ? Prisma.DbNull : (v as Prisma.InputJsonValue);
}

function siteBase(): string | null {
  return env.SITE_URL ? env.SITE_URL.replace(/\/+$/, '') : null;
}

// ─────────────────────────── Overview + "not filled in" widget ───────────────────────────

siteAdminRouter.get(
  '/overview',
  requirePermission('site.read'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const [courses, mentors, settings, org, counts, pendingRevisions, pendingTestimonials, siteOrg] = await Promise.all([
      prisma.course.findMany({
        where: { organizationId: orgId, deletedAt: null, showOnSite: true },
        include: { _count: { select: { topics: true, mentors: true } } },
        orderBy: { sitePosition: 'asc' },
      }),
      prisma.mentorProfile.findMany({ where: { organizationId: orgId, deletedAt: null, showOnSite: true } }),
      prisma.siteSettings.findUnique({ where: { organizationId: orgId } }),
      prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { logoUrl: true, phone: true, address: true } }),
      Promise.all([
        prisma.post.count({ where: { organizationId: orgId, deletedAt: null, status: 'PUBLISHED' } }),
        prisma.testimonial.count({ where: { organizationId: orgId, deletedAt: null, status: 'APPROVED' } }),
        prisma.galleryItem.count({ where: { organizationId: orgId, deletedAt: null } }),
        prisma.faq.count({ where: { organizationId: orgId, deletedAt: null } }),
        prisma.lead.count({ where: { organizationId: orgId, deletedAt: null, source: 'WEBSITE', createdAt: { gte: new Date(Date.now() - 30 * 86400_000) } } }),
      ]),
      prisma.contentRevision.count({ where: { organizationId: orgId, status: 'PENDING' } }),
      prisma.testimonial.count({ where: { organizationId: orgId, deletedAt: null, status: 'PENDING' } }),
      siteOrganizationId(),
    ]);

    const missing: { type: string; id: string | null; name: string; fields: string[] }[] = [];
    for (const c of courses) {
      const fields = courseMissing({ ...c, topicsCount: c._count.topics, mentorsCount: c._count.mentors });
      if (fields.length) missing.push({ type: 'course', id: c.id, name: c.name, fields });
    }
    for (const m of mentors) {
      const fields = [!m.photoUrl && 'photoUrl', !m.bio && 'bio', !m.teacherId && 'teacher'].filter(Boolean) as string[];
      if (fields.length) missing.push({ type: 'mentor', id: m.id, name: m.fullName, fields });
    }
    const sFields = [
      !org.logoUrl && 'logo',
      !org.phone && 'phone',
      !org.address && 'address',
      !settings?.workHours && 'workHours',
      !settings?.mapEmbedUrl && !settings?.mapLat && 'map',
      !settings?.heroTitle && 'heroTitle',
    ].filter(Boolean) as string[];
    if (sFields.length) missing.push({ type: 'settings', id: null, name: 'settings', fields: sFields });
    if (counts[1] === 0) missing.push({ type: 'testimonials', id: null, name: 'testimonials', fields: ['testimonials'] });
    if (counts[2] === 0) missing.push({ type: 'gallery', id: null, name: 'gallery', fields: ['gallery'] });

    ok(res, {
      siteUrl: siteBase(),
      isSiteOrg: siteOrg === orgId,
      counts: {
        courses: courses.length,
        mentors: mentors.length,
        posts: counts[0],
        testimonials: counts[1],
        gallery: counts[2],
        faqs: counts[3],
        websiteLeads30d: counts[4],
      },
      pendingRevisions,
      pendingTestimonials,
      missing,
    });
  })
);

// ─────────────────────────── Settings ───────────────────────────

const settingsSchema = z.object({
  // Organization (shared with the CRM)
  phone: z.string().trim().max(40).nullish(),
  address: text(300),
  telegram: url,
  instagram: url,
  // SiteSettings
  siteName: text(80),
  tagline: text(200),
  heroTitle: text(200),
  heroSubtitle: text(500),
  heroCta: text(60),
  phones: z.array(z.string().trim().max(40)).max(5).optional(),
  email: z.string().trim().email().max(120).nullish().or(z.literal('').transform(() => null)),
  workHours: text(200),
  mapEmbedUrl: url,
  mapLat: z.coerce.number().min(-90).max(90).nullish(),
  mapLng: z.coerce.number().min(-180).max(180).nullish(),
  socials,
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullish(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullish(),
  aboutText: text(10000),
  legalName: text(200),
  seoTitle: text(160),
  seoDescription: text(320),
  ogImageUrl: url,
  heroImageUrl: url,
  translations,
});

async function loadSettings(orgId: string) {
  const [settings, org] = await Promise.all([
    prisma.siteSettings.findUnique({ where: { organizationId: orgId } }),
    prisma.organization.findUniqueOrThrow({
      where: { id: orgId },
      select: { name: true, phone: true, address: true, telegram: true, instagram: true, logoUrl: true, brandColor: true },
    }),
  ]);
  return { ...org, ...(settings ?? { phones: [] }), siteUrl: siteBase() };
}

siteAdminRouter.get(
  '/settings',
  requirePermission('site.read'),
  asyncHandler(async (req, res) => {
    ok(res, await loadSettings(requireOrgId(req.user!, req.query.organizationId)));
  })
);

siteAdminRouter.put(
  '/settings',
  requirePermission('site.settings'),
  asyncHandler(async (req, res) => {
    const orgId = requireOrgId(req.user!, req.query.organizationId);
    const input = settingsSchema.parse(req.body);
    const { phone, address, telegram, instagram, socials: so, translations: tr, ...site } = input;
    const data = { ...site, socials: json(so), translations: json(tr) };
    await prisma.$transaction([
      prisma.organization.update({ where: { id: orgId }, data: { phone, address, telegram, instagram } }),
      prisma.siteSettings.upsert({
        where: { organizationId: orgId },
        create: { organizationId: orgId, ...data, phones: site.phones ?? [] },
        update: data,
      }),
    ]);
    await logActivity(req.user!, { action: 'site.settings.updated', entityType: 'SiteSettings', entityId: orgId }, req.ip);
    revalidateSite(orgId);
    ok(res, await loadSettings(orgId), { message: 'Saved' });
  })
);

// ─────────────────────────── Images ───────────────────────────

const siteImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: (env.SITE_UPLOAD_MAX_MB ?? 8) * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/^image\/(png|jpe?g|webp)$/.test(file.mimetype)) cb(null, true);
    else cb(new BadRequestError('Only PNG, JPG or WEBP images are allowed'));
  },
});

/** Course covers, mentor photos, gallery, news images. The site converts them to WebP/AVIF on the fly. */
siteAdminRouter.post(
  '/uploads',
  requireAny('site.write', 'content.publish', 'mentor.self', 'site.settings'),
  siteImageUpload.single('file'),
  asyncHandler(async (req, res) => {
    ok(res, { url: await saveImage(req.file) }, { message: 'File uploaded' });
  })
);
