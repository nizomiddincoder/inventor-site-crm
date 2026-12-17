import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { env } from '../config/env';

/**
 * Per-centre Telegram bot tokens (Organization.botToken) are stored encrypted
 * with AES-256-GCM and never sent back to any client.
 *
 * Key: BOT_TOKEN_KEY, else PASSWORD_VAULT_KEY, else derived from JWT_SECRET —
 * always with its own label, so it differs from the password vault key.
 * Changing the key makes stored tokens unreadable: the centre then re-enters it.
 */
function key(): Buffer {
  const secret = process.env.BOT_TOKEN_KEY?.trim() || process.env.PASSWORD_VAULT_KEY?.trim() || env.JWT_SECRET;
  return createHash('sha256').update(`edu-crm:bot-token:v1:${secret}`).digest();
}

export function encryptBotToken(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `v1:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${ct.toString('base64')}`;
}

export function decryptBotToken(stored: string | null | undefined): string | null {
  if (!stored) return null;
  const [v, iv, tag, ct] = stored.split(':');
  if (v !== 'v1' || !iv || !tag || !ct) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** BotFather token shape: "<bot id>:<secret>". */
export const BOT_TOKEN_RE = /^(\d{5,15}):[A-Za-z0-9_-]{30,64}$/;

export interface BotIdentity {
  id: string;
  username: string;
  firstName: string;
}

export type BotCheck = { ok: true; bot: BotIdentity } | { ok: false; reason: 'INVALID_TOKEN' | 'NOT_A_BOT' | 'UNREACHABLE' };

/** Ask Telegram who this token belongs to (getMe). Never throws; 8s timeout. */
export async function checkBotToken(token: string): Promise<BotCheck> {
  const root = (env.TELEGRAM_API_ROOT ?? 'https://api.telegram.org').replace(/\/+$/, '');
  try {
    const res = await fetch(`${root}/bot${token}/getMe`, { signal: AbortSignal.timeout(8000) });
    if (res.status === 401 || res.status === 404) return { ok: false, reason: 'INVALID_TOKEN' };
    const body = (await res.json().catch(() => null)) as
      | { ok?: boolean; result?: { id?: number; is_bot?: boolean; username?: string; first_name?: string } }
      | null;
    if (!res.ok || !body?.ok || !body.result?.id) return { ok: false, reason: 'UNREACHABLE' };
    if (!body.result.is_bot || !body.result.username) return { ok: false, reason: 'NOT_A_BOT' };
    return {
      ok: true,
      bot: { id: String(body.result.id), username: body.result.username, firstName: body.result.first_name ?? body.result.username },
    };
  } catch {
    return { ok: false, reason: 'UNREACHABLE' };
  }
}

/** Organization row without secrets — use for every API response that returns the org. */
export function publicOrganization<T extends { botToken?: string | null }>(org: T): Omit<T, 'botToken'> {
  const { botToken: _secret, ...rest } = org;
  return rest;
}
