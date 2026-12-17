import { describe, expect, it } from 'vitest';
import { formatSlot, lessonChangeText } from '../../src/lib/lesson-notify';

const slot = (date: string, startTime: string, endTime: string) => ({ date: new Date(`${date}T00:00:00.000Z`), startTime, endTime });

describe('lesson change messages', () => {
  it('formats a calendar day with its weekday', () => {
    expect(formatSlot(slot('2026-12-10', '15:00', '16:20'))).toBe('10.12.2026 (Payshanba) 15:00–16:20');
  });

  it('describes a moved lesson with old and new time', () => {
    const text = lessonChangeText('English <A1>', { kind: 'moved', before: slot('2026-12-10', '15:00', '16:20'), after: slot('2026-12-11', '16:00', '17:20') }, '3-xona');
    expect(text).toContain('Dars vaqti o‘zgardi');
    expect(text).toContain('English &lt;A1&gt;');
    expect(text).toContain('<s>10.12.2026 (Payshanba) 15:00–16:20</s>');
    expect(text).toContain('<b>11.12.2026 (Juma) 16:00–17:20</b>');
    expect(text).toContain('Xona: 3-xona');
  });

  it('describes a cancelled lesson', () => {
    const text = lessonChangeText('SMM', { kind: 'cancelled', before: slot('2026-12-12', '10:00', '11:00') });
    expect(text).toContain('Dars bekor qilindi');
    expect(text).toContain('12.12.2026 (Shanba) 10:00–11:00');
  });
});
