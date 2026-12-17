/**
 * Lesson materials & quizzes against a real PostgreSQL.
 * Run: TEST_E2E=1 npm test -w @edu-crm/bot   (throwaway database only)
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import type { Api } from 'grammy';
import type { TelegramAccount } from '@prisma/client';
import { calendarDay } from '@edu-crm/shared';
import { prisma } from '../../src/db';
import {
  addMaterial,
  addQuestions,
  answerQuestion,
  lessonRecipients,
  listMaterials,
  markQuizDelivered,
  publishQuiz,
  quizReport,
  staffLesson,
  startOrResumeAttempt,
  startQuizDraft,
  studentLesson,
} from '../../src/materials/service';
import { deliverToStudents, quizInvite } from '../../src/materials/send';
import { runQuizReports } from '../../src/materials/report';
import { RateLimiter } from '../../src/broadcast/rate-limit';
import type { SendHtml } from '../../src/notify';

const RUN_E2E = process.env.TEST_E2E === '1';
const TZ = 'Asia/Tashkent';
const q = (n: number) => ({ text: `Savol ${n}?`, options: ['A javob', 'B javob', 'C javob'], correctIndex: n % 3 });

const ids = { org: '', teacher: '', otherTeacher: '', group: '', otherGroup: '', lesson: '', sA: '', sB: '', sC: '', quiz: '' };
let mentor: TelegramAccount;
let otherMentor: TelegramAccount;
let admin: TelegramAccount;

describe.skipIf(!RUN_E2E)('lesson materials & quizzes', () => {
  beforeAll(async () => {
    const org = await prisma.organization.create({ data: { name: 'E2E MAT', slug: `e2e-mat-${Date.now()}`, timezone: TZ } });
    ids.org = org.id;
    const course = await prisma.course.create({ data: { organizationId: org.id, name: 'JS', price: 1 } });
    const [t1, t2] = await Promise.all([
      prisma.teacher.create({ data: { organizationId: org.id, fullName: 'Mentor A' } }),
      prisma.teacher.create({ data: { organizationId: org.id, fullName: 'Mentor B' } }),
    ]);
    ids.teacher = t1.id; ids.otherTeacher = t2.id;
    const g = (name: string, teacherId: string) =>
      prisma.group.create({ data: { organizationId: org.id, courseId: course.id, name, teacherId, startDate: new Date(), days: [1], startTime: '10:00', endTime: '11:00' } });
    ids.group = (await g('JS-1', t1.id)).id;
    ids.otherGroup = (await g('JS-2', t2.id)).id;
    ids.lesson = (await prisma.lesson.create({ data: { organizationId: org.id, groupId: ids.group, date: calendarDay(TZ), startTime: '10:00', endTime: '11:00' } })).id;

    const st = (n: string) => prisma.student.create({ data: { organizationId: org.id, fullName: n, phone: `+99893${Math.floor(1e6 + Math.random() * 8e6)}` } });
    const [a, b, c] = await Promise.all([st('Aziz'), st('Bobur'), st('Comil')]);
    ids.sA = a.id; ids.sB = b.id; ids.sC = c.id;
    const enr = (studentId: string, groupId: string) =>
      prisma.enrollment.create({ data: { organizationId: org.id, studentId, courseId: course.id, groupId, startDate: new Date(), price: 1, finalPrice: 1 } });
    await enr(a.id, ids.group);
    await enr(c.id, ids.group); // in the group, never takes the quiz
    await enr(b.id, ids.otherGroup);
    const acc = (tg: number, data: Partial<TelegramAccount>) =>
      prisma.telegramAccount.create({ data: { organizationId: org.id, telegramUserId: BigInt(tg), chatId: BigInt(tg), phone: `+${tg}`, role: 'STUDENT', ...data } as never });
    await acc(6001, { studentId: a.id });
    await acc(6002, { studentId: b.id });
    mentor = await acc(6101, { role: 'MENTOR', teacherId: t1.id });
    otherMentor = await acc(6102, { role: 'MENTOR', teacherId: t2.id });
    admin = await acc(6201, { role: 'ADMIN' });
  });

  afterAll(async () => {
    if (ids.org) {
      const where = { organizationId: ids.org };
      await prisma.quiz.deleteMany({ where }); // questions & attempts cascade
      await prisma.lessonMaterial.deleteMany({ where });
      await prisma.notification.deleteMany({ where });
      await prisma.telegramAccount.deleteMany({ where });
      await prisma.lesson.deleteMany({ where });
      await prisma.enrollment.deleteMany({ where });
      await prisma.group.deleteMany({ where });
      await prisma.student.deleteMany({ where });
      await prisma.teacher.deleteMany({ where });
      await prisma.course.deleteMany({ where });
      await prisma.organization.delete({ where: { id: ids.org } });
    }
    await prisma.$disconnect();
  });

  it('access: own-group mentor and admin yes, other mentor no; students only of their group', async () => {
    expect(await staffLesson(ids.org, mentor, ids.lesson)).not.toBeNull();
    expect(await staffLesson(ids.org, admin, ids.lesson)).not.toBeNull();
    expect(await staffLesson(ids.org, otherMentor, ids.lesson)).toBeNull();
    expect(await studentLesson(ids.org, ids.sA, ids.lesson)).not.toBeNull();
    expect(await studentLesson(ids.org, ids.sB, ids.lesson)).toBeNull();
  });

  it('stores materials in order', async () => {
    const lesson = (await staffLesson(ids.org, mentor, ids.lesson))!;
    await addMaterial(lesson, { kind: 'VIDEO', fileId: 'VID', fileSize: 400 * 1024 * 1024, text: '1-qism' }, null);
    await addMaterial(lesson, { kind: 'DOCUMENT', fileId: 'DOC', fileName: 'slides.pdf' }, null);
    await addMaterial(lesson, { kind: 'TEXT', text: 'Uyga vazifa' }, null);
    expect((await listMaterials(ids.lesson)).map((m) => m.kind)).toEqual(['VIDEO', 'DOCUMENT', 'TEXT']);
  });

  it('quiz: 5–10 questions, publish rules', async () => {
    const lesson = (await staffLesson(ids.org, mentor, ids.lesson))!;
    const draft = await startQuizDraft(lesson, 60, null);
    expect(draft.ok).toBe(true);
    ids.quiz = (draft as { quizId: string }).quizId;
    await addQuestions(ids.quiz, [q(1), q(2), q(3), q(4)]);
    expect(await publishQuiz(ids.quiz)).toEqual({ ok: false, total: 4 });
    const res = await addQuestions(ids.quiz, [q(5), q(6), q(7), q(8), q(9), q(10), q(11)]);
    expect(res).toEqual({ added: 6, total: 10 }); // capped at 10
    expect(await publishQuiz(ids.quiz)).toEqual({ ok: true, total: 10 });
  });

  it('students get materials and the invite with protect_content (rate-limited)', async () => {
    expect(await startOrResumeAttempt(ids.org, ids.quiz, ids.sA)).toEqual({ ok: false, reason: 'not_open' });
    const lesson = (await staffLesson(ids.org, mentor, ids.lesson))!;
    const quiz = (await markQuizDelivered(ids.lesson, 48))!;
    expect(quiz.closesAt!.getTime() - quiz.deliveredAt!.getTime()).toBe(48 * 3600_000);

    const calls: { method: string; chatId: string; protect?: boolean }[] = [];
    const rec = (method: string) => async (chatId: string, _x: unknown, opts?: { protect_content?: boolean }) => {
      calls.push({ method, chatId: String(chatId), protect: opts?.protect_content });
      return {} as never;
    };
    const fakeApi = { sendMessage: rec('sendMessage'), sendVideo: rec('sendVideo'), sendDocument: rec('sendDocument') } as unknown as Api;
    const recipients = await lessonRecipients(lesson);
    expect(recipients.map((r) => r.chatId.toString())).toEqual(['6001']); // Bobur is in another group
    const result = await deliverToStudents({
      api: fakeApi,
      limiter: new RateLimiter(1000),
      recipients,
      lesson,
      materials: await listMaterials(ids.lesson),
      invite: quizInvite(quiz, 10, TZ),
    });
    expect(result).toEqual({ students: 1, delivered: 1, failed: 0 });
    expect(calls.map((c) => c.method)).toEqual(['sendMessage', 'sendVideo', 'sendDocument', 'sendMessage', 'sendMessage']);
    expect(calls.every((c) => c.protect === true)).toBe(true);
  });

  it('student takes the quiz; double taps ignored; score stored', async () => {
    expect(await startOrResumeAttempt(ids.org, ids.quiz, ids.sB)).toEqual({ ok: false, reason: 'not_in_group' });
    const start = await startOrResumeAttempt(ids.org, ids.quiz, ids.sA);
    expect(start).toMatchObject({ ok: true, finished: false, currentIndex: 0, total: 10 });
    const attemptId = (start as { attemptId: string }).attemptId;

    // Answer correctly only questions 0..4 (5/10 = 50% < 60%)
    const questions = await prisma.quizQuestion.findMany({ where: { quizId: ids.quiz }, orderBy: { position: 'asc' } });
    for (const qq of questions) {
      const option = qq.position < 5 ? qq.correctIndex : (qq.correctIndex + 1) % 3;
      const r = await answerQuestion(attemptId, ids.sA, qq.position, option);
      expect(r.ok).toBe(true);
      if (qq.position === 0) {
        expect(await answerQuestion(attemptId, ids.sA, 0, 2)).toEqual({ ok: false, reason: 'stale' }); // double tap
      }
    }
    const attempt = await prisma.quizAttempt.findUniqueOrThrow({ where: { id: attemptId } });
    expect(attempt).toMatchObject({ score: 5, total: 10, percent: 50, passed: false });
    expect(attempt.finishedAt).not.toBeNull();
    expect(await startOrResumeAttempt(ids.org, ids.quiz, ids.sA)).toMatchObject({ ok: true, finished: true, percent: 50 });
    // Questions can no longer be rebuilt once students have attempts
    const lesson = (await staffLesson(ids.org, mentor, ids.lesson))!;
    expect(await startQuizDraft(lesson, 60, null)).toEqual({ ok: false, reason: 'has_attempts' });
  });

  it('after the deadline: quiz closed, mentor gets the not-passed list once', async () => {
    await prisma.quiz.update({ where: { id: ids.quiz }, data: { closesAt: new Date(Date.now() - 1000) } });
    expect(await startOrResumeAttempt(ids.org, ids.quiz, ids.sC)).toEqual({ ok: false, reason: 'closed' });

    const report = (await quizReport(ids.quiz))!;
    expect(report.failed.map((f) => f.fullName)).toEqual(['Aziz']);
    expect(report.notTaken.map((n) => n.fullName)).toEqual(['Comil']);
    expect(report.passed).toEqual([]);

    const sent: { chatId: string; html: string }[] = [];
    const send: SendHtml = async (chatId, html) => (sent.push({ chatId, html }), true);
    expect(await runQuizReports({ id: ids.org }, send)).toEqual({ reported: 1 });
    expect(sent.map((s) => s.chatId)).toEqual(['6101']); // the group's mentor only
    expect(sent[0]!.html).toContain('Aziz');
    expect(sent[0]!.html).toContain('Comil');
    expect(await runQuizReports({ id: ids.org }, send)).toEqual({ reported: 0 });
  });
});
