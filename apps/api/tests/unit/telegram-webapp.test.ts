import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyInitData } from '../../src/lib/telegram-webapp';

const TOKEN = '1234567890:AAH0abcdefghijklmnopqrstuvwxyzABCDE';
const NOW = 1_800_000_000_000;

/** Build initData the way Telegram signs it. */
function sign(fields: Record<string, string>, token = TOKEN): string {
  const check = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(check).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}

const user = JSON.stringify({ id: 42, first_name: 'Aziz', username: 'aziz' });
const fresh = String(Math.floor(NOW / 1000) - 60);

describe('Telegram Mini App initData', () => {
  it('accepts data signed with the bot token', () => {
    const r = verifyInitData(sign({ auth_date: fresh, query_id: 'AAA', user }), TOKEN, 3600, NOW);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.user.id).toBe(42);
  });

  it('rejects data signed by another bot', () => {
    const other = '9876543210:BBH0abcdefghijklmnopqrstuvwxyzABCDE';
    expect(verifyInitData(sign({ auth_date: fresh, user }, other), TOKEN, 3600, NOW)).toEqual({ ok: false, reason: 'BAD_SIGNATURE' });
  });

  it('rejects tampered fields', () => {
    const data = sign({ auth_date: fresh, user }).replace('%22id%22%3A42', '%22id%22%3A43');
    expect(verifyInitData(data, TOKEN, 3600, NOW).ok).toBe(false);
  });

  it('rejects old signatures', () => {
    const old = String(Math.floor(NOW / 1000) - 7200);
    expect(verifyInitData(sign({ auth_date: old, user }), TOKEN, 3600, NOW)).toEqual({ ok: false, reason: 'EXPIRED' });
  });

  it('needs a user', () => {
    expect(verifyInitData(sign({ auth_date: fresh }), TOKEN, 3600, NOW)).toEqual({ ok: false, reason: 'NO_USER' });
  });

  it('rejects garbage', () => {
    expect(verifyInitData('hello=world', TOKEN, 3600, NOW).ok).toBe(false);
  });
});
