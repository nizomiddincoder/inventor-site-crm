import { InlineKeyboard, InputFile, type Bot } from 'grammy';
import QRCode from 'qrcode';
import type { AttendanceStatus } from '@prisma/client';
import { requireRole, type BotContext } from '../context';
import { BTN, esc } from '../menu';
import { env } from '../config';
import { prisma } from '../db';
import { createQrToken, qrKey, isQrPayload } from '../qr';
import {
  QR_NOTE,
  completeLesson,
  lessonForMentor,
  markAllUnmarkedPresent,
  markAttendance,
  markByQr,
  mentorLessonsToday,
  rosterFor,
  type RosterRow,
} from '../attendance';
import { formatCalendarDay, formatInstantTime } from '../time';

// One key for all centre bots of this process (QR payloads carry the lesson id, so they stay per centre).
export const QR_KEY = qrKey(env.ATTENDANCE_QR_SECRET ?? env.BOT_TOKEN ?? env.JWT_SECRET ?? env.DATABASE_URL);

/** Telegram allows 100 inline buttons; 3 per student + footer. */
const MAX_ROSTER = 30;

const ICON: Record<AttendanceStatus, string> = { PRESENT: '✅', ABSENT: '❌', LATE: '🕒', EXCUSED: '📝' };

function rosterView(
  lesson: { id: string; startTime: string; endTime: string; date: Date; status: string; group: { name: string } },
  rows: RosterRow[]
) {
  const marked = rows.filter((r) => r.status);
  const present = rows.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length;
  const absent = rows.filter((r) => r.status === 'ABSENT').length;
  const viaQr = rows.filter((r) => r.note === QR_NOTE).length;
  const lines = [
    `📝 <b>${esc(lesson.group.name)}</b> — ${formatCalendarDay(lesson.date)}, ${lesson.startTime}–${lesson.endTime}`,
    `Belgilandi: ${marked.length}/${rows.length} · ✅ ${present} · ❌ ${absent}${viaQr ? ` · 📷 QR: ${viaQr}` : ''}`,
    lesson.status === 'COMPLETED' ? '✔️ Dars yakunlangan (o\'zgartirish mumkin).' : 'Har bir o\'quvchi uchun ✅ yoki ❌ ni bosing.',
  ];
  if (rows.length > MAX_ROSTER) lines.push(`⚠️ Faqat birinchi ${MAX_ROSTER} ta o'quvchi ko'rsatildi — qolganlari CRM'da.`);
  if (rows.length === 0) lines.push("Guruhda faol o'quvchi yo'q.");

  const kb = new InlineKeyboard();
  for (const r of rows.slice(0, MAX_ROSTER)) {
    const icon = r.status ? ICON[r.status] : '▫️';
    const qr = r.note === QR_NOTE ? '📷' : '';
    kb.text(`${icon}${qr} ${r.fullName.slice(0, 22)}`, 'att:noop')
      .text('✅', `att:m:${lesson.id}:${r.enrollmentId}:P`)
      .text('❌', `att:m:${lesson.id}:${r.enrollmentId}:A`)
      .row();
  }
  kb.text("✅ Qolganlar keldi", `att:all:${lesson.id}`).text('📷 QR kod', `att:qr:${lesson.id}`).row();
  kb.text('💾 Yakunlash', `att:done:${lesson.id}`);
  return { text: lines.join('\n'), keyboard: kb };
}

async function loadForMentor(ctx: BotContext, lessonId: string) {
  return lessonForMentor(ctx.org.id, ctx.account!.teacherId!, lessonId);
}

/** userId of the mentor's CRM login (for the audit log), if they have one. */
async function mentorUserId(ctx: BotContext): Promise<string | null> {
  const t = await prisma.teacher.findUnique({ where: { id: ctx.account!.teacherId! }, select: { userId: true } });
  return t?.userId ?? null;
}

async function showRoster(ctx: BotContext, lessonId: string, mode: 'send' | 'edit') {
  const lesson = await loadForMentor(ctx, lessonId);
  if (!lesson) {
    await ctx.reply('Dars topilmadi yoki u sizning guruhingizga tegishli emas.');
    return;
  }
  const view = rosterView(lesson, await rosterFor(lesson));
  if (mode === 'edit') {
    await ctx
      .editMessageText(view.text, { parse_mode: 'HTML', reply_markup: view.keyboard })
      .catch(() => undefined); // "message is not modified" — harmless
  } else {
    await ctx.reply(view.text, { parse_mode: 'HTML', reply_markup: view.keyboard });
  }
}

const QR_ERRORS: Record<string, string> = {
  invalid: "❌ QR kod noto'g'ri.",
  expired: '⌛ QR kod muddati tugagan. Mentordan yangisini so\'rang.',
  lesson_not_found: 'Dars topilmadi yoki bekor qilingan.',
  not_today: 'Bu QR kod bugungi dars uchun emas.',
  not_in_group: "Siz bu guruh ro'yxatida yo'qsiz. Administratorga murojaat qiling.",
};

/** Student opened t.me/<bot>?start=a_… (scanned the QR). */
export async function handleQrScan(ctx: BotContext, token: string): Promise<void> {
  if (!ctx.account || ctx.account.role !== 'STUDENT' || !ctx.account.studentId) {
    await ctx.reply(
      "QR orqali davomat faqat o'quvchilar uchun. Agar o'quvchi bo'lsangiz, CRM'dagi telefoningiz " +
        'Telegram raqamingiz bilan bir xil ekanini administratordan tekshirtiring.'
    );
    return;
  }
  const result = await markByQr({
    key: QR_KEY,
    token,
    organizationId: ctx.org.id,
    studentId: ctx.account.studentId,
    timeZone: ctx.org.timezone,
  });
  if (!result.ok) {
    await ctx.reply(QR_ERRORS[result.reason] ?? QR_ERRORS.invalid!);
    return;
  }
  const where = `<b>${esc(result.groupName)}</b>, ${formatCalendarDay(result.date)} ${result.startTime}`;
  await ctx.reply(result.already ? `✅ Siz bu darsda allaqachon belgilangansiz: ${where}` : `✅ Davomat belgilandi: ${where}`, {
    parse_mode: 'HTML',
  });
}

