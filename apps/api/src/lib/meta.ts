import crypto from 'node:crypto';
import { env } from '../config/env';
import { logger } from './logger';
import { prisma } from './prisma';
import { registerChannelSender } from './conversations';

/**
 * Instagram through the Meta Graph API (Instagram business account + its Facebook page).
 * The META_* values are entered in CRM → Settings → Integrations (lib/system-settings.ts puts them
 * into env; the Railway variables of the same name still work as a fallback). The database keeps the
 * connection status (IntegrationAccount, provider META): token expiry, last error, warnings sent.
 */
export function metaConfigured(): boolean {
  return Boolean(env.META_PAGE_ACCESS_TOKEN && env.INSTAGRAM_BUSINESS_ID);
}

export function metaWebhookConfigured(): boolean {
  return Boolean(env.META_APP_SECRET && env.META_WEBHOOK_VERIFY_TOKEN);
}

let orgCache: { id: string | null; at: number } | null = null;

/** The centre that owns the Instagram account: META_ORG_SLUG, else SITE_ORG_SLUG. Cached 5 min. */
export async function metaOrganizationId(): Promise<string | null> {
  const slug = env.META_ORG_SLUG ?? env.SITE_ORG_SLUG;
  if (!slug) return null;
  if (orgCache && Date.now() - orgCache.at < 5 * 60_000) return orgCache.id;
  const org = await prisma.organization.findUnique({ where: { slug }, select: { id: true, deletedAt: true } });
  orgCache = { id: org && !org.deletedAt ? org.id : null, at: Date.now() };
  return orgCache.id;
}

