import { z } from 'zod';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Minimal .env loader — fills in variables that are not already present in
 * process.env. This guarantees JWT_SECRET / DATABASE_URL stay stable no matter
 * how the API is started (tsx dev, node dist, .bat scripts, watchdog), so
 * restarts no longer invalidate existing sessions.
 */
function loadEnvFileIfPresent(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    // src/config | dist/src/config → apps/api/.env
    path.resolve(__dirname, '../../../.env'),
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

function emptyAsUndefined<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), schema.optional());
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  // Unset → Node listens on `::` (IPv6 + IPv4) where available. Railway's private
  // network (api.railway.internal) is IPv6-only in older environments, so binding
  // to 0.0.0.0 made the web → api proxy hang and login/sign-up spin forever.
  HOST: emptyAsUndefined(z.string().trim()),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(16).optional(),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(7),
  JWT_REFRESH_TTL_REMEMBER_DAYS: z.coerce.number().int().positive().default(30),
  FRONTEND_URL: z.string().default('http://localhost:3000'),
  COOKIE_SAMESITE: z.enum(['lax', 'none', 'strict']).default('lax'),
  COOKIE_SECURE: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  UPLOAD_DIR: z.string().default('uploads'),
  UPLOAD_MAX_MB: z.coerce.number().int().positive().default(2),
  /** Lesson material files (video/documents) — the bot re-uploads them to Telegram, 50 MB cloud limit. */
  MATERIAL_MAX_MB: z.coerce.number().int().positive().max(50).default(45),
  /** How long a lesson quiz stays open after the lesson ends (same meaning as the bot's QUIZ_DEADLINE_HOURS). */
  QUIZ_DEADLINE_HOURS: z.coerce.number().int().positive().max(720).default(48),
  /** Chat attachments — private files, NOT under UPLOAD_DIR (which is served publicly). */
  PRIVATE_DIR: z.string().default('private-files'),
  CHAT_FILE_MAX_MB: z.coerce.number().int().positive().max(100).default(20),
  // Admin login from environment variables (e.g. Railway variables), see
  // ensureEnvAdmin() in server.ts. Applied once; afterwards the admin changes
  // the email/password in Settings → My account. SEED_ADMIN_FORCE=true
  // re-applies them on every boot (password recovery) — remove it afterwards.
  SEED_ADMIN_EMAIL: emptyAsUndefined(z.string().trim().toLowerCase().email()),
  SEED_ADMIN_PASSWORD: emptyAsUndefined(z.string().min(8, 'SEED_ADMIN_PASSWORD must be at least 8 characters')),
  SEED_ADMIN_NAME: emptyAsUndefined(z.string().trim()),
  SEED_ORG_NAME: emptyAsUndefined(z.string().trim()),
  // Attach the admin to this existing organization (slug) instead of guessing.
  SEED_ORG_SLUG: emptyAsUndefined(z.string().trim()),
  // SUPER_ADMIN = platform owner (no organization; sees every centre on /platform).
  SEED_ADMIN_ROLE: emptyAsUndefined(z.enum(['ORG_ADMIN', 'SUPER_ADMIN'])),
  // Public self-signup on /register: every sign-up gets its own empty centre on a trial.
  SIGNUP_ENABLED: emptyAsUndefined(z.enum(['true', 'false']).default('true')).transform((v) => v !== 'false'),
  TRIAL_DAYS: emptyAsUndefined(z.coerce.number().int().min(1).max(90).default(7)),
  // Tariffs / billing switch. Off (default) → every centre has every feature with
  // no limits, trials and paid periods never expire (only SUSPENDED blocks), and
  // the web hides pricing, Billing and the tariff admin. TARIFFS_ENABLED=true restores it.
  TARIFFS_ENABLED: emptyAsUndefined(z.enum(['true', 'false']).default('false')).transform((v) => v === 'true'),
  // Sign-up email codes. auto = on when a mail provider is configured.
  EMAIL_VERIFICATION: emptyAsUndefined(z.enum(['auto', 'on', 'off']).default('auto')),
  /** Resend.com API key (HTTPS — works where outbound SMTP is blocked, e.g. Railway). */
  RESEND_API_KEY: emptyAsUndefined(z.string().min(10)),
  SMTP_HOST: emptyAsUndefined(z.string()),
  SMTP_PORT: emptyAsUndefined(z.coerce.number().int().default(465)),
  SMTP_SECURE: emptyAsUndefined(z.enum(['true', 'false'])),
  SMTP_USER: emptyAsUndefined(z.string()),
  SMTP_PASS: emptyAsUndefined(z.string()),
  /** e.g. "Markaz CRM <no-reply@yourdomain.uz>" */
  MAIL_FROM: emptyAsUndefined(z.string()),
  /** Name shown in e-mails and authenticator apps (the centre's name). */
  APP_NAME: emptyAsUndefined(z.string().trim().max(60)),  SEED_ADMIN_FORCE: z
    .string()
    .optional()
    .transform((v) => v?.trim().toLowerCase() === 'true'),
  // ManyChat / external lead webhook (POST /api/leads with X-Webhook-Secret).
  // Disabled when LEAD_WEBHOOK_SECRET is not set. Empty strings (docker-compose
  // `${VAR:-}`) count as "not set".
  LEAD_WEBHOOK_SECRET: emptyAsUndefined(z.string().min(32, 'LEAD_WEBHOOK_SECRET must be at least 32 characters')),
  LEAD_WEBHOOK_ORG_SLUG: emptyAsUndefined(z.string().trim().min(1)),
  // Telegram notifications about new webhook leads (same token as the bot).
  TELEGRAM_BOT_TOKEN: emptyAsUndefined(z.string()),
  // Legacy single bot of the bot service (same variables): lets its Mini App sign in
  // to that one centre. Centres that connected their own bot don't need these.
  BOT_TOKEN: emptyAsUndefined(z.string()),
  BOT_ORG_SLUG: emptyAsUndefined(z.string().trim().min(1)),
  // Paid channel: website → POST /api/channel-subscriptions with X-Webhook-Secret.
  PAID_CHANNEL_WEBHOOK_SECRET: emptyAsUndefined(z.string().min(32, 'PAID_CHANNEL_WEBHOOK_SECRET must be at least 32 characters')),
  // Bot username (without @) for claim links t.me/<username>?start=cs_<code>.
  TELEGRAM_BOT_USERNAME: emptyAsUndefined(z.string().regex(/^[A-Za-z0-9_]{5,32}$/, 'Bot username without @')),
  // Bot API base URL — set to the Local Bot API Server when the bot uses one
  // (after logOut the cloud API no longer works for that bot). See LOCAL-BOT-API.md.
  TELEGRAM_API_ROOT: emptyAsUndefined(z.string().url().default('https://api.telegram.org')),
  // Optional extra recipient, e.g. a sales group chat id (-100…).
  TELEGRAM_LEADS_CHAT_ID: emptyAsUndefined(
    z.string().regex(/^-?\d+$/, 'TELEGRAM_LEADS_CHAT_ID must be a numeric chat id')
  ),

  // ── Public website (docs/INTEGRATION_PLAN.md) ──
  /** Organization (slug) whose content the public site shows. */
  SITE_ORG_SLUG: emptyAsUndefined(z.string().trim().min(1)),
  /** Public address of the site, e.g. https://inventor.uz (links, sitemap, "view on site"). */
  SITE_URL: emptyAsUndefined(z.string().url()),
  /** Address of the CRM, e.g. https://crm.inventor.uz (links in Telegram notifications). */
  CRM_PUBLIC_URL: emptyAsUndefined(z.string().url()),
  /** Where the API reaches the Next.js server to refresh cached site pages (start-all.sh sets it). */
  WEB_INTERNAL_URL: emptyAsUndefined(z.string()),
  /** Shared secret for that refresh call; derived from JWT_SECRET when not set. */
  REVALIDATE_SECRET: emptyAsUndefined(z.string().min(16)),
  /** Max size of site images (course covers, mentor photos, gallery). */
  SITE_UPLOAD_MAX_MB: emptyAsUndefined(z.coerce.number().int().positive().max(20).default(8)),
  /** Minutes a new request may wait for an answer before the operator is alerted. */
  LEAD_SLA_MINUTES: emptyAsUndefined(z.coerce.number().int().min(1).max(1440).default(15)),
  // ---- Instagram / Meta Graph API (stage 6) — all optional; without them Instagram stays off ----
  META_APP_ID: emptyAsUndefined(z.string().regex(/^\d+$/, 'META_APP_ID is numeric').optional()),
  META_APP_SECRET: emptyAsUndefined(z.string().min(16).optional()),
  META_PAGE_ACCESS_TOKEN: emptyAsUndefined(z.string().min(20).optional()),
  /** Facebook page linked to the Instagram account (optional; 'me' of the page token is used otherwise). */
  META_PAGE_ID: emptyAsUndefined(z.string().regex(/^\d+$/).optional()),
  INSTAGRAM_BUSINESS_ID: emptyAsUndefined(z.string().regex(/^\d+$/, 'INSTAGRAM_BUSINESS_ID is numeric').optional()),
  META_WEBHOOK_VERIFY_TOKEN: emptyAsUndefined(z.string().min(8).optional()),
  /** Centre that owns the Instagram account (default: SITE_ORG_SLUG). */
  META_ORG_SLUG: emptyAsUndefined(z.string().optional()),
  META_GRAPH_ROOT: emptyAsUndefined(z.string().url().default('https://graph.facebook.com/v21.0')),
  /** Telegram channel for posts when the post does not name one (numeric id like -100…; the bot must be its admin). */
  TELEGRAM_CHANNEL_ID: emptyAsUndefined(z.string().regex(/^-?\d+$|^@\w{5,}$/).optional()),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('❌ Invalid environment variables:');
  for (const issue of parsed.error.issues) {
    // eslint-disable-next-line no-console
    console.error(`   ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

const raw = parsed.data;

/**
 * JWT_SECRET must come from the environment. In development we generate an
 * ephemeral secret (sessions reset on restart) instead of hardcoding one.
 * In production a missing secret is a hard error.
 */
let jwtSecret = raw.JWT_SECRET;
if (!jwtSecret) {
  if (raw.NODE_ENV === 'production') {
    // eslint-disable-next-line no-console
    console.error('❌ JWT_SECRET is required in production. Set it in Railway variables.');
    process.exit(1);
  }
  jwtSecret = crypto.randomBytes(48).toString('hex');
  // eslint-disable-next-line no-console
  console.warn('⚠️  JWT_SECRET not set — generated an ephemeral dev secret.');
}

/**
 * Anyone who knows JWT_SECRET can mint an access token for any user (admins
 * included). Placeholder / sample values have been committed to this repo
 * before, so refuse them outright — outside the test runner.
 */
const WEAK_SECRET_RE = /change-?me|dev-only|do-not-use|placeholder|example|your-secret|^(.)\1+$/i;
if (raw.NODE_ENV !== 'test' && (jwtSecret.length < 32 || WEAK_SECRET_RE.test(jwtSecret))) {
  // eslint-disable-next-line no-console
  console.error(
    '❌ JWT_SECRET is too weak or a known sample value. Generate one with: ' +
      `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
  );
  process.exit(1);
}

export const env = {
  ...raw,
  JWT_SECRET: jwtSecret,
  isProd: raw.NODE_ENV === 'production',
  isDev: raw.NODE_ENV === 'development',
};

export type Env = typeof env;
