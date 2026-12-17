import { describe, expect, it } from 'vitest';
import { hhmmToMinutes, isoWeekKey, localMinutes, reminderKindFor } from '../src/payments/schedule';
import { parseAmount } from '../src/payments/claim';
import { debtorsCsv, debtorsSummaryText, type DebtorRow } from '../src/payments/debtors-report';

describe('reminderKindFor (days until due)', () => {
  it.each([
    [5, null],
    [4, null],
    [3, 'BEFORE_3D'],
    [1, 'BEFORE_3D'], // catch-up if the bot was down on day −3
    [0, 'DUE_DAY'],
    [-1, null],
    [-2, null],
    [-3, 'OVERDUE_1'],
    [-5, 'OVERDUE_1'],
    [-6, 'OVERDUE_2'],
    [-9, 'OVERDUE_3'],
    [-11, 'OVERDUE_3'],
    [-12, null], // at most 3 overdue reminders
    [-40, null],
  ])('%i → %s', (days, kind) => {
    expect(reminderKindFor(days)).toBe(kind);
  });
});

describe('schedule helpers', () => {
  it('ISO week key (Monday-based, Thursday rule)', () => {
    expect(isoWeekKey(new Date(Date.UTC(2026, 9, 12)))).toBe('2026-W42'); // Mon
    expect(isoWeekKey(new Date(Date.UTC(2026, 9, 18)))).toBe('2026-W42'); // Sun, same week
    expect(isoWeekKey(new Date(Date.UTC(2027, 0, 1)))).toBe('2026-W53'); // Fri 1 Jan 2027 → last week of 2026
  });

  it('local minutes in Tashkent', () => {
    expect(localMinutes(new Date('2026-10-14T05:30:00Z'), 'Asia/Tashkent')).toBe(hhmmToMinutes('10:30'));
  });
});

describe('parseAmount', () => {
  it.each([
    ['500000', 500000],
    ['500 000', 500000],
    ["500 000 so'm", 500000],
    ['1.200.000', 1200000],
    ['750,000 UZS', 750000],
  ])('%s → %i', (text, n) => {
    expect(parseAmount(text)).toBe(n);
  });

  it.each(['', 'besh yuz', '1.2 mln', '-500', '0'])('rejects %s', (text) => {
    expect(parseAmount(text)).toBeNull();
  });
});

describe('weekly debtors report', () => {
  const rows: DebtorRow[] = [
    { studentName: 'Ali "Kichik" Valiyev', phone: '+998901112233', course: 'IELTS, B2', group: 'G1', totalPrice: 900000, paid: 300000, debt: 600000, dueDate: new Date(Date.UTC(2026, 9, 1)), daysLate: 13 },
    { studentName: 'Vali', phone: '+998901112244', course: 'Python', group: '', totalPrice: 500000, paid: 0, debt: 500000, dueDate: null, daysLate: 0 },
  ];

  it('CSV has a BOM (Excel) and escapes commas/quotes', () => {
    const csv = debtorsCsv(rows).toString('utf8');
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('"Ali ""Kichik"" Valiyev"');
    expect(csv).toContain('"IELTS, B2"');
    expect(csv.split('\n')).toHaveLength(3);
  });

  it('summary shows totals and overdue', () => {
    const text = debtorsSummaryText(rows, 'UZS', new Date(Date.UTC(2026, 9, 14)));
    expect(text).toContain('1 100 000');
    expect(text).toContain("Qarzdor o'quvchilar: 2");
    expect(text).toContain("Muddati o'tgan: 1");
  });
});
