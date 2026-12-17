/**
 * Evenly spaced rate limiter for outgoing broadcast messages.
 *
 * Telegram allows ~30 messages/second per bot in total; broadcasts use at
 * most 25/s (BROADCAST_RATE_PER_SECOND) so lesson reminders and normal
 * replies still have headroom. Sends are spaced 1000/rate ms apart, which
 * guarantees ≤ rate starts in ANY one-second window (not just per calendar
 * second). `pause()` honours Telegram's 429 retry_after for all senders.
 */
export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export class RateLimiter {
  private nextAt = 0;
  private readonly intervalMs: number;
  private queue: Promise<void> = Promise.resolve();

  constructor(perSecond: number, private readonly clock: Clock = realClock) {
    if (!(perSecond > 0)) throw new Error('perSecond must be > 0');
    this.intervalMs = 1000 / perSecond;
  }

  /**
   * Wait for the next free slot. The next slot is measured from the ACTUAL
   * time this one was granted (timers can fire late; catching up on an ideal
   * schedule would bunch sends together). Callers are served one at a time.
   */
  take(): Promise<void> {
    const turn = this.queue.then(async () => {
      const now = this.clock.now();
      if (this.nextAt > now) await this.clock.sleep(this.nextAt - now);
      this.nextAt = this.clock.now() + this.intervalMs;
    });
    this.queue = turn.catch(() => undefined);
    return turn;
  }

  /** Block everyone for `ms` (Telegram 429 Too Many Requests). */
  pause(ms: number): void {
    this.nextAt = Math.max(this.nextAt, this.clock.now() + ms);
  }
}
