/* eslint-disable no-console */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { generateLessonsForGroup } from '../src/lib/lessons';

const prisma = new PrismaClient();

// Credentials can be overridden via environment variables
// (useful when seeding a Railway/production database with your own passwords).
const SEED_ORG_NAME = process.env.SEED_ORG_NAME || 'Demo Education Center';
const SEED_SUPER_EMAIL = process.env.SEED_SUPER_EMAIL || 'super@educrm.uz';
const SEED_SUPER_PASSWORD = process.env.SEED_SUPER_PASSWORD || 'Super1234!';
const SEED_DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'Demo1234!';

// Deterministic pseudo-random for reproducible demo data
let seedState = 42;
function rand(): number {
  seedState = (seedState * 1103515245 + 12345) % 2147483648;
  return seedState / 2147483648;
}
function pick<T>(arr: T[]): T {
  return arr[Math.floor(rand() * arr.length)];
}
function randInt(min: number, max: number): number {
  return min + Math.floor(rand() * (max - min + 1));
}

function daysAgo(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(randInt(9, 18), pick([0, 30]), 0, 0);
  return d;
}

function dateOnly(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + n);
  d.setHours(0, 0, 0, 0);
  return d;
}

async function wipe() {
  // Dev seed: full wipe is the simplest way to guarantee a clean, consistent state.
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE "Attendance", "Payment", "Enrollment", "Lesson", "Group", "Course",
      "Teacher", "Room", "LeadActivity", "Lead", "StudentNote", "Student",
      "Notification", "ActivityLog", "RefreshToken", "User", "Organization" CASCADE
  `);
}

async function main() {
  console.log('Wiping all data for a clean seed...');
  await wipe();

  const org = await prisma.organization.create({
    data: {
      name: SEED_ORG_NAME,
      slug: SEED_ORG_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'org',
      phone: '+998 90 123 45 67',
      address: 'Tashkent, Amir Temur ave. 108',
      telegram: '@democenter',
      instagram: '@democenter',
      website: 'https://demo-center.uz',
      plan: 'PRO',
      planStatus: 'ACTIVE',
      trialStartsAt: daysAgo(200),
      trialEndsAt: null,
    },
  });
  console.log('✓ Organization created');

  const passwordHash = await bcrypt.hash(SEED_DEMO_PASSWORD, 10);
  const superHash = await bcrypt.hash(SEED_SUPER_PASSWORD, 10);

  const [superAdmin, admin, manager, teacherUser, operator] = await Promise.all([
    prisma.user.create({
      data: {
        fullName: 'Super Admin',
        email: SEED_SUPER_EMAIL,
        passwordHash: superHash,
        role: 'SUPER_ADMIN',
      },
    }),
    prisma.user.create({
      data: {
        organizationId: org.id,
        fullName: 'Dilshod Karimov',
        email: 'admin@demo.uz',
        phone: '+998 90 111 22 33',
        passwordHash,
        role: 'ORG_ADMIN',
      },
    }),
    prisma.user.create({
      data: {
        organizationId: org.id,
        fullName: 'Nilufar Ahmedova',
        email: 'manager@demo.uz',
        phone: '+998 90 222 33 44',
        passwordHash,
        role: 'ORG_ADMIN',
      },
    }),
    prisma.user.create({
      data: {
        organizationId: org.id,
        fullName: 'Aziz Rahimov',
        email: 'teacher@demo.uz',
        phone: '+998 90 444 55 66',
        passwordHash,
        role: 'TEACHER',
      },
    }),
    prisma.user.create({
      data: {
        organizationId: org.id,
        fullName: 'Sardor Aliyev',
        email: 'operator@demo.uz',
        phone: '+998 90 666 77 88',
        passwordHash,
        role: 'OPERATOR',
      },
    }),
    prisma.user.create({
      data: {
        organizationId: org.id,
        fullName: 'Madina Yo‘ldosheva',
        email: 'callcenter@demo.uz',
        phone: '+998 90 777 88 99',
        passwordHash,
        role: 'OPERATOR',
      },
    }),
  ]);
  console.log('✓ Users created (super@educrm.uz / Super1234!, admin@demo.uz / Demo1234!)');
  console.log(`  (Passwords: super → SEED_SUPER_PASSWORD, org users → SEED_DEMO_PASSWORD)`);

  // an Admin always runs one branch
  const branch = await prisma.branch.create({ data: { organizationId: org.id, name: 'Asosiy filial' } });
  await prisma.userBranch.create({ data: { userId: manager.id, branchId: branch.id } });

  const rooms = await prisma.$transaction(
    ['Room 1', 'Room 2', 'Room 3'].map((name) =>
      prisma.room.create({ data: { organizationId: org.id, name, capacity: 16 } })
    )
  );

  const teachers = await Promise.all(
    (
      [
        ['Aziz Rahimov', teacherUser.id, 'English language', 8, 'FIXED', 6_000_000],
        ['Sardor Umarov', null, 'Frontend / Programming', 6, 'FIXED', 7_500_000],
        ['Kamola Sattorova', null, 'Graphic Design', 5, 'FIXED', 5_500_000],
        ['Jasur Xolmatov', null, 'SMM & Marketing', 4, 'PERCENT', 30],
        ['Gulnora Ismoilova', null, 'Computer Literacy', 10, 'HOURLY', 50_000],
      ] as const
    ).map(([fullName, userId, specialization, exp, salaryType, salaryAmount]) =>
      prisma.teacher.create({
        data: {
          organizationId: org.id,
          userId: userId ?? undefined,
          fullName,
          phone: `+998 9${randInt(0, 9)} ${randInt(100, 999)} ${randInt(10, 99)} ${randInt(10, 99)}`,
          email: `${fullName.split(' ')[0].toLowerCase()}@demo.uz`,
          specialization,
          experienceYears: exp,
          salaryType,
          salaryAmount,
        },
      })
    )
  );

  const courses = await Promise.all(
    (
      [
        ['English', 'Languages', 1_200_000, 8, 48, 80],
        ['Graphic Design', 'Design', 1_500_000, 8, 40, 90],
        ['SMM', 'Marketing', 1_000_000, 4, 32, 60],
        ['Programming (Frontend)', 'IT', 2_000_000, 10, 64, 120],
        ['Computer Literacy', 'IT', 700_000, 3, 24, 60],
      ] as const
    ).map(([name, category, price, durationMonths, lessonsCount, lessonDuration]) =>
      prisma.course.create({
        data: {
          organizationId: org.id,
          name,
          category,
          description: `${name} course at ${SEED_ORG_NAME}`,
          price,
          durationMonths,
          lessonsCount,
          lessonDuration,
        },
      })
    )
  );

  const groups = await Promise.all(
    (
      [
        ['English A1 (Morning)', 0, 0, [1, 3, 5], '09:00', '10:20', 'RECRUITING', -30],
        ['English B1 (Evening)', 0, 1, [2, 4, 6], '18:00', '19:20', 'ACTIVE', -60],
        ['Graphic Design Pro', 1, 2, [1, 3, 5], '14:00', '15:30', 'ACTIVE', -45],
        ['SMM Start', 2, 3, [2, 4], '16:00', '17:20', 'ACTIVE', -20],
        ['Frontend Basics', 3, 1, [1, 3, 5], '11:00', '12:20', 'ACTIVE', -90],
        ['Computer Literacy Kids', 4, 4, [6], '10:00', '11:20', 'RECRUITING', -7],
      ] as const
    ).map(([name, courseIdx, teacherIdx, days, startTime, endTime, status, startDaysAgo]) =>
      prisma.group.create({
        data: {
          organizationId: org.id,
          name,
          courseId: courses[courseIdx].id,
          teacherId: teachers[teacherIdx].id,
          roomId: pick(rooms).id,
          startDate: dateOnly(startDaysAgo),
          endDate: dateOnly(startDaysAgo + 240),
          days: [...days],
          startTime,
          endTime,
          maxStudents: 16,
          status,
        },
      })
    )
  );

  // ───────── Students & enrollments ─────────
  const firstNames = [
    'Ali', 'Zuhra', 'Bobur', 'Sevara', 'Temur', 'Dilnoza', 'Ulugbek', 'Madina', 'Jahongir', 'Shahzoda',
    'Rustam', 'Nodira', 'Farrux', 'Zarina', 'Otabek', 'Gulbahor', 'Sherzod', 'Laziza', 'Anvar', 'Kamila',
    'Sanjar', 'Oybek', 'Munisa', 'Doston', 'Nigora', 'Islom', 'Nargiza', 'Bahodir', 'Xurshid', 'Aziza',
    'Sarvar', 'Umida',
  ];
  const lastNames = [
    'Abdullayev', 'Rasulova', 'Nazirov', 'Yusupova', 'Xudoyberdiyev', 'Qodirova', 'Ergashev', 'Tursunova',
    'Saidov', 'Umarova', 'Jo‘rayev', 'Xolmatova',
  ];

  let studentCount = 0;
  const enrollmentsByGroup = new Map<string, { enrollmentId: string; studentId: string }[]>();
  for (const group of groups) {
    const size = group.status === 'RECRUITING' ? randInt(3, 6) : randInt(8, 12);
    for (let i = 0; i < size; i++) {
      if (studentCount >= firstNames.length * 2) break;
      const fullName = `${pick(firstNames)} ${pick(lastNames)}`;
      const phone = `+998 9${randInt(0, 9)} ${randInt(100, 999)} ${randInt(10, 99)} ${randInt(10, 99)}`;
      const createdAt = daysAgo(randInt(20, 120));
      const student = await prisma.student.create({
        data: {
          organizationId: org.id,
          fullName,
          phone,
          gender: rand() > 0.5 ? 'MALE' : 'FEMALE',
          dob: new Date(randInt(1998, 2012), randInt(0, 11), randInt(1, 28)),
          telegram: rand() > 0.5 ? `@${fullName.split(' ')[0].toLowerCase()}${randInt(10, 99)}` : null,
          parentName: rand() > 0.5 ? `${pick(firstNames)} ${pick(lastNames)}` : null,
          parentPhone: rand() > 0.5 ? `+998 9${randInt(0, 9)} ${randInt(100, 999)} ${randInt(10, 99)} ${randInt(10, 99)}` : null,
          createdAt,
        },
      });
      const course = courses.find((c) => c.id === group.courseId)!;
      const discount = rand() > 0.75 ? 100_000 : 0;
      const enrollment = await prisma.enrollment.create({
        data: {
          organizationId: org.id,
          studentId: student.id,
          courseId: course.id,
          groupId: group.id,
          startDate: group.startDate,
          endDate: group.endDate,
          price: Number(course.price),
          discount,
          finalPrice: Number(course.price) - discount,
        },
      });
      const list = enrollmentsByGroup.get(group.id) ?? [];
      list.push({ enrollmentId: enrollment.id, studentId: student.id });
      enrollmentsByGroup.set(group.id, list);
      studentCount++;
    }
  }
  console.log(`✓ ${studentCount} students with enrollments created`);

  // ───────── Lessons + attendance ─────────
  let lessonCount = 0;
  let attendanceCount = 0;
  const pastCutoff = dateOnly(-1);
  for (const group of groups) {
    await generateLessonsForGroup(
      {
        id: group.id,
        organizationId: org.id,
        teacherId: group.teacherId,
        roomId: group.roomId,
        days: group.days,
        startTime: group.startTime,
        endTime: group.endTime,
        startDate: group.startDate,
      },
      6,
      dateOnly(-21)
    );
    const lessons = await prisma.lesson.findMany({
      where: { groupId: group.id, date: { lte: pastCutoff } },
      orderBy: { date: 'asc' },
    });
    lessonCount += lessons.length;
    for (const lesson of lessons) {
      await prisma.lesson.update({ where: { id: lesson.id }, data: { status: 'COMPLETED' } });
      const roster = enrollmentsByGroup.get(group.id) ?? [];
      for (const r of roster) {
        const roll = rand();
        const status = roll > 0.18 ? 'PRESENT' : roll > 0.12 ? 'LATE' : roll > 0.06 ? 'ABSENT' : 'EXCUSED';
        await prisma.attendance.create({
          data: {
            organizationId: org.id,
            lessonId: lesson.id,
            enrollmentId: r.enrollmentId,
            studentId: r.studentId,
            status,
          },
        });
        attendanceCount++;
      }
    }
  }
  console.log(`✓ ${lessonCount} lessons and ${attendanceCount} attendance records created`);

  // ───────── Payments ─────────
  let paymentCount = 0;
  for (const list of enrollmentsByGroup.values()) {
    for (const r of list) {
      const enrollment = await prisma.enrollment.findUnique({ where: { id: r.enrollmentId } });
      if (!enrollment) continue;
      const finalPrice = Number(enrollment.finalPrice);
      const roll = rand();
      const paidRatio = roll > 0.55 ? 1 : roll > 0.25 ? 0.5 : roll > 0.1 ? 0.25 : 0;
      if (paidRatio === 0) continue;
      let remaining = Math.round(finalPrice * paidRatio);
      const parts = paidRatio === 1 ? randInt(1, 2) : 1;
      for (let p = 0; p < parts; p++) {
        const amount = p === parts - 1 ? remaining : Math.round(remaining / 2);
        remaining -= amount;
        await prisma.payment.create({
          data: {
            organizationId: org.id,
            studentId: r.studentId,
            enrollmentId: r.enrollmentId,
            amount,
            method: pick(['CASH', 'CASH', 'CARD', 'TRANSFER']),
            paidAt: daysAgo(randInt(1, 60)),
            createdById: pick([manager, operator]).id,
          },
        });
        paymentCount++;
      }
      await prisma.enrollment.update({
        where: { id: r.enrollmentId },
        data: { paidAmount: Math.round(finalPrice * paidRatio) },
      });
    }
  }
  console.log(`✓ ${paymentCount} payments created (some students left in debt)`);

  // ───────── Leads ─────────
  const sources = ['INSTAGRAM', 'TELEGRAM', 'WEBSITE', 'REFERRAL', 'WALK_IN', 'ADVERTISEMENT'] as const;
  const statuses = [
    'NEW', 'NEW', 'NEW', 'NEW',
    'CONTACTED', 'CONTACTED', 'CONTACTED',
    'INTERESTED', 'INTERESTED', 'INTERESTED',
    'TRIAL', 'TRIAL',
    'NEGOTIATION', 'NEGOTIATION',
    'LOST',
  ] as const;
  for (const status of statuses) {
    const fullName = `${pick(firstNames)} ${pick(lastNames)}`;
    const course = pick(courses);
    const createdAt = daysAgo(randInt(0, 25));
    const lead = await prisma.lead.create({
      data: {
        organizationId: org.id,
        fullName,
        phone: `+998 9${randInt(0, 9)} ${randInt(100, 999)} ${randInt(10, 99)} ${randInt(10, 99)}`,
        telegramUsername: rand() > 0.5 ? `@${fullName.split(' ')[0].toLowerCase()}${randInt(10, 99)}` : null,
        courseId: course.id,
        source: pick([...sources]),
        status,
        assignedToId: pick([manager, operator]).id,
        lostReason: status === 'LOST' ? pick(['Too expensive', 'Chose another center', 'Not reachable']) : null,
        lastContactAt: createdAt,
        createdAt,
      },
    });
    await prisma.leadActivity.create({
      data: {
        organizationId: org.id,
        leadId: lead.id,
        userId: lead.assignedToId,
        type: 'CREATED',
        message: 'Lead created',
        createdAt,
      },
    });
    if (status !== 'NEW') {
      await prisma.leadActivity.create({
        data: {
          organizationId: org.id,
          leadId: lead.id,
          userId: lead.assignedToId,
          type: 'CALL',
          message: 'Called and introduced our courses',
          createdAt: daysAgo(randInt(0, 5)),
        },
      });
    }
  }
  console.log('✓ 15 leads across the pipeline created');

  // ───────── Notifications ─────────
  await prisma.notification.createMany({
    data: [
      {
        organizationId: org.id,
        userId: admin.id,
        type: 'NEW_LEAD',
        title: 'New lead',
        message: 'A new lead was added to the pipeline',
      },
      {
        organizationId: org.id,
        userId: admin.id,
        type: 'PAYMENT_RECEIVED',
        title: 'Payment received',
        message: 'A student made a payment',
      },
      {
        organizationId: org.id,
        userId: admin.id,
        type: 'SYSTEM',
        title: 'Welcome',
        message: 'Your demo workspace is ready. Explore the dashboard to get started.',
      },
    ],
  });

  console.log('\n════════════════════════════════════════');
  console.log('  Demo data seeded successfully!');
  console.log('════════════════════════════════════════');
  console.log('  Super admin : super@educrm.uz / Super1234!');
  console.log('  Org admin   : admin@demo.uz   / Demo1234!');
  console.log('  Manager     : manager@demo.uz / Demo1234!');
  console.log('  Teacher     : teacher@demo.uz / Demo1234!');
  console.log('  Operator    : operator@demo.uz / Demo1234!');
  console.log('  (Override emails/passwords with SEED_* environment variables)');
  console.log('════════════════════════════════════════\n');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

