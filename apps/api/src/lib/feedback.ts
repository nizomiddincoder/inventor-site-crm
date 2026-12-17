import crypto from 'node:crypto';
import type { Survey } from '@prisma/client';
import { z } from 'zod';
import { NotificationType, Role } from '@edu-crm/shared';
import { env } from '../config/env';
import { prisma } from './prisma';
import { logger } from './logger';
import { notifyOrgRoles } from './notifications';
import { salesChatIds, sendTelegramMessage, tgEscape } from './telegram';

/**
 * Feedback (stage 7): editable message templates, surveys with NPS, one-time answer
 * links sent by Telegram, low-score alerts, testimonials from happy graduates.
 */

// ─────────────── templates ───────────────

export type TemplateCode = 'SURVEY_INVITE' | 'ABSENCE' | 'IG_COMMENT_AUTOREPLY';

/** Built-in texts; a centre overrides them in CRM → Fikr-mulohaza → Shablonlar. {var} = value. */
export const DEFAULT_TEMPLATES: Record<TemplateCode, { name: string; body: string; ru: string; vars: string[] }> = {
  SURVEY_INVITE: {
    name: "So'rovnomaga taklif",
    body: "Assalomu alaykum, {name}! «{title}» so'rovnomasida qatnashing — 1 daqiqa vaqt oladi. Fikringiz biz uchun muhim.",
    ru: 'Здравствуйте, {name}! Пройдите опрос «{title}» — это займёт минуту. Нам важно ваше мнение.',
    vars: ['name', 'title'],
  },
  ABSENCE: {
    name: 'Darsga kelmaganlik',
    body: "{name}, bugun «{group}» guruhidagi {time} darsiga kelmadingiz. Hammasi joyidami? Sababini administratorga yozib qoldiring.",
    ru: '{name}, сегодня вы пропустили занятие группы «{group}» в {time}. Всё в порядке? Сообщите причину администратору.',
    vars: ['name', 'group', 'time'],
  },
  IG_COMMENT_AUTOREPLY: {
    name: 'Instagram izohiga avtomatik Direct',
    body: "Salom {username}! Savolingiz uchun rahmat — batafsil ma'lumot: narxlar, jadval va bepul sinov darsi. Telefon raqamingizni yozib qoldiring, qo'ng'iroq qilamiz.",
    ru: 'Здравствуйте, {username}! Спасибо за вопрос — подробности: цены, расписание и бесплатный пробный урок. Оставьте номер телефона, мы перезвоним.',
    vars: ['username'],
  },
};

export function fillTemplate(body: string, vars: Record<string, string | number | null | undefined>): string {
  return body.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k])));
}

/** Text of a template in the person's language (centre's own version first). Null when switched off. */
export async function templateText(organizationId: string, code: TemplateCode, lang: string | null | undefined, vars: Record<string, string | number | null | undefined>): Promise<string | null> {
  const own = await prisma.messageTemplate.findFirst({ where: { organizationId, code, deletedAt: null } });
  if (own && !own.active) return null;
  const isRu = lang === 'ru';
  const trs = (own?.translations ?? null) as Record<string, { body?: string }> | null;
  const body = own ? (isRu && trs?.ru?.body ? trs.ru.body : own.body) : isRu ? DEFAULT_TEMPLATES[code].ru : DEFAULT_TEMPLATES[code].body;
  return fillTemplate(body, vars);
}

// ─────────────── surveys ───────────────

export const questionSchema = z.object({
  id: z.string().regex(/^[a-z0-9_-]{1,40}$/i),
  type: z.enum(['nps', 'rating', 'text', 'choice']),
  text: z.string().trim().min(2).max(300),
  options: z.array(z.string().trim().min(1).max(120)).max(12).optional(),
  required: z.boolean().optional(),
});
export type SurveyQuestion = z.infer<typeof questionSchema>;

