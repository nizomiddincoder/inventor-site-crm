import { InlineKeyboard, type Bot } from 'grammy';
import { requireRole, type BotContext } from '../context';
import { BTN, esc } from '../menu';
import { env } from '../config';
import { prisma } from '../db';
import type { RateLimiter } from '../broadcast/rate-limit';
import { formatCalendarDay } from '../time';
import { cancelBroadcastFlow } from './broadcast';
import { MAX_QUESTIONS, MIN_QUESTIONS, OPTION_LETTERS, parseQuestions } from '../materials/quiz-parse';
import {
  addMaterial,
  addQuestions,
  answerQuestion,
  clearMaterials,
  deleteQuiz,
  groupLessons,
  listMaterials,
  optionOrderOf,
  publishQuiz,
  questionAt,
  quizOf,
  quizReport,
  staffGroups,
  staffLesson,
  startOrResumeAttempt,
  startQuizDraft,
  studentLesson,
  studentLessonsWithMaterials,
} from '../materials/service';
import { materialFromMessage, questionView, quizInvite, sendMaterial } from '../materials/send';
import { deliverLesson, effectiveMaterials, planItemFor } from '../materials/plan';
import { quizReportText } from '../materials/report';

/** Mentor/admin upload flow (in memory). */
type Flow = { stage: 'material'; lessonId: string } | { stage: 'quiz'; lessonId: string; quizId: string };
const flows = new Map<number, Flow>();

const TELEGRAM_UPLOAD_LIMIT = 50 * 1024 * 1024;

const QUIZ_FORMAT_HELP =
  "Savollarni shu ko'rinishda yuboring (bir xabarda bir nechta savol — bo'sh qator bilan ajrating):\n\n" +
  "<code>1. Python'da ro'yxat qaysi qavsda yoziladi?\nA) ()\nB) [] *\nC) {}</code>\n\n" +
  "To'g'ri javob oxiriga <b>*</b> qo'ying. 2–6 variant, " +
  `${MIN_QUESTIONS}–${MAX_QUESTIONS} ta savol. Bekor qilish: /cancel`;

const STUDENT_QUIZ_ERRORS: Record<string, string> = {
  not_found: 'Test topilmadi.',
  not_published: 'Test hali tayyor emas.',
  not_in_group: "Siz bu guruh ro'yxatida yo'qsiz.",
  not_open: 'Test hali ochilmagan — mentor materiallarni yuborganda ochiladi.',
  closed: '⌛ Test muddati tugagan.',
  stale: 'Bu savolga javob allaqachon qabul qilingan.',
};

function kindIcon(kind: string): string {
  return kind === 'VIDEO' ? '🎬' : kind === 'DOCUMENT' ? '📎' : '📝';
}

async function lessonMenu(ctx: BotContext, lessonId: string, mode: 'send' | 'edit') {
  const lesson = await staffLesson(ctx.org.id, ctx.account!, lessonId);
  if (!lesson) {
    await ctx.reply('Dars topilmadi yoki sizning guruhingizga tegishli emas.');
    return;
  }
  const [materials, quiz, planItem] = await Promise.all([effectiveMaterials(lesson), quizOf(lesson.id), planItemFor(lesson)]);
  const lines = [
    `📚 <b>${esc(lesson.group.name)}</b> — ${formatCalendarDay(lesson.date)}, ${lesson.startTime}`,
    planItem ? `🗂 Reja: <b>${planItem.position}. ${esc(planItem.title)}</b>` + (planItem.questions.length && !quiz ? ` · test ${planItem.questions.length} savol` : '') : null,
    lesson.contentSentAt ? '📤 Material va test yuborilgan' : null,
    '',
    materials.length
      ? `Materiallar (${materials.length}):\n` +
        materials.map((m, i) => `${i + 1}. ${kindIcon(m.kind)} ${esc(m.fileName ?? (m.text ?? '').slice(0, 50) ?? '')}`).join('\n')
      : "Materiallar: hali yo'q",
    quiz
      ? `\nTest: ${quiz.questions.length} ta savol · ${quiz.status === 'PUBLISHED' ? '✅ tayyor' : '✍️ qoralama'}` +
        (quiz.deliveredAt ? ` · 📤 yuborilgan · ${quiz._count.attempts} ta urinish` : '')
      : "\nTest: yo'q",
  ];
  const kb = new InlineKeyboard()
    .text('➕ Material qo\'shish', `mt:add:${lesson.id}`)
    .text('📝 Test', `mt:q:${lesson.id}`)
    .row()
    .text("👁 Ko'rish", `mt:pv:${lesson.id}`)
    .text("📤 O'quvchilarga yuborish", `mt:send:${lesson.id}`)
    .row()
    .text('📊 Natijalar', `mt:r:${lesson.id}`)
    .text('🗑 Materiallarni tozalash', `mt:clr:${lesson.id}`)
    .row()
    .text('⬅️ Darslar', `mt:g:${lesson.groupId}`);
  const text = lines.filter((l) => l !== null).join('\n');
  if (mode === 'edit') await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb }).catch(() => ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb }));
  else await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
}

