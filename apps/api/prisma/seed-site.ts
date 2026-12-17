/**
 * Starting content of the public site (courses, modules, curriculum, mentors, contacts).
 *
 *   npm run db:seed-site -w @edu-crm/api -- [--dry-run] [--org <slug>] [--create-org]
 *
 * SAFE TO RUN ON PRODUCTION, any number of times:
 *  - never deletes anything and never overwrites a value that is already filled in;
 *  - an existing CRM course with the same (or an alias) name gets the site fields, no duplicate;
 *  - mentors are matched to existing CRM teachers by name; no teacher is created —
 *    the unmatched names are printed so they can be linked in the CRM;
 *  - curriculum topics are added only to a course/module that has none yet.
 * Unlike prisma/seed.ts and prisma/reset.ts (which WIPE the database) it is meant for
 * real data. On Railway it can run on boot with SITE_SEED=true (scripts/start-all.sh).
 *
 * The organization: --org, else SITE_ORG_SLUG, else the only organization whose name or
 * slug contains "inventor". --create-org creates it (local development only).
 */
import { Prisma, PrismaClient } from '@prisma/client';
import { slugify } from '@edu-crm/shared';
import { INVENTOR_COURSES, INVENTOR_MENTORS, INVENTOR_ORG, INVENTOR_STATS, type SeedCourse } from './site-data/inventor';

const prisma = new PrismaClient();

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const CREATE_ORG = args.includes('--create-org');
/** First start on an empty database: set the centre up once, never touch it again. */
const IF_MISSING = args.includes('--if-missing');
const orgArg = args.includes('--org') ? args[args.indexOf('--org') + 1] : undefined;

class DryRunRollback extends Error {}

type Tx = Prisma.TransactionClient;

const report = {
  coursesCreated: [] as string[],
  coursesMatched: [] as string[],
  modulesCreated: 0,
  topicsCreated: 0,
  mentorsCreated: [] as string[],
  mentorsLinked: [] as string[],
  mentorsUnlinked: [] as string[],
  settings: [] as string[],
};

/** Letters and digits only, lowercase, apostrophes dropped: "Abdug'afforov" → "abdugafforov". */
function compact(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u2018\u2019\u02BB\u02BC`']/g, '')
    .replace(/[^a-z0-9а-яёўқғҳ]+/g, '');
}

/** Name key for matching people: words sorted, common spelling variants folded. */
function personKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[\u2018\u2019\u02BB\u02BC`']/g, '')
    .replace(/kh/g, 'x')
    .replace(/q/g, 'k')
    .replace(/iye/g, 'ie')
    .split(/[^a-z]+/)
    .filter(Boolean)
    .sort()
    .join(' ');
}

async function resolveOrganization(tx: Tx) {
  const slug = orgArg ?? process.env.SITE_ORG_SLUG;
  if (slug) {
    const org = await tx.organization.findUnique({ where: { slug } });
    if (org && !org.deletedAt) return org;
    if (!CREATE_ORG) throw new Error(`Organization "${slug}" not found (SITE_ORG_SLUG / --org).`);
  }
  if (!CREATE_ORG) {
    const candidates = await tx.organization.findMany({
      where: {
        deletedAt: null,
        OR: [{ name: { contains: 'inventor', mode: 'insensitive' } }, { slug: { contains: 'inventor', mode: 'insensitive' } }],
      },
    });
    if (candidates.length === 1) {
      console.log(`→ Organization found by name: "${candidates[0]!.name}" (slug: ${candidates[0]!.slug}). Put SITE_ORG_SLUG=${candidates[0]!.slug} in the variables.`);
      return candidates[0]!;
    }
    const all = await tx.organization.findMany({ where: { deletedAt: null }, select: { slug: true, name: true }, take: 50 });
    console.error('Organizations in the database:');
    for (const o of all) console.error(`  ${o.slug}  —  ${o.name}`);
    throw new Error('Cannot tell which organization is Inventor: set SITE_ORG_SLUG or pass --org <slug>.');
  }
  const newSlug = slug ?? 'inventor';
  console.log(`→ Creating organization "${INVENTOR_ORG.name}" (${newSlug})`);
  return tx.organization.create({
    data: { name: INVENTOR_ORG.name, slug: newSlug, planStatus: 'ACTIVE', phone: INVENTOR_ORG.phones[0], address: INVENTOR_ORG.address },
  });
}

