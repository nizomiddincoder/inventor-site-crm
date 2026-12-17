/**
 * Tariffs (subscription plans). The catalog itself (prices, limits, feature
 * list) lives in the DB table `Tariff` and is edited by the platform owner;
 * this file only names the features a tariff can switch on.
 *
 * Base CRM (leads, students, courses, groups, schedule, attendance, payments,
 * debts, dashboard, notifications, chat) is always available.
 */
export const PLAN_FEATURES = {
  /** Telegram bot: lesson/payment reminders, QR attendance, materials to students. */
  TELEGRAM_BOT: 'telegram_bot',
  /** Student cabinet (login for students). */
  STUDENT_PORTAL: 'student_portal',
  /** Course plan, lesson materials and quizzes. */
  MATERIALS: 'materials',
  /** Coins, leaderboard and reward shop. */
  COINS: 'coins',
  /** Expenses and other income. */
  FINANCE: 'finance',
  /** Teacher salary and KPI. */
  TEACHER_KPI: 'teacher_kpi',
  /** Full reports + CSV/Excel export. */
  REPORTS: 'reports',
  /** ManyChat / Instagram lead webhook. */
  MANYCHAT: 'manychat',
  /** Telegram announcements and paid channel management. */
  BROADCASTS: 'broadcasts',
  /** Own logo and brand colour. */
  BRANDING: 'branding',
  /** Public website managed from the CRM, content publishing, Instagram inbox. */
  WEBSITE: 'website',
} as const;

export type PlanFeature = (typeof PLAN_FEATURES)[keyof typeof PLAN_FEATURES];

export const ALL_PLAN_FEATURES: PlanFeature[] = Object.values(PLAN_FEATURES);

/** Labels for the pricing table / admin editor. */
export const PLAN_FEATURE_LABELS: Record<PlanFeature, { uz: string; en: string; ru: string }> = {
  telegram_bot: { uz: 'Telegram bot (eslatmalar, QR davomat)', en: 'Telegram bot (reminders, QR attendance)', ru: 'Telegram-бот (напоминания, QR-посещаемость)' },
  student_portal: { uz: "O'quvchi kabineti", en: 'Student portal', ru: 'Кабинет ученика' },
  materials: { uz: 'Dars rejasi, materiallar va testlar', en: 'Course plan, materials & quizzes', ru: 'План уроков, материалы и тесты' },
  coins: { uz: "Coin tizimi va sovg'alar do'koni", en: 'Coins & reward shop', ru: 'Монеты и магазин подарков' },
  finance: { uz: 'Xarajat va kirimlar', en: 'Expenses & other income', ru: 'Расходы и прочие доходы' },
  teacher_kpi: { uz: "O'qituvchi oyligi va KPI", en: 'Teacher salary & KPI', ru: 'Зарплата и KPI преподавателей' },
  reports: { uz: "To'liq hisobotlar va Excel eksport", en: 'Full reports & Excel export', ru: 'Полные отчёты и экспорт в Excel' },
  manychat: { uz: 'Instagram/ManyChat lidlari', en: 'Instagram/ManyChat leads', ru: 'Лиды из Instagram/ManyChat' },
  broadcasts: { uz: "Telegram e'lonlar va pulli kanal", en: 'Telegram announcements & paid channel', ru: 'Объявления в Telegram и платный канал' },
  branding: { uz: "O'z logo va rangingiz", en: 'Your own logo & colour', ru: 'Свой логотип и цвет' },
  website: { uz: 'Veb-sayt, kontent va Instagram', en: 'Website, content & Instagram', ru: 'Сайт, контент и Instagram' },
};

/** Limits a tariff can set; null = unlimited. */
export type PlanLimitKey = 'students' | 'branches' | 'users';

/** Shape the API sends for a tariff. */
export interface TariffInfo {
  id: string;
  code: string;
  name: string;
  description: string | null;
  priceMonthly: number;
  /** Months charged for a 12-month payment (e.g. 10 = two months free). */
  yearlyPaidMonths: number;
  maxStudents: number | null;
  maxBranches: number | null;
  maxUsers: number | null;
  features: string[];
  highlighted: boolean;
  isActive: boolean;
  position: number;
}

/** Price for `months` months of a tariff (12 months use the yearly discount). */
export function tariffPrice(t: Pick<TariffInfo, 'priceMonthly' | 'yearlyPaidMonths'>, months: number): number {
  const full = Math.floor(months / 12);
  const rest = months % 12;
  return Math.round(t.priceMonthly * (full * t.yearlyPaidMonths + rest));
}
