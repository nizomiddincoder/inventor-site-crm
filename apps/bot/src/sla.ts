import { prisma, logger } from './db';
import { esc } from './menu';
import { adminChatIds, broadcast, type SendHtml } from './notify';

/**
 * Inbound-lead response SLA.
 *
 * A lead "waits" from Lead.awaitingResponseSince (set by the bot and the
 * ManyChat webhook). Any staff action on it afterwards — a LeadActivity or an
 * ActivityLog row with a userId (call/note/status change/edit/convert in the
 * CRM) — counts as a response and stops the clock. If nobody responds within
 * LEAD_SLA_MINUTES, org admins get one Telegram alert (slaAlertedAt). The operator the lead is
 * assigned to gets it too (Telegram, if linked, and in the CRM).
 */

function localMinutes(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return get('hour') * 60 + get('minute');
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':');
  return Number(h) * 60 + Number(m);
}

/** "09:00-21:00" (overnight windows like "22:00-06:00" work too). Empty → always. */
export function withinWorkHours(window: string | undefined, timeZone: string, now = new Date()): boolean {
  if (!window) return true;
  const [start, end] = window.split('-');
  const cur = localMinutes(now, timeZone);
  const s = toMinutes(start!);
  const e = toMinutes(end!);
  return s <= e ? cur >= s && cur < e : cur >= s || cur < e;
}

async function staffResponded(leadId: string, since: Date): Promise<boolean> {
  const [activities, audits] = await Promise.all([
    prisma.leadActivity.count({ where: { leadId, userId: { not: null }, createdAt: { gte: since } } }),
    prisma.activityLog.count({
      where: { entityType: 'Lead', entityId: leadId, userId: { not: null }, createdAt: { gte: since } },
    }),
  ]);
  return activities + audits > 0;
}

function hhmm(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
}

export interface SlaOptions {
  minutes: number;
  workHours?: string;
  crmUrl?: string;
  now?: Date;
}

export interface SlaResult {
  checked: number;
  alerted: number;
  cleared: number;
}

export async function runSlaCheck(
  org: { id: string; timezone: string },
  send: SendHtml,
  opts: SlaOptions
): Promise<SlaResult> {
  const now = opts.now ?? new Date();
  const dueBefore = new Date(now.getTime() - opts.minutes * 60_000);
  const result: SlaResult = { checked: 0, alerted: 0, cleared: 0 };

  const waiting = await prisma.lead.findMany({
    where: { organizationId: org.id, deletedAt: null, awaitingResponseSince: { not: null } },
    include: { course: { select: { name: true } }, assignedTo: { select: { fullName: true } } },
    orderBy: { awaitingResponseSince: 'asc' },
    take: 200,
  });

  const canAlert = withinWorkHours(opts.workHours, org.timezone, now);
  let chats: string[] | null = null;

  for (const lead of waiting) {
    result.checked++;
    const since = lead.awaitingResponseSince!;

    if (await staffResponded(lead.id, since)) {
      await prisma.lead.updateMany({
        where: { id: lead.id, awaitingResponseSince: since },
        data: { awaitingResponseSince: null, slaAlertedAt: null },
      });
      result.cleared++;
      continue;
    }
    if (lead.slaAlertedAt || since > dueBefore || !canAlert) continue;

    // Claim atomically so two checkers never alert twice for the same wait.
    const claimed = await prisma.lead.updateMany({
      where: { id: lead.id, awaitingResponseSince: since, slaAlertedAt: null },
      data: { slaAlertedAt: now },
    });
    if (claimed.count !== 1) continue;

    const waitedMin = Math.round((now.getTime() - since.getTime()) / 60_000);
    const lines = [
      `⏰ <b>Lidga ${waitedMin} daqiqadan beri javob berilmadi</b>`,
      `👤 ${esc(lead.fullName)} — ${esc(lead.phone)}`,
      lead.course ? `📚 Kurs: ${esc(lead.course.name)}` : null,
      lead.campaign ? `📣 Manba: ${esc(lead.campaign)}` : null,
      `👨‍💼 Menejer: ${lead.assignedTo ? esc(lead.assignedTo.fullName) : 'biriktirilmagan'}`,
      `🕒 Murojaat vaqti: ${hhmm(since, org.timezone)}`,
      opts.crmUrl ? `🔗 ${esc(`${opts.crmUrl.replace(/\/+$/, '')}/leads/${lead.id}`)}` : null,
    ].filter(Boolean);

    chats ??= await adminChatIds(org.id);
    const operatorChats = lead.assignedToId
      ? (await prisma.telegramAccount.findMany({ where: { organizationId: org.id, userId: lead.assignedToId }, select: { chatId: true } })).map((a) => a.chatId.toString())
      : [];
    const delivered = await broadcast(send, [...new Set([...chats, ...operatorChats])], lines.join('\n'));

    // In-app copy for org admins (also covers admins who never linked the bot).
    const admins = await prisma.user.findMany({
      where: {
        organizationId: org.id,
        status: 'ACTIVE',
        deletedAt: null,
        OR: [{ role: 'ORG_ADMIN' }, ...(lead.assignedToId ? [{ id: lead.assignedToId }] : [])],
      },
      select: { id: true },
    });
    if (admins.length) {
      await prisma.notification.createMany({
        data: admins.map((u) => ({
          organizationId: org.id,
          userId: u.id,
          type: 'SYSTEM' as const,
          title: 'Lead waiting for a response',
          message: `${lead.fullName} (${lead.phone}) has had no response for ${waitedMin} min`,
          entityType: 'Lead',
          entityId: lead.id,
        })),
      });
    }
    logger.info({ leadId: lead.id, waitedMin, delivered }, 'SLA alert sent');
    result.alerted++;
  }
  return result;
}
