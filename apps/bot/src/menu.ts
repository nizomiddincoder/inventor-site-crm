import { Keyboard } from 'grammy';
import { tr, type BotLang } from './i18n';

export type BotRole = 'LEAD' | 'STUDENT' | 'MENTOR' | 'ADMIN';

/** Reply-keyboard button texts. Handlers match on these exact strings. */
export const BTN = {
  // Lead
  courses: '📚 Kurslar',
  apply: '📝 Kursga yozilish',
  // Student
  mySchedule: '📅 Dars jadvalim',
  myPayments: "💰 To'lovlarim",
  myAttendance: '✅ Davomatim',
  payClaim: "💳 To'lov qildim",
  // Mentor
  todayLessons: '📅 Bugungi darslarim',
  weekLessons: '🗓 Haftalik jadval',
  myGroups: '👥 Guruhlarim',
  attendance: '📝 Davomat',
  materials: '📚 Materiallar',
  // Admin
  todayReport: '📊 Bugungi hisobot',
  newLeads: '🆕 Yangi lidlar',
  debtors: '⚠️ Qarzdorlar',
  broadcast: "📣 E'lon yuborish",
  broadcasts: "📋 E'lonlar",
  paidChannels: '💎 Pulli kanallar',
  // Common
  contact: '📞 Aloqa',
  refresh: '🔄 Menyuni yangilash',
} as const;

export const ROLE_LABEL: Record<BotRole, string> = {
  LEAD: 'Mehmon',
  STUDENT: "O'quvchi",
  MENTOR: 'Mentor',
  ADMIN: 'Administrator',
};

const ROLE_BUTTONS: Record<BotRole, string[][]> = {
  LEAD: [[BTN.courses, BTN.apply], [BTN.contact, BTN.refresh]],
  STUDENT: [[BTN.mySchedule, BTN.materials], [BTN.myPayments, BTN.payClaim], [BTN.myAttendance, BTN.contact], [BTN.refresh]],
  MENTOR: [[BTN.attendance, BTN.materials], [BTN.todayLessons, BTN.weekLessons], [BTN.myGroups, BTN.refresh]],
  ADMIN: [[BTN.todayReport, BTN.newLeads], [BTN.broadcast, BTN.broadcasts], [BTN.materials, BTN.debtors], [BTN.paidChannels, BTN.refresh]],
};

export function buttonsForRole(role: BotRole, lang?: BotLang | string | null): string[][] {
  return role === 'LEAD' ? leadButtons(lang) : ROLE_BUTTONS[role];
}

/** Visitor (lead) menu in the chosen language; staff/mentor/student menus stay Uzbek. */
function leadButtons(lang: BotLang | string | null | undefined): string[][] {
  return [
    [tr(lang, 'btn.courses'), tr(lang, 'btn.apply')],
    [tr(lang, 'btn.ask'), tr(lang, 'btn.info')],
    [tr(lang, 'btn.lang'), tr(lang, 'btn.refresh')],
  ];
}

export function menuKeyboard(role: BotRole, lang?: BotLang | string | null): Keyboard {
  const kb = new Keyboard();
  for (const row of role === 'LEAD' ? leadButtons(lang) : ROLE_BUTTONS[role]) {
    for (const text of row) kb.text(text);
    kb.row();
  }
  return kb.resized();
}

export const CONTACT_BUTTON = '📱 Kontaktni ulashish';

export function contactRequestKeyboard(lang?: BotLang | string | null): Keyboard {
  return new Keyboard().requestContact(lang ? tr(lang, 'btn.contact') : CONTACT_BUTTON).resized().oneTime();
}

/** One-tap answer with the Telegram profile name; the visitor can also type another. */
export function nameSuggestionKeyboard(name: string | undefined): Keyboard | undefined {
  const clean = (name ?? '').trim();
  if (clean.length < 2) return undefined;
  return new Keyboard().text(clean.slice(0, 60)).resized().oneTime();
}

/** Escape user/CRM data for parse_mode: HTML. */
export function esc(value: string | null | undefined): string {
  return (value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
