import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { asyncHandler, ok } from '../../lib/response';
import { NotFoundError } from '../../lib/errors';
import { siteOrganizationId } from '../../lib/site-revalidate';

/**
 * Read-only data for the public website: GET /api/public/site/*
 * No auth. Only the SITE_ORG_SLUG centre, only what is marked "show on site",
 * and only the fields a visitor may see (explicit selects — never whole rows).
 * The Next.js site caches these (60 s + on-demand revalidation).
 */
export const sitePublicRouter = Router();

async function orgId(): Promise<string> {
  const id = await siteOrganizationId();
  if (!id) throw new NotFoundError('Site is not configured');
  return id;
}

const COURSE_CARD = {
  id: true,
  slug: true,
  name: true,
  shortDescription: true,
  imageUrl: true,
  siteCategory: true,
  siteStatus: true,
  durationWeeks: true,
  hoursPractical: true,
  hoursTheory: true,
  format: true,
  price: true,
  showPrice: true,
  hasCertificate: true,
  discountText: true,
  sitePosition: true,
  translations: true,
  updatedAt: true,
} satisfies Prisma.CourseSelect;

const MENTOR_PUBLIC = {
  id: true,
  slug: true,
  fullName: true,
  photoUrl: true,
  title: true,
  experienceYears: true,
  bio: true,
  socials: true,
  translations: true,
} satisfies Prisma.MentorProfileSelect;

const TESTIMONIAL_PUBLIC = {
  id: true,
  authorName: true,
  text: true,
  rating: true,
  photoUrl: true,
  videoUrl: true,
  workplace: true,
  translations: true,
  course: { select: { name: true, slug: true, translations: true } },
} satisfies Prisma.TestimonialSelect;

const POST_CARD = {
  id: true,
  slug: true,
  title: true,
  excerpt: true,
  images: true,
  category: true,
  publishedAt: true,
  translations: true,
} satisfies Prisma.PostSelect;

type CardRow = Prisma.CourseGetPayload<{ select: typeof COURSE_CARD }>;

/** Price only when the centre chose to show it. */
function card(c: CardRow) {
  const { price, showPrice, ...rest } = c;
  return { ...rest, price: showPrice && Number(price) > 0 ? Number(price) : null };
}

const visibleCourse = (org: string): Prisma.CourseWhereInput => ({
  organizationId: org,
  deletedAt: null,
  showOnSite: true,
  slug: { not: null },
});

const publishedPost = (org: string): Prisma.PostWhereInput => ({
  organizationId: org,
  deletedAt: null,
  status: 'PUBLISHED',
  channels: { has: 'SITE' },
});

// ─────────────────────────── layout data ───────────────────────────

sitePublicRouter.get(
  '/bootstrap',
  asyncHandler(async (_req, res) => {
    const org = await orgId();
    const [organization, settings, courses] = await Promise.all([
      prisma.organization.findUniqueOrThrow({
        where: { id: org },
        select: { name: true, logoUrl: true, phone: true, address: true, telegram: true, instagram: true, brandColor: true, botUsername: true },
      }),
      prisma.siteSettings.findUnique({ where: { organizationId: org } }),
      prisma.course.findMany({
        where: visibleCourse(org),
        select: { slug: true, name: true, siteCategory: true, translations: true },
        orderBy: [{ sitePosition: 'asc' }, { name: 'asc' }],
      }),
    ]);
    const { organizationId: _o, updatedAt: _u, ...publicSettings } = settings ?? ({ phones: [] } as unknown as NonNullable<typeof settings>);
    ok(res, { organization, settings: publicSettings, courses });
  })
);

// ─────────────────────────── home ───────────────────────────

sitePublicRouter.get(
  '/home',
  asyncHandler(async (_req, res) => {
    const org = await orgId();
    const [courses, stats, mentors, testimonials, gallery, faqs, posts] = await Promise.all([
      prisma.course.findMany({ where: visibleCourse(org), select: COURSE_CARD, orderBy: [{ sitePosition: 'asc' }, { name: 'asc' }] }),
      prisma.siteStat.findMany({ where: { organizationId: org }, select: { value: true, label: true, translations: true }, orderBy: { position: 'asc' } }),
      prisma.mentorProfile.findMany({ where: { organizationId: org, deletedAt: null, showOnSite: true }, select: MENTOR_PUBLIC, orderBy: [{ position: 'asc' }, { fullName: 'asc' }], take: 12 }),
      prisma.testimonial.findMany({ where: { organizationId: org, deletedAt: null, status: 'APPROVED' }, select: TESTIMONIAL_PUBLIC, orderBy: [{ position: 'asc' }, { createdAt: 'desc' }], take: 9 }),
      prisma.galleryItem.findMany({ where: { organizationId: org, deletedAt: null, showOnSite: true }, select: { id: true, kind: true, imageUrl: true, caption: true, translations: true }, orderBy: [{ position: 'asc' }], take: 8 }),
      prisma.faq.findMany({ where: { organizationId: org, deletedAt: null, showOnSite: true, courseId: null }, select: { id: true, question: true, answer: true, translations: true }, orderBy: { position: 'asc' } }),
      prisma.post.findMany({ where: publishedPost(org), select: POST_CARD, orderBy: { publishedAt: 'desc' }, take: 3 }),
    ]);
    ok(res, { courses: courses.map(card), stats, mentors, testimonials, gallery, faqs, posts });
  })
);

