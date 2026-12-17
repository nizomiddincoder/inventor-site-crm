import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectChat, parseChatRef } from '../../src/modules/channels/connect';

describe('parseChatRef', () => {
  it('reads ids, names and links', () => {
    expect(parseChatRef('-1001234567890')).toEqual({ kind: 'id', chat: '-1001234567890' });
    expect(parseChatRef('1234567890')).toEqual({ kind: 'id', chat: '-1001234567890' });
    expect(parseChatRef('@kurs_kanal')).toEqual({ kind: 'username', chat: '@kurs_kanal' });
    expect(parseChatRef('https://t.me/kurs_kanal')).toEqual({ kind: 'username', chat: '@kurs_kanal' });
    expect(parseChatRef('t.me/kurs_kanal/')).toEqual({ kind: 'username', chat: '@kurs_kanal' });
    expect(parseChatRef('https://t.me/c/1234567890/15')).toEqual({ kind: 'id', chat: '-1001234567890' });
  });

  it('cannot use a private invite link or rubbish', () => {
    expect(parseChatRef('https://t.me/+AbCdEfGh123')).toBeNull();
    expect(parseChatRef('https://t.me/joinchat/AbCdEf')).toBeNull();
    expect(parseChatRef('salom')).toBeNull();
    expect(parseChatRef('  ')).toBeNull();
  });
});

/** Telegram answers by method name. */
function telegram(answers: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const method = String(url).split('/').pop()!;
      const answer = answers[method];
      return { ok: true, status: 200, json: async () => (answer === undefined ? { ok: false, description: 'Bad Request: chat not found' } : { ok: true, result: answer }) };
    })
  );
}

describe('connectChat', () => {
  afterEach(() => vi.unstubAllGlobals());
  const base = { getMe: { id: 7, username: 'markaz_bot' }, getChat: { id: -1001, title: 'Premium kanal', type: 'channel' } };

  it('connects a channel where the bot is an administrator', async () => {
    telegram({ ...base, getChatMember: { status: 'administrator', can_invite_users: true, can_restrict_members: true }, createChatInviteLink: { invite_link: 'https://t.me/+abc' } });
    const found = await connectChat('token', { kind: 'id', chat: '-1001' });
    expect(found).toMatchObject({ chatId: BigInt(-1001), title: 'Premium kanal', isPublic: false, inviteLink: 'https://t.me/+abc' });
  });

  it('says what is missing', async () => {
    telegram({ ...base, getChatMember: { status: 'member' } });
    await expect(connectChat('token', { kind: 'id', chat: '-1001' })).rejects.toThrow('administrator');
    telegram({ ...base, getChatMember: { status: 'administrator', can_invite_users: true, can_restrict_members: false } });
    await expect(connectChat('token', { kind: 'id', chat: '-1001' })).rejects.toThrow('Ban users');
    telegram({ getMe: base.getMe });
    await expect(connectChat('token', { kind: 'id', chat: '-1001' })).rejects.toThrow('cannot see this chat');
  });

  it('warns about a public channel', async () => {
    telegram({ ...base, getChat: { ...base.getChat, username: 'ochiq' }, getChatMember: { status: 'administrator', can_invite_users: true, can_restrict_members: true }, createChatInviteLink: { invite_link: 'x' } });
    expect((await connectChat('token', { kind: 'username', chat: '@ochiq' })).isPublic).toBe(true);
  });
});
