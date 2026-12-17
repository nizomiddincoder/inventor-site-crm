import { prisma, logger } from '../db';
import { esc } from '../menu';
import { adminChatIds, broadcast, type SendHtml } from '../notify';
import { formatCalendarDay } from '../time';
import { quizReport, type QuizReport } from './service';

/** "Who did not pass" summary for the mentor (bot) — also used by the 📊 Natijalar button. */
export function quizReportText(r: QuizReport, final: boolean): string {
  const total = r.passed.length + r.failed.length + r.notTaken.length + r.unfinished.length;
  const lines = [
    `📊 <b>Test natijalari${final ? ' (muddat tugadi)' : ''}</b>`,
    `👥 ${esc(r.groupName)} — ${formatCalendarDay(r.lessonDate)}`,
    `✅ O'tdi: ${r.passed.length}/${total} · o'tish bali ${r.passPercent}%`,
  ];
  if (r.failed.length) {
    lines.push('', `❌ <b>O'tmadi (${r.failed.length}):</b>`);
    for (const f of r.failed) lines.push(`• ${esc(f.fullName)} — ${f.score}/${f.total} (${f.percent}%)`);
  }
  if (r.unfinished.length) {
    lines.push('', `⏸ <b>Oxiriga yetkazmadi (${r.unfinished.length}):</b>`);
    for (const u of r.unfinished) lines.push(`• ${esc(u.fullName)}`);
  }
  if (r.notTaken.length) {
    lines.push('', `⭕ <b>Topshirmadi (${r.notTaken.length}):</b>`);
    for (const n of r.notTaken) lines.push(`• ${esc(n.fullName)}`);
  }
  if (!r.failed.length && !r.notTaken.length && !r.unfinished.length) lines.push('', '🎉 Hamma testdan o\'tdi!');
  return lines.join('\n').slice(0, 4000);
}

/**
 * When a quiz closes (deliveredAt + QUIZ_DEADLINE_HOURS), send the
 * not-passed list to the group's current mentor once (Quiz.reportSentAt).
 * Mentor not linked to the bot → org admins get it. The mentor's CRM user
 * also gets an in-app notification.
 */
export async function runQuizReports(
  org: { id: string },
  send: SendHtml,
  now = new Date()
): Promise<{ reported: number }> {
  const due = await prisma.quiz.findMany({
    where: { organizationId: org.id, status: 'PUBLISHED', reportSentAt: null, closesAt: { lte: now } },
    include: { lesson: { select: { group: { select: { teacherId: true, teacher: { select: { userId: true } } } } } } },
    take: 20,
  });
  let reported = 0;
  for (const quiz of due) {
    const claimed = await prisma.quiz.updateMany({ where: { id: quiz.id, reportSentAt: null }, data: { reportSentAt: now } });
    if (claimed.count !== 1) continue;
    const report = await quizReport(quiz.id);
    if (!report) continue;

    const teacherId = quiz.lesson.group.teacherId;
    const mentorChats = teacherId
      ? (await prisma.telegramAccount.findMany({
          where: { organizationId: org.id, role: 'MENTOR', teacherId },
          select: { chatId: true },
        })).map((a) => a.chatId.toString())
      : [];
    const chats = mentorChats.length ? mentorChats : await adminChatIds(org.id);
    await broadcast(send, chats, quizReportText(report, true));

    const mentorUserId = quiz.lesson.group.teacher?.userId;
    const notPassed = report.failed.length + report.notTaken.length + report.unfinished.length;
    if (mentorUserId) {
      await prisma.notification.create({
        data: {
          organizationId: org.id,
          userId: mentorUserId,
          type: 'SYSTEM',
          title: 'Quiz results',
          message: `${report.groupName}: ${report.passed.length} passed, ${notPassed} did not pass`,
          entityType: 'Quiz',
          entityId: quiz.id,
        },
      });
    }
    logger.info({ quizId: quiz.id, notPassed, chats: chats.length }, 'quiz report sent');
    reported++;
  }
  return { reported };
}