/** X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(raw body, app secret). Constant-time compare. */
export function validMetaSignature(raw: Buffer | undefined, header: string | undefined): boolean {
  if (!raw || !header || !env.META_APP_SECRET) return false;
  const expected = `sha256=${crypto.createHmac('sha256', env.META_APP_SECRET).update(raw).digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export class MetaError extends Error {
  constructor(message: string, public readonly code?: number, public readonly subcode?: number) {
    super(message);
  }
}

/** One Graph API call with the page token. Throws MetaError with Meta's own message. */
export async function graph<T = Record<string, unknown>>(
  path: string,
  opts: { method?: 'GET' | 'POST' | 'DELETE'; params?: Record<string, string | undefined>; body?: Record<string, unknown>; token?: string } = {}
): Promise<T> {
  const token = opts.token ?? env.META_PAGE_ACCESS_TOKEN;
  if (!token) throw new MetaError('Instagram is not connected (META_PAGE_ACCESS_TOKEN)');
  const url = new URL(`${(env.META_GRAPH_ROOT ?? 'https://graph.facebook.com/v21.0').replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`);
  for (const [k, v] of Object.entries(opts.params ?? {})) if (v !== undefined) url.searchParams.set(k, v);
  url.searchParams.set('access_token', token);
  const res = await fetch(url, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; error_subcode?: number } } & T;
  if (!res.ok || json.error) {
    throw new MetaError(json.error?.message ?? `Graph API HTTP ${res.status}`, json.error?.code, json.error?.error_subcode);
  }
  return json;
}

/** Name / @username of an Instagram user who wrote to us (best effort). */
export async function igProfile(igsid: string): Promise<{ name?: string; username?: string }> {
  try {
    return await graph<{ name?: string; username?: string }>(igsid, { params: { fields: 'name,username' } });
  } catch {
    return {};
  }
}

const messagesPath = () => `${env.META_PAGE_ID ?? 'me'}/messages`;

/** Direct message to an Instagram user (allowed within 24 h of their last message). */
export async function sendInstagramDm(recipientId: string, text: string): Promise<string | undefined> {
  const r = await graph<{ message_id?: string }>(messagesPath(), { body: { recipient: { id: recipientId }, message: { text } } });
  return r.message_id;
}

/** "Private reply": a DM to the author of a comment (once per comment, within 7 days). */
export async function privateReplyToComment(commentId: string, text: string): Promise<string | undefined> {
  const r = await graph<{ message_id?: string }>(messagesPath(), { body: { recipient: { comment_id: commentId }, message: { text } } });
  return r.message_id;
}

/** Public answer under a comment. */
export async function replyToComment(commentId: string, text: string): Promise<string | undefined> {
  const r = await graph<{ id?: string }>(`${commentId}/replies`, { body: { message: text } });
  return r.id;
}

// Staff replies from the CRM inbox (lib/conversations.ts).
registerChannelSender('INSTAGRAM_DM', async (conv, text) => {
  try {
    return { ok: true, externalId: await sendInstagramDm(conv.externalId, text) };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
});
registerChannelSender('INSTAGRAM_COMMENT', async (conv, text) => {
  try {
    return { ok: true, externalId: await replyToComment(conv.externalId, text) };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
});

// ─────────────── token watch ───────────────

const WARN_DAYS = 7;

export interface MetaStatus {
  configured: boolean;
  webhook: boolean;
  status: string;
  igUsername: string | null;
  expiresAt: Date | null;
  lastError: string | null;
  lastCheckedAt: Date | null;
}

/**
 * Checks the page token (debug_token with the app token) and the Instagram account, stores
 * the result and warns the Admins once a day when the token is invalid or expires within 7 days.
 */
export async function checkMetaToken(): Promise<MetaStatus | null> {
  const orgId = await metaOrganizationId();
  if (!orgId) return null;
  const now = new Date();
  let status = 'OK';
  let lastError: string | null = null;
  let expiresAt: Date | null = null;
  let igUsername: string | null = null;
  if (!metaConfigured()) {
    status = 'OFF';
  } else {
    try {
      if (env.META_APP_ID && env.META_APP_SECRET) {
        const dbg = await graph<{ data?: { is_valid?: boolean; expires_at?: number; data_access_expires_at?: number; error?: { message?: string } } }>('debug_token', {
          params: { input_token: env.META_PAGE_ACCESS_TOKEN },
          token: `${env.META_APP_ID}|${env.META_APP_SECRET}`,
        });
        if (dbg.data?.is_valid === false) throw new MetaError(dbg.data.error?.message ?? 'Token is not valid');
        const exp = dbg.data?.expires_at || dbg.data?.data_access_expires_at || 0;
        expiresAt = exp ? new Date(exp * 1000) : null;
      }
      const ig = await graph<{ username?: string }>(env.INSTAGRAM_BUSINESS_ID!, { params: { fields: 'username' } });
      igUsername = ig.username ?? null;
      if (expiresAt && expiresAt.getTime() - now.getTime() < WARN_DAYS * 864e5) status = 'WARNING';
    } catch (err) {
      status = 'ERROR';
      lastError = (err as Error).message.slice(0, 500);
    }
  }
  const prev = await prisma.integrationAccount.findUnique({ where: { organizationId_provider: { organizationId: orgId, provider: 'META' } } });
  const shouldWarn = (status === 'ERROR' || status === 'WARNING') && (!prev?.warnedAt || now.getTime() - prev.warnedAt.getTime() > 20 * 3600_000);
  const row = await prisma.integrationAccount.upsert({
    where: { organizationId_provider: { organizationId: orgId, provider: 'META' } },
    create: { organizationId: orgId, provider: 'META', pageId: env.META_PAGE_ID ?? null, igBusinessId: env.INSTAGRAM_BUSINESS_ID ?? null, igUsername, expiresAt, status, lastError, lastCheckedAt: now, warnedAt: shouldWarn ? now : null },
    update: { pageId: env.META_PAGE_ID ?? null, igBusinessId: env.INSTAGRAM_BUSINESS_ID ?? null, igUsername: igUsername ?? undefined, expiresAt, status, lastError, lastCheckedAt: now, ...(shouldWarn ? { warnedAt: now } : {}) },
  });
  if (shouldWarn) {
    const { notifyOrgRoles } = await import('./notifications');
    const { Role, NotificationType } = await import('@edu-crm/shared');
    await notifyOrgRoles(orgId, [Role.MANAGER, Role.ORG_ADMIN], {
      type: NotificationType.SYSTEM,
      title: status === 'ERROR' ? 'Instagram ulanishida xato' : 'Instagram tokeni tugayapti',
      message:
        status === 'ERROR'
          ? `Instagram API: ${lastError}. Sozlamalar → Integratsiyalar bo'limida Page access token ni yangilang.`
          : `Instagram tokeni ${expiresAt?.toISOString().slice(0, 10)} da tugaydi. Yangi token oling va Sozlamalar → Integratsiyalar bo'limida almashtiring.`,
    }).catch((err: unknown) => logger.error({ err }, 'Meta token warning failed'));
  }
  return {
    configured: metaConfigured(),
    webhook: metaWebhookConfigured(),
    status: row.status,
    igUsername: row.igUsername,
    expiresAt: row.expiresAt,
    lastError: row.lastError,
    lastCheckedAt: row.lastCheckedAt,
  };
}
