import { describe, expect, it } from 'vitest';
import { buildPeople } from '../../src/modules/channels/channels.routes';

const now = new Date('2026-12-17T10:00:00Z');
const day = (n: number) => new Date(now.getTime() + n * 86_400_000);
const sub = (id: string, tg: number | null, expiresAt: Date, extra = {}) => ({
  id, telegramUserId: tg === null ? null : BigInt(tg), phone: '+998901112233', fullName: `Person ${id}`, expiresAt, payments: [], ...extra,
});
const member = (tg: number, status = 'MEMBER') => ({ telegramUserId: BigInt(tg), username: `u${tg}`, firstName: `User ${tg}`, status, joinedAt: day(-5) });

describe('channel people', () => {
  it('tells paid, ending soon and ended subscriptions apart', () => {
    const people = buildPeople([sub('a', 1, day(20)), sub('b', 2, day(2)), sub('c', 3, day(-1))], [member(1), member(2), member(3)], now);
    expect(people.map((p) => [p.state, p.needsPayment])).toEqual([['ACTIVE', false], ['EXPIRING', true], ['EXPIRED', true]]);
  });

  it('lists people in the channel who never paid', () => {
    const people = buildPeople([sub('a', 1, day(20))], [member(1), member(9), member(8, 'LEFT')], now);
    const unpaid = people.filter((p) => p.state === 'NO_SUB');
    expect(unpaid).toHaveLength(1);
    expect(unpaid[0]).toMatchObject({ name: 'User 9', inChannel: true, needsPayment: true });
  });

  it('keeps a payer who has not opened Telegram yet', () => {
    const [p] = buildPeople([sub('a', null, day(10))], [], now);
    expect(p).toMatchObject({ telegramLinked: false, inChannel: false, state: 'ACTIVE' });
  });

  it('shows the last payment', () => {
    const [p] = buildPeople([sub('a', 1, day(10), { payments: [{ amount: '50000', createdAt: day(-3) }] })], [member(1)], now);
    expect(p!.lastPayment).toEqual({ amount: 50000, at: day(-3) });
  });
});