/** Only the keys whose current value is empty (null / '' / 0 for numbers we never had). */
function missing<T extends Record<string, unknown>>(current: Record<string, unknown>, wanted: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(wanted)) {
    const cur = current[k];
    const empty = cur === null || cur === undefined || cur === '' || (Array.isArray(cur) && cur.length === 0);
    if (empty && v !== undefined && v !== null) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

function splitTopic(text: string): { title: string; details: string | null } {
  const m = /^(.*?)\s*\((.*)\)\s*$/.exec(text);
  return m ? { title: m[1]!.trim(), details: m[2]!.trim() } : { title: text.trim(), details: null };
}

async function seedSettings(tx: Tx, orgId: string) {
  const org = await tx.organization.findUniqueOrThrow({ where: { id: orgId } });
  const orgPatch = missing(org as unknown as Record<string, unknown>, {
    phone: INVENTOR_ORG.phones[0],
    address: INVENTOR_ORG.address,
    telegram: INVENTOR_ORG.telegramChannel,
    instagram: INVENTOR_ORG.instagram,
    website: 'https://inventor.uz',
  });
  if (Object.keys(orgPatch).length) {
    await tx.organization.update({ where: { id: orgId }, data: orgPatch });
    report.settings.push(`Organization: ${Object.keys(orgPatch).join(', ')}`);
  }

  const wanted = {
    siteName: 'INVENTOR',
    tagline: INVENTOR_ORG.tagline,
    heroTitle: INVENTOR_ORG.heroTitle,
    heroSubtitle: INVENTOR_ORG.heroSubtitle,
    heroCta: "Kursga yozilish",
    phones: INVENTOR_ORG.phones.slice(1),
    email: INVENTOR_ORG.email,
    legalName: INVENTOR_ORG.legalName,
    socials: { telegram: INVENTOR_ORG.telegramChannel, instagram: INVENTOR_ORG.instagram, telegramBot: INVENTOR_ORG.telegramBot },
    seoTitle: "INVENTOR — Qo'qondagi zamonaviy kasblar markazi: IT, dizayn, SMM, buxgalteriya kurslari",
    seoDescription:
      "Qo'qonda IT, grafik dizayn, SMM, mobilografiya, buxgalteriya, moliya va HR kurslari. Amaliyotchi mentorlar, sertifikat. Kursga onlayn yoziling.",
    translations: {
      ru: {
        tagline: INVENTOR_ORG.ru.tagline,
        heroTitle: INVENTOR_ORG.ru.heroTitle,
        heroSubtitle: INVENTOR_ORG.ru.heroSubtitle,
        heroCta: 'Записаться на курс',
        address: INVENTOR_ORG.ru.address,
        seoTitle: 'INVENTOR — центр современных профессий в Коканде: курсы IT, дизайна, SMM, бухгалтерии',
        seoDescription:
          'Курсы в Коканде: IT, графический дизайн, SMM, мобилография, бухгалтерия, финансы и HR. Менторы-практики, сертификат. Запишитесь онлайн.',
      },
    },
  };
  const existing = await tx.siteSettings.findUnique({ where: { organizationId: orgId } });
  if (!existing) {
    await tx.siteSettings.create({ data: { organizationId: orgId, ...wanted } });
    report.settings.push('SiteSettings: created');
  } else {
    const patch = missing(existing as unknown as Record<string, unknown>, wanted);
    if (Object.keys(patch).length) {
      await tx.siteSettings.update({ where: { organizationId: orgId }, data: patch as Prisma.SiteSettingsUpdateInput });
      report.settings.push(`SiteSettings: ${Object.keys(patch).join(', ')}`);
    }
  }

  if ((await tx.siteStat.count({ where: { organizationId: orgId } })) === 0) {
    await tx.siteStat.createMany({
      data: INVENTOR_STATS.map((s, i) => ({ organizationId: orgId, value: s.value, label: s.label, position: i, translations: { ru: { label: s.ru } } })),
    });
    report.settings.push(`SiteStat: ${INVENTOR_STATS.length} numbers`);
  }
}

async function seedMentors(tx: Tx, orgId: string): Promise<Map<string, string>> {
  const teachers = await tx.teacher.findMany({ where: { organizationId: orgId, deletedAt: null }, select: { id: true, fullName: true, avatarUrl: true } });
  const teacherByKey = new Map(teachers.map((t) => [personKey(t.fullName), t]));
  const mentorIdByName = new Map<string, string>();

  for (const [i, m] of INVENTOR_MENTORS.entries()) {
    const keys = [m.fullName, ...(m.aliases ?? [])].map(personKey);
    const teacher = keys.map((k) => teacherByKey.get(k)).find(Boolean) ?? null;

    let profile = teacher ? await tx.mentorProfile.findUnique({ where: { teacherId: teacher.id } }) : null;
    if (!profile) {
      const byName = await tx.mentorProfile.findMany({ where: { organizationId: orgId, deletedAt: null } });
      profile = byName.find((p) => keys.includes(personKey(p.fullName))) ?? null;
    }

    const data = {
      fullName: m.fullName,
      slug: slugify(m.fullName),
      title: m.title,
      experienceYears: m.experienceYears,
      photoUrl: teacher?.avatarUrl ?? null,
      translations: { ru: { title: m.ru.title } },
    };
    if (!profile) {
      profile = await tx.mentorProfile.create({
        data: { organizationId: orgId, teacherId: teacher?.id ?? null, showOnSite: true, position: i, ...data },
      });
      report.mentorsCreated.push(m.fullName);
    } else {
      const patch = missing(profile as unknown as Record<string, unknown>, { ...data, teacherId: teacher?.id ?? null });
      if (Object.keys(patch).length) await tx.mentorProfile.update({ where: { id: profile.id }, data: patch });
    }
    if (teacher || profile.teacherId) report.mentorsLinked.push(`${m.fullName} → ${teacher?.fullName ?? '(linked earlier)'}`);
    else report.mentorsUnlinked.push(m.fullName);
    mentorIdByName.set(m.fullName, profile.id);
  }
  return mentorIdByName;
}

async function addTopics(tx: Tx, orgId: string, courseId: string, moduleId: string | null, topics: string[]) {
  const has = await tx.curriculumTopic.count({ where: { courseId, moduleId } });
  if (has > 0 || topics.length === 0) return;
  await tx.curriculumTopic.createMany({
    data: topics.map((t, position) => ({ organizationId: orgId, courseId, moduleId, position, ...splitTopic(t) })),
  });
  report.topicsCreated += topics.length;
}

/** CRM courses already given to a seed course in this run — one CRM course never takes two. */
const usedCourseIds = new Set<string>();

async function seedCourse(tx: Tx, orgId: string, c: SeedCourse, position: number, mentorIds: Map<string, string>) {
  const all = (await tx.course.findMany({ where: { organizationId: orgId, deletedAt: null } })).filter((x) => !usedCourseIds.has(x.id));
  const keys = new Set([compact(c.name), compact(c.slug), ...c.aliases]);
  let course = all.find((x) => x.slug === c.slug) ?? all.find((x) => keys.has(compact(x.name))) ?? null;

  const siteFields = {
    slug: c.slug,
    shortDescription: c.shortDescription,
    siteCategory: c.category,
    hoursPractical: c.hoursPractical ?? null,
    hoursTheory: c.hoursTheory ?? null,
    durationWeeks: c.durationWeeks ?? null,
    legacyPaths: [c.legacyPath],
    seoTitle: `${c.name} kursi Qo'qonda — INVENTOR`,
    translations: { ru: { name: c.ru.name, shortDescription: c.ru.shortDescription, seoTitle: `Курс «${c.ru.name}» в Коканде — INVENTOR` } },
  };

  if (!course) {
    course = await tx.course.create({
      data: {
        organizationId: orgId,
        name: c.name,
        category: c.category,
        // Price is not known yet: 0 + showPrice=false → "leave a request to learn the price".
        price: new Prisma.Decimal(0),
        showPrice: false,
        showOnSite: true,
        sitePosition: position,
        siteStatus: 'OPEN',
        format: 'OFFLINE',
        hasCertificate: false,
        ...siteFields,
      },
    });
    report.coursesCreated.push(c.name);
  } else {
    const patch = missing(course as unknown as Record<string, unknown>, siteFields);
    // The slug must stay unique: skip it if another course already uses it.
    if (patch.slug && all.some((x) => x.id !== course!.id && x.slug === patch.slug)) delete patch.slug;
    await tx.course.update({
      where: { id: course.id },
      data: { ...(patch as Prisma.CourseUpdateInput), ...(course.showOnSite ? {} : { showOnSite: true, sitePosition: position }) },
    });
    report.coursesMatched.push(`${c.name} → CRM "${course.name}"`);
  }

  usedCourseIds.add(course.id);

  // Mentors
  for (const [i, name] of c.mentors.entries()) {
    const mentorId = mentorIds.get(name);
    if (!mentorId) continue;
    await tx.courseMentor.upsert({
      where: { courseId_mentorId: { courseId: course.id, mentorId } },
      create: { courseId: course.id, mentorId, position: i },
      update: {},
    });
  }

  // Curriculum
  if (c.topics) await addTopics(tx, orgId, course.id, null, c.topics);
  for (const [i, m] of (c.modules ?? []).entries()) {
    let mod = await tx.courseModule.findFirst({ where: { courseId: course.id, deletedAt: null, OR: [{ slug: m.slug }, { name: m.name }] } });
    if (!mod) {
      mod = await tx.courseModule.create({
        data: {
          organizationId: orgId,
          courseId: course.id,
          name: m.name,
          slug: m.slug,
          hoursPractical: m.hoursPractical,
          hoursTheory: m.hoursTheory,
          durationWeeks: m.durationWeeks,
          position: i,
          translations: m.ru ? { ru: { name: m.ru.name } } : undefined,
        },
      });
      report.modulesCreated += 1;
    }
    await addTopics(tx, orgId, course.id, mod.id, m.topics);
  }
}

async function main() {
  if (IF_MISSING) {
    const slug = orgArg ?? process.env.SITE_ORG_SLUG ?? 'inventor';
    if (await prisma.organization.findUnique({ where: { slug }, select: { id: true } })) {
      console.log(`Site seed: organization "${slug}" already exists - skipped`);
      return;
    }
  }
  console.log(`Site seed${DRY_RUN ? ' (DRY RUN — nothing is saved)' : ''}`);
  try {
    await prisma.$transaction(
      async (tx) => {
        const org = await resolveOrganization(tx);
        console.log(`→ Organization: ${org.name} (${org.slug})`);
        await seedSettings(tx, org.id);
        const mentorIds = await seedMentors(tx, org.id);
        for (const [i, c] of INVENTOR_COURSES.entries()) await seedCourse(tx, org.id, c, i, mentorIds);
        if (DRY_RUN) throw new DryRunRollback();
      },
      { timeout: 120_000, maxWait: 20_000 }
    );
  } catch (err) {
    if (!(err instanceof DryRunRollback)) throw err;
  }

  console.log('\nCourses created:', report.coursesCreated.length ? `\n  ${report.coursesCreated.join('\n  ')}` : '0');
  console.log('Courses matched to existing CRM courses:', report.coursesMatched.length ? `\n  ${report.coursesMatched.join('\n  ')}` : '0');
  console.log(`Modules created: ${report.modulesCreated}, curriculum topics added: ${report.topicsCreated}`);
  console.log('Mentor profiles created:', report.mentorsCreated.length);
  console.log('Mentors linked to CRM teachers:', report.mentorsLinked.length ? `\n  ${report.mentorsLinked.join('\n  ')}` : '0');
  if (report.mentorsUnlinked.length) {
    console.log(
      '⚠ No CRM teacher found for these mentors (no teacher was created; link them in CRM → Sayt → Mentorlar):\n  ' +
        report.mentorsUnlinked.join('\n  ')
    );
  }
  console.log('Settings:', report.settings.length ? `\n  ${report.settings.join('\n  ')}` : 'unchanged');
  console.log(
    '\nNot known yet, fill in from the CRM: prices and payment options, curricula of Back-End, Modellashtirish, ' +
      'Tarmoq administratori, Logistika USA, lesson schedules, photos, graduate reviews, more numbers.'
  );
}

main()
  .catch((err) => {
    console.error('Site seed failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
