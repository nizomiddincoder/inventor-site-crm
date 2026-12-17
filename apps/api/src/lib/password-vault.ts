import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { env } from '../config/env';

/**
 * Passwords that an admin issues to staff (create user, reset password, teacher
 * login…) are kept — besides the bcrypt hash used for login — encrypted with
 * AES-256-GCM so the Super admin (`users.passwords`) can look them up later.
 *
 * Key: PASSWORD_VAULT_KEY, otherwise derived from JWT_SECRET. Changing the key
 * makes old values unreadable (decrypt → null): the admin then resets the password.
 * A password the user sets themselves (Settings → Account) is never stored here.
 */
function key(): Buffer {
  const secret = process.env.PASSWORD_VAULT_KEY?.trim() || env.JWT_SECRET;
  return createHash('sha256').update(`edu-crm:password-vault:v1:${secret}`).digest();
}

export function encryptPassword(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${ct.toString('base64')}`;
}

export function decryptPassword(stored: string | null | undefined): string | null {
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
