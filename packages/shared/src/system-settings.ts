/**
 * Settings that used to live only in Railway Variables and can now be changed by an
 * administrator in CRM → Settings → Integrations (stored in the database table
 * SystemSetting). The value from the database wins; when there is none the
 * environment variable of the same name is used, so existing deployments keep working.
 *
 * What stays in the environment on purpose: DATABASE_URL, JWT_SECRET (+ BOT_TOKEN_KEY /
 * PASSWORD_VAULT_KEY), NODE_ENV, COOKIE_SECURE, SITE_URL / CRM_PUBLIC_URL / FRONTEND_URL,
 * SITE_ORG_SLUG and SEED_* — the server needs them before it can read the database, or they
 * protect the other secrets.
 */

export type SystemSettingKind = 'text' | 'url' | 'secret' | 'number' | 'boolean' | 'time' | 'workhours' | 'select' | 'chat';

export type SystemSettingGroup = 'telegram' | 'instagram' | 'webhooks' | 'email' | 'leads' | 'reminders' | 'payments' | 'quiz';

export interface SystemSettingDef {
  key: string;
  group: SystemSettingGroup;
  label: string;
  hint?: string;
  kind: SystemSettingKind;
  /** select: allowed values */
  options?: string[];
  min?: number;
  max?: number;
  /** text / secret: minimum length */
  minLength?: number;
  /** Built-in default when neither the database nor the environment has a value (shown as a placeholder). */
  default?: string;
  /** secret: the administrator may read it again (it has to be pasted into ManyChat / Meta). Other secrets are write-only. */
  revealable?: boolean;
  /** secret: the "generate" button creates a random value (webhook secrets). */
  generate?: boolean;
  /** Takes effect only after the bot service restarts. */
  restart?: boolean;
}

export const SYSTEM_SETTING_GROUPS: { key: SystemSettingGroup; title: string; hint: string }[] = [
  { key: 'telegram', title: 'Telegram guruh va kanallar', hint: 'Bot guruhga/kanalga admin qilib qo‘shilgach, u shu yerda tanlash ro‘yxatida paydo bo‘ladi. Botning o‘zi — Sozlamalar → Telegram bot.' },
  { key: 'instagram', title: 'Instagram (Meta)', hint: 'developers.facebook.com → ilova → Instagram Graph API. Bo‘sh qoldirilsa Instagram o‘chiq.' },
  { key: 'webhooks', title: 'Webhook sirlari', hint: 'ManyChat va sayt shu sirni X-Webhook-Secret sarlavhasida yuboradi. "Yaratish" — tasodifiy qiymat.' },
  { key: 'email', title: 'Email', hint: 'Ro‘yxatdan o‘tishdagi tasdiqlash kodi va xabarlar uchun. Resend yoki SMTP.' },
  { key: 'leads', title: 'Arizalar (SLA)', hint: 'Yangi ariza javobsiz qolsa adminlarga ogohlantirish.' },
  { key: 'reminders', title: 'Dars eslatmalari', hint: 'O‘quvchi va ustozlarga Telegram orqali. Vaqtlar markaz vaqt zonasida.' },
  { key: 'payments', title: 'To‘lov eslatmalari', hint: 'Qarzdorlarga eslatma va adminlarga haftalik ro‘yxat.' },
  { key: 'quiz', title: 'Testlar va pullik kanal', hint: 'Dars testi muddati va pullik kanal tekshiruvi.' },
];

const TIME_HINT = 'HH:mm, masalan 08:00';

