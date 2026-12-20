import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import {
  coerceSystemSetting,
  SYSTEM_SETTINGS,
  systemSettingDef,
  validateSystemSetting,
  type SystemSettingDef,
} from '@edu-crm/shared';
import { env } from '../config/env';
import { logger } from './logger';
import { prisma } from './prisma';

/**
 * Integration settings kept in the database (model SystemSetting) instead of Railway Variables.
 *
 * The services read `env.X` everywhere, so instead of touching every call site the database
 * value is written over `env.X` (and the original environment value is remembered, so deleting
 * the row falls back to it). Secrets are AES-256-GCM encrypted at rest with a key derived from
 * BOT_TOKEN_KEY / PASSWORD_VAULT_KEY / JWT_SECRET (own label) — see lib/bot-token.ts.
 * The bot service applies the same rows to its own `env` (apps/bot/src/system-settings.ts).
 */

const mutableEnv = env as unknown as Record<string, unknown>;

/** What the environment held before any database value was applied. */
const baseline = new Map<string, unknown>();
const secretKeys = new Set(SYSTEM_SETTINGS.filter((s) => s.kind === 'secret').map((s) => s.key));

function cipherKey(): Buffer {
  const secret = process.env.BOT_TOKEN_KEY?.trim() || process.env.PASSWORD_VAULT_KEY?.trim() || env.JWT_SECRET;
  return createHash('sha256').update(`edu-crm:system-setting:v1:${secret}`).digest();
}

export function encryptSetting(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', cipherKey(), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `v1:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${ct.toString('base64')}`;
}

export function decryptSetting(stored: string | null | undefined): string | null {
  if (!stored) return null;
  const [v, iv, tag, ct] = stored.split(':');
  if (v !== 'v1' || !iv || !tag || !ct) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', cipherKey(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

function remember(key: string): void {
  if (!baseline.has(key)) baseline.set(key, mutableEnv[key]);
}

/** Put one database value (or, for null, the original environment value) into `env`. */
function applyToEnv(def: SystemSettingDef, value: string | null): void {
  remember(def.key);
  if (value === null) {
    const original = baseline.get(def.key);
    if (original === undefined) delete mutableEnv[def.key];
    else mutableEnv[def.key] = original;
    return;
  }
  mutableEnv[def.key] = coerceSystemSetting(def, value);
}

/** Reads every stored setting and applies it. Never throws (a broken row is skipped and logged). */
export async function loadSystemSettings(): Promise<number> {
  const rows = await prisma.systemSetting.findMany();
  const seen = new Set<string>();
  let applied = 0;
  for (const row of rows) {
    const def = systemSettingDef(row.key);
    if (!def) continue;
    const plain = row.secret ? decryptSetting(row.value) : row.value;
    if (plain === null) {
      logger.warn({ key: row.key }, 'System setting cannot be decrypted (key changed?) — enter it again in Settings → Integrations');
      continue;
    }
    seen.add(row.key);
    applyToEnv(def, plain);
    applied++;
  }
  // A row deleted elsewhere → back to the environment value.
  for (const def of SYSTEM_SETTINGS) {
    if (!seen.has(def.key) && baseline.has(def.key)) applyToEnv(def, null);
  }
  return applied;
}

/** Start-up load + a refresh every minute (a second API instance or a manual DB edit is picked up). */
export async function startSystemSettings(): Promise<void> {
  try {
    const n = await loadSystemSettings();
    if (n) logger.info({ count: n }, 'System settings loaded from the database');
  } catch (err) {
    // The table may not exist yet while migrations are still running — the environment values keep working.
    logger.warn({ err: (err as Error).message }, 'System settings not loaded — using environment variables');
  }
  const timer = setInterval(() => void loadSystemSettings().catch(() => undefined), 60_000);
  timer.unref?.();
}

export type SettingSource = 'db' | 'env' | 'default' | 'none';

export interface SettingState {
  key: string;
  source: SettingSource;
  /** Non-secret: the value in force. Secret: null (write-only) unless it is revealable and `reveal` was asked for. */
  value: string | null;
  /** Secret: a value exists (database or environment). */
  hasValue: boolean;
}

function envValueOf(key: string): string | null {
  const v = baseline.has(key) ? baseline.get(key) : mutableEnv[key];
  const fromProcess = process.env[key]?.trim();
  if (v !== undefined && v !== null && String(v) !== '') return String(v);
  return fromProcess ? fromProcess : null;
}

export async function listSystemSettings(): Promise<SettingState[]> {
  const rows = new Map((await prisma.systemSetting.findMany({ select: { key: true } })).map((r) => [r.key, true]));
  return SYSTEM_SETTINGS.map((def) => {
    const inDb = rows.has(def.key);
    const fromEnv = envValueOf(def.key);
    const source: SettingSource = inDb ? 'db' : fromEnv ? 'env' : def.default ? 'default' : 'none';
    const secret = def.kind === 'secret';
    const current = mutableEnv[def.key];
    const shown = current === undefined || current === null ? (def.default ?? null) : String(current);
    return {
      key: def.key,
      source,
      value: secret ? null : shown,
      hasValue: secret ? inDb || Boolean(fromEnv) : shown !== null && shown !== '',
    };
  });
}

/** The plain value of a revealable secret (webhook secrets) — null when unset or not revealable. */
export async function revealSystemSetting(key: string): Promise<string | null> {
  const def = systemSettingDef(key);
  if (!def || def.kind !== 'secret' || !def.revealable) return null;
  const v = mutableEnv[key];
  return typeof v === 'string' && v ? v : null;
}

export class SystemSettingError extends Error {}

export async function setSystemSetting(key: string, raw: unknown, userId: string | null): Promise<void> {
  const def = systemSettingDef(key);
  if (!def) throw new SystemSettingError('Noma’lum sozlama');
  const check = validateSystemSetting(def, raw);
  if (!check.ok) throw new SystemSettingError(check.error);
  const secret = secretKeys.has(key);
  const stored = secret ? encryptSetting(check.value) : check.value;
  await prisma.systemSetting.upsert({
    where: { key },
    create: { key, value: stored, secret, updatedById: userId },
    update: { value: stored, secret, updatedById: userId },
  });
  applyToEnv(def, check.value);
}

export async function clearSystemSetting(key: string): Promise<void> {
  const def = systemSettingDef(key);
  if (!def) throw new SystemSettingError('Noma’lum sozlama');
  await prisma.systemSetting.deleteMany({ where: { key } });
  applyToEnv(def, null);
}

/** Random secret for the "generate" button (webhook secrets). 64 hex chars. */
export function generateSecret(): string {
  return randomBytes(32).toString('hex');
}
