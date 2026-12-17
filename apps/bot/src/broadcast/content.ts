import type { Api } from 'grammy';
import type { Message, MessageEntity } from 'grammy/types';

/**
 * What an announcement contains. We store text/caption + formatting entities
 * + file_id instead of forwarding the admin's message, so the admin may
 * delete their original and scheduled sends survive restarts.
 */
export type BroadcastContentType = 'TEXT' | 'PHOTO' | 'VIDEO';

export interface BroadcastContentData {
  type: BroadcastContentType;
  text?: string | null;
  entities?: MessageEntity[] | null;
  fileId?: string | null;
}

/** Text / photo / video (with optional caption). Anything else → null. */
export function contentFromMessage(msg: Message): BroadcastContentData | null {
  if (msg.photo?.length) {
    const largest = msg.photo[msg.photo.length - 1]!;
    return { type: 'PHOTO', fileId: largest.file_id, text: msg.caption ?? null, entities: msg.caption_entities ?? null };
  }
  if (msg.video) {
    return { type: 'VIDEO', fileId: msg.video.file_id, text: msg.caption ?? null, entities: msg.caption_entities ?? null };
  }
  if (typeof msg.text === 'string' && msg.text.trim() && !msg.text.startsWith('/')) {
    return { type: 'TEXT', text: msg.text, entities: msg.entities ?? null };
  }
  return null;
}

/** Send the announcement exactly as the admin wrote it (formatting kept via entities). */
export async function sendContent(api: Api, chatId: number | string, c: BroadcastContentData): Promise<void> {
  const entities = c.entities ?? undefined;
  switch (c.type) {
    case 'PHOTO':
      await api.sendPhoto(chatId, c.fileId!, { caption: c.text ?? undefined, caption_entities: entities });
      return;
    case 'VIDEO':
      await api.sendVideo(chatId, c.fileId!, { caption: c.text ?? undefined, caption_entities: entities });
      return;
    default:
      await api.sendMessage(chatId, c.text ?? '', { entities, link_preview_options: { is_disabled: false } });
  }
}

export interface SendFailure {
  /** Telegram asked us to slow down — retry after this many seconds. */
  retryAfterSec?: number;
  /** No point retrying (blocked, chat gone, bad request). */
  permanent: boolean;
  reason: 'blocked' | 'not_found' | 'rate_limited' | 'network' | 'error';
  description: string;
}

/** Classify a send error (grammY GrammyError / HttpError, duck-typed so tests can fake it). */
export function classifySendError(err: unknown): SendFailure {
  const e = err as { error_code?: number; description?: string; parameters?: { retry_after?: number }; message?: string };
  const description = String(e?.description ?? e?.message ?? err);
  if (e?.error_code === 429) {
    return { retryAfterSec: e.parameters?.retry_after ?? 1, permanent: false, reason: 'rate_limited', description };
  }
  if (e?.error_code === 403) return { permanent: true, reason: 'blocked', description };
  if (e?.error_code === 400 && /chat not found|user not found|PEER_ID_INVALID/i.test(description)) {
    return { permanent: true, reason: 'not_found', description };
  }
  if (typeof e?.error_code === 'number') return { permanent: true, reason: 'error', description };
  return { permanent: false, reason: 'network', description };
}