// ─────────────────────────── courses ───────────────────────────

sitePublicRouter.get(
  '/courses',
  asyncHandler(async (_req, res) => {
    const org = await orgId();
    const courses = await prisma.course.findMany({ where: visibleCourse(org), select: COURSE_CARD, orderBy: [{ sitePosition: 'asc' }, { name: 'asc' }] });
    ok(res, courses.map(card));
  })
);

sitePublicRouter.get(
  '/courses/:slug',
  asyncHandler(async (req, res) => {
    const org = await orgId();
    const slug = String(req.params.slug).toLowerCase();
    const course = await prisma.course.findFirst({
      where: { organizationId: org, deletedAt: null, slug },
      select: {
        ...COURSE_CARD,
        showOnSite: true,
        fullDescription: true,
        scheduleText: true,
        paymentOptions: true,
        audience: true,
        outcomes: true,
        seoTitle: true,
        seoDescription: true,
        ogImageUrl: true,
        modules: {
          where: { deletedAt: null },
          orderBy: { position: 'asc' },
          select: { id: true, name: true, description: true, hoursPractical: true, hoursTheory: true, durationWeeks: true, price: true, showPrice: true, translations: true },
        },
        topics: { orderBy: { position: 'asc' }, select: { moduleId: true, title: true, details: true, translations: true } },
        mentors: { orderBy: { position: 'asc' }, select: { mentor: { select: { ...MENTOR_PUBLIC, showOnSite: true, deletedAt: true } } } },
        faqs: { where: { deletedAt: null, showOnSite: true }, orderBy: { position: 'asc' }, select: { id: true, question: true, answer: true, translations: true } },
      },
    });
    // Hidden courses are not a 404: the site sends the visitor to the course list.
    if (!course || !course.showOnSite) {
      ok(res, { hidden: true, slug });
      return;
    }
    const [testimonials, related] = await Promise.all([
      prisma.testimonial.findMany({ where: { organizationId: org, deletedAt: null, status: 'APPROVED', courseId: course.id }, select: TESTIMONIAL_PUBLIC, orderBy: { position: 'asc' }, take: 6 }),
      prisma.course.findMany({
        where: { ...visibleCourse(org), id: { not: course.id }, siteCategory: course.siteCategory ?? undefined },
        select: COURSE_CARD,
        orderBy: { sitePosition: 'asc' },
        take: 3,
      }),
    ]);
    const { showOnSite: _s, mentors, modules, paymentOptions, ...rest } = course;
    ok(res, {
      ...card(rest),
      fullDescription: rest.fullDescription,
      scheduleText: rest.scheduleText,
      paymentOptions: course.showPrice ? paymentOptions : null,
      modules: modules.map(({ price, showPrice, ...m }) => ({ ...m, price: showPrice && price !== null && Number(price) > 0 ? Number(price) : null })),
      mentors: mentors.map((m) => m.mentor).filter((m) => m.showOnSite && !m.deletedAt).map(({ showOnSite: _x, deletedAt: _d, ...m }) => m),
      testimonials,
      related: related.map(card),
    });
  })
);

// ─────────────────────────── mentors ───────────────────────────

sitePublicRouter.get(
  '/mentors',
  asyncHandler(async (_req, res) => {
    const org = await orgId();
    const rows = await prisma.mentorProfile.findMany({
      where: { organizationId: org, deletedAt: null, showOnSite: true },
      select: { ...MENTOR_PUBLIC, courses: { select: { course: { select: { name: true, slug: true, showOnSite: true, deletedAt: true, translations: true } } } } },
      orderBy: [{ position: 'asc' }, { fullName: 'asc' }],
    });
    ok(res, rows.map((m) => ({ ...m, courses: m.courses.map((c) => c.course).filter((c) => c.showOnSite && !c.deletedAt && c.slug).map(({ showOnSite: _s, deletedAt: _d, ...c }) => c) })));
  })
);

