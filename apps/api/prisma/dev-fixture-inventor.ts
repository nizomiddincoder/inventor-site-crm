/**
 * LOCAL DEVELOPMENT ONLY: an "Inventor" centre that looks like the real one
 * (a few teachers, one course with a price, an admin / operator / teacher login)
 * so the site seed and the site can be tried. Refuses to run with NODE_ENV=production.
 *
 *   npx tsx prisma/dev-fixture-inventor.ts
 * Logins (password Inventor123!): admin@inventor.local, rahbar@inventor.local,
 * operator@inventor.local, operator2@inventor.local, teacher@inventor.local
 */
import { PrismaClient, Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';

if (process.env.NODE_ENV === 'production') {
  console.error('dev-fixture-inventor: not for production');
  process.exit(1);
}

const prisma = new PrismaClient();

async function main() {
  const org =
    (await prisma.organization.findUnique({ where: { slug: 'inventor' } })) ??
    (await prisma.organization.create({ data: { name: 'Inventor', slug: 'inventor', planStatus: 'ACTIVE' } }));
  const hash = await bcrypt.hash('Inventor123!', 10);
  const users: [string, string, 'ORG_ADMIN' | 'MANAGER' | 'OPERATOR' | 'TEACHER'][] = [
    ['rahbar@inventor.local', 'Rahbar Test', 'ORG_ADMIN'],
    ['admin@inventor.local', 'Admin Test', 'MANAGER'],
    ['operator@inventor.local', 'Operator Bir', 'OPERATOR'],
    ['operator2@inventor.local', 'Operator Ikki', 'OPERATOR'],
    ['teacher@inventor.local', 'Usmanov Ahadjon', 'TEACHER'],
  ];
  for (const [email, fullName, role] of users) {
    await prisma.user.upsert({
      where: { email },
      create: { email, fullName, role, passwordHash: hash, organizationId: org.id },
      update: {},
    });
  }
  const teacherUser = await prisma.user.findUniqueOrThrow({ where: { email: 'teacher@inventor.local' } });
  for (const [fullName, userId] of [
    ['Usmanov Ahadjon', teacherUser.id],
    ['Nabiev Azamatjon', null],
  ] as const) {
    const exists = await prisma.teacher.findFirst({ where: { organizationId: org.id, fullName } });
    if (!exists) await prisma.teacher.create({ data: { organizationId: org.id, fullName, userId } });
  }
  if (!(await prisma.course.findFirst({ where: { organizationId: org.id, name: 'Frontend' } }))) {
    await prisma.course.create({ data: { organizationId: org.id, name: 'Frontend', price: new Prisma.Decimal(800000) } });
  }
  console.log(`dev fixture ready: ${org.slug}`);
}

main().finally(() => prisma.$disconnect());
