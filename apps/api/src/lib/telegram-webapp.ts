import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env';
import { prisma } from './prisma';
import { decryptBotToken } from './bot-token';

/**
 * Telegram Mini App sign-in: the page opened from a centre's bot receives
 * `initData`, signed by Telegram with that bot's token
 * (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app).
 */

export interface WebAppUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}

export type InitDataCheck =
  | { ok: true; user: WebAppUser; authDate: Date }
  | { ok: false; reason: 'BAD_SIGNATURE' | 'EXPIRED' | 'NO_USER' };

/** Validate `initData` with the bot token. `maxAgeSec`: how old a signature may be. */
export function verifyInitData(initData: string, botToken: string, maxAgeSec = 24 * 60 * 60, now = Date.now()): InitDataCheck {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return { ok: false, reason: 'BAD_SIGNATURE' };
  params.delete('hash');
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(dataCheckString).digest();
  const given = Buffer.from(hash, 'hex');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, reason: 'BAD_SIGNATURE' };

  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || now / 1000 - authDate > maxAgeSec) return { ok: false, reason: 'EXPIRED' };

  let user: WebAppUser | null = null;
  try {
    user = JSON.parse(params.get('user') ?? 'null') as WebAppUser | null;
  } catch {
    user = null;
  }
  if (!user || typeof user.id !== 'number') return { ok: false, reason: 'NO_USER' };
  return { ok: true, user, authDate: new Date(authDate * 1000) };
}

/** Which centre a bot (by its Telegram id) belongs to, with its token. */
export async function botOwner(botId: string): Promise<{ organizationId: string; token: string } | null> {
  const org = await prisma.organization.findFirst({
    where: { botTelegramId: botId, deletedAt: null, botStatus: { not: 'NONE' } },
    select: { id: true, botToken: true },
  });
  if (org) {
    const token = decryptBotToken(org.botToken);
    return token ? { organizationId: org.id, token } : null;
  }
  // Legacy BOT_TOKEN + BOT_ORG_SLUG bot.
  if (env.BOT_TOKEN && env.BOT_ORG_SLUG && env.BOT_TOKEN.split(':')[0] === botId) {
    const legacy = await prisma.organization.findFirst({ where: { slug: env.BOT_ORG_SLUG, deletedAt: null }, select: { id: true } });
    if (legacy) return { organizationId: legacy.id, token: env.BOT_TOKEN };
  }
  return null;
}