sitePublicRouter.get(
  '/mentors/:slug',
  asyncHandler(async (req, res) => {
    const org = await orgId();
    const m = await prisma.mentorProfile.findFirst({
      where: { organizationId: org, deletedAt: null, showOnSite: true, slug: String(req.params.slug).toLowerCase() },
      select: { ...MENTOR_PUBLIC, courses: { select: { course: { select: { ...COURSE_CARD, showOnSite: true, deletedAt: true } } } } },
    });
    if (!m) throw new NotFoundError('Mentor not found');
    ok(res, {
      ...m,
      courses: m.courses.map((c) => c.course).filter((c) => c.showOnSite && !c.deletedAt && c.slug).map(({ showOnSite: _s, deletedAt: _d, ...c }) => card(c)),
    });
  })
);

// ─────────────────────────── news ───────────────────────────

sitePublicRouter.get(
  '/posts',
  asyncHandler(async (req, res) => {
    const org = await orgId();
    const page = Math.max(1, Math.min(100, Number(req.query.page) || 1));
    const take = 12;
    const [total, rows] = await Promise.all([
      prisma.post.count({ where: publishedPost(org) }),
      prisma.post.findMany({ where: publishedPost(org), select: POST_CARD, orderBy: { publishedAt: 'desc' }, skip: (page - 1) * take, take }),
    ]);
    ok(res, { items: rows, page, pages: Math.max(1, Math.ceil(total / take)) });
  })
);

sitePublicRouter.get(
  '/posts/:slug',
  asyncHandler(async (req, res) => {
    const org = await orgId();
    const p = await prisma.post.findFirst({
      where: { ...publishedPost(org), slug: String(req.params.slug).toLowerCase() },
      select: { ...POST_CARD, body: true, videoUrl: true, seoTitle: true, seoDescription: true, updatedAt: true },
    });
    if (!p) throw new NotFoundError('Post not found');
    const more = await prisma.post.findMany({ where: { ...publishedPost(org), id: { not: p.id } }, select: POST_CARD, orderBy: { publishedAt: 'desc' }, take: 3 });
    ok(res, { ...p, more });
  })
);

// ─────────────────────────── about ───────────────────────────

sitePublicRouter.get(
  '/about',
  asyncHandler(async (_req, res) => {
    const org = await orgId();
    const [stats, gallery, mentorsCount, coursesCount] = await Promise.all([
      prisma.siteStat.findMany({ where: { organizationId: org }, select: { value: true, label: true, translations: true }, orderBy: { position: 'asc' } }),
      prisma.galleryItem.findMany({ where: { organizationId: org, deletedAt: null, showOnSite: true }, select: { id: true, kind: true, imageUrl: true, caption: true, translations: true }, orderBy: [{ kind: 'asc' }, { position: 'asc' }] }),
      prisma.mentorProfile.count({ where: { organizationId: org, deletedAt: null, showOnSite: true } }),
      prisma.course.count({ where: visibleCourse(org) }),
    ]);
    ok(res, { stats, gallery, mentorsCount, coursesCount });
  })
);

// ─────────────────────────── old URLs → new (301) ───────────────────────────

sitePublicRouter.get(
  '/redirect',
  asyncHandler(async (req, res) => {
    const org = await orgId();
    const raw = typeof req.query.path === 'string' ? req.query.path : '';
    const path = (raw.startsWith('/') ? raw : `/${raw}`).slice(0, 300).toLowerCase();
    // Old file names were mixed case (/Front_azapro.html) — compare case-insensitively.
    const candidates = await prisma.course.findMany({
      where: { organizationId: org, deletedAt: null, NOT: { legacyPaths: { isEmpty: true } } },
      select: { slug: true, showOnSite: true, legacyPaths: true },
    });
    const course = candidates.find((c) => c.legacyPaths.some((p) => p.toLowerCase() === path));
    ok(res, { to: course?.slug && course.showOnSite ? `/kurslar/${course.slug}` : null });
  })
);

// ─────────────────────────── sitemap ───────────────────────────

sitePublicRouter.get(
  '/sitemap',
  asyncHandler(async (_req, res) => {
    const org = await orgId();
    const [courses, mentors, posts] = await Promise.all([
      prisma.course.findMany({ where: visibleCourse(org), select: { slug: true, updatedAt: true } }),
      prisma.mentorProfile.findMany({ where: { organizationId: org, deletedAt: null, showOnSite: true, slug: { not: null } }, select: { slug: true, updatedAt: true } }),
      prisma.post.findMany({ where: publishedPost(org), select: { slug: true, updatedAt: true } }),
    ]);
    ok(res, { courses, mentors, posts });
  })
);
