import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Minimal .env loader (same behaviour as apps/api/src/config/env.ts):
 * fills in variables that are not already present in process.env, so
 * Docker / systemd environment always wins over the file.
 */
function loadEnvFileIfPresent(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    // src | dist/src → apps/bot/.env
    path.resolve(__dirname, '../.env'),
    path.resolve(__dirname, '../../.env'),
  ];
  for (const file of candidates) {
    let content: string;
    try {
      content = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = value;
    }
  }
}
loadEnvFileIfPresent();

/** docker-compose passes `${VAR:-}` as "" — treat that as "not set". */
function emptyAsUndefined<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), schema);
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /**
   * Legacy single bot (optional). Centres now connect their own bot in
   * CRM → Settings → Telegram bot; BOT_TOKEN + BOT_ORG_SLUG still work for a
   * centre that has not connected one.
   */
  BOT_TOKEN: emptyAsUndefined(z.string().regex(/^\d+:[\w-]{30,}$/, 'BOT_TOKEN looks invalid (get it from @BotFather)').optional()),
  BOT_ORG_SLUG: emptyAsUndefined(z.string().trim().min(1).optional()),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  /** Same secrets as the API: centre bot tokens are stored encrypted with them (apps/api/src/lib/bot-token.ts). */
  JWT_SECRET: emptyAsUndefined(z.string().optional()),
  PASSWORD_VAULT_KEY: emptyAsUndefined(z.string().optional()),
  BOT_TOKEN_KEY: emptyAsUndefined(z.string().optional()),
  /**
   * webhook: Telegram pushes updates to https://<site>/api/telegram/webhook/<bot id>
   * (the web app forwards them to this process on BOT_PORT) — one HTTP server for any
   * number of bots. polling: one long-poll per bot, for local development.
   * Default: webhook when a public https address is known, otherwise polling.
   */
  BOT_MODE: emptyAsUndefined(z.enum(['webhook', 'polling']).optional()),
  BOT_PORT: emptyAsUndefined(z.coerce.number().int().min(1).max(65535).default(4100)),
  /** Public https base for webhooks; default CRM_URL, then Railway's RAILWAY_PUBLIC_DOMAIN. */
  WEBHOOK_BASE_URL: emptyAsUndefined(z.string().url().optional()),
  RAILWAY_PUBLIC_DOMAIN: emptyAsUndefined(z.string().optional()),
  /** How often the bot manager re-reads connected bots from the database (seconds). */
  BOT_SYNC_SECONDS: emptyAsUndefined(z.coerce.number().int().min(5).max(600).default(30)),
  /** Same switch as the API: tariffs off = every centre gets the bot (unless suspended). */
  TARIFFS_ENABLED: emptyAsUndefined(z.enum(['true', 'false']).default('false')).transform((v) => v === 'true'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error']).default('info'),
  // Alert admins when an inbound lead gets no staff response within N minutes.
  LEAD_SLA_MINUTES: emptyAsUndefined(z.coerce.number().int().min(1).max(1440).default(15)),
  // Optional "HH:mm-HH:mm" (org timezone): alerts outside this window wait until it opens.
  LEAD_SLA_WORK_HOURS: emptyAsUndefined(
    z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm-HH:mm, e.g. 09:00-21:00')
      .optional()
  ),
  // Public CRM address for links in alerts, e.g. https://crm.inventor.uz
  // (docker-compose passes FRONTEND_URL, which may be a comma-separated list — take the first.)
  CRM_URL: z.preprocess(
    (v) => (typeof v === 'string' ? v.split(',')[0]!.trim() || undefined : v),
    z.string().url().optional()
  ),
  // Lesson reminders to students & mentors (org timezone).
  REMINDERS_ENABLED: emptyAsUndefined(z.enum(['true', 'false']).default('true')).transform((v) => v === 'true'),
  /** Send course-plan materials/quiz automatically when a lesson ends. */
  PLAN_AUTO_DELIVERY: emptyAsUndefined(z.enum(['true', 'false']).default('true')).transform((v) => v === 'true'),
  REMINDER_MORNING_TIME: emptyAsUndefined(
    z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm, e.g. 08:00')
      .default('08:00')
  ),
  REMINDER_BEFORE_MINUTES: emptyAsUndefined(z.coerce.number().int().min(5).max(360).default(60)),
  // Attendance QR codes: validity in minutes; signing key derived from BOT_TOKEN unless set.
  ATTENDANCE_QR_MINUTES: emptyAsUndefined(z.coerce.number().int().min(1).max(120).default(15)),
  ATTENDANCE_QR_SECRET: emptyAsUndefined(z.string().min(32, 'ATTENDANCE_QR_SECRET must be ≥32 chars').optional()),
  // Local Bot API Server (see LOCAL-BOT-API.md), e.g. http://telegram-bot-api:8081.
  // Empty = Telegram's cloud Bot API.
  BOT_API_ROOT: emptyAsUndefined(z.string().url().optional()),
  // Payment reminders (due = Enrollment.endDate) and the weekly debtors report.
  PAYMENT_REMINDERS_ENABLED: emptyAsUndefined(z.enum(['true', 'false']).default('true')).transform((v) => v === 'true'),
  PAYMENT_REMINDER_TIME: emptyAsUndefined(
    z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm, e.g. 10:00').default('10:00')
  ),
  // 0 = Sunday … 1 = Monday … 6 = Saturday (org timezone)
  DEBTORS_REPORT_WEEKDAY: emptyAsUndefined(z.coerce.number().int().min(0).max(6).default(1)),
  DEBTORS_REPORT_TIME: emptyAsUndefined(
    z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm, e.g. 09:00').default('09:00')
  ),
  // Paid channels: where subscriptions are sold (shown to declined/expired users),
  // daily audit time, and the local hours for expiry warnings.
  PAID_CHANNEL_SITE_URL: emptyAsUndefined(z.string().url().optional()),
  /** Public website (course links in the bot) — only for the SITE_ORG_SLUG centre. */
  SITE_URL: emptyAsUndefined(z.string().url().optional()),
  SITE_ORG_SLUG: emptyAsUndefined(z.string().trim().min(1).optional()),
  PAID_CHANNEL_AUDIT_TIME: emptyAsUndefined(
    z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm, e.g. 08:00').default('08:00')
  ),
  PAID_CHANNEL_NOTIFY_HOURS: emptyAsUndefined(
    z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm-HH:mm, e.g. 09:00-21:00')
      .default('09:00-21:00')
  ),
  // Lesson quizzes: pass mark and how long a quiz stays open after delivery.
  QUIZ_PASS_PERCENT: emptyAsUndefined(z.coerce.number().int().min(1).max(100).default(60)),
  QUIZ_DEADLINE_HOURS: emptyAsUndefined(z.coerce.number().int().min(1).max(720).default(48)),
  // Announcements: max messages per second (Telegram's global limit is ~30/s).
  BROADCAST_RATE_PER_SECOND: emptyAsUndefined(z.coerce.number().min(1).max(28).default(25)),
  // Optional extra chat for new-lead alerts (e.g. sales group id -100…).
  TELEGRAM_LEADS_CHAT_ID: emptyAsUndefined(z.string().regex(/^-?\d+$/, 'Must be a numeric chat id').optional()),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('❌ Invalid bot environment variables:');
  for (const issue of parsed.error.issues) {
    // eslint-disable-next-line no-console
    console.error(`   ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

if (Boolean(parsed.data.BOT_TOKEN) !== Boolean(parsed.data.BOT_ORG_SLUG)) {
  // eslint-disable-next-line no-console
  console.error('❌ BOT_TOKEN and BOT_ORG_SLUG must be set together (or both left empty).');
  process.exit(1);
}

function webhookBase(): string | undefined {
  const d = parsed.success ? parsed.data : undefined;
  const raw = d?.WEBHOOK_BASE_URL ?? d?.CRM_URL ?? (d?.RAILWAY_PUBLIC_DOMAIN ? `https://${d.RAILWAY_PUBLIC_DOMAIN}` : undefined);
  return raw && /^https:\/\//i.test(raw) ? raw.replace(/\/+$/, '') : undefined;
}

const WEBHOOK_BASE = webhookBase();

export const env = {
  ...parsed.data,
  isProd: parsed.data.NODE_ENV === 'production',
  /** Public https base for Telegram webhooks (undefined = polling only). */
  WEBHOOK_BASE,
  MODE: parsed.data.BOT_MODE ?? (WEBHOOK_BASE ? 'webhook' : 'polling'),
};

if (env.MODE === 'webhook' && !env.WEBHOOK_BASE) {
  // eslint-disable-next-line no-console
  console.error('❌ BOT_MODE=webhook needs a public https address: set WEBHOOK_BASE_URL or CRM_URL.');
  process.exit(1);
}
