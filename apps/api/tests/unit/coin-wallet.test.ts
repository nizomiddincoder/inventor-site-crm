import { describe, expect, it } from 'vitest';
import { coinDiscount, computeWallet, type WalletCourse, type WalletRow } from '../../src/lib/coin-wallet';

const rules = { present: 10, quizPassed: 20, quizPerfect: 10, targetPercent: 80, bonusPercent: 10, stepPercent: 10, maxLevel: 3, graceDays: 30 };
const day = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 86_400_000);

/** A 40-day course (quarters of 10 days) with a marked lesson on each of the first `n` days of every quarter. */
function course(statuses: string[][]): { course: WalletCourse; rows: WalletRow[] } {
  const lessons: WalletCourse['lessons'] = [];
  const rows: WalletRow[] = [];
  statuses.forEach((quarter, q) =>
    quarter.forEach((status, i) => {
      const at = day(q * 10 + i);
      lessons.push({ at, status });
      if (status === 'PRESENT') rows.push({ amount: 10, at, kind: 'ATTENDANCE', enrollmentId: 'e1' });
    })
  );
  return { course: { enrollmentId: 'e1', from: day(0), to: day(40), lessons, quizzes: [] }, rows };
}
const five = (absent = 0) => Array.from({ length: 5 }, (_, i) => (i < absent ? 'ABSENT' : 'PRESENT'));

describe('quarterly coins', () => {
  it('burns a quarter\'s coins when it ends, keeps the bonus one quarter more', () => {
    const { course: c, rows } = course([five()]);
    expect(computeWallet(rules, [c], rows, day(9)).balance).toBe(50);
    // the 50 coins are gone; the 10 % bonus stays
    const next = computeWallet(rules, [c], rows, day(11));
    expect(next.balance).toBe(5);
    expect(next.expiring).toEqual({ amount: 5, at: day(20) });
    expect(computeWallet(rules, [c], rows, day(21)).balance).toBe(0);
  });

  it('raises the level after a reached target and drops one after a missed one', () => {
    const { course: c, rows } = course([five(), five(), five(3), five()]);
    const wallet = computeWallet(rules, [c], rows, day(35));
    const quarters = wallet.courses[0]!.quarters;
    expect(quarters.map((q) => q.level)).toEqual([0, 1, 2, 1]);
    expect(quarters[1]!.earned).toBe(55); // 50 × 1.1
    expect(quarters[2]!.reached).toBe(false);
    expect(wallet.courses[0]!.current?.index).toBe(3);
  });

  it('does not count an excused absence against the target', () => {
    const { course: c, rows } = course([['PRESENT', 'PRESENT', 'PRESENT', 'EXCUSED', 'EXCUSED']]);
    expect(computeWallet(rules, [c], rows, day(11)).courses[0]!.quarters[0]!.reached).toBe(true);
  });

  it('keeps the last quarter\'s coins for the grace period', () => {
    const { course: c, rows } = course([[], [], [], five()]);
    expect(computeWallet(rules, [c], rows, day(60)).balance).toBe(55);
    expect(computeWallet(rules, [c], rows, day(71)).balance).toBe(0);
  });

  it('spends the coins that burn soonest first', () => {
    const { course: c, rows } = course([five(), five()]);
    // on day 15: 5 bonus (burns day 20) and 55 earned (burns day 20) are live
    const spent = [...rows, { amount: -20, at: day(15), kind: 'PURCHASE', enrollmentId: null }];
    expect(computeWallet(rules, [c], spent, day(16)).balance).toBe(40);
  });

  it('never lets an old purchase eat coins earned after it', () => {
    const { course: c, rows } = course([five()]);
    const spent = [{ amount: -30, at: day(0), kind: 'PURCHASE', enrollmentId: null }, ...rows.slice(1)];
    expect(computeWallet(rules, [c], spent, day(9)).balance).toBe(40);
  });
});

describe('coin discount', () => {
  const base = { balance: 1500, price: 2_000_000, debt: 2_000_000, used: 0, coinValue: 100, maxPercent: 5 };

  it('stops at the percentage of the price', () => {
    expect(coinDiscount(base)).toMatchObject({ cap: 100_000, coins: 1000, value: 100_000 });
    expect(coinDiscount({ ...base, used: 90_000 }).coins).toBe(100);
  });

  it('is never more than what is still owed or held', () => {
    expect(coinDiscount({ ...base, debt: 25_000 }).coins).toBe(250);
    expect(coinDiscount({ ...base, balance: 30 }).value).toBe(3000);
    expect(coinDiscount({ ...base, debt: 0 }).coins).toBe(0);
  });
});
