/* eslint-disable no-console */
/**
 * Full database reset — wipes ALL data and creates a clean starting point:
 * one organization + one ORG_ADMIN account. Everything else is empty.
 *
 * Usage:
 *   npm run db:reset
 *   # or with custom values:
 *   npx tsx prisma/reset.ts
 *
 * Credentials come from env (SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD /
 * SEED_ADMIN_NAME / SEED_ORG_NAME) with sane defaults below.
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const ADMIN_EMAIL = (process.env.SEED_ADMIN_EMAIL || 'admin@demo.uz').toLowerCase();
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'Demo1234!';
const ADMIN_NAME = process.env.SEED_ADMIN_NAME || 'Administrator';
const ORG_NAME = process.env.SEED_ORG_NAME || 'My Education Center';

async function main() {
  console.log('Barcha ma\u2019lumotlar o\u2019chirilmoqda...');
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE "Attendance", "Payment", "Enrollment", "Lesson", "Group", "Course",
      "Teacher", "Room", "LeadActivity", "Lead", "StudentNote", "Student",
      "Notification", "ActivityLog", "RefreshToken", "User", "Organization" CASCADE
  `);

  const org = await prisma.organization.create({
    data: {
      name: ORG_NAME,
      slug: ORG_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'org',
      plan: 'PRO',
      planStatus: 'ACTIVE',
    },
  });

  const admin = await prisma.user.create({
    data: {
      organizationId: org.id,
      fullName: ADMIN_NAME,
      email: ADMIN_EMAIL,
      passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 10),
      role: 'ORG_ADMIN',
    },
  });

  console.log('');
  console.log('==============================================');
  console.log('  Baza tozalandi \u2014 0-dan boshlash tayyor!');
  console.log('==============================================');
  console.log(`  Tashkilot : ${org.name} (Settings \u2192 Organization da o\u2018zgartiring)`);
  console.log(`  Admin     : ${admin.email}`);
  console.log(`  Parol     : ${ADMIN_PASSWORD}`);
  console.log('  Boshqa hamma narsa BO\u2018SH (0 o\u2018quvchi, 0 lead, 0 kurs...)');
  console.log('==============================================');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
