import type { Post, PostDelivery } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from './prisma';
import { logger } from './logger';
import { orgBotToken, telegramApiRoot, tgEscape } from './telegram';
import { revalidateSite } from './site-revalidate';
import { graph, metaConfigured, metaOrganizationId } from './meta';

/**
 * Content publishing: one post (CRM «Kontent» / «Sayt → Yangiliklar») goes to the site,
 * the Telegram channel and Instagram. Scheduled posts go live at publishAt; every external
 * channel gets a PostDelivery row (status, link, error, attempts) and failed ones are retried
 * three times, 10 minutes apart. Runs every minute (server.ts) and right after a publish.
 */
const MAX_ATTEMPTS = 3;
const RETRY_AFTER_MS = 10 * 60_000;
const LOCK_MS = 10 * 60_000;

/** Plain text of the sanitized post HTML (Telegram caption / Instagram caption). */
export function postPlainText(html: string): string {
  return html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cut(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
}

/** Public absolute URL of an image (/uploads/… → SITE_URL or CRM_PUBLIC_URL). Null when not reachable from outside. */
export function publicMediaUrl(src: string | null | undefined): string | null {
  if (!src) return null;
  if (/^https:\/\//i.test(src)) return src;
  const base = env.SITE_URL ?? env.CRM_PUBLIC_URL;
  if (!base || !src.startsWith('/')) return null;
  return `${base.replace(/\/+$/, '')}${src}`;
}

async function postUrl(post: Post): Promise<string | null> {
  if (!post.channels.includes('SITE') || !env.SITE_URL || !env.SITE_ORG_SLUG) return null;
  const org = await prisma.organization.findUnique({ where: { id: post.organizationId }, select: { slug: true } });
  return org?.slug === env.SITE_ORG_SLUG ? `${env.SITE_URL.replace(/\/+$/, '')}/yangiliklar/${post.slug}` : null;
}

/** Creates the missing delivery rows of a published post (SITE needs none). */
export async function queueDeliveries(postId: string): Promise<void> {
  const post = await prisma.post.findUnique({ where: { id: postId } });
  if (!post || post.status !== 'PUBLISHED' || post.deletedAt) return;
  for (const channel of post.channels.filter((c) => c === 'TELEGRAM' || c === 'INSTAGRAM')) {
    await prisma.postDelivery.upsert({
      where: { postId_channel: { postId, channel } },
      create: { postId, channel },
      update: {},
    });
  }
}

// ─────────────── Telegram channel ───────────────

async function telegramTarget(post: Post): Promise<string | null> {
  if (post.telegramChannelId) {
    const ch = await prisma.broadcastChannel.findFirst({ where: { id: post.telegramChannelId, organizationId: post.organizationId } });
    if (ch) return ch.chatId.toString();
  }
  const first = await prisma.broadcastChannel.findFirst({
    where: { organizationId: post.organizationId, active: true, type: 'channel' },
    orderBy: { createdAt: 'asc' },
  });
  return first?.chatId.toString() ?? env.TELEGRAM_CHANNEL_ID ?? null;
}

async function tgCall<T>(token: string, method: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${telegramApiRoot()}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
  if (!res.ok || !json.ok) throw new Error(json.description ?? `Telegram HTTP ${res.status}`);
  return json.result as T;
}

async function deliverTelegram(post: Post): Promise<{ externalId?: string; url?: string | null }> {
  const token = await orgBotToken(post.organizationId);
  if (!token) throw new Error('The centre has no Telegram bot');
  const chatId = await telegramTarget(post);
  if (!chatId) throw new Error('No Telegram channel: add the bot to the channel as admin (or set TELEGRAM_CHANNEL_ID)');
  const link = await postUrl(post);
  const head = `<b>${tgEscape(post.title)}</b>`;
  const tail = link ? `\n\n<a href="${tgEscape(link)}">Batafsil →</a>` : '';
  const plain = postPlainText(post.excerpt || post.body);
  const image = publicMediaUrl(post.images[0]);
  let messageId: number;
  if (image) {
    const caption = `${head}\n\n${tgEscape(cut(plain, 1024 - post.title.length - 80))}${tail}`;
    messageId = (await tgCall<{ message_id: number }>(token, 'sendPhoto', { chat_id: chatId, photo: image, caption, parse_mode: 'HTML' })).message_id;
  } else {
    const text = `${head}\n\n${tgEscape(cut(plain, 3800))}${tail}`;
    messageId = (await tgCall<{ message_id: number }>(token, 'sendMessage', { chat_id: chatId, text, parse_mode: 'HTML' })).message_id;
  }
  const url = chatId.startsWith('@') ? `https://t.me/${chatId.slice(1)}/${messageId}` : chatId.startsWith('-100') ? `https://t.me/c/${chatId.slice(4)}/${messageId}` : null;
  return { externalId: String(messageId), url };
}

// ─────────────── Instagram (Content Publishing API) ───────────────

async function deliverInstagram(post: Post, delivery: PostDelivery): Promise<{ externalId?: string; url?: string | null; pending?: string }> {
  if (!metaConfigured()) throw new Error('Instagram is not connected (META_PAGE_ACCESS_TOKEN, INSTAGRAM_BUSINESS_ID)');
  if ((await metaOrganizationId()) !== post.organizationId) throw new Error('Instagram is connected to another centre');
  const ig = env.INSTAGRAM_BUSINESS_ID!;
  const link = await postUrl(post);
  const caption = cut(`${post.title}\n\n${postPlainText(post.excerpt || post.body)}${link ? `\n\n${link}` : ''}`, 2200);
  const type = post.instagramMediaType ?? (post.videoUrl ? 'REELS' : post.images.length > 1 ? 'CAROUSEL' : 'IMAGE');

  // A Reels container is processed by Instagram asynchronously: its id is kept between runs.
  let containerId = delivery.externalId?.startsWith('container:') ? delivery.externalId.slice(10) : null;
  if (!containerId) {
    if (type === 'REELS') {
      const video = publicMediaUrl(post.videoUrl);
      if (!video) throw new Error('Reels needs a public video URL (https)');
      containerId = (await graph<{ id: string }>(`${ig}/media`, { body: { media_type: 'REELS', video_url: video, caption } })).id;
    } else {
      const images = post.images.map(publicMediaUrl).filter((u): u is string => Boolean(u));
      if (!images.length) throw new Error('Instagram needs at least one image with a public URL (SITE_URL)');
      if (type === 'CAROUSEL' && images.length > 1) {
        const children: string[] = [];
        for (const image of images.slice(0, 10)) {
          children.push((await graph<{ id: string }>(`${ig}/media`, { body: { image_url: image, is_carousel_item: true } })).id);
        }
        containerId = (await graph<{ id: string }>(`${ig}/media`, { body: { media_type: 'CAROUSEL', children: children.join(','), caption } })).id;
      } else {
        containerId = (await graph<{ id: string }>(`${ig}/media`, { body: { image_url: images[0], caption } })).id;
      }
    }
  }
  const state = await graph<{ status_code?: string; status?: string }>(containerId, { params: { fields: 'status_code,status' } });
  if (state.status_code === 'ERROR' || state.status_code === 'EXPIRED') throw new Error(`Instagram could not process the media: ${state.status ?? state.status_code}`);
  if (state.status_code && state.status_code !== 'FINISHED') return { pending: `container:${containerId}` };
  const mediaId = (await graph<{ id: string }>(`${ig}/media_publish`, { body: { creation_id: containerId } })).id;
  const permalink = await graph<{ permalink?: string }>(mediaId, { params: { fields: 'permalink' } }).catch(() => ({ permalink: undefined }));
  return { externalId: mediaId, url: permalink.permalink ?? null };
}

// ─────────────── the loop ───────────────

async function deliver(d: PostDelivery & { post: Post }): Promise<void> {
  try {
    const r = d.channel === 'TELEGRAM' ? await deliverTelegram(d.post) : await deliverInstagram(d.post, d);
    if ('pending' in r && r.pending) {
      // processing on Instagram's side: check again on the next run (not counted as an attempt)
      await prisma.postDelivery.update({ where: { id: d.id }, data: { status: 'PENDING', externalId: r.pending, lockedAt: null, attempts: { decrement: 1 } } });
      return;
    }
    await prisma.postDelivery.update({
      where: { id: d.id },
      data: { status: 'SENT', externalId: r.externalId ?? null, url: r.url ?? null, error: null, sentAt: new Date(), lockedAt: null },
    });
  } catch (err) {
    const error = (err as Error).message.slice(0, 500);
    logger.warn({ postId: d.postId, channel: d.channel, error }, 'Post delivery failed');
    await prisma.postDelivery.update({ where: { id: d.id }, data: { status: 'FAILED', error, lockedAt: null } });
  }
}

let running: Promise<void> | null = null;

/** Publishes due scheduled posts and sends pending deliveries. Never runs twice at once in one process. */
export function runPublisher(): Promise<void> {
  if (!running) {
    running = (async () => {
      const now = new Date();
      const due = await prisma.post.findMany({
        where: { status: 'SCHEDULED', publishAt: { lte: now }, deletedAt: null },
        select: { id: true, organizationId: true, slug: true },
        take: 50,
      });
      for (const p of due) {
        const n = await prisma.post.updateMany({ where: { id: p.id, status: 'SCHEDULED' }, data: { status: 'PUBLISHED', publishedAt: now } });
        if (n.count) {
          revalidateSite(p.organizationId, [`post:${p.slug}`]);
          await queueDeliveries(p.id);
        }
      }

      const candidates = await prisma.postDelivery.findMany({
        where: {
          post: { status: 'PUBLISHED', deletedAt: null },
          attempts: { lt: MAX_ATTEMPTS },
          OR: [
            { status: 'PENDING' },
            { status: 'FAILED', updatedAt: { lt: new Date(now.getTime() - RETRY_AFTER_MS) } },
            { status: 'SENDING', lockedAt: { lt: new Date(now.getTime() - LOCK_MS) } },
          ],
        },
        include: { post: true },
        orderBy: { createdAt: 'asc' },
        take: 20,
      });
      for (const d of candidates) {
        // claim (several API instances may run the loop)
        const claimed = await prisma.postDelivery.updateMany({
          where: { id: d.id, status: d.status, updatedAt: d.updatedAt },
          data: { status: 'SENDING', lockedAt: new Date(), attempts: { increment: 1 } },
        });
        if (claimed.count) await deliver(d);
      }
    })()
      .catch((err) => logger.error({ err }, 'Post publisher failed'))
      .finally(() => {
        running = null;
      });
  }
  return running;
}
