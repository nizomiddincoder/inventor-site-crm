import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { unlink, writeFile, mkdir } from 'node:fs/promises';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../config/env';
import { BadRequestError } from './errors';

/**
 * Lesson / course-plan material files (web uploads) and quiz validation —
 * shared by modules/lessons and modules/course-plans. Files live in the public
 * `UPLOAD_DIR/materials` (the bot downloads them from CRM_URL + storagePath).
 */

const MATERIAL_TYPES: Record<string, { ext: string; kind: 'VIDEO' | 'DOCUMENT'; magic: (b: Buffer) => boolean }> = {
  'video/mp4': { ext: '.mp4', kind: 'VIDEO', magic: (b) => b.subarray(4, 8).toString('ascii') === 'ftyp' },
  'video/webm': { ext: '.webm', kind: 'VIDEO', magic: (b) => b.subarray(0, 4).toString('hex') === '1a45dfa3' },
  'application/pdf': { ext: '.pdf', kind: 'DOCUMENT', magic: (b) => b.subarray(0, 4).toString('ascii') === '%PDF' },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { ext: '.docx', kind: 'DOCUMENT', magic: zipMagic },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { ext: '.xlsx', kind: 'DOCUMENT', magic: zipMagic },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': { ext: '.pptx', kind: 'DOCUMENT', magic: zipMagic },
  'application/msword': { ext: '.doc', kind: 'DOCUMENT', magic: oleMagic },
  'application/vnd.ms-excel': { ext: '.xls', kind: 'DOCUMENT', magic: oleMagic },
  'application/vnd.ms-powerpoint': { ext: '.ppt', kind: 'DOCUMENT', magic: oleMagic },
  'text/plain': { ext: '.txt', kind: 'DOCUMENT', magic: () => true },
};

function zipMagic(b: Buffer): boolean {
  return b.subarray(0, 4).toString('hex') === '504b0304';
}
function oleMagic(b: Buffer): boolean {
  return b.subarray(0, 8).toString('hex') === 'd0cf11e0a1b11ae1';
}

/**
 * Browsers send an empty or generic type for some files (e.g. .docx on a PC
 * without Office), so fall back to the extension; the content is still
 * checked by its magic bytes.
 */
export function materialTypeOf(file: { mimetype: string; originalname: string }) {
  const byMime = MATERIAL_TYPES[file.mimetype];
  if (byMime) return { mime: file.mimetype, ...byMime };
  const ext = path.extname(file.originalname).toLowerCase();
  const entry = Object.entries(MATERIAL_TYPES).find(([, t]) => t.ext === ext);
  return entry ? { mime: entry[0], ...entry[1] } : null;
}

export const materialUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MATERIAL_MAX_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (materialTypeOf(file)) cb(null, true);
    else cb(new BadRequestError('Allowed: MP4, WEBM, PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, TXT'));
  },
});

export function safeName(original: string): string {
  // multer reads multipart file names as latin1; recover UTF-8 (Cyrillic, ʻ …).
  const decoded = Buffer.from(original, 'latin1').toString('utf8');
  const name = decoded.includes('�') ? original : decoded;
  return path.basename(name).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 120) || 'file';
}

export const textMaterialSchema = z.object({ text: z.string().trim().min(1, 'Matn kiriting').max(4000) });

/**
 * Material fields from a request: an uploaded `file` (+ optional `text` caption)
 * or JSON `{ text }`. Writes the file to disk.
 */
export async function materialFromRequest(req: { file?: Express.Multer.File; body?: unknown }) {
  const file = req.file;
  if (!file) {
    const input = textMaterialSchema.parse(req.body);
    return { kind: 'TEXT' as const, text: input.text };
  }
  const type = materialTypeOf(file);
  if (!type || !type.magic(file.buffer)) throw new BadRequestError('File content does not match its type');
  const name = `${Date.now()}-${randomBytes(8).toString('hex')}${type.ext}`;
  const dir = path.resolve(env.UPLOAD_DIR, 'materials');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), file.buffer);
  const body = req.body as { text?: unknown } | undefined;
  const caption = typeof body?.text === 'string' && body.text.trim() ? body.text.trim().slice(0, 4000) : null;
  return {
    kind: type.kind,
    text: caption,
    storagePath: `/uploads/materials/${name}`,
    fileName: safeName(file.originalname),
    fileSize: file.size,
    mimeType: type.mime,
  };
}

/** Best effort: the database row is gone either way. */
export async function removeMaterialFile(storagePath: string | null | undefined): Promise<void> {
  if (!storagePath) return;
  const file = path.resolve(env.UPLOAD_DIR, storagePath.replace(/^\/uploads\//, ''));
  await unlink(file).catch(() => undefined);
}

// ─────────────── Quiz ───────────────

export const MIN_QUESTIONS = 5;
export const MAX_QUESTIONS = 10;

export const questionSchema = z.object({
  text: z.string().trim().min(1, 'Savol matnini kiriting').max(300),
  options: z.array(z.string().trim().min(1, 'Variant bo‘sh bo‘lmasin').max(150)).min(2).max(6),
  correctIndex: z.number().int().min(0),
});

export const quizSchema = z
  .object({
    passPercent: z.coerce.number().int().min(10).max(100).default(60),
    questions: z.array(questionSchema).max(MAX_QUESTIONS),
  })
  .superRefine((v, c) => {
    v.questions.forEach((q, i) => {
      if (q.correctIndex >= q.options.length) {
        c.addIssue({ code: z.ZodIssueCode.custom, path: ['questions', i, 'correctIndex'], message: 'To‘g‘ri javob tanlanmagan' });
      }
    });
  });
