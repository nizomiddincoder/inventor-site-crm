/**
 * Student & mentor modes against a real PostgreSQL: profile linking, mentor
 * attendance, QR attendance, lesson reminders.
 * Run: TEST_E2E=1 npm test -w @edu-crm/bot   (throwaway database only)
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { calendarDay, addCalendarDays, zonedInstant } from '@edu-crm/shared';
import { prisma } from '../../src/db';
import { linkAccount, type OrgInfo } from '../../src/identity';
import {
  QR_NOTE,
  completeLesson,
  lessonForMentor,
  markAllUnmarkedPresent,
  markAttendance,
  markByQr,
  rosterFor,
} from '../../src/attendance';
import { createQrToken, qrKey } from '../../src/qr';
import { runReminders } from '../../src/reminders';
import type { SendHtml } from '../../src/notify';

const RUN_E2E = process.env.TEST_E2E === '1';
const TZ = 'Asia/Tashkent';
const KEY = qrKey('e2e-qr-secret');

let org: OrgInfo;
const ids = {
  teacher: '', otherTeacher: '', group: '', otherGroup: '',
  studentA: '', studentB: '', studentC: '', enrA: '', enrB: '', enrC: '',
  lessonToday: '', lessonTomorrow: '', lessonReminder: '',
};
const sent: { chatId: string; html: string }[] = [];
const fakeSend: SendHtml = async (chatId, html) => {
  sent.push({ chatId, html });
  return true;
};

describe.skipIf(!RUN_E2E)('student & mentor modes', () => {
  beforeAll(async () => {
    const o = await prisma.organization.create({ data: { name: 'E2E SM', slug: `e2e-sm-${Date.now()}`, timezone: TZ } });
    org = { id: o.id, name: o.name, phone: null, address: null, telegram: null, instagram: null, website: null, timezone: TZ, currency: 'UZS' };
    const course = await prisma.course.create({ data: { organizationId: org.id, name: 'Python', price: 500000 } });
    const [t1, t2] = await Promise.all([
      prisma.teacher.create({ data: { organizationId: org.id, fullName: 'Mentor One', phone: '+998 90 700 00 01' } }),
      prisma.teacher.create({ data: { organizationId: org.id, fullName: 'Mentor Two', phone: '+998907000002' } }),
    ]);
    ids.teacher = t1.id;
    ids.otherTeacher = t2.id;
    const groupBase = { organizationId: org.id, courseId: course.id, startDate: new Date(), days: [0, 1, 2, 3, 4, 5, 6], startTime: '14:00', endTime: '15:20', status: 'ACTIVE' as const };
    const [g1, g2] = await Promise.all([
      prisma.group.create({ data: { ...groupBase, name: 'PY-1', teacherId: t1.id } }),
      prisma.group.create({ data: { ...groupBase, name: 'PY-2', teacherId: t2.id } }),
    ]);
    ids.group = g1.id;
    ids.otherGroup = g2.id;
    const mk = (fullName: string, phone: string) => prisma.student.create({ data: { organizationId: org.id, fullName, phone } });
    const [a, b, c] = await Promise.all([mk('Ali Aliyev', '90 111 22 33'), mk('Bek Bekov', '+998901112234'), mk('Cancelled Cat', '+998901112235')]);
    ids.studentA = a.id; ids.studentB = b.id; ids.studentC = c.id;
    const enr = (studentId: string, groupId: string, status: 'ACTIVE' | 'CANCELLED' = 'ACTIVE') =>
      prisma.enrollment.create({
        data: { organizationId: org.id, studentId, courseId: course.id, groupId, startDate: new Date(), price: 500000, finalPrice: 500000, status },
      });
    ids.enrA = (await enr(a.id, g1.id)).id;
    ids.enrB = (await enr(b.id, g2.id)).id;
    ids.enrC = (await enr(c.id, g1.id, 'CANCELLED')).id;

    const today = calendarDay(TZ);
    const lesson = (date: Date, startTime = '14:00') =>
      prisma.lesson.create({ data: { organizationId: org.id, groupId: g1.id, teacherId: t1.id, date, startTime, endTime: '15:20' } });
    ids.lessonToday = (await lesson(today)).id;
    ids.lessonTomorrow = (await lesson(addCalendarDays(today, 1))).id;
    ids.lessonReminder = (await lesson(today, '18:00')).id;
  });

  afterAll(async () => {
    if (org?.id) {
      const where = { organizationId: org.id };
      await prisma.telegramAccount.deleteMany({ where });
      await prisma.activityLog.deleteMany({ where });
      await prisma.attendance.deleteMany({ where });
      await prisma.lesson.deleteMany({ where });
      await prisma.enrollment.deleteMany({ where });
      await prisma.group.deleteMany({ where });
      await prisma.student.deleteMany({ where });
      await prisma.teacher.deleteMany({ where });
      await prisma.course.deleteMany({ where });
      await prisma.lead.deleteMany({ where });
      await prisma.organization.delete({ where: { id: org.id } });
    }
    await prisma.$disconnect();
  });

  it('student phone → linked to the CRM student profile (no lead created)', async () => {
    const { account, leadCreated } = await linkAccount(org, { telegramUserId: 7001, chatId: 7001, firstName: 'Ali' }, '+998901112233');
    expect(account.role).toBe('STUDENT');
    expect(account.studentId).toBe(ids.studentA);
    expect(leadCreated).toBe(false);
    expect(await prisma.lead.count({ where: { organizationId: org.id } })).toBe(0);
  });

  it('teacher phone → mentor', async () => {
    const { account } = await linkAccount(org, { telegramUserId: 7002, chatId: 7002, firstName: 'Mentor' }, '998907000001');
    expect(account.role).toBe('MENTOR');
    expect(account.teacherId).toBe(ids.teacher);
    // second student for reminder recipients
    await linkAccount(org, { telegramUserId: 7003, chatId: 7003, firstName: 'Bek' }, '+998901112234');
  });

  it('unknown phone scanning a QR does not create a lead', async () => {
    const { account } = await linkAccount(org, { telegramUserId: 7009, chatId: 7009, firstName: 'X' }, '+998935550099', { skipLead: true });
    expect(account.role).toBe('LEAD');
    expect(account.leadId).toBeNull();
    expect(await prisma.lead.count({ where: { organizationId: org.id } })).toBe(0);
  });

  it('mentor marks keldi / kelmadi; only own group and active students', async () => {
    expect(await lessonForMentor(org.id, ids.otherTeacher, ids.lessonToday)).toBeNull();
    const lesson = (await lessonForMentor(org.id, ids.teacher, ids.lessonToday))!;
    expect(lesson).not.toBeNull();

    expect(await markAttendance({ lesson, enrollmentId: ids.enrA, status: 'ABSENT', actorUserId: null })).toBe(true);
    expect(await markAttendance({ lesson, enrollmentId: ids.enrC, status: 'PRESENT', actorUserId: null })).toBe(false); // cancelled
    expect(await markAttendance({ lesson, enrollmentId: ids.enrB, status: 'PRESENT', actorUserId: null })).toBe(false); // other group

    const roster = await rosterFor(lesson);
    expect(roster.map((r) => r.studentId)).toEqual([ids.studentA]);
    expect(roster[0]!.status).toBe('ABSENT');

    // change of mind → PRESENT, then finish
    await markAttendance({ lesson, enrollmentId: ids.enrA, status: 'PRESENT', actorUserId: null });
    expect(await markAllUnmarkedPresent(lesson, null)).toBe(0);
    await completeLesson(lesson, null);

    // Same rows the CRM reads (GET /api/attendance/lesson/:id)
    const rows = await prisma.attendance.findMany({ where: { lessonId: lesson.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe('PRESENT');
    expect((await prisma.lesson.findUniqueOrThrow({ where: { id: lesson.id } })).status).toBe('COMPLETED');
    expect(await prisma.activityLog.count({ where: { organizationId: org.id, entityId: lesson.id, action: 'attendance.saved' } })).toBe(1);
  });

  describe('QR attendance', () => {
    const scan = (studentId: string, token: string, now?: Date) =>
      markByQr({ key: KEY, token, organizationId: org.id, studentId, timeZone: TZ, now });

    it('student in the group → PRESENT with "QR orqali" note; second scan → already', async () => {
      await prisma.attendance.deleteMany({ where: { lessonId: ids.lessonReminder } });
      const { token } = createQrToken(KEY, ids.lessonReminder, 15);
      const r1 = await scan(ids.studentA, token);
      expect(r1).toMatchObject({ ok: true, already: false, groupName: 'PY-1' });
      const row = await prisma.attendance.findUniqueOrThrow({
        where: { lessonId_studentId: { lessonId: ids.lessonReminder, studentId: ids.studentA } },
      });
      expect(row.status).toBe('PRESENT');
      expect(row.note).toBe(QR_NOTE);
      expect(await scan(ids.studentA, token)).toMatchObject({ ok: true, already: true });
    });

    it('rejects other groups, expired codes and other days', async () => {
      const { token } = createQrToken(KEY, ids.lessonReminder, 15);
      expect(await scan(ids.studentB, token)).toEqual({ ok: false, reason: 'not_in_group' });
      expect(await scan(ids.studentC, token)).toEqual({ ok: false, reason: 'not_in_group' }); // cancelled enrollment
      expect(await scan(ids.studentA, token, new Date(Date.now() + 16 * 60_000))).toEqual({ ok: false, reason: 'expired' });
      const tomorrow = createQrToken(KEY, ids.lessonTomorrow, 15).token;
      expect(await scan(ids.studentA, tomorrow)).toEqual({ ok: false, reason: 'not_today' });
    });
  });

  describe('lesson reminders', () => {
    const today = () => calendarDay(TZ);
    const at = (hhmm: string) => zonedInstant(today(), hhmm, TZ);
    const opts = (now: Date) => ({ morningTime: '08:00', beforeMinutes: 60, now });

    it('morning reminder at 08:00 to the group students and mentor, once', async () => {
      await prisma.lesson.updateMany({
        where: { id: { in: [ids.lessonToday, ids.lessonReminder] } },
        data: { status: 'PLANNED', morningReminderSentAt: null, hourReminderSentAt: null },
      });
      sent.length = 0;
      const r = await runReminders(org, fakeSend, opts(at('08:05')));
      expect(r.morning).toBe(2); // 14:00 and 18:00 lessons
      const chats = new Set(sent.map((s) => s.chatId));
      expect(chats.has('7001')).toBe(true); // student A
      expect(chats.has('7002')).toBe(true); // mentor
      expect(chats.has('7003')).toBe(false); // student B is in another group
      expect(sent.find((s) => s.chatId === '7001')!.html).toContain('Bugun darsingiz bor');

      sent.length = 0;
      await runReminders(org, fakeSend, opts(at('08:30')));
      expect(sent).toHaveLength(0);
    });

    it('1 hour before; nothing for started lessons', async () => {
      sent.length = 0;
      const r = await runReminders(org, fakeSend, opts(at('13:05')));
      expect(r.before).toBe(1); // 14:00 lesson
      expect(sent.find((s) => s.chatId === '7001')!.html).toContain("daqiqadan so'ng dars boshlanadi");

      sent.length = 0;
      await runReminders(org, fakeSend, opts(at('14:10'))); // 14:00 started; 18:00 not yet due
      expect(sent).toHaveLength(0);
    });

    it('lesson inside the "before" window at morning time gets only one reminder', async () => {
      const early = await prisma.lesson.create({
        data: { organizationId: org.id, groupId: ids.group, teacherId: ids.teacher, date: today(), startTime: '08:30', endTime: '09:30' },
      });
      sent.length = 0;
      const r = await runReminders(org, fakeSend, opts(at('08:00')));
      expect(r.before).toBe(1);
      const lesson = await prisma.lesson.findUniqueOrThrow({ where: { id: early.id } });
      expect(lesson.morningReminderSentAt).not.toBeNull();
      expect(lesson.hourReminderSentAt).not.toBeNull();
    });

    it('cancelled lessons get no reminders', async () => {
      await prisma.lesson.update({ where: { id: ids.lessonReminder }, data: { status: 'CANCELLED', hourReminderSentAt: null } });
      sent.length = 0;
      await runReminders(org, fakeSend, opts(at('17:05')));
      expect(sent).toHaveLength(0);
    });
  });
});
