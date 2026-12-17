import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOT_TOKEN_RE, checkBotToken, decryptBotToken, encryptBotToken, publicOrganization } from '../../src/lib/bot-token';

const TOKEN = '1234567890:AAH0abcdefghijklmnopqrstuvwxyzABCDE';

describe('bot token storage', () => {
  it('round-trips and never stores the plain token', () => {
    const enc = encryptBotToken(TOKEN);
    expect(enc).not.toContain(TOKEN);
    expect(enc.startsWith('v1:')).toBe(true);
    expect(decryptBotToken(enc)).toBe(TOKEN);
  });

  it('uses a fresh IV every time', () => {
    expect(encryptBotToken(TOKEN)).not.toBe(encryptBotToken(TOKEN));
  });

  it('returns null for tampered or empty values', () => {
    const [v, iv, tag, ct] = encryptBotToken(TOKEN).split(':');
    const flipped = Buffer.from(ct!, 'base64');
    flipped[0] = flipped[0]! ^ 1;
    expect(decryptBotToken(`${v}:${iv}:${tag}:${flipped.toString('base64')}`)).toBeNull();
    expect(decryptBotToken(null)).toBeNull();
    expect(decryptBotToken('garbage')).toBeNull();
  });

  it('validates the BotFather token shape', () => {
    expect(BOT_TOKEN_RE.test(TOKEN)).toBe(true);
    expect(BOT_TOKEN_RE.test('hello')).toBe(false);
    expect(BOT_TOKEN_RE.test('123:short')).toBe(false);
  });

  it('strips the token from organization responses', () => {
    const out = publicOrganization({ id: 'o1', name: 'A', botToken: 'secret' });
    expect(out).toEqual({ id: 'o1', name: 'A' });
    expect('botToken' in out).toBe(false);
  });
});

describe('checkBotToken (getMe)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns the bot identity', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ok: true, result: { id: 1234567890, is_bot: true, username: 'centre_bot', first_name: 'Centre' } })))
    );
    expect(await checkBotToken(TOKEN)).toEqual({ ok: true, bot: { id: '1234567890', username: 'centre_bot', firstName: 'Centre' } });
  });

  it('reports a rejected token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: false, description: 'Unauthorized' }), { status: 401 })));
    expect(await checkBotToken(TOKEN)).toEqual({ ok: false, reason: 'INVALID_TOKEN' });
  });

  it('reports network failures without throwing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await checkBotToken(TOKEN)).toEqual({ ok: false, reason: 'UNREACHABLE' });
  });
});
