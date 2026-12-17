import { NotificationType, Role } from '@edu-crm/shared';
import { env } from '../config/env';
import { prisma } from './prisma';
import { logger } from './logger';
import { notifyOrgRoles, notifyUser } from './notifications';
import { notifySalesTelegram, sendTelegramMessage, tgEscape } from './telegram';
import { groupTargets, inviteToSurvey, templateText } from './feedback';

/**
 * Reminders and automatic feedback (stage 7), run every minute from server.ts:
 *  - lead SLA: nobody answered a new request in LEAD_SLA_MINUTES (15) → the operator
 *    (or, for unassigned leads, the sales team) is alerted once;
 *  - next call: the lead's «next contact» time came → its operator is reminded once;
 *  - absence: a student marked ABSENT gets one Telegram message (ABSENCE template);
 *  - module / course end surveys (every 15 min): active surveys with trigger MODULE_END /
 *    COURSE_END invite the students of groups whose module / course has just ended.
 * Lesson and payment reminders are sent by the bot (apps/bot/src/reminders.ts, payments/).
 * Every step claims its rows atomically, so several API instances never send twice.
 */
const DAY = 86_400_000;

async function staffTelegram(organizationId: string, userId: string, html: string): Promise<void> {
  const accounts = await prisma.telegramAccount.findMany({ where: { organizationId, userId }, select: { chatId: true } });
  await Promise.all(accounts.map((a) => sendTelegramMessage(organizationId, a.chatId.toString(), html)));
}

export async function leadSlaAlerts(now = new Date(), organizationId?: string): Promise<number> {
  const minutes = env.LEAD_SLA_MINUTES ?? 15;
  const leads = await prisma.lead.findMany({
    where: {
      organizationId,
      deletedAt: null,
      slaAlertedAt: null,
      status: { notIn: ['ENROLLED', 'LOST'] },
      awaitingResponseSince: { lte: new Date(now.getTime() - minutes * 60_000), gte: new Date(now.getTime() - 3 * DAY) },
    },
    select: { id: true, organizationId: true, fullName: true, phone: true, source: true, assignedToId: true, awaitingResponseSince: true },
    take: 100,
  });
  let sent = 0;
  for (const l of leads) {
    const claimed = await prisma.lead.updateMany({ where: { id: l.id, slaAlertedAt: null, awaitingResponseSince: l.awaitingResponseSince }, data: { slaAlertedAt: now } });
    if (!claimed.count) continue;
    sent++;
    const waited = Math.round((now.getTime() - l.awaitingResponseSince!.getTime()) / 60_000);
    const title = `Javobsiz lid: ${l.fullName} (${waited} daq.)`;
    const html = `⏰ <b>${waited} daqiqadan beri javob yo'q</b>\n👤 ${tgEscape(l.fullName)} · ${tgEscape(l.phone)}\n📍 ${tgEscape(l.source)}`;
    const input = { type: NotificationType.NEW_LEAD, title, message: `${l.phone} · ${l.source}`, entityType: 'Lead', entityId: l.id };
    if (l.assignedToId) {
      await notifyUser(l.organizationId, l.assignedToId, input);
      await staffTelegram(l.organizationId, l.assignedToId, html);
    } else {
      await notifyOrgRoles(l.organizationId, [Role.MANAGER, Role.OPERATOR, Role.CALL_CENTER], input);
      await notifySalesTelegram(l.organizationId, html);
    }
  }
  return sent;
}