export const questionsSchema = z
  .array(questionSchema)
  .min(1)
  .max(20)
  .refine((qs) => new Set(qs.map((q) => q.id)).size === qs.length, 'Question ids must be unique')
  .refine((qs) => qs.every((q) => q.type !== 'choice' || (q.options?.length ?? 0) >= 2), 'A choice question needs at least 2 options');

/** Ready-made NPS survey (CRM "Yangi so'rovnoma" starts from it). */
export const NPS_TEMPLATE: SurveyQuestion[] = [
  { id: 'nps', type: 'nps', text: "Bizni do'stlaringizga tavsiya qilish ehtimoli qanchalik (0–10)?", required: true },
  { id: 'teacher', type: 'rating', text: "O'qituvchi darslarini qanday baholaysiz (1–5)?", required: true },
  { id: 'best', type: 'text', text: "Sizga eng ko'p nima yoqdi?" },
  { id: 'improve', type: 'text', text: 'Nimani yaxshilashimiz kerak?' },
];

export const hashSurveyToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

function publicBase(): string | null {
  const base = env.SITE_URL ?? env.CRM_PUBLIC_URL;
  return base ? base.replace(/\/+$/, '') : null;
}

export function surveyLink(token: string): string {
  return `${publicBase() ?? ''}/sorovnoma/${token}`;
}

export interface InviteTarget {
  studentId: string;
  groupId: string | null;
}

/**
 * Invites students: a one-time link per student (only its sha256 is stored) sent by the
 * centre's bot. Already invited (same survey + student + group + module) → skipped.
 * Returns links too, so staff can pass them on when the student has no Telegram.
 */
