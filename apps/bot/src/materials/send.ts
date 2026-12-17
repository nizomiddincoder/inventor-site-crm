import { InlineKeyboard, InputFile, type Api } from 'grammy';
import type { Message, MessageEntity } from 'grammy/types';
import type { QuizQuestion } from '@prisma/client';
import { OPTION_LETTERS } from './quiz-parse';
import type { MaterialInput } from './service';
import type { SendableMaterial } from './plan';
import type { RateLimiter } from '../broadcast/rate-limit';
import { esc } from '../menu';
import { formatCalendarDay, formatInstantDate, formatInstantTime } from '../time';
import { logger } from '../db';

/**
 * Students always get materials with protect_content: Telegram then forbids
 * forwarding and saving/downloading. Files are re-sent by file_id, which has
 * no size limit (the 50 MB limit only applies to uploading new files —
 * see LOCAL-BOT-API.md).
 */

/** video / document / text → material; anything else → null. */
export function materialFromMessage(msg: Message): MaterialInput | null {
  if (msg.video) {
    return {
      kind: 'VIDEO',
      fileId: msg.video.file_id,
      fileName: msg.video.file_name ?? null,
      fileSize: msg.video.file_size ?? null,
      mimeType: msg.video.mime_type ?? null,
      text: msg.caption ?? null,
      entities: msg.caption_entities ?? null,
    };
  }
  if (msg.document) {
    return {
      kind: 'DOCUMENT',
      fileId: msg.document.file_id,
      fileName: msg.document.file_name ?? null,
      fileSize: msg.document.file_size ?? null,
      mimeType: msg.document.mime_type ?? null,
      text: msg.caption ?? null,
      entities: msg.caption_entities ?? null,
    };
  }
  if (typeof msg.text === 'string' && msg.text.trim() && !msg.text.startsWith('/')) {
    return { kind: 'TEXT', text: msg.text, entities: msg.entities ?? null };
  }
  return null;
}

/**
 * Files uploaded on the web (storagePath) are downloaded once from the CRM and
 * uploaded to Telegram; the cache keeps them for the whole delivery.
 */
export type FileCache = Map<string, InputFile>;

async function fileFor(m: SendableMaterial, crmUrl: string | undefined, cache: FileCache): Promise<string | InputFile> {
  if (m.fileId) return m.fileId;
  if (!m.storagePath) throw new Error('material has no file');
  const hit = cache.get(m.id);
  if (hit) return hit;
  if (!crmUrl) throw new Error('CRM_URL is not set — cannot load web-uploaded file');
  const url = crmUrl.replace(/\/+$/, '') + m.storagePath;
  const res = await fetch(url);
  if (!res.ok) throw new Error('file download failed: HTTP ' + res.status);
  const file = new InputFile(Buffer.from(await res.arrayBuffer()), m.fileName ?? 'file');
  cache.set(m.id, file);
  return file;
}

export async function sendMaterial(
  api: Api,
  chatId: number | string,
  m: SendableMaterial,
  protect = true,
  crmUrl?: string,
  cache: FileCache = new Map()
): Promise<void> {
  const entities = (m.entities as MessageEntity[] | null) ?? undefined;
  const common = { protect_content: protect };
  switch (m.kind) {
    case 'VIDEO':
      await api.sendVideo(chatId, await fileFor(m, crmUrl, cache), { ...common, caption: m.text ?? undefined, caption_entities: entities, supports_streaming: true });
      return;
    case 'DOCUMENT':
      await api.sendDocument(chatId, await fileFor(m, crmUrl, cache), { ...common, caption: m.text ?? undefined, caption_entities: entities });
      return;
    default:
      await api.sendMessage(chatId, m.text ?? '', { ...common, entities });
  }
}

export function quizInvite(
  quiz: { id: string; passPercent: number; closesAt: Date | null },
  questionCount: number,
  timeZone: string
): { text: string; keyboard: InlineKeyboard } {
  const deadline = quiz.closesAt
    ? `\n⏳ Muddat: <b>${formatInstantDate(quiz.closesAt, timeZone)} ${formatInstantTime(quiz.closesAt, timeZone)}</b> gacha`
    : '';
  return {
    text: `📝 <b>Dars bo'yicha test</b>: ${questionCount} ta savol, o'tish bali ${quiz.passPercent}%.${deadline}\nHar bir savolga bir marta javob beriladi.`,
    keyboard: new InlineKeyboard().text('▶️ Testni boshlash', `qz:s:${quiz.id}`),
  };
}

/**
 * One question. `order` = this attempt's shuffled option order (shown index → original index);
 * the buttons carry the SHOWN index, answerQuestion maps it back.
 */
export function questionView(attemptId: string, q: QuizQuestion, total: number, order?: number[]): { text: string; keyboard: InlineKeyboard } {
  const shown = order && order.length === q.options.length ? order.map((i) => q.options[i]!) : q.options;
  const options = shown.map((o, i) => `<b>${OPTION_LETTERS[i]})</b> ${esc(o)}`).join('\n');
  const kb = new InlineKeyboard();
  shown.forEach((_o, i) => {
    kb.text(OPTION_LETTERS[i]!, `qz:a:${attemptId}:${q.position}:${i}`);
    if (i % 3 === 2) kb.row();
  });
  return { text: `📝 <b>Savol ${q.position + 1}/${total}</b>\n${esc(q.text)}\n\n${options}`, keyboard: kb };
}

export interface DeliveryResult {
  students: number;
  delivered: number;
  failed: number;
}

/**
 * Send a lesson's materials (+ quiz invite) to each student, one student at a
 * time, every message through the shared RateLimiter (≤25 msg/s).
 */
export async function deliverToStudents(input: {
  api: Api;
  limiter: RateLimiter;
  recipients: { chatId: bigint }[];
  lesson: { date: Date; startTime: string; group: { name: string } };
  materials: SendableMaterial[];
  invite: { text: string; keyboard: InlineKeyboard } | null;
  crmUrl?: string;
}): Promise<DeliveryResult> {
  const { api, limiter } = input;
  const files: FileCache = new Map();
  const header = `📚 <b>${esc(input.lesson.group.name)}</b> — ${formatCalendarDay(input.lesson.date)}, ${input.lesson.startTime} darsi materiallari`;
  const result: DeliveryResult = { students: input.recipients.length, delivered: 0, failed: 0 };
  for (const r of input.recipients) {
    const chatId = r.chatId.toString();
    try {
      await limiter.take();
      await api.sendMessage(chatId, header, { parse_mode: 'HTML', protect_content: true });
      for (const m of input.materials) {
        await limiter.take();
        await sendMaterial(api, chatId, m, true, input.crmUrl, files);
      }
      if (input.invite) {
        await limiter.take();
        await api.sendMessage(chatId, input.invite.text, {
          parse_mode: 'HTML',
          protect_content: true,
          reply_markup: input.invite.keyboard,
        });
      }
      result.delivered++;
    } catch (err) {
      const e = err as { error_code?: number; parameters?: { retry_after?: number }; description?: string };
      if (e.error_code === 429) limiter.pause((e.parameters?.retry_after ?? 1) * 1000);
      logger.warn({ chatId, err: e.description ?? String(err) }, 'material delivery failed');
      result.failed++;
    }
  }
  return result;
}