export const SYSTEM_SETTINGS: SystemSettingDef[] = [
  // ── Telegram ──
  { key: 'TELEGRAM_LEADS_CHAT_ID', group: 'telegram', kind: 'chat', label: 'Arizalar guruhi', hint: 'Yangi arizalar xabari shu guruhga ham tushadi (adminlarga qo‘shimcha).' },
  { key: 'TELEGRAM_CHANNEL_ID', group: 'telegram', kind: 'chat', label: 'Yangiliklar kanali', hint: 'Post kanal tanlanmasa shu kanalga chiqadi. Bot kanalda admin bo‘lishi shart.' },
  { key: 'PAID_CHANNEL_SITE_URL', group: 'telegram', kind: 'url', label: 'Obuna sotiladigan sahifa', hint: 'Pullik kanalga kira olmaganlarga ko‘rsatiladi: https://inventor.uz/obuna' },

  // ── Instagram ──
  { key: 'META_APP_ID', group: 'instagram', kind: 'text', label: 'Meta App ID', hint: 'Faqat raqamlar.' },
  { key: 'META_APP_SECRET', group: 'instagram', kind: 'secret', minLength: 16, label: 'Meta App Secret', hint: 'Webhook imzosini tekshiradi.' },
  { key: 'META_PAGE_ACCESS_TOKEN', group: 'instagram', kind: 'secret', minLength: 20, label: 'Page access token', hint: 'Uzoq muddatli (long-lived) token. Tugashidan 7 kun oldin ogohlantiramiz — yangisini shu yerga qo‘ying.' },
  { key: 'META_PAGE_ID', group: 'instagram', kind: 'text', label: 'Facebook Page ID', hint: 'Ixtiyoriy, faqat raqamlar.' },
  { key: 'INSTAGRAM_BUSINESS_ID', group: 'instagram', kind: 'text', label: 'Instagram Business ID', hint: 'Faqat raqamlar.' },
  { key: 'META_WEBHOOK_VERIFY_TOKEN', group: 'instagram', kind: 'secret', minLength: 8, revealable: true, generate: true, label: 'Webhook verify token', hint: 'Meta webhook sozlamasiga xuddi shuni yozing. Callback: https://<crm manzili>/api/meta/webhook' },

  // ── Webhooks ──
  { key: 'LEAD_WEBHOOK_SECRET', group: 'webhooks', kind: 'secret', minLength: 32, revealable: true, generate: true, label: 'ManyChat arizalar sirri', hint: 'POST /api/leads — X-Webhook-Secret. Kamida 32 belgi.' },
  { key: 'LEAD_WEBHOOK_ORG_SLUG', group: 'webhooks', kind: 'text', label: 'Arizalar qaysi markazga tushadi (slug)', hint: 'Sozlamalar → Tashkilot → Workspace.' },
  { key: 'PAID_CHANNEL_WEBHOOK_SECRET', group: 'webhooks', kind: 'secret', minLength: 32, revealable: true, generate: true, label: 'Pullik kanal webhook sirri', hint: 'Sayt to‘lovdan keyin /api/channel-subscriptions ga shu sir bilan murojaat qiladi.' },

  // ── Email ──
  { key: 'EMAIL_VERIFICATION', group: 'email', kind: 'select', options: ['auto', 'on', 'off'], default: 'auto', label: 'Ro‘yxatdan o‘tishda email kodi', hint: 'auto — pochta ulangan bo‘lsa yoqiladi.' },
  { key: 'RESEND_API_KEY', group: 'email', kind: 'secret', minLength: 10, label: 'Resend API kaliti', hint: 'resend.com — Railway SMTP portlarini to‘sishi mumkin, shuning uchun tavsiya etiladi.' },
  { key: 'SMTP_HOST', group: 'email', kind: 'text', label: 'SMTP server' },
  { key: 'SMTP_PORT', group: 'email', kind: 'number', min: 1, max: 65535, default: '465', label: 'SMTP port' },
  { key: 'SMTP_SECURE', group: 'email', kind: 'select', options: ['true', 'false'], label: 'SMTP SSL', hint: 'Bo‘sh = port 465 bo‘lsa yoqiladi.' },
  { key: 'SMTP_USER', group: 'email', kind: 'text', label: 'SMTP login' },
  { key: 'SMTP_PASS', group: 'email', kind: 'secret', label: 'SMTP parol' },
  { key: 'MAIL_FROM', group: 'email', kind: 'text', label: 'Kimdan', hint: 'Masalan: Inventor <no-reply@inventor.uz>' },
  { key: 'APP_NAME', group: 'email', kind: 'text', label: 'Xatlardagi nom', hint: 'Email va autentifikator ilovasida ko‘rinadi.', default: 'CRM' },

  // ── Leads ──
  { key: 'LEAD_SLA_MINUTES', group: 'leads', kind: 'number', min: 1, max: 1440, default: '15', label: 'Javob muddati (daqiqa)', hint: 'Shundan keyin adminlarga ogohlantirish yuboriladi.' },
  { key: 'LEAD_SLA_WORK_HOURS', group: 'leads', kind: 'workhours', label: 'Ish vaqti', hint: 'HH:mm-HH:mm, masalan 09:00-21:00. Bo‘sh = kun bo‘yi.' },

  // ── Reminders ──
  { key: 'REMINDERS_ENABLED', group: 'reminders', kind: 'boolean', default: 'true', label: 'Dars eslatmalari yoqilgan' },
  { key: 'REMINDER_MORNING_TIME', group: 'reminders', kind: 'time', default: '08:00', label: 'Ertalabki eslatma', hint: TIME_HINT },
  { key: 'REMINDER_BEFORE_MINUTES', group: 'reminders', kind: 'number', min: 5, max: 360, default: '60', label: 'Darsdan necha daqiqa oldin' },
  { key: 'ATTENDANCE_QR_MINUTES', group: 'reminders', kind: 'number', min: 1, max: 120, default: '15', label: 'Davomat QR amal qilish vaqti (daqiqa)' },

  // ── Payments ──
  { key: 'PAYMENT_REMINDERS_ENABLED', group: 'payments', kind: 'boolean', default: 'true', label: 'To‘lov eslatmalari yoqilgan' },
  { key: 'PAYMENT_REMINDER_TIME', group: 'payments', kind: 'time', default: '10:00', label: 'Eslatma yuboriladigan vaqt', hint: TIME_HINT },
  { key: 'DEBTORS_REPORT_WEEKDAY', group: 'payments', kind: 'select', options: ['0', '1', '2', '3', '4', '5', '6'], default: '1', label: 'Qarzdorlar ro‘yxati kuni', hint: '0 = yakshanba, 1 = dushanba … 6 = shanba' },
  { key: 'DEBTORS_REPORT_TIME', group: 'payments', kind: 'time', default: '09:00', label: 'Qarzdorlar ro‘yxati vaqti', hint: TIME_HINT },

  // ── Quiz & paid channel ──
  { key: 'QUIZ_PASS_PERCENT', group: 'quiz', kind: 'number', min: 1, max: 100, default: '60', label: 'Testdan o‘tish bali (%)' },
  { key: 'QUIZ_DEADLINE_HOURS', group: 'quiz', kind: 'number', min: 1, max: 720, default: '48', label: 'Test ochiq turadigan vaqt (soat)' },
  { key: 'PAID_CHANNEL_AUDIT_TIME', group: 'quiz', kind: 'time', default: '08:00', label: 'Pullik kanal kunlik tekshiruvi', hint: TIME_HINT },
  { key: 'PAID_CHANNEL_NOTIFY_HOURS', group: 'quiz', kind: 'workhours', default: '09:00-21:00', label: 'Obuna tugashi haqida xabar soatlari', hint: 'HH:mm-HH:mm' },
  { key: 'BROADCAST_RATE_PER_SECOND', group: 'quiz', kind: 'number', min: 1, max: 28, default: '25', restart: true, label: 'E‘lon tezligi (xabar/soniya)', hint: 'Telegram chegarasi ~30. O‘zgarish bot qayta ishga tushgach kuchga kiradi.' },
];

