import { AppError } from '../../lib/errors';
import { telegramApiRoot } from '../../lib/telegram';

/** What the admin typed to name a channel or group. */
export type ChatRef = { kind: 'id'; chat: string } | { kind: 'username'; chat: string };

/**
 * "-1001234567890", "1234567890", "@name", "t.me/name", "https://t.me/name",
 * "t.me/c/1234567890/5" (a message link of a private channel).
 * Private invite links (t.me/+xxxx) carry no chat id the Bot API can use: null.
 */
export function parseChatRef(input: string): ChatRef | null {
  const text = input.trim();
  if (!text) return null;
  if (/^-\d{5,}$/.test(text)) return { kind: 'id', chat: text };
  if (/^\d{6,}$/.test(text)) return { kind: 'id', chat: `-100${text}` };
  if (/^@[A-Za-z][A-Za-z0-9_]{3,31}$/.test(text)) return { kind: 'username', chat: text };
  const link = text.match(/^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\/(.+?)\/?$/i);
  if (!link) return null;
  const path = link[1]!.split(/[?#]/)[0]!;
  const priv = path.match(/^c\/(\d{5,})(?:\/|$)/);
  if (priv) return { kind: 'id', chat: `-100${priv[1]}` };
  if (path.startsWith('+') || path.toLowerCase().startsWith('joinchat')) return null;
  const name = path.split('/')[0]!;
  return /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(name) ? { kind: 'username', chat: `@${name}` } : null;
}

async function call<T>(token: string, method: string, body: Record<string, unknown> = {}): Promise<{ ok: true; result: T } | { ok: false; description: string }> {
  try {
    const res = await fetch(`${telegramApiRoot()}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
    return data.ok ? { ok: true, result: data.result as T } : { ok: false, description: data.description ?? `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, description: (err as Error).message };
  }
}

export interface BotInfo {
  id: number;
  username: string;
}

export async function botInfo(token: string): Promise<BotInfo | null> {
  const me = await call<{ id: number; username: string }>(token, 'getMe');
  return me.ok ? { id: me.result.id, username: me.result.username } : null;
}

export interface ConnectedChat {
  chatId: bigint;
  title: string;
  isPublic: boolean;
  username: string | null;
  inviteLink: string;
}

/**
 * Checks that the centre's bot sees the chat and is an administrator who may add
 * and remove people, then makes the join-request link the subscribers use.
 */
export async function connectChat(token: string, ref: ChatRef): Promise<ConnectedChat> {
  const me = await botInfo(token);
  if (!me) throw new AppError('The centre bot token does not work: connect the bot again in Settings', 422);

  const chat = await call<{ id: number; title?: string; type: string; username?: string }>(token, 'getChat', { chat_id: ref.chat });
  if (!chat.ok) throw new AppError('The bot cannot see this chat: add the bot to it as an administrator, then try again', 422);
  if (chat.result.type === 'private') throw new AppError('Send the ID or link of a channel or a group', 422);

  const member = await call<{ status: string; can_invite_users?: boolean; can_restrict_members?: boolean }>(token, 'getChatMember', { chat_id: chat.result.id, user_id: me.id });
  const admin = member.ok && member.result.status === 'administrator' ? member.result : null;
  if (!admin) throw new AppError('Make the bot an administrator of this chat, then try again', 422);
  if (!admin.can_invite_users || !admin.can_restrict_members) {
    throw new AppError('Give the bot the "Invite users" and "Ban users" rights, then try again', 422);
  }

  const link = await call<{ invite_link: string }>(token, 'createChatInviteLink', { chat_id: chat.result.id, creates_join_request: true, name: 'Obunachilar (bot tasdiqlaydi)' });
  if (!link.ok) throw new AppError(`Telegram did not create the invite link: ${link.description}`, 422);

  return {
    chatId: BigInt(chat.result.id),
    title: chat.result.title ?? ref.chat,
    isPublic: Boolean(chat.result.username),
    username: chat.result.username ?? null,
    inviteLink: link.result.invite_link,
  };
}
