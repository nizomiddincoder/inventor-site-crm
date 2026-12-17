import crypto from 'node:crypto';

/**
 * Attendance QR tokens — stateless and signed, so nothing is stored in the DB.
 *
 *   a_<lessonId>_<expiresAt base36 seconds>_<16 hex HMAC>
 *
 * The token is the payload of a deep link t.me/<bot>?start=<token>, so it
 * must fit Telegram's rule: [A-Za-z0-9_-], ≤64 chars (ours is ~52).
 * It differs per lesson and per generation (expiry is part of the signature)
 * and stops working after `ttlMinutes`.
 */
const TOKEN_RE = /^a_([a-z0-9]{8,32})_([0-9a-z]{1,10})_([0-9a-f]{16})$/;

export type QrCheck =
  | { ok: true; lessonId: string; expiresAt: Date }
  | { ok: false; reason: 'invalid' | 'expired' };

function sign(key: Buffer, lessonId: string, exp: string): string {
  return crypto.createHmac('sha256', key).update(`${lessonId}.${exp}`).digest('hex').slice(0, 16);
}

/** Signing key: ATTENDANCE_QR_SECRET if set, otherwise derived from the bot token. */
export function qrKey(secretOrBotToken: string): Buffer {
  return crypto.createHash('sha256').update(`attendance-qr:${secretOrBotToken}`).digest();
}

export function isQrPayload(payload: string | undefined | null): boolean {
  return typeof payload === 'string' && payload.startsWith('a_');
}

export function createQrToken(key: Buffer, lessonId: string, ttlMinutes: number, now = new Date()): { token: string; expiresAt: Date } {
  const expSec = Math.floor(now.getTime() / 1000) + ttlMinutes * 60;
  const exp = expSec.toString(36);
  return { token: `a_${lessonId}_${exp}_${sign(key, lessonId, exp)}`, expiresAt: new Date(expSec * 1000) };
}

export function verifyQrToken(key: Buffer, token: string, now = new Date()): QrCheck {
  const m = TOKEN_RE.exec(token);
  if (!m) return { ok: false, reason: 'invalid' };
  const [, lessonId, exp, sig] = m as unknown as [string, string, string, string];
  const expected = sign(key, lessonId, exp);
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return { ok: false, reason: 'invalid' };
  const expiresAt = new Date(parseInt(exp, 36) * 1000);
  if (expiresAt.getTime() <= now.getTime()) return { ok: false, reason: 'expired' };
  return { ok: true, lessonId, expiresAt };
}