async function sendQuestion(ctx: BotContext, quizId: string, attemptId: string, index: number, total: number) {
  const [q, attempt] = await Promise.all([
    questionAt(quizId, index),
    prisma.quizAttempt.findUnique({ where: { id: attemptId }, select: { optionOrder: true } }),
  ]);
  if (!q) return;
  // Options are shown in the attempt's own random order (QuizAttempt.optionOrder).
  const view = questionView(attemptId, q, total, optionOrderOf(attempt?.optionOrder)[index]);
  await ctx.reply(view.text, { parse_mode: 'HTML', reply_markup: view.keyboard, protect_content: true });
}

export function registerMaterials(bot: Bot<BotContext>, deps: { limiter: RateLimiter }): void {
  const staff = requireRole('MENTOR', 'ADMIN');
  const student = requireRole('STUDENT');

  // ─────────────── Entry: staff picks a group → lesson; student picks a lesson ───────────────
  bot.hears(BTN.materials, requireRole('MENTOR', 'ADMIN', 'STUDENT'), async (ctx) => {
    const account = ctx.account!;
    if (account.role === 'STUDENT') {
      const lessons = await studentLessonsWithMaterials(ctx.org.id, account.studentId!, ctx.org.timezone);
      if (lessons.length === 0) {
        await ctx.reply("Oxirgi 30 kunda materiallar yo'q.");
        return;
      }
      const kb = new InlineKeyboard();
      for (const l of lessons) {
        const quizMark = l.quiz?.status === 'PUBLISHED' ? ' · 📝' : '';
        kb.text(`${formatCalendarDay(l.date)} · ${l.group.name.slice(0, 24)}${quizMark}`, `mt:v:${l.id}`).row();
      }
      await ctx.reply('📚 Qaysi dars materiallari?', { reply_markup: kb });
      return;
    }
    const groups = await staffGroups(ctx.org.id, account);
    if (groups.length === 0) {
      await ctx.reply("Sizda faol guruh yo'q.");
      return;
    }
    const kb = new InlineKeyboard();
    groups.forEach((g, i) => {
      kb.text(g.name.slice(0, 30), `mt:g:${g.id}`);
      if (i % 2 === 1) kb.row();
    });
    await ctx.reply('📚 Guruhni tanlang:', { reply_markup: kb });
  });

  bot.callbackQuery(/^mt:g:(\w+)$/, staff, async (ctx) => {
    await ctx.answerCallbackQuery();
    const groupId = ctx.match[1]!;
    const allowed = (await staffGroups(ctx.org.id, ctx.account!)).some((g) => g.id === groupId);
    if (!allowed) return;
    const lessons = await groupLessons(ctx.org.id, groupId, ctx.org.timezone);
    if (lessons.length === 0) {
      await ctx.editMessageText("Bu guruhda so'nggi 2 hafta va keyingi hafta uchun dars yo'q.").catch(() => undefined);
      return;
    }
    const kb = new InlineKeyboard();
    for (const l of lessons) {
      const marks = `${l._count.materials ? ` · 📚${l._count.materials}` : ''}${l.quiz ? (l.quiz.status === 'PUBLISHED' ? ' · 📝' : ' · ✍️') : ''}`;
      kb.text(`${formatCalendarDay(l.date)} ${l.startTime}${marks}`, `mt:l:${l.id}`).row();
    }
    await ctx.editMessageText('Darsni tanlang:', { reply_markup: kb }).catch(() => undefined);
  });

  bot.callbackQuery(/^mt:l:(\w+)$/, staff, async (ctx) => {
    await ctx.answerCallbackQuery();
    flows.delete(ctx.from.id);
    await lessonMenu(ctx, ctx.match[1]!, 'edit');
  });

  // ─────────────── Upload materials ───────────────
  bot.callbackQuery(/^mt:add:(\w+)$/, staff, async (ctx) => {
    const lesson = await staffLesson(ctx.org.id, ctx.account!, ctx.match[1]!);
    await ctx.answerCallbackQuery();
    if (!lesson) return;
    cancelBroadcastFlow(ctx.from.id);
    flows.set(ctx.from.id, { stage: 'material', lessonId: lesson.id });
    await ctx.reply(
      "➕ <b>Video</b>, <b>fayl</b> (PDF, prezentatsiya, arxiv…) yoki <b>matn</b> yuboring — bir nechtasini ketma-ket yuborish mumkin. " +
        "O'quvchilarga ular uzatib (forward) bo'lmaydigan va yuklab olinmaydigan qilib yuboriladi.",
      { parse_mode: 'HTML', reply_markup: new InlineKeyboard().text('✅ Tayyor', `mt:l:${lesson.id}`) }
    );
  });

  bot.callbackQuery(/^mt:pv:(\w+)$/, staff, async (ctx) => {
    const lesson = await staffLesson(ctx.org.id, ctx.account!, ctx.match[1]!);
    await ctx.answerCallbackQuery();
    if (!lesson) return;
    const materials = await effectiveMaterials(lesson);
    if (!materials.length) {
      await ctx.reply("Materiallar yo'q.");
      return;
    }
    for (const m of materials) await sendMaterial(ctx.api, ctx.chat!.id, m, false, env.CRM_URL);
  });

  bot.callbackQuery(/^mt:clr:(\w+)$/, staff, async (ctx) => {
    await ctx.answerCallbackQuery();
    const kb = new InlineKeyboard().text("🗑 Ha, o'chirish", `mt:clr2:${ctx.match[1]}`).text('⬅️ Yo\'q', `mt:l:${ctx.match[1]}`);
    await ctx.editMessageText("Shu darsning barcha materiallari o'chirilsinmi? (Test qoladi.)", { reply_markup: kb }).catch(() => undefined);
  });

  bot.callbackQuery(/^mt:clr2:(\w+)$/, staff, async (ctx) => {
    const lesson = await staffLesson(ctx.org.id, ctx.account!, ctx.match[1]!);
    if (!lesson) return ctx.answerCallbackQuery();
    const n = await clearMaterials(lesson.id);
    await ctx.answerCallbackQuery({ text: `${n} ta material o'chirildi` });
    await lessonMenu(ctx, lesson.id, 'edit');
  });

  // ─────────────── Quiz builder ───────────────
  bot.callbackQuery(/^mt:q:(\w+)$/, staff, async (ctx) => {
    const lesson = await staffLesson(ctx.org.id, ctx.account!, ctx.match[1]!);
    await ctx.answerCallbackQuery();
    if (!lesson) return;
    const quiz = await quizOf(lesson.id);
    if (quiz && quiz.questions.length) {
      const preview = quiz.questions
        .map((q) => `${q.position + 1}. ${esc(q.text)}\n   ✅ ${OPTION_LETTERS[q.correctIndex]}) ${esc(q.options[q.correctIndex])}`)
        .join('\n');
      const kb = new InlineKeyboard();
      if (quiz._count.attempts === 0) kb.text('✍️ Qayta tuzish', `mt:qn:${lesson.id}`).text("🗑 O'chirish", `mt:qd:${lesson.id}`).row();
      if (quiz.status === 'DRAFT') kb.text('✅ Tayyor — e\'lon qilish', `mt:qok:${lesson.id}`).row();
      kb.text('⬅️ Orqaga', `mt:l:${lesson.id}`);
      await ctx.editMessageText(
        `📝 <b>Test</b> — ${quiz.questions.length} ta savol, ${quiz.status === 'PUBLISHED' ? 'tayyor' : 'qoralama'}` +
          (quiz._count.attempts ? `, ${quiz._count.attempts} ta urinish (endi o'zgartirib bo'lmaydi)` : '') +
          `\n\n${preview}`.slice(0, 3800),
        { parse_mode: 'HTML', reply_markup: kb }
      ).catch(() => undefined);
      if (quiz.status === 'DRAFT') {
        cancelBroadcastFlow(ctx.from.id);
        flows.set(ctx.from.id, { stage: 'quiz', lessonId: lesson.id, quizId: quiz.id });
      }
      return;
    }
    const started = await startQuizDraft(lesson, env.QUIZ_PASS_PERCENT, ctx.account!.userId);
    if (!started.ok) return;
    cancelBroadcastFlow(ctx.from.id);
    flows.set(ctx.from.id, { stage: 'quiz', lessonId: lesson.id, quizId: started.quizId });
    await ctx.reply(`📝 <b>Test tuzish</b>\n\n${QUIZ_FORMAT_HELP}`, { parse_mode: 'HTML' });
  });

  bot.callbackQuery(/^mt:qn:(\w+)$/, staff, async (ctx) => {
    const lesson = await staffLesson(ctx.org.id, ctx.account!, ctx.match[1]!);
    if (!lesson) return ctx.answerCallbackQuery();
    const started = await startQuizDraft(lesson, env.QUIZ_PASS_PERCENT, ctx.account!.userId);
    if (!started.ok) {
      await ctx.answerCallbackQuery({ text: "O'quvchilar topshira boshlagan — o'zgartirib bo'lmaydi", show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery();
    cancelBroadcastFlow(ctx.from.id);
    flows.set(ctx.from.id, { stage: 'quiz', lessonId: lesson.id, quizId: started.quizId });
    await ctx.editMessageText(`📝 <b>Test qaytadan tuzilmoqda</b>\n\n${QUIZ_FORMAT_HELP}`, { parse_mode: 'HTML' }).catch(() => undefined);
  });

  bot.callbackQuery(/^mt:qd:(\w+)$/, staff, async (ctx) => {
    const lesson = await staffLesson(ctx.org.id, ctx.account!, ctx.match[1]!);
    if (!lesson) return ctx.answerCallbackQuery();
    const res = await deleteQuiz(lesson.id);
    await ctx.answerCallbackQuery({ text: res === 'deleted' ? "Test o'chirildi" : res === 'has_attempts' ? 'Urinishlar bor — o\'chirib bo\'lmaydi' : "Test yo'q" });
    flows.delete(ctx.from.id);
    await lessonMenu(ctx, lesson.id, 'edit');
  });

  bot.callbackQuery(/^mt:qok:(\w+)$/, staff, async (ctx) => {
    const lesson = await staffLesson(ctx.org.id, ctx.account!, ctx.match[1]!);
    const quiz = lesson ? await quizOf(lesson.id) : null;
    if (!lesson || !quiz) return ctx.answerCallbackQuery();
    const res = await publishQuiz(quiz.id);
    if (!res.ok) {
      await ctx.answerCallbackQuery({ text: `Kamida ${MIN_QUESTIONS} ta savol kerak (hozir ${res.total})`, show_alert: true });
      return;
    }
    flows.delete(ctx.from.id);
    await ctx.answerCallbackQuery({ text: 'Test tayyor' });
    await lessonMenu(ctx, lesson.id, 'send');
  });

  // ─────────────── Deliver to students ───────────────
  bot.callbackQuery(/^mt:send:(\w+)$/, staff, async (ctx) => {
    const lesson = await staffLesson(ctx.org.id, ctx.account!, ctx.match[1]!);
    if (!lesson) return ctx.answerCallbackQuery();
    const chatId = ctx.chat!.id;
    const out = await deliverLesson({
      api: ctx.api,
      limiter: deps.limiter,
      lesson,
      crmUrl: env.CRM_URL,
      deadlineHours: env.QUIZ_DEADLINE_HOURS,
      timeZone: ctx.org.timezone,
      onStart: (n) => {
        void ctx.answerCallbackQuery({ text: 'Yuborish boshlandi' }).catch(() => undefined);
        void ctx.reply(`📤 ${n} ta o'quvchiga yuborilmoqda…`).catch(() => undefined);
      },
    }).catch(() => null);
    if (!out || !out.ok) {
      const text = !out
        ? 'Xatolik yuz berdi'
        : out.reason === 'draft_quiz'
          ? "Test hali qoralama — avval «Tayyor» ni bosing yoki testni o'chiring"
          : out.reason === 'no_recipients'
            ? "Botga ulangan o'quvchi yo'q"
            : "Yuborish uchun material yoki tayyor test yo'q";
      await ctx.answerCallbackQuery({ text, show_alert: true }).catch(() => undefined);
      return;
    }
    const r = out.result;
    await ctx.api
      .sendMessage(
        chatId,
        `✅ Materiallar yuborildi: ${r.delivered}/${r.students}` + (r.failed ? ` · ❌ ${r.failed} ta xato (botni bloklagan bo'lishi mumkin)` : '') +
          (out.quiz ? `\n📝 Test ${env.QUIZ_DEADLINE_HOURS} soat ochiq; muddat tugagach o'tmaganlar ro'yxati keladi.` : '')
      )
      .catch(() => undefined);    await prisma.activityLog
      .create({
        data: {
          organizationId: ctx.org.id,
          userId: ctx.account!.userId,
          action: 'lesson.materials_sent',
          entityType: 'Lesson',
          entityId: lesson.id,
          meta: { recipients: out.recipients, materials: out.materials, quiz: out.quiz },
        },
      })
      .catch(() => undefined);
  });

  bot.callbackQuery(/^mt:r:(\w+)$/, staff, async (ctx) => {
    const lesson = await staffLesson(ctx.org.id, ctx.account!, ctx.match[1]!);
    const quiz = lesson ? await quizOf(lesson.id) : null;
    if (!quiz) {
      await ctx.answerCallbackQuery({ text: "Bu darsda test yo'q" });
      return;
    }
    await ctx.answerCallbackQuery();
    const report = await quizReport(quiz.id);
    if (report) await ctx.reply(quizReportText(report, false), { parse_mode: 'HTML' });
  });

  // ─────────────── Staff text/file input (upload & quiz) ───────────────
  bot.on(['message:text', 'message:video', 'message:document', 'message:photo'], async (ctx, next) => {
    const flow = flows.get(ctx.from.id);
    if (!flow || (ctx.account?.role !== 'MENTOR' && ctx.account?.role !== 'ADMIN')) return next();
    const lesson = await staffLesson(ctx.org.id, ctx.account, flow.lessonId);
    if (!lesson) {
      flows.delete(ctx.from.id);
      return next();
    }

    if (flow.stage === 'material') {
      if (ctx.message.photo) {
        await ctx.reply("Rasmni <b>fayl</b> sifatida yuboring (📎 → Fayl), shunda sifati saqlanadi.", { parse_mode: 'HTML' });
        return;
      }
      const input = materialFromMessage(ctx.message);
      if (!input) return next();
      await addMaterial(lesson, input, ctx.account.userId);
      const count = (await listMaterials(lesson.id)).length;
      const big = (input.fileSize ?? 0) > TELEGRAM_UPLOAD_LIMIT ? ' (katta fayl — Telegram serverida saqlanadi, file_id orqali yuboriladi)' : '';
      await ctx.reply(`✅ ${kindIcon(input.kind)} qo'shildi${big}. Jami: ${count}. Yana yuboring yoki «Tayyor».`, {
        reply_markup: new InlineKeyboard().text('✅ Tayyor', `mt:l:${lesson.id}`),
      });
      return;
    }

    // Quiz questions
    if (!ctx.message.text) return next();
    const quiz = await quizOf(lesson.id);
    if (!quiz || quiz.id !== flow.quizId || quiz.status !== 'DRAFT') {
      flows.delete(ctx.from.id);
      return next();
    }
    const parsed = parseQuestions(ctx.message.text, quiz.questions.length + 1);
    if (parsed.errors.length && !parsed.questions.length) {
      await ctx.reply(`⚠️ ${parsed.errors.join('\n⚠️ ')}`);
      return;
    }
    const { added, total } = await addQuestions(quiz.id, parsed.questions);
    const lines = [`✅ ${added} ta savol qo'shildi. Jami: ${total}/${MAX_QUESTIONS}.`];
    if (parsed.errors.length) lines.push(`⚠️ Qabul qilinmadi:\n${parsed.errors.join('\n')}`);
    if (added < parsed.questions.length) lines.push(`⚠️ Ko'pi bilan ${MAX_QUESTIONS} ta savol — ortiqchasi tashlandi.`);
    if (total >= MAX_QUESTIONS) {
      await publishQuiz(quiz.id);
      flows.delete(ctx.from.id);
      lines.push('📝 Test tayyor (maksimal savollar soni).');
      await ctx.reply(lines.join('\n'));
      await lessonMenu(ctx, lesson.id, 'send');
      return;
    }
    const kb = new InlineKeyboard();
    if (total >= MIN_QUESTIONS) kb.text('✅ Tayyor', `mt:qok:${lesson.id}`);
    else lines.push(`Yana kamida ${MIN_QUESTIONS - total} ta savol kerak.`);
    await ctx.reply(lines.join('\n'), { reply_markup: kb });
  });

  bot.command('cancel', async (ctx, next) => {
    if (!flows.delete(ctx.from!.id)) return next();
    await ctx.reply('Bekor qilindi.');
  });

  // ─────────────── Student: view materials, take the quiz ───────────────
  bot.callbackQuery(/^mt:v:(\w+)$/, student, async (ctx) => {
    const lesson = await studentLesson(ctx.org.id, ctx.account!.studentId!, ctx.match[1]!);
    await ctx.answerCallbackQuery();
    if (!lesson) return;
    const [materials, quiz] = await Promise.all([effectiveMaterials(lesson), quizOf(lesson.id)]);
    for (const m of materials) await sendMaterial(ctx.api, ctx.chat!.id, m, true, env.CRM_URL);
    if (quiz?.status === 'PUBLISHED' && quiz.deliveredAt) {
      const inv = quizInvite(quiz, quiz.questions.length, ctx.org.timezone);
      await ctx.reply(inv.text, { parse_mode: 'HTML', reply_markup: inv.keyboard, protect_content: true });
    }
  });

  bot.callbackQuery(/^qz:s:(\w+)$/, student, async (ctx) => {
    const quizId = ctx.match[1]!;
    const res = await startOrResumeAttempt(ctx.org.id, quizId, ctx.account!.studentId!);
    if (!res.ok) {
      await ctx.answerCallbackQuery({ text: STUDENT_QUIZ_ERRORS[res.reason] ?? 'Xato', show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery();
    if (res.finished) {
      await ctx.reply(`Siz bu testni topshirgansiz: ${res.score}/${res.total} (${res.percent}%) — ${res.passed ? "✅ o'tdingiz" : "❌ o'tmadingiz"}.`);
      return;
    }
    await sendQuestion(ctx, quizId, res.attemptId, res.currentIndex, res.total);
  });

  bot.callbackQuery(/^qz:a:(\w+):(\d+):(\d+)$/, student, async (ctx) => {
    const [, attemptId, idx, opt] = ctx.match as unknown as [string, string, string, string];
    const index = Number(idx);
    const res = await answerQuestion(attemptId, ctx.account!.studentId!, index, Number(opt));
    if (!res.ok) {
      await ctx.answerCallbackQuery({ text: STUDENT_QUIZ_ERRORS[res.reason] ?? 'Xato' });
      return;
    }
    await ctx.answerCallbackQuery({ text: 'Qabul qilindi' });
    // Lock the answered question (no correctness shown — avoids sharing answers).
    await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard().text(`✔️ Javob: ${OPTION_LETTERS[Number(opt)]}`, 'att:noop') }).catch(() => undefined);
    if (!res.finished) {
      const attempt = await prisma.quizAttempt.findUnique({ where: { id: attemptId }, select: { quizId: true } });
      if (attempt) await sendQuestion(ctx, attempt.quizId, attemptId, res.nextIndex, res.total);
      return;
    }
    await ctx.reply(
      `🏁 <b>Test yakunlandi</b>: ${res.score}/${res.total} (${res.percent}%)\n` +
        (res.passed ? "✅ Tabriklaymiz, testdan o'tdingiz!" : `❌ O'tish bali ${res.passPercent}%. Mavzuni qayta ko'rib chiqing — mentor siz bilan bog'lanadi.`),
      { parse_mode: 'HTML' }
    );
  });
}
