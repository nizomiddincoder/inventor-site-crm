import { createDecipheriv, createHash, createHmac } from 'node:crypto';
import { env } from './config';

/**
 * Centre bot tokens are encrypted by the API (apps/api/src/lib/bot-token.ts) —
 * same key derivation here: BOT_TOKEN_KEY, else PASSWORD_VAULT_KEY, else JWT_SECRET.
 */
function secret(): string | undefined {
  return env.BOT_TOKEN_KEY?.trim() || env.PASSWORD_VAULT_KEY?.trim() || env.JWT_SECRET;
}

export function canDecryptBotTokens(): boolean {
  return Boolean(secret());
}

export function decryptBotToken(stored: string | null | undefined): string | null {
  const s = secret();
  if (!stored || !s) return null;
  const [v, iv, tag, ct] = stored.split(':');
  if (v !== 'v1' || !iv || !tag || !ct) return null;
  try {
    const key = createHash('sha256').update(`edu-crm:bot-token:v1:${s}`).digest();
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** Bot id = the number before ":" in the token. */
export function botIdOf(token: string): string {
  return token.split(':')[0] ?? '';
}

/**
 * Per-bot webhook secret (Telegram sends it back in X-Telegram-Bot-Api-Secret-Token).
 * Derived from the bot token itself, so nobody without the token can forge updates.
 */
export function webhookSecretFor(token: string): string {
  return createHmac('sha256', 'edu-crm:webhook:v1').update(token).digest('hex').slice(0, 48);
}
