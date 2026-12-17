import { describe, expect, it } from 'vitest';
import { shuffledOrder } from '../src/materials/quiz-parse';
import { optionOrderOf } from '../src/materials/service';
import { questionView } from '../src/materials/send';

describe('random quiz options', () => {
  it('shuffledOrder is a permutation', () => {
    for (let n = 2; n <= 6; n++) {
      const order = shuffledOrder(n);
      expect([...order].sort()).toEqual(Array.from({ length: n }, (_, i) => i));
    }
  });

  it('shuffledOrder follows the random source', () => {
    expect(shuffledOrder(3, () => 0)).toEqual([1, 2, 0]);
    expect(shuffledOrder(3, () => 0.99)).toEqual([0, 1, 2]);
  });

  it('optionOrderOf reads stored JSON and ignores junk', () => {
    expect(optionOrderOf([[2, 0, 1], [1, 0]])).toEqual([[2, 0, 1], [1, 0]]);
    expect(optionOrderOf(null)).toEqual([]);
    expect(optionOrderOf({ a: 1 })).toEqual([]);
  });

  it('questionView shows options in the attempt order; buttons carry the shown index', () => {
    const q = { id: 'q', quizId: 'z', position: 0, text: 'Savol?', options: ['A0', 'B1', 'C2'], correctIndex: 1 };
    const v = questionView('att', q, 5, [2, 0, 1]);
    expect(v.text.indexOf('C2')).toBeLessThan(v.text.indexOf('A0'));
    expect(v.text.indexOf('A0')).toBeLessThan(v.text.indexOf('B1'));
    const data = v.keyboard.inline_keyboard.flat().map((b) => ('callback_data' in b ? b.callback_data : ''));
    expect(data).toEqual(['qz:a:att:0:0', 'qz:a:att:0:1', 'qz:a:att:0:2']);
  });
});