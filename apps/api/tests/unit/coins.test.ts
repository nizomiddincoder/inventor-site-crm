import { describe, expect, it } from 'vitest';
import { attendanceCoins, coinSettingsOf, DEFAULT_COIN_SETTINGS, quizCoins, shortName } from '../../src/lib/coins';
import { optionOrderOf, scoreAnswers, shuffledOrder } from '../../src/lib/quiz';

describe('coin rules', () => {
  it('falls back to defaults for empty or broken settings', () => {
    expect(coinSettingsOf(null)).toEqual(DEFAULT_COIN_SETTINGS);
    expect(coinSettingsOf([1, 2] as never)).toEqual(DEFAULT_COIN_SETTINGS);
    expect(coinSettingsOf({ present: 3 })).toEqual({ ...DEFAULT_COIN_SETTINGS, present: 3 });
  });

  it('prices attendance and quizzes', () => {
    const s = { ...DEFAULT_COIN_SETTINGS, present: 10, late: 5, excused: 1, quizPassed: 20, quizPerfect: 10 };
    expect(attendanceCoins(s, 'PRESENT')).toBe(10);
    expect(attendanceCoins(s, 'LATE')).toBe(5);
    expect(attendanceCoins(s, 'EXCUSED')).toBe(1);
    expect(attendanceCoins(s, 'ABSENT')).toBe(0);
    expect(quizCoins(s, { passed: false, percent: 40 })).toBe(0);
    expect(quizCoins(s, { passed: true, percent: 80 })).toBe(20);
    expect(quizCoins(s, { passed: true, percent: 100 })).toBe(30);
  });

  it('shortens names for leaderboards', () => {
    expect(shortName('Ali Valiyev')).toBe('Ali V.');
    expect(shortName('  Ali  ')).toBe('Ali');
  });
});

describe('quiz helpers', () => {
  it('scores answers by the original option index', () => {
    const qs = [{ correctIndex: 0 }, { correctIndex: 2 }, { correctIndex: 1 }];
    expect(scoreAnswers(qs, [0, 2, 0], 60)).toEqual({ score: 2, total: 3, percent: 67, passed: true });
  });

  it('shuffles into a permutation and reads stored orders safely', () => {
    const order = shuffledOrder(5);
    expect([...order].sort()).toEqual([0, 1, 2, 3, 4]);
    expect(optionOrderOf([[1, 0], 'x'])).toEqual([[1, 0], []]);
    expect(optionOrderOf(null)).toEqual([]);
  });
});
