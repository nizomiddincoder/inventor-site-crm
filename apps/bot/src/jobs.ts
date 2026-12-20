import { InputFile } from 'grammy';
import { env } from './config';
import { logger } from './db';
import { adminChatIds, telegramSender } from './notify';
import { runSlaCheck } from './sla';
import { runReminders } from './reminders';
import { botFeature } from './plan';
import { startDueBroadcasts } from './broadcast/worker';
import { runPlanDelivery } from './materials/plan';
import { runQuizReports } from './materials/report';
import { runPaymentReminders, type SendWithButton } from './payments/reminders';
import { runWeeklyDebtorsReport } from './payments/debtors-report';
import { telegramOps } from './paid/ops';
import { runChannelExpiry } from './paid/expiry';
import { runDailyAudit } from './paid/audit';
import type { BotInstance, BotManager } from './manager';

/**
 * One shared scheduler for all centre bots: every minute each job runs for
 * every running bot, a few centres at a time (JOB_CONCURRENCY). A job never
 * overlaps itself for the same centre, and one centre's failure is logged and
 * does not stop the others.
 */

const JOB_CONCURRENCY = 4;
const TICK_MS = 60_000;

interface Job {
  name: string;
  feature: 'telegram_bot' | 'broadcasts';
  /** Read on every tick, so CRM → Settings → Integrations can switch a job on/off without a restart. */
  enabled: () => boolean;
  run: (inst: BotInstance) => Promise<void>;
}

function jobs(): Job[] {
  const send = (inst: BotInstance) => telegramSender(inst.bot.api);
  return [
    {
      name: 'SLA check',
      feature: 'telegram_bot',
      enabled: () => true,
      run: async (inst) => {
        const r = await runSlaCheck(await inst.getOrg(), send(inst), {
          minutes: env.LEAD_SLA_MINUTES,
          workHours: env.LEAD_SLA_WORK_HOURS,
          crmUrl: env.CRM_URL,
        });
        if (r.alerted || r.cleared) logger.info({ orgId: inst.orgId, ...r }, 'SLA check');
      },
    },
    {
      name: 'Broadcast scheduler',
      feature: 'broadcasts',
      enabled: () => true,
      run: async (inst) => {
        const started = await startDueBroadcasts(inst.orgId);
        if (started.length) {
          logger.info({ orgId: inst.orgId, started }, 'scheduled broadcasts started');
          inst.worker.poke();
        }
      },
    },
    {
      name: 'Payment reminders',
      feature: 'telegram_bot',
      enabled: () => env.PAYMENT_REMINDERS_ENABLED,
      run: async (inst) => {
        const sendWithButton: SendWithButton = async (chatId, html, keyboard) => {
          try {
            await inst.bot.api.sendMessage(chatId, html, { parse_mode: 'HTML', reply_markup: keyboard });
            return true;
          } catch (err) {
            logger.warn({ chatId, err: (err as Error).message }, 'payment reminder not delivered');
            return false;
          }
        };
        await runPaymentReminders(await inst.getOrg(), { send: sendWithButton, limiter: inst.limiter }, { time: env.PAYMENT_REMINDER_TIME });
      },
    },
    {
      name: 'Weekly debtors report',
      feature: 'telegram_bot',
      enabled: () => env.PAYMENT_REMINDERS_ENABLED,
      run: async (inst) => {
        await runWeeklyDebtorsReport(
          await inst.getOrg(),
          {
            sendHtml: send(inst),
            sendDocument: async (chatId, file, filename, caption) => {
              try {
                await inst.bot.api.sendDocument(chatId, new InputFile(file, filename), { caption });
                return true;
              } catch (err) {
                logger.warn({ chatId, err: (err as Error).message }, 'debtors CSV not delivered');
                return false;
              }
            },
          },
          { weekday: env.DEBTORS_REPORT_WEEKDAY, time: env.DEBTORS_REPORT_TIME }
        );
      },
    },
    {
      name: 'Paid channel expiry',
      feature: 'broadcasts',
      enabled: () => true,
      run: async (inst) => {
        const org = await inst.getOrg();
        await runChannelExpiry(org, telegramOps(inst.bot.api), inst.limiter, {
          timeZone: org.timezone,
          siteUrl: env.PAID_CHANNEL_SITE_URL,
          notifyHours: env.PAID_CHANNEL_NOTIFY_HOURS,
        });
      },
    },
    {
      name: 'Paid channel audit',
      feature: 'broadcasts',
      enabled: () => true,
      run: async (inst) => {
        const org = await inst.getOrg();
        await runDailyAudit(org, telegramOps(inst.bot.api), inst.limiter, () => adminChatIds(org.id), { time: env.PAID_CHANNEL_AUDIT_TIME });
      },
    },
    {
      name: 'Quiz reports',
      feature: 'telegram_bot',
      enabled: () => true,
      run: async (inst) => {
        const r = await runQuizReports(await inst.getOrg(), send(inst));
        if (r.reported) logger.info({ orgId: inst.orgId, ...r }, 'quiz reports sent');
      },
    },
    {
      // Course plan: after a lesson ends, its planned materials + quiz go to the students automatically.
      name: 'Plan delivery',
      feature: 'telegram_bot',
      enabled: () => env.PLAN_AUTO_DELIVERY,
      run: async (inst) => {
        const r = await runPlanDelivery(await inst.getOrg(), {
          api: inst.bot.api,
          limiter: inst.limiter,
          crmUrl: env.CRM_URL,
          deadlineHours: env.QUIZ_DEADLINE_HOURS,
        });
        if (r.sent) logger.info({ orgId: inst.orgId, ...r }, 'planned lesson content sent');
      },
    },
    {
      name: 'Lesson reminders',
      feature: 'telegram_bot',
      enabled: () => env.REMINDERS_ENABLED,
      run: async (inst) => {
        await runReminders(await inst.getOrg(), send(inst), {
          morningTime: env.REMINDER_MORNING_TIME,
          beforeMinutes: env.REMINDER_BEFORE_MINUTES,
        });
      },
    },
  ];
}

/** Run `fn` over `items`, at most `limit` at a time. */
export async function eachLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]!;
      await fn(item);
    }
  });
  await Promise.all(lanes);
}

export function startScheduler(manager: BotManager): () => void {
  const running = new Set<string>();
  const timers = jobs()
    .map((job) => {
      const tick = () =>
        eachLimited(manager.instances(), JOB_CONCURRENCY, async (inst) => {
          const key = `${job.name}:${inst.orgId}`;
          if (!job.enabled() || running.has(key)) return;
          running.add(key);
          try {
            // Tariff: no bot (or no announcements / paid channels) → the job is skipped.
            if (!(await botFeature(inst.orgId, job.feature))) return;
            await job.run(inst);
          } catch (err) {
            logger.error({ err, orgId: inst.orgId }, `${job.name} failed`);
          } finally {
            running.delete(key);
          }
        });
      const timer = setInterval(() => void tick(), TICK_MS);
      timer.unref?.();
      // First run shortly after start, once the manager has had time to bring the bots up.
      setTimeout(() => void tick(), 15_000).unref?.();
      return timer;
    });
  return () => timers.forEach(clearInterval);
}
