/**
 * Quarterly coins, worked out from the ledger (no database here, so it can be tested).
 *
 * A course is cut into four equal parts ("quarters" of the course, not of the year).
 *  - Coins earned in a quarter burn when it ends; those of the last quarter live
 *    `graceDays` longer, so there is time to use them after the course.
 *  - Reaching `targetPercent` of what could be earned in a quarter gives a bonus
 *    (`bonusPercent` of that quarter's coins, usable until the next quarter ends)
 *    and raises the level: each level adds `stepPercent` to coins earned later.
 *    Missing the target drops one level.
 *  - Spending takes the coins that burn soonest.
 */
export interface QuarterRules {
  present: number;
  quizPassed: number;
  quizPerfect: number;
  targetPercent: number;
  bonusPercent: number;
  stepPercent: number;
  maxLevel: number;
  graceDays: number;
}

export interface WalletCourse {
  enrollmentId: string;
  from: Date;
  /** Exclusive: the first moment after the course. */
  to: Date;
  /** The student's marked lessons. */
  lessons: { at: Date; status: string }[];
  /** When the group's tests were sent out. */
  quizzes: Date[];
}

export interface WalletRow {
  amount: number;
  at: Date;
  kind: string;
  /** The course it was earned on; null for coins that belong to none. */
  enrollmentId: string | null;
}

export interface QuarterState {
  index: number;
  from: Date;
  to: Date;
  /** Coins earned in the quarter, level included. */
  earned: number;
  /** Coins earned before the level multiplier: what the target is measured on. */
  base: number;
  target: number;
  level: number;
  multiplier: number;
  closed: boolean;
  reached: boolean;
  bonus: number;
}

export interface Wallet {
  balance: number;
  /** The next burn: how many coins go and when. */
  expiring: { amount: number; at: Date } | null;
  courses: { enrollmentId: string; level: number; multiplier: number; current: QuarterState | null; quarters: QuarterState[] }[];
}

const QUARTERS = 4;
const DAY = 86_400_000;

export function quarterRange(course: { from: Date; to: Date }, index: number) {
  const length = (course.to.getTime() - course.from.getTime()) / QUARTERS;
  return { from: new Date(course.from.getTime() + length * index), to: new Date(course.from.getTime() + length * (index + 1)) };
}

/** Which quarter a moment belongs to; before the start counts as the first, after the end as the last. */
export function quarterOf(course: { from: Date; to: Date }, at: Date): number {
  const length = (course.to.getTime() - course.from.getTime()) / QUARTERS;
  return Math.min(QUARTERS - 1, Math.max(0, Math.floor((at.getTime() - course.from.getTime()) / length)));
}

interface Lot {
  left: number;
  from: Date;
  expires: Date;
}

export function computeWallet(rules: QuarterRules, courses: WalletCourse[], rows: WalletRow[], now: Date): Wallet {
  const lots: Lot[] = [];
  const spends: { amount: number; at: Date }[] = [];
  const afterCourse = (c: WalletCourse) => new Date(c.to.getTime() + rules.graceDays * DAY);
  const quarterExpiry = (c: WalletCourse, q: number) => (q >= QUARTERS - 1 ? afterCourse(c) : quarterRange(c, q).to);
  const byId = new Map(courses.map((c) => [c.enrollmentId, c]));
  const earned = (r: WalletRow) => r.kind === 'ATTENDANCE' || r.kind === 'QUIZ';

  for (const r of rows) {
    if (r.amount < 0) spends.push({ amount: -r.amount, at: r.at });
  }

  const states = courses.map((course) => {
    const own = rows.filter((r) => r.amount > 0 && earned(r) && r.enrollmentId === course.enrollmentId);
    const quarters: QuarterState[] = [];
    let level = 0;
    for (let q = 0; q < QUARTERS; q++) {
      const range = quarterRange(course, q);
      if (range.from > now) break;
      const mine = own.filter((r) => quarterOf(course, r.at) === q);
      const multiplier = 1 + (level * rules.stepPercent) / 100;
      let total = 0;
      for (const r of mine) {
        const amount = Math.round(r.amount * multiplier);
        total += amount;
        lots.push({ left: amount, from: r.at, expires: quarterExpiry(course, q) });
      }
      const base = mine.reduce((n, r) => n + r.amount, 0);
      // an excused absence does not count against the student
      const lessons = course.lessons.filter((l) => l.status !== 'EXCUSED' && quarterOf(course, l.at) === q).length;
      const quizzes = course.quizzes.filter((at) => quarterOf(course, at) === q).length;
      const max = lessons * rules.present + quizzes * (rules.quizPassed + rules.quizPerfect);
      const target = Math.ceil((max * rules.targetPercent) / 100);
      const closed = range.to <= now;
      const reached = max > 0 && base >= target;
      const bonus = closed && reached ? Math.round((total * rules.bonusPercent) / 100) : 0;
      if (bonus) lots.push({ left: bonus, from: range.to, expires: q >= QUARTERS - 1 ? afterCourse(course) : quarterExpiry(course, q + 1) });
      quarters.push({ index: q, from: range.from, to: range.to, earned: total, base, target, level, multiplier, closed, reached, bonus });
      // a quarter without any lesson changes nothing
      if (closed && max > 0) level = reached ? Math.min(rules.maxLevel, level + 1) : Math.max(0, level - 1);
    }
    const current = quarters.find((s) => s.from <= now && now < s.to) ?? null;
    return { enrollmentId: course.enrollmentId, level, multiplier: 1 + (level * rules.stepPercent) / 100, current, quarters };
  });

  // coins given by staff, refunds, and coins whose course is unknown
  for (const r of rows) {
    if (r.amount <= 0 || (earned(r) && r.enrollmentId && byId.has(r.enrollmentId))) continue;
    const course = courses.find((c) => c.from <= r.at && r.at < c.to);
    let expires = course ? quarterExpiry(course, quarterOf(course, r.at)) : new Date(r.at.getTime() + rules.graceDays * DAY);
    // returned coins must stay usable for a while
    if (r.kind === 'REFUND') expires = new Date(Math.max(expires.getTime(), r.at.getTime() + 14 * DAY));
    lots.push({ left: r.amount, from: r.at, expires });
  }

  lots.sort((a, b) => a.expires.getTime() - b.expires.getTime());
  spends.sort((a, b) => a.at.getTime() - b.at.getTime());
  for (const spend of spends) {
    let need = spend.amount;
    for (const lot of lots) {
      if (!need) break;
      if (lot.from > spend.at || lot.expires <= spend.at) continue;
      const take = Math.min(lot.left, need);
      lot.left -= take;
      need -= take;
    }
  }

  const live = lots.filter((l) => l.left > 0 && l.from <= now && now < l.expires);
  const soonest = live[0]?.expires;
  return {
    balance: live.reduce((n, l) => n + l.left, 0),
    expiring: soonest ? { at: soonest, amount: live.filter((l) => l.expires.getTime() === soonest.getTime()).reduce((n, l) => n + l.left, 0) } : null,
    courses: states,
  };
}

/** How many coins can go towards a course right now, and what they are worth. */
export function coinDiscount(opts: { balance: number; price: number; debt: number; used: number; coinValue: number; maxPercent: number }) {
  const cap = Math.floor((opts.price * opts.maxPercent) / 100);
  const room = Math.max(0, Math.min(cap - opts.used, opts.debt));
  const coins = opts.coinValue > 0 ? Math.min(opts.balance, Math.floor(room / opts.coinValue)) : 0;
  return { cap, used: opts.used, coins, value: coins * opts.coinValue };
}