export const SYSTEM_SETTING_KEYS: ReadonlySet<string> = new Set(SYSTEM_SETTINGS.map((s) => s.key));

export function systemSettingDef(key: string): SystemSettingDef | undefined {
  return SYSTEM_SETTINGS.find((s) => s.key === key);
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const HHMM_RANGE = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;

/** Key-specific shapes the services require (same rules as their env validation). */
const NUMERIC_ONLY = new Set(['META_APP_ID', 'META_PAGE_ID', 'INSTAGRAM_BUSINESS_ID']);

export type SystemSettingCheck = { ok: true; value: string } | { ok: false; error: string };

/** Validates and normalises what the administrator typed. Never throws. */
export function validateSystemSetting(def: SystemSettingDef, raw: unknown): SystemSettingCheck {
  const value = typeof raw === 'string' ? raw.trim() : typeof raw === 'number' || typeof raw === 'boolean' ? String(raw) : '';
  if (!value) return { ok: false, error: 'Qiymat bo‘sh' };
  if (value.length > 2000) return { ok: false, error: 'Qiymat juda uzun' };
  if (/[\r\n\0]/.test(value)) return { ok: false, error: 'Qiymat bir qatordan iborat bo‘lishi kerak' };
  switch (def.kind) {
    case 'number': {
      const n = Number(value);
      if (!Number.isInteger(n)) return { ok: false, error: 'Butun son kiriting' };
      if (def.min !== undefined && n < def.min) return { ok: false, error: `Eng kami ${def.min}` };
      if (def.max !== undefined && n > def.max) return { ok: false, error: `Eng ko‘pi ${def.max}` };
      return { ok: true, value: String(n) };
    }
    case 'boolean':
      return value === 'true' || value === 'false' ? { ok: true, value } : { ok: false, error: 'Yoqilgan yoki o‘chirilgan bo‘lishi kerak' };
    case 'time':
      return HHMM.test(value) ? { ok: true, value } : { ok: false, error: 'Format: HH:mm, masalan 08:00' };
    case 'workhours':
      return HHMM_RANGE.test(value) ? { ok: true, value } : { ok: false, error: 'Format: HH:mm-HH:mm, masalan 09:00-21:00' };
    case 'select':
      return def.options?.includes(value) ? { ok: true, value } : { ok: false, error: `Ruxsat etilgan: ${def.options?.join(', ')}` };
    case 'chat':
      return /^-?\d+$/.test(value) || (def.key === 'TELEGRAM_CHANNEL_ID' && /^@\w{5,}$/.test(value))
        ? { ok: true, value }
        : { ok: false, error: 'Telegram chat ID kerak, masalan -1001234567890' };
    case 'url':
      try {
        const u = new URL(value);
        return u.protocol === 'https:' || u.protocol === 'http:' ? { ok: true, value } : { ok: false, error: 'Havola http(s):// bilan boshlanishi kerak' };
      } catch {
        return { ok: false, error: 'To‘g‘ri havola kiriting' };
      }
    case 'secret':
    case 'text':
    default:
      if (NUMERIC_ONLY.has(def.key) && !/^\d+$/.test(value)) return { ok: false, error: 'Faqat raqamlar' };
      if (def.minLength && value.length < def.minLength) return { ok: false, error: `Kamida ${def.minLength} belgi` };
      return { ok: true, value };
  }
}

/** The JavaScript type the services' `env` object holds for this setting. */
export function coerceSystemSetting(def: SystemSettingDef, value: string): string | number | boolean {
  if (def.kind === 'number') return Number(value);
  if (def.kind === 'boolean') return value === 'true';
  // DEBTORS_REPORT_WEEKDAY is a select of digits but the bot's env holds a number.
  if (def.key === 'DEBTORS_REPORT_WEEKDAY') return Number(value);
  return value;
}