export async function nextCallReminders(now = new Date(), organizationId?: string): Promise<number> {
  // due and not yet reminded for this date (a new date resets it). Columns hold UTC wall time:
  // parameters are converted explicitly, whatever the database time zone is.
  const due = await prisma.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Lead"
    WHERE "deletedAt" IS NULL AND "status" NOT IN ('ENROLLED', 'LOST')
      AND "nextContactAt" <= (${now}::timestamptz AT TIME ZONE 'UTC') AND "nextContactAt" >= (${new Date(now.getTime() - DAY)}::timestamptz AT TIME ZONE 'UTC')
      AND ("nextContactRemindedAt" IS NULL OR "nextContactRemindedAt" < "nextContactAt")
      AND (${organizationId ?? null}::text IS NULL OR "organizationId" = ${organizationId ?? null})
    LIMIT 200`;
  const leads = await prisma.lead.findMany({
    where: { id: { in: due.map((d) => d.id) } },
    select: { id: true, organizationId: true, fullName: true, phone: true, assignedToId: true, nextContactAt: true, nextContactRemindedAt: true },
    take: 200,
  });
  let sent = 0;
  for (const l of leads) {
    // reminded already for this date (a new date resets it)
    if (l.nextContactRemindedAt && l.nextContactRemindedAt >= l.nextContactAt!) continue;
    const claimed = await prisma.lead.updateMany({
      where: { id: l.id, nextContactAt: l.nextContactAt, nextContactRemindedAt: l.nextContactRemindedAt },
      data: { nextContactRemindedAt: now },
    });
    if (!claimed.count) continue;
    sent++;
    const input = { type: NotificationType.NEW_LEAD, title: `Qo'ng'iroq vaqti: ${l.fullName}`, message: l.phone, entityType: 'Lead', entityId: l.id };
    const html = `📞 <b>Qo'ng'iroq vaqti keldi</b>\n👤 ${tgEscape(l.fullName)} · ${tgEscape(l.phone)}`;
    if (l.assignedToId) {
      await notifyUser(l.organizationId, l.assignedToId, input);
      await staffTelegram(l.organizationId, l.assignedToId, html);
    } else {
      await notifyOrgRoles(l.organizationId, [Role.MANAGER, Role.OPERATOR], input);
    }
  }
  return sent;
}

/** ABSENT marks older than 10 min (time to fix a mistake) and younger than 12 h. */
export async function absenceNotices(now = new Date(), organizationId?: string): Promise<number> {
  const rows = await prisma.attendance.findMany({
    where: {
      organizationId,
      status: 'ABSENT',
      absenceNotifiedAt: null,
      updatedAt: { lte: new Date(now.getTime() - 10 * 60_000), gte: new Date(now.getTime() - 12 * 3_600_000) },
      lesson: { date: { gte: new Date(now.getTime() - 2 * DAY) } },
    },
    select: {
      id: true,
      organizationId: true,
      studentId: true,
      updatedAt: true,
      student: { select: { fullName: true } },
      lesson: { select: { startTime: true, group: { select: { name: true } } } },
    },
    take: 200,
  });
  let sent = 0;
  for (const a of rows) {
    const claimed = await prisma.attendance.updateMany({ where: { id: a.id, status: 'ABSENT', absenceNotifiedAt: null }, data: { absenceNotifiedAt: now } });
    if (!claimed.count) continue;
    const accounts = await prisma.telegramAccount.findMany({ where: { organizationId: a.organizationId, studentId: a.studentId, role: 'STUDENT' }, select: { chatId: true, lang: true } });
    for (const acc of accounts) {
      const text = await templateText(a.organizationId, 'ABSENCE', acc.lang, { name: a.student.fullName.split(' ')[0], group: a.lesson.group.name, time: a.lesson.startTime });
      if (!text) break;
      if (await sendTelegramMessage(a.organizationId, acc.chatId.toString(), tgEscape(text))) sent++;
    }
  }
  return sent;
}

/** Module end = group start + the modules' durationWeeks so far; course end = group COMPLETED. */
export async function surveyTriggers(now = new Date()): Promise<number> {
  const surveys = await prisma.survey.findMany({ where: { status: 'ACTIVE', deletedAt: null, trigger: { in: ['MODULE_END', 'COURSE_END'] } } });
  let invited = 0;
  for (const s of surveys) {
    const groupWhere = {
      organizationId: s.organizationId,
      deletedAt: null,
      ...(s.courseId ? { courseId: s.courseId } : {}),
      ...(s.groupId ? { id: s.groupId } : {}),
    };
    if (s.trigger === 'COURSE_END') {
      const groups = await prisma.group.findMany({
        where: { ...groupWhere, status: 'COMPLETED', updatedAt: { gte: new Date(now.getTime() - 14 * DAY) }, createdAt: { lt: now } },
        select: { id: true },
      });
      for (const g of groups) {
        // only groups that finished after the survey was switched on
        invited += (await inviteToSurvey(s, await groupTargets(s.organizationId, [g.id]))).invited;
      }
      continue;
    }
    const groups = await prisma.group.findMany({
      where: { ...groupWhere, status: 'ACTIVE' },
      select: { id: true, startDate: true, course: { select: { modules: { where: { deletedAt: null }, orderBy: { position: 'asc' }, select: { id: true, durationWeeks: true } } } } },
    });
    for (const g of groups) {
      let end = g.startDate.getTime();
      for (const m of g.course.modules) {
        if (!m.durationWeeks) break; // unknown length: the following ends are unknown too
        end += m.durationWeeks * 7 * DAY;
        if (end > now.getTime()) break;
        if (end < now.getTime() - 14 * DAY || end < s.createdAt.getTime() - DAY) continue;
        invited += (await inviteToSurvey(s, await groupTargets(s.organizationId, [g.id], ['ACTIVE']), m.id)).invited;
      }
    }
  }
  return invited;
}

let running = false;
let lastSurveyRun = 0;

export async function runEngagementJobs(now = new Date()): Promise<void> {
  if (running) return;
  running = true;
  try {
    await leadSlaAlerts(now);
    await nextCallReminders(now);
    await absenceNotices(now);
    if (now.getTime() - lastSurveyRun >= 15 * 60_000) {
      lastSurveyRun = now.getTime();
      await surveyTriggers(now);
    }
  } catch (err) {
    logger.error({ err }, 'Engagement jobs failed');
  } finally {
    running = false;
  }
}
