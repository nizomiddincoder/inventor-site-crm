import { createDecipheriv, createHash } from 'node:crypto';
import { coerceSystemSetting, SYSTEM_SETTINGS, systemSettingDef, type SystemSettingDef } from '@edu-crm/shared';
import { env } from './config';
import { logger, prisma } from './db';

/**
 * Settings saved in CRM → Settings → Integrations (table SystemSetting) override the bot's
 * environment variables of the same name. Same approach as the API
 * (apps/api/src/lib/system-settings.ts): the value is written over `env.X`, the original
 * environment value is remembered so a deleted row falls back to it. Called by the bot
 * manager's sync loop (every BOT_SYNC_SECONDS), so a change in the CRM reaches the bot within
 * about half a minute without a restart.
 */

const mutableEnv = env as unknown as Record<string, unknown>;
const baseline = new Map<string, unknown>();

function secret(): string | undefined {
  return env.BOT_TOKEN_KEY?.trim() || env.PASSWORD_VAULT_KEY?.trim() || env.JWT_SECRET;
}

function decrypt(stored: string): string | null {
  const s = secret();
  const [v, iv, tag, ct] = stored.split(':');
  if (!s || v !== 'v1' || !iv || !tag || !ct) return null;
  try {
    const key = createHash('sha256').update(`edu-crm:system-setting:v1:${s}`).digest();
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** A secret another table stores in the same format (e.g. the centre's AI key). */
export const decryptStoredSetting = decrypt;

function apply(def: SystemSettingDef, value: string | null): void {
  if (!baseline.has(def.key)) baseline.set(def.key, mutableEnv[def.key]);
  if (value === null) {
    const original = baseline.get(def.key);
    if (original === undefined) delete mutableEnv[def.key];
    else mutableEnv[def.key] = original;
    return;
  }
  mutableEnv[def.key] = coerceSystemSetting(def, value);
}

/** Never throws: before the migration has run the table is missing and the environment keeps working. */
export async function loadSystemSettings(): Promise<void> {
  try {
    const rows = await prisma.systemSetting.findMany();
    const seen = new Set<string>();
    for (const row of rows) {
      const def = systemSettingDef(row.key);
      if (!def) continue;
      const plain = row.secret ? decrypt(row.value) : row.value;
      if (plain === null) continue;
      seen.add(row.key);
      apply(def, plain);
    }
    for (const def of SYSTEM_SETTINGS) {
      if (!seen.has(def.key) && baseline.has(def.key)) apply(def, null);
    }
  } catch (err) {
    logger.debug({ err: (err as Error).message }, 'system settings not loaded');
  }
}