export async function inviteToSurvey(survey: Pick<Survey, 'id' | 'organizationId' | 'title'>, targets: InviteTarget[], moduleKey = '') {
  let invited = 0;
  let delivered = 0;
  let skipped = 0;
  const noTelegram: { studentId: string; name: string; link: string }[] = [];
  const seen = new Set<string>();
  for (const t of targets) {
    const k = `${t.studentId}:${t.groupId ?? ''}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const exists = await prisma.surveyResponse.findFirst({ where: { surveyId: survey.id, studentId: t.studentId, groupId: t.groupId, moduleKey }, select: { id: true } });
    if (exists) {
      skipped++;
      continue;
    }
    const token = crypto.randomBytes(18).toString('base64url');
    const row = await prisma.surveyResponse
      .create({ data: { organizationId: survey.organizationId, surveyId: survey.id, studentId: t.studentId, groupId: t.groupId, moduleKey, tokenHash: hashSurveyToken(token) } })
      .catch(() => null); // parallel invite of the same person
    if (!row) {
      skipped++;
      continue;
    }
    invited++;
    const student = await prisma.student.findUnique({ where: { id: t.studentId }, select: { fullName: true } });
    const accounts = await prisma.telegramAccount.findMany({ where: { organizationId: survey.organizationId, studentId: t.studentId, role: 'STUDENT' }, select: { chatId: true, lang: true } });
    const link = surveyLink(token);
    let ok = false;
    for (const a of accounts) {
      const text = await templateText(survey.organizationId, 'SURVEY_INVITE', a.lang, { name: student?.fullName.split(' ')[0] ?? '', title: survey.title });
      if (!text) break;
      const sent = link.startsWith('http')
        ? await sendTelegramMessage(survey.organizationId, a.chatId.toString(), tgEscape(text), {
            reply_markup: { inline_keyboard: [[{ text: a.lang === 'ru' ? '📝 Пройти опрос' : "📝 So'rovnomani ochish", url: link }]] },
          })
        : await sendTelegramMessage(survey.organizationId, a.chatId.toString(), `${tgEscape(text)}\n${tgEscape(link)}`);
      ok = ok || sent;
    }
    if (ok) {
      delivered++;
      await prisma.surveyResponse.update({ where: { id: row.id }, data: { deliveredAt: new Date() } });
    } else {
      noTelegram.push({ studentId: t.studentId, name: student?.fullName ?? '', link });
    }
  }
  return { invited, delivered, skipped, noTelegram };
}

/** Students of the given groups (ACTIVE or finished enrollments) as survey targets. */
export async function groupTargets(organizationId: string, groupIds: string[], statuses: string[] = ['ACTIVE', 'COMPLETED']): Promise<InviteTarget[]> {
  if (!groupIds.length) return [];
  const rows = await prisma.enrollment.findMany({
    where: { organizationId, groupId: { in: groupIds }, status: { in: statuses as never }, student: { deletedAt: null } },
    select: { studentId: true, groupId: true },
  });
  return rows.map((r) => ({ studentId: r.studentId, groupId: r.groupId }));
}

/** Builds the zod validator of the answers for one survey. */
export function answersSchema(questions: SurveyQuestion[]) {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const q of questions) {
    let s: z.ZodTypeAny;
    if (q.type === 'nps') s = z.coerce.number().int().min(0).max(10);
    else if (q.type === 'rating') s = z.coerce.number().int().min(1).max(5);
    else if (q.type === 'choice') s = z.enum(q.options as [string, ...string[]]);
    else s = z.string().trim().max(2000).transform((v) => v.replace(/<[^>]*>/g, ''));
    shape[q.id] = q.required ? s : s.optional().nullable().or(z.literal('').transform(() => null));
  }
  return z.object(shape).strict();
}

/** NPS of a set of scores: % promoters (9–10) − % detractors (0–6). */
export function npsScore(scores: number[]): number | null {
  if (!scores.length) return null;
  const promoters = scores.filter((s) => s >= 9).length;
  const detractors = scores.filter((s) => s <= 6).length;
  return Math.round(((promoters - detractors) / scores.length) * 100);
}

/** Low score (0–6): Admins and the Rahbar hear about it at once (CRM + Telegram). */
export async function alertLowScore(responseId: string): Promise<void> {
  const r = await prisma.surveyResponse.findUnique({
    where: { id: responseId },
    include: { survey: { select: { title: true, questions: true } }, student: { select: { fullName: true, phone: true } }, group: { select: { name: true } } },
  });
  if (!r || r.nps === null || r.nps > 6 || r.alertedAt) return;
  const claimed = await prisma.surveyResponse.updateMany({ where: { id: r.id, alertedAt: null }, data: { alertedAt: new Date() } });
  if (!claimed.count) return;
  const answers = (r.answers ?? {}) as Record<string, unknown>;
  const texts = ((r.survey.questions ?? []) as SurveyQuestion[])
    .filter((q) => q.type === 'text' && answers[q.id])
    .map((q) => `${q.text}: ${String(answers[q.id]).slice(0, 300)}`);
  const title = `Past baho (NPS ${r.nps}): ${r.student.fullName}`;
  await notifyOrgRoles(r.organizationId, [Role.MANAGER, Role.ORG_ADMIN], {
    type: NotificationType.SYSTEM,
    title,
    message: [r.group?.name ? `Guruh: ${r.group.name}` : null, ...texts].filter(Boolean).join('\n').slice(0, 900) || r.survey.title,
    entityType: 'Student',
    entityId: r.studentId,
  });
  const chats = await salesChatIds(r.organizationId);
  const html = [
    `⚠️ <b>Past baho — NPS ${r.nps}/10</b>`,
    `👤 ${tgEscape(r.student.fullName)}${r.student.phone ? ` · ${tgEscape(r.student.phone)}` : ''}`,
    r.group?.name ? `👥 ${tgEscape(r.group.name)}` : null,
    `📋 ${tgEscape(r.survey.title)}`,
    ...texts.map((t) => `💬 ${tgEscape(t)}`),
  ]
    .filter(Boolean)
    .join('\n');
  await Promise.all(chats.map((c) => sendTelegramMessage(r.organizationId, c, html))).catch((err) => logger.warn({ err }, 'Low score Telegram alert failed'));
}
