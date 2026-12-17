import { describe, expect, it } from 'vitest';
import type { Message } from 'grammy/types';
import { RateLimiter, type Clock } from '../src/broadcast/rate-limit';
import { classifySendError, contentFromMessage } from '../src/broadcast/content';
import { parseScheduleInput } from '../src/broadcast/schedule-time';
import { EMPTY_AUDIENCE, isAudienceEmpty, parseAudience, toggleAudience } from '../src/broadcast/audience';

function fakeClock(): Clock & { t: number } {
  const c = {
    t: 0,
    now: () => c.t,
    sleep: async (ms: number) => {
      c.t += ms;
    },
  };
  return c;
}

describe('RateLimiter (25 msg/s)', () => {
  it('never exceeds 25 sends in any 1-second window', async () => {
    const clock = fakeClock();
    const limiter = new RateLimiter(25, clock);
    const times: number[] = [];
    for (let i = 0; i < 200; i++) {
      await limiter.take();
      times.push(clock.t);
    }
    for (let i = 0; i < times.length; i++) {
      const inWindow = times.filter((t) => t >= times[i]! && t < times[i]! + 1000).length;
      expect(inWindow).toBeLessThanOrEqual(25);
    }
    // 200 messages need at least (200-1) × 40 ms
    expect(times[199]! - times[0]!).toBeGreaterThanOrEqual(199 * 40 - 1);
  });

  it('pause() (Telegram 429 retry_after) delays the next send', async () => {
    const clock = fakeClock();
    const limiter = new RateLimiter(25, clock);
    await limiter.take();
    limiter.pause(5000);
    await limiter.take();
    expect(clock.t).toBeGreaterThanOrEqual(5000);
  });
});

describe('classifySendError', () => {
  it('maps Telegram errors', () => {
    expect(classifySendError({ error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 7 } })).toMatchObject({
      retryAfterSec: 7,
      permanent: false,
      reason: 'rate_limited',
    });
    expect(classifySendError({ error_code: 403, description: 'Forbidden: bot was blocked by the user' })).toMatchObject({
      permanent: true,
      reason: 'blocked',
    });
    expect(classifySendError({ error_code: 400, description: 'Bad Request: chat not found' })).toMatchObject({
      permanent: true,
      reason: 'not_found',
    });
    expect(classifySendError(new Error('socket hang up'))).toMatchObject({ permanent: false, reason: 'network' });
  });
});

describe('parseScheduleInput (Asia/Tashkent)', () => {
  const tz = 'Asia/Tashkent';
  const now = new Date('2026-10-14T07:00:00Z'); // 12:00 in Tashkent

  it('today HH:mm', () => {
    expect(parseScheduleInput('18:30', tz, now)).toEqual({ ok: true, at: new Date('2026-10-14T13:30:00Z') });
  });

  it('dd.mm HH:mm and dd.mm.yyyy HH:mm', () => {
    expect(parseScheduleInput('15.10 09:00', tz, now)).toEqual({ ok: true, at: new Date('2026-10-15T04:00:00Z') });
    expect(parseScheduleInput('1.11.2026 8:05', tz, now)).toEqual({ ok: true, at: new Date('2026-11-01T03:05:00Z') });
  });

  it('rejects the past, far future, bad dates and garbage', () => {
    expect(parseScheduleInput('11:00', tz, now).ok).toBe(false);
    expect(parseScheduleInput('15.12 10:00', tz, now).ok).toBe(false); // > 30 days
    expect(parseScheduleInput('31.11 10:00', tz, now).ok).toBe(false);
    expect(parseScheduleInput('ertaga', tz, now).ok).toBe(false);
  });
});

describe('audience', () => {
  it('multi-select toggles', () => {
    let a = EMPTY_AUDIENCE;
    expect(isAudienceEmpty(a)).toBe(true);
    a = toggleAudience(a, { kind: 'group', id: 'g1' });
    a = toggleAudience(a, { kind: 'channel', id: 'c1' });
    a = toggleAudience(a, { kind: 'channel', id: 'c2' });
    a = toggleAudience(a, { kind: 'channel', id: 'c1' });
    expect(a).toEqual({ allStudents: false, groupIds: ['g1'], channelIds: ['c2'] });
    expect(parseAudience(JSON.parse(JSON.stringify(a)))).toEqual(a);
    expect(parseAudience(null)).toEqual(EMPTY_AUDIENCE);
  });
});

describe('contentFromMessage', () => {
  const base = { message_id: 1, date: 0, chat: { id: 1, type: 'private', first_name: 'A' } } as const;

  it('text with formatting', () => {
    const c = contentFromMessage({ ...base, text: 'Salom', entities: [{ type: 'bold', offset: 0, length: 5 }] } as Message);
    expect(c).toEqual({ type: 'TEXT', text: 'Salom', entities: [{ type: 'bold', offset: 0, length: 5 }] });
  });

  it('photo takes the largest size and the caption', () => {
    const c = contentFromMessage({
      ...base,
      photo: [
        { file_id: 'small', file_unique_id: 's', width: 90, height: 90 },
        { file_id: 'big', file_unique_id: 'b', width: 1280, height: 1280 },
      ],
      caption: 'Yangi kurs!',
    } as Message);
    expect(c).toMatchObject({ type: 'PHOTO', fileId: 'big', text: 'Yangi kurs!' });
  });

  it('video; stickers and commands are rejected', () => {
    expect(
      contentFromMessage({ ...base, video: { file_id: 'v', file_unique_id: 'v', width: 1, height: 1, duration: 1 } } as Message)
    ).toMatchObject({ type: 'VIDEO', fileId: 'v' });
    expect(contentFromMessage({ ...base, text: '/start' } as Message)).toBeNull();
    expect(contentFromMessage({ ...base, sticker: { file_id: 's' } } as unknown as Message)).toBeNull();
  });
});
