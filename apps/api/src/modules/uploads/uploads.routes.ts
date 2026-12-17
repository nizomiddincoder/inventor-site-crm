import { Router } from 'express';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import multer from 'multer';
import { ok, asyncHandler } from '../../lib/response';
import { requirePermission } from '../../middleware/auth';
import { env } from '../../config/env';
import { BadRequestError } from '../../lib/errors';

export const uploadsRouter = Router();

/**
 * Local-disk storage implementation of the upload service. For Railway
 * (ephemeral filesystem) swap `saveLocal` for an S3-compatible adapter —
 * the API contract (`{ url }`) stays the same.
 */
const storage = multer.memoryStorage();
export const imageUpload = multer({
  storage,
  limits: { fileSize: env.UPLOAD_MAX_MB * 1024 * 1024 },
  // SVG is not accepted: it can carry <script> and is served from the app's own
  // origin (/uploads is proxied by Next.js) → stored XSS.
  fileFilter: (_req, file, cb) => {
    if (/^image\/(png|jpe?g|webp|gif)$/.test(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new BadRequestError('Only PNG, JPG, WEBP or GIF images are allowed'));
    }
  },
});

const EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

/** The declared mimetype comes from the client — check the file's magic bytes too. */
function looksLikeImage(buf: Buffer, mimetype: string): boolean {
  const hex = buf.subarray(0, 12).toString('hex');
  switch (mimetype) {
    case 'image/png':
      return hex.startsWith('89504e470d0a1a0a');
    case 'image/jpeg':
      return hex.startsWith('ffd8ff');
    case 'image/gif':
      return hex.startsWith('474946383761') || hex.startsWith('474946383961');
    case 'image/webp':
      return hex.startsWith('52494646') && buf.subarray(8, 12).toString('ascii') === 'WEBP';
    default:
      return false;
  }
}

/** Validates a multer image (type + magic bytes) and stores it; returns its /uploads URL. */
export async function saveImage(file: Express.Multer.File | undefined): Promise<string> {
  if (!file) throw new BadRequestError('No file uploaded');
  if (!looksLikeImage(file.buffer, file.mimetype)) {
    throw new BadRequestError('File content does not match its image type');
  }
  const ext = EXT[file.mimetype] ?? '.png';
  const name = `${Date.now()}-${randomBytes(8).toString('hex')}${ext}`;
  const dir = path.resolve(env.UPLOAD_DIR);
  const { writeFile, mkdir } = await import('node:fs/promises');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), file.buffer);
  return `/uploads/${name}`;
}

uploadsRouter.post(
  '/',
  requirePermission('settings.manage'),
  imageUpload.single('file'),
  asyncHandler(async (req, res) => {
    ok(res, { url: await saveImage(req.file) }, { message: 'File uploaded' });
  })
);

export function staticUploadsDir(): string {
  return path.resolve(env.UPLOAD_DIR);
}
