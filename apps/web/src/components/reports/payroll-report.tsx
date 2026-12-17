'use client';

import { Fragment, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { Banknote, ChevronDown, ChevronLeft, ChevronRight, Download, HandCoins, Plus, Users, Wallet } from 'lucide-react';
import { toDateInput } from '@edu-crm/shared';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { Button, Card, ErrorState, Field, Input, Select, Skeleton } from '@/components/ui';
import { Dialog } from '@/components/dialog';
import { useToast } from '@/components/toast';
import { StageChip, stageSurface } from '@/components/dashboard/lead-overview';
import { MONTHS } from '@/components/reports/finance-report';
import { FitText } from '@/components/fit-text';

interface Payment {
  id: string;
  paidAt: string;
  amount: number;
  method: string;
  isAdvance: boolean;
  note: string | null;
  receiptNo: string | null;
}
interface Person {
  key: string;
  type: 'TEACHER' | 'STAFF' | 'OTHER';
  id: string | null;
  name: string;
  position: string | null;
  accrued: number | null;
  salary: number;
  advance: number;
  total: number;
  balance: number | null;
  payments: Payment[];
}
interface Payroll {
  month: string;
  salary: number;
  advance: number;
  total: number;
  paidPeople: number;
  rows: Person[];
}

const METHODS = ['CASH', 'CARD', 'TRANSFER', 'OTHER'];
const amountText = (amount: number) => new Intl.NumberFormat('ru-RU').format(amount).replace(/ /g, ' ');
const day = (iso: string) => {
  const d = toDateInput(new Date(iso));
  return `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
};

/** `back` months before the current one, as "2026-12". */
const monthBack = (back: number) => {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** Accounting: what every employee got this month, as salary and as advance. */
export function PayrollReport({ sections }: { sections: ReactNode }) {
  const { can } = useAuth();
  const { t, tEnum, lang } = useI18n();
  const [back, setBack] = useState(0);
  const month = monthBack(back);
  const { data, error, refetch } = useApiQuery<Payroll>(`/reports/payroll?month=${month}`, [month]);
  const [open, setOpen] = useState<string | null>(null);
  /** The person a payout is being entered for; '' = not chosen yet, null = closed. */
  const [paying, setPaying] = useState<string | null>(null);

  const label = `${(MONTHS[lang] ?? MONTHS.uz!)[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
  const role = (p: Person) => (p.type === 'STAFF' && p.position ? tEnum('role', p.position) : p.type === 'TEACHER' ? (p.position ? `${tEnum('role', 'TEACHER')} · ${p.position}` : tEnum('role', 'TEACHER')) : '—');
  const canPay = can('expenses.write') && can('teachers.salary');

  const download = () => {
    if (!data) return;
    const rows = [
      [t('acc.employee'), t('acc.position'), t('acc.accrued'), t('acc.advance'), t('acc.salary'), t('acc.total'), t('acc.balance')],
      ...data.rows.map((p) => [p.name, role(p), p.accrued ?? '', p.advance, p.salary, p.total, p.balance ?? '']),
    ];
    const csv = '﻿' + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    link.download = `buxgalteriya-${month}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const arrow = 'flex h-10 w-9 xl:w-10 shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-card text-gray-700 hover:bg-gray-50 disabled:opacity-40';
  const cards = data
    ? [
        { key: 'total', color: 'rgb(var(--c-brand-500))', icon: Wallet, title: t('acc.total'), value: amountText(data.total), money: true },
        { key: 'salary', color: '#4a9d7f', icon: Banknote, title: t('acc.salary'), value: amountText(data.salary), money: true },
        { key: 'advance', color: '#cf9a45', icon: HandCoins, title: t('acc.advance'), value: amountText(data.advance), money: true },
        { key: 'people', color: 'rgb(var(--c-brand-500))', icon: Users, title: t('acc.paidPeople'), value: `${data.paidPeople} / ${data.rows.length}`, money: false },
      ]
    : [];
  const cell = 'whitespace-nowrap px-3 py-2.5 text-right tabular-nums';

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100vh-7.5rem)] lg:min-h-[30rem]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {sections}
        <div className="flex items-center gap-2">
          <button type="button" className={arrow} onClick={() => setBack(back + 1)} disabled={back >= 23} aria-label={t('common.prev')}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="flex h-10 min-w-[8.5rem] items-center justify-center whitespace-nowrap rounded-xl border border-gray-200 bg-card px-3 text-sm font-bold text-gray-900">{label}</span>
          <button type="button" className={arrow} onClick={() => setBack(back - 1)} disabled={back === 0} aria-label={t('common.next')}>
            <ChevronRight className="h-4 w-4" />
          </button>
          {can('data.export') ? (
            <Button variant="outline" onClick={download} disabled={!data} title={t('common.exportCsv')} aria-label={t('common.exportCsv')} className="!w-10 shrink-0 !px-0">
              <Download className="h-[18px] w-[18px] shrink-0" />
            </Button>
          ) : null}
          {canPay ? (
            <Button onClick={() => setPaying('')} disabled={!data} className="whitespace-nowrap">
              <Plus className="h-[18px] w-[18px] shrink-0" /> {t('acc.give')}
            </Button>
          ) : null}
        </div>
      </div>

      {!data ? (
        error ? <Card><ErrorState message={error} onRetry={refetch} /></Card> : <Skeleton className="h-96" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {cards.map((c) => (
              <div key={c.key} className="min-w-0 rounded-3xl border bg-card/80 px-3 py-3 shadow-card backdrop-blur-xl xl:px-5" style={stageSurface(c.color)}>
                <div className="flex items-center gap-2.5">
                  <span className="hidden shrink-0 xl:block">
                    <StageChip color={c.color}>
                      <c.icon className="h-5 w-5" />
                    </StageChip>
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-gray-900 xl:text-base">{c.title}</p>
                    <p className="truncate text-[11px] font-semibold text-gray-600">{label}</p>
                  </div>
                </div>
                <FitText min={14} className="mt-2 text-3xl font-extrabold leading-none tracking-tight tabular-nums text-gray-900 xl:text-3xl 2xl:text-4xl">
                  {c.value}
                  {c.money ? <span className="ml-1 text-[0.45em] font-semibold text-gray-600">so&apos;m</span> : null}
                </FitText>
              </div>
            ))}
          </div>

          <Card className="min-h-0 flex-1 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur-xl">
                <tr className="border-b border-gray-200 text-xs font-bold uppercase tracking-wide text-gray-600">
                  <th className="px-4 py-3 text-left">{t('acc.employee')}</th>
                  <th className="px-3 py-3 text-right">{t('acc.accrued')}</th>
                  <th className="px-3 py-3 text-right">{t('acc.advance')}</th>
                  <th className="px-3 py-3 text-right">{t('acc.salary')}</th>
                  <th className="px-3 py-3 text-right">{t('acc.total')}</th>
                  <th className="px-3 py-3 text-right">{t('acc.balance')}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-10 text-center text-gray-400">{t('acc.noStaff')}</td></tr>
                ) : null}
                {data.rows.map((p) => (
                  <Fragment key={p.key}>
                    <tr className="cursor-pointer border-b border-gray-100 hover:bg-gray-50" onClick={() => setOpen(open === p.key ? null : p.key)}>
                      <td className="px-4 py-2.5">
                        <button type="button" aria-expanded={open === p.key} className="flex items-center gap-2 text-left">
                          <ChevronDown className={clsx('h-4 w-4 shrink-0 text-gray-500 transition', open === p.key ? '' : '-rotate-90')} />
                          <span>
                            <span className="block text-[15px] font-bold text-gray-900">{p.name}</span>
                            <span className="block text-xs font-semibold text-gray-500">{role(p)}</span>
                          </span>
                        </button>
                      </td>
                      <td className={clsx(cell, 'text-gray-700')}>{p.accrued === null ? '—' : amountText(p.accrued)}</td>
                      <td className={clsx(cell, 'text-base font-bold', p.advance ? 'text-amber-600' : 'text-gray-300')}>{amountText(p.advance)}</td>
                      <td className={clsx(cell, 'text-base font-bold', p.salary ? 'text-brand-600' : 'text-gray-300')}>{amountText(p.salary)}</td>
                      <td className={clsx(cell, 'text-lg font-bold', p.total ? 'text-gray-900' : 'text-gray-300')}>{amountText(p.total)}</td>
                      <td className={clsx(cell, 'font-semibold', p.balance !== null && p.balance < 0 ? 'text-red-600' : 'text-gray-700')}>{p.balance === null ? '—' : amountText(p.balance)}</td>
                    </tr>
                    {open === p.key ? (
                      <tr className="border-b border-gray-100 bg-gray-50/60">
                        <td colSpan={6} className="px-10 py-2">
                          {p.payments.length === 0 ? <p className="py-1 text-gray-500">{t('acc.nothing')}</p> : null}
                          <ul className="divide-y divide-gray-100">
                            {p.payments.map((x) => (
                              <li key={x.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5">
                                <span className="w-24 tabular-nums text-gray-700">{day(x.paidAt)}</span>
                                <span className={clsx('w-20 font-bold', x.isAdvance ? 'text-amber-600' : 'text-brand-600')}>{x.isAdvance ? t('acc.advance') : t('acc.salary')}</span>
                                <span className="w-32 text-right font-bold tabular-nums text-gray-900">{amountText(x.amount)}</span>
                                <span className="text-gray-600">{tEnum('paymentMethod', x.method)}</span>
                                <span className="text-xs text-gray-400">{x.receiptNo}</span>
                                {x.note ? <span className="text-gray-500">{x.note}</span> : null}
                              </li>
                            ))}
                          </ul>
                          {canPay && p.id ? (
                            <button type="button" onClick={() => setPaying(p.key)} className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-brand-600">
                              <Plus className="h-3.5 w-3.5" /> {t('acc.give')}
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}

      {paying !== null && data ? <PayoutDialog people={data.rows.filter((p) => p.id)} initial={paying} onClose={() => setPaying(null)} onSaved={refetch} /> : null}
    </div>
  );
}

/** Enter a salary or an advance: it is saved as a salary expense of the centre. */
function PayoutDialog({ people, initial, onClose, onSaved }: { people: Person[]; initial: string; onClose: () => void; onSaved: () => void }) {
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const categories = useApiQuery<{ id: string; isSalary: boolean; isActive: boolean }[]>('/expense-categories');
  const today = toDateInput(new Date());
  const [key, setKey] = useState(initial);
  const [advance, setAdvance] = useState(true);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('CASH');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const person = people.find((p) => p.key === key);
  const category = (categories.data ?? []).find((c) => c.isSalary && c.isActive);
  const value = Number(amount.replace(/\s/g, ''));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!person || !category || !(value > 0)) return;
    setBusy(true);
    try {
      await api.post('/expenses', {
        categoryId: category.id,
        amount: value,
        method,
        paidAt: date === today ? new Date().toISOString() : new Date(`${date}T12:00:00`).toISOString(),
        description: `${advance ? t('acc.advance') : t('acc.salary')} — ${person.name}`,
        ...(person.type === 'TEACHER' ? { payeeType: 'TEACHER', teacherId: person.id } : { payeeType: 'STAFF', payeeUserId: person.id }),
        isAdvance: advance,
        note: note.trim() || null,
      });
      toast.success(t('acc.saved'));
      onSaved();
      onClose();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title={t('acc.give')}>
      <form onSubmit={save} className="space-y-3">
        <Field label={t('acc.employee')} required>
          <Select value={key} onChange={(e) => setKey(e.target.value)} className="w-full" required>
            <option value="">{t('acc.choose')}</option>
            {people.map((p) => (
              <option key={p.key} value={p.key}>{p.name}</option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          {[true, false].map((isAdvance) => (
            <button
              key={String(isAdvance)}
              type="button"
              aria-pressed={advance === isAdvance}
              onClick={() => setAdvance(isAdvance)}
              className={clsx('h-11 rounded-xl border text-sm font-bold', advance === isAdvance ? 'border-primary bg-primary text-primary-fg' : 'border-gray-200 bg-card text-gray-700')}
            >
              {isAdvance ? t('acc.advance') : t('acc.salary')}
            </button>
          ))}
        </div>
        <Field label={t('acc.amount')} required>
          <Input type="number" min={1} step="any" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('acc.method')}>
            <Select value={method} onChange={(e) => setMethod(e.target.value)} className="w-full">
              {METHODS.map((m) => (
                <option key={m} value={m}>{tEnum('paymentMethod', m)}</option>
              ))}
            </Select>
          </Field>
          <Field label={t('acc.date')}>
            <Input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </Field>
        </div>
        <Field label={t('acc.note')}>
          <Input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" disabled={busy || !person || !category || !(value > 0)}>{t('common.save')}</Button>
        </div>
      </form>
    </Dialog>
  );
}