export { isQrPayload };

export function registerAttendance(bot: Bot<BotContext>): void {
  bot.hears(BTN.attendance, requireRole('MENTOR'), async (ctx) => {
    const lessons = await mentorLessonsToday(ctx.org.id, ctx.account!.teacherId!, ctx.org.timezone);
    if (lessons.length === 0) {
      await ctx.reply("Bugun sizda dars yo'q.");
      return;
    }
    if (lessons.length === 1) {
      await showRoster(ctx, lessons[0]!.id, 'send');
      return;
    }
    const kb = new InlineKeyboard();
    for (const l of lessons) {
      const done = l._count.attendances > 0 ? ' ✅' : '';
      kb.text(`${l.startTime} · ${l.group.name.slice(0, 40)}${done}`, `att:l:${l.id}`).row();
    }
    await ctx.reply('Qaysi dars uchun davomat?', { reply_markup: kb });
  });

  bot.callbackQuery('att:noop', (ctx) => ctx.answerCallbackQuery());

  bot.callbackQuery(/^att:l:(\w+)$/, requireRole('MENTOR'), async (ctx) => {
    await ctx.answerCallbackQuery();
    // From the QR photo message we can't edit text into it — send a new roster.
    const fromPhoto = Boolean(ctx.callbackQuery.message && 'photo' in ctx.callbackQuery.message);
    await showRoster(ctx, ctx.match[1]!, fromPhoto ? 'send' : 'edit');
  });

  bot.callbackQuery(/^att:m:(\w+):(\w+):([PA])$/, requireRole('MENTOR'), async (ctx) => {
    const [, lessonId, enrollmentId, code] = ctx.match as unknown as [string, string, string, string];
    const lesson = await loadForMentor(ctx, lessonId);
    if (!lesson) {
      await ctx.answerCallbackQuery({ text: 'Dars topilmadi', show_alert: true });
      return;
    }
    const ok = await markAttendance({
      lesson,
      enrollmentId,
      status: code === 'P' ? 'PRESENT' : 'ABSENT',
      actorUserId: await mentorUserId(ctx),
    });
    await ctx.answerCallbackQuery({ text: ok ? (code === 'P' ? 'Keldi' : 'Kelmadi') : "O'quvchi guruhda emas" });
    await showRoster(ctx, lessonId, 'edit');
  });

  bot.callbackQuery(/^att:all:(\w+)$/, requireRole('MENTOR'), async (ctx) => {
    const lesson = await loadForMentor(ctx, ctx.match[1]!);
    if (!lesson) {
      await ctx.answerCallbackQuery({ text: 'Dars topilmadi', show_alert: true });
      return;
    }
    const n = await markAllUnmarkedPresent(lesson, await mentorUserId(ctx));
    await ctx.answerCallbackQuery({ text: n ? `${n} ta o'quvchi: keldi` : 'Hamma belgilangan' });
    await showRoster(ctx, lesson.id, 'edit');
  });

  bot.callbackQuery(/^att:done:(\w+)$/, requireRole('MENTOR'), async (ctx) => {
    const lesson = await loadForMentor(ctx, ctx.match[1]!);
    if (!lesson) {
      await ctx.answerCallbackQuery({ text: 'Dars topilmadi', show_alert: true });
      return;
    }
    const rows = await rosterFor(lesson);
    const unmarked = rows.filter((r) => !r.status).length;
    if (unmarked > 0) {
      await ctx.answerCallbackQuery({ text: `${unmarked} ta o'quvchi belgilanmagan`, show_alert: true });
      return;
    }
    await completeLesson(lesson, await mentorUserId(ctx));
    await ctx.answerCallbackQuery({ text: 'Saqlandi — CRM\'da ko\'rinadi' });
    await showRoster(ctx, lesson.id, 'edit');
  });

  bot.callbackQuery(/^att:qr:(\w+)$/, requireRole('MENTOR'), async (ctx) => {
    const lesson = await loadForMentor(ctx, ctx.match[1]!);
    if (!lesson) {
      await ctx.answerCallbackQuery({ text: 'Dars topilmadi', show_alert: true });
      return;
    }
    const { token, expiresAt } = createQrToken(QR_KEY, lesson.id, env.ATTENDANCE_QR_MINUTES);
    const link = `https://t.me/${ctx.me.username}?start=${token}`;
    const png = await QRCode.toBuffer(link, { width: 640, margin: 2, errorCorrectionLevel: 'M' });
    await ctx.answerCallbackQuery();
    await ctx.replyWithPhoto(new InputFile(png, 'davomat-qr.png'), {
      caption:
        `📷 <b>${esc(lesson.group.name)}</b> — davomat QR kodi\n` +
        `Amal qiladi: <b>${formatInstantTime(expiresAt, ctx.org.timezone)}</b> gacha (${env.ATTENDANCE_QR_MINUTES} daqiqa).\n` +
        "O'quvchilar telefon kamerasi bilan skanerlaydi → bot ochiladi → davomat o'zi belgilanadi.",
      parse_mode: 'HTML',
      reply_markup: new InlineKeyboard().text('🔄 Yangi QR', `att:qr:${lesson.id}`).text("📝 Ro'yxat", `att:l:${lesson.id}`),
    });
  });
}
