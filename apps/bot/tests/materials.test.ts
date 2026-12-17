import { describe, expect, it } from 'vitest';
import type { Message } from 'grammy/types';
import { parseQuestions, scoreAnswers } from '../src/materials/quiz-parse';
import { materialFromMessage, questionView, quizInvite } from '../src/materials/send';

describe('parseQuestions', () => {
  it('parses several questions from one message', () => {
    const r = parseQuestions(
      "1. Python'da ro'yxat qaysi qavsda yoziladi?\nA) ()\nB) [] *\nC) {}\n\n" +
        '2) 2 + 2 = ?\na. 3\nb. 4 ✅\n\n' +
        'HTTP holat kodi 404 nima?\n1) Server xatosi\n2) Topilmadi +\n3) Ruxsat yo\'q'
    );
    expect(r.errors).toEqual([]);
    expect(r.questions).toEqual([
      { text: "Python'da ro'yxat qaysi qavsda yoziladi?", options: ['()', '[]', '{}'], correctIndex: 1 },
      { text: '2 + 2 = ?', options: ['3', '4'], correctIndex: 1 },
      { text: 'HTTP holat kodi 404 nima?', options: ['Server xatosi', 'Topilmadi', "Ruxsat yo'q"], correctIndex: 1 },
    ]);
  });

  it('reports mistakes with the question number', () => {
    const r = parseQuestions('Savol?\nA) bir\nB) ikki\n\nSavol 2?\nA) x *\nB) y *\n\nSavol 3?\nA) faqat bitta *', 6);
    expect(r.questions).toHaveLength(0);
    expect(r.errors[0]).toMatch(/^6-savol: to'g'ri javob/);
    expect(r.errors[1]).toMatch(/^7-savol: faqat bitta/);
    expect(r.errors[2]).toMatch(/^8-savol: kamida 2 ta variant/);
  });
});

describe('scoreAnswers', () => {
  const qs = [{ correctIndex: 0 }, { correctIndex: 1 }, { correctIndex: 2 }, { correctIndex: 0 }, { correctIndex: 1 }];
  it('counts correct answers and applies the pass mark', () => {
    expect(scoreAnswers(qs, [0, 1, 2, 1, 0], 60)).toEqual({ score: 3, total: 5, percent: 60, passed: true });
    expect(scoreAnswers(qs, [0, 1, 0, 1, 0], 60)).toEqual({ score: 2, total: 5, percent: 40, passed: false });
  });
});

describe('materialFromMessage', () => {
  const base = { message_id: 1, date: 0, chat: { id: 1, type: 'private', first_name: 'M' } } as const;
  it('video (any size — kept by file_id), document, text; photos/commands rejected', () => {
    expect(
      materialFromMessage({ ...base, video: { file_id: 'V', file_unique_id: 'v', width: 1, height: 1, duration: 60, file_size: 300 * 1024 * 1024 }, caption: '1-dars' } as Message)
    ).toMatchObject({ kind: 'VIDEO', fileId: 'V', fileSize: 300 * 1024 * 1024, text: '1-dars' });
    expect(
      materialFromMessage({ ...base, document: { file_id: 'D', file_unique_id: 'd', file_name: 'slayd.pdf', mime_type: 'application/pdf' } } as Message)
    ).toMatchObject({ kind: 'DOCUMENT', fileId: 'D', fileName: 'slayd.pdf' });
    expect(materialFromMessage({ ...base, text: 'Uyga vazifa: 3-mashq' } as Message)).toMatchObject({ kind: 'TEXT' });
    expect(materialFromMessage({ ...base, text: '/cancel' } as Message)).toBeNull();
  });
});

describe('quiz rendering', () => {
  it('option buttons carry short callback data (≤64 bytes)', () => {
    const attemptId = 'cm1abcdefghijklmnopqrstuv';
    const view = questionView(
      attemptId,
      { id: 'q', quizId: 'z', position: 9, text: 'Savol?', options: ['a', 'b', 'c', 'd', 'e', 'f'], correctIndex: 0 },
      10
    );
    const buttons = view.keyboard.inline_keyboard.flat();
    expect(buttons.map((b) => b.text)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    for (const b of buttons) expect(Buffer.byteLength((b as { callback_data: string }).callback_data)).toBeLessThanOrEqual(64);
    expect(view.text).toContain('Savol 10/10');
  });

  it('invite shows the deadline in the org timezone', () => {
    const inv = quizInvite({ id: 'z', passPercent: 60, closesAt: new Date('2026-10-16T13:00:00Z') }, 7, 'Asia/Tashkent');
    expect(inv.text).toContain('7 ta savol');
    expect(inv.text).toContain('16.10.2026 18:00');
  });
});
