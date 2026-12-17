'use client';

import { useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { Banknote, BookOpen, ChevronLeft, ChevronRight, Download, Receipt, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { Button, Card, CardHeader, ErrorState, Skeleton } from '@/components/ui';
import { TabsList } from '@/components/tabs';
import { PIE_COLORS } from '@/components/charts';
import { RaisedRing } from '@/components/raised-ring';
import { StageChip, stageSurface } from '@/components/dashboard/lead-overview';
import { FitText } from '@/components/fit-text';

type Period = 'day' | 'week' | 'month';

interface Part {
  name: string;
  amount: number;
}

interface Bucket {
  key: string;
  from: string;
  to: string;
  income: number;
  count: number;
  expense: number;
  methods: Part[];
  courses: Part[];
  sources: Part[];
  categories: Part[];
  salaries: Part[];
  advances: Part[];
}

interface Finance {
  cash: { total: number; byMethod: { method: string; amount: number }[] };
  showsExpenses: boolean;
  buckets: Bucket[];
}

const GREEN = '#4a9d7f';
const RED = '#d4686a';
const BLUE = 'rgb(var(--c-brand-500))';
const VIOLET = '#8b7cc8';
const METHODS = ['CASH', 'CARD', 'TRANSFER', 'OTHER'];
const TILE_COLORS = [BLUE, '#4f9eab', VIOLET, '#cf9a45', '#c9759f', GREEN, RED];

export const MONTHS: Record<string, string[]> = {
  uz: ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'],
  ru: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};

const amountText = (amount: number) => new Intl.NumberFormat('ru-RU').format(amount).replace(/ /g, ' ');
const money = (amount: number) => `${amountText(amount)} so'm`;
const short = (amount: number) => (Math.abs(amount) >= 1_000_000 ? `${(amount / 1_000_000).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} mln` : amount.toLocaleString('ru-RU'));
const dayMonth = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
const fullDay = (iso: string) => `${dayMonth(iso)}.${iso.slice(0, 4)}`;

/** The money flow of one day, week or month, and what is in the cash desk now. */
export function FinanceReport({ sections }: { sections: ReactNode }) {
  const { can } = useAuth();
  const { t, tEnum, lang } = useI18n();
  const [period, setPeriod] = useState<Period>('day');
  /** 0 is the current period, 1 the one before it, and so on. */
  const [back, setBack] = useState(0);
  const { data, error, refetch } = useApiQuery<Finance>(`/reports/finance?period=${period}`, [period]);

  if (!data) {
    return (
      <div className="space-y-3">
        {sections}
        {error ? <Card><ErrorState message={error} onRetry={refetch} /></Card> : <Skeleton className="h-96" />}
      </div>
    );
  }

  const bucket = data.buckets[Math.min(back, data.buckets.length - 1)]!;
  const label =
    period === 'day'
      ? fullDay(bucket.from)
      : period === 'week'
        ? `${dayMonth(bucket.from)} – ${fullDay(bucket.to)}`
        : `${(MONTHS[lang] ?? MONTHS.uz!)[Number(bucket.from.slice(5, 7)) - 1]} ${bucket.from.slice(0, 4)}`;

  const cards = [
    { key: 'cash', color: BLUE, icon: Wallet, title: t('fin.cash'), value: amountText(data.cash.total), money: true, note: t('fin.now') },
    { key: 'income', color: GREEN, icon: TrendingUp, title: t('fin.income'), value: amountText(bucket.income), money: true, note: label },
    ...(data.showsExpenses ? [{ key: 'expense', color: RED, icon: TrendingDown, title: t('fin.expense'), value: amountText(bucket.expense), money: true, note: label }] : []),
    { key: 'count', color: VIOLET, icon: Receipt, title: t('reports.paymentsCount'), value: String(bucket.count ?? 0), money: false, note: label },
  ];

  // where the money came from: students' courses first, then other income
  const origins = [
    ...bucket.courses.map((c) => ({ name: c.name, amount: c.amount, icon: BookOpen })),
    ...(bucket.sources ?? []).map((s) => ({ name: t(`income.source.${s.name}`), amount: s.amount, icon: Banknote })),
  ].sort((a, b) => b.amount - a.amount);

  // money paid to employees, person by person, then the other expenses by category
  const spent = [
    ...(bucket.salaries ?? []).map((s) => ({ key: `s:${s.name}`, name: s.name, tag: t('acc.salary'), amount: s.amount })),
    ...(bucket.advances ?? []).map((s) => ({ key: `a:${s.name}`, name: s.name, tag: t('acc.advance'), amount: s.amount })),
    ...bucket.categories.map((c) => ({ key: `c:${c.name}`, name: c.name, tag: '', amount: c.amount })),
  ];

  const download = () => {
    const rows = [
      [t('fin.period'), t('fin.income'), t('reports.paymentsCount'), t('fin.expense')],
      ...data.buckets.map((b) => [`${fullDay(b.from)} – ${fullDay(b.to)}`, b.income, b.count, b.expense]),
    ];
    const csv = '﻿' + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    link.download = `moliya-${period}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const arrow = 'flex h-10 w-9 xl:w-10 shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-card text-gray-700 hover:bg-gray-50 disabled:opacity-40';

  return (
    // on wide screens the whole report is one screen tall: the lists scroll inside their cards
    <div className="flex flex-col gap-3 lg:h-[calc(100vh-7.5rem)] lg:min-h-[30rem]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {sections}
          <TabsList
            className="[&>button]:px-2.5 xl:[&>button]:px-3 2xl:[&>button]:px-5"
            tabs={(['day', 'week', 'month'] as const).map((key) => ({ key, label: t(`fin.${key}`) }))}
            active={period}
            onChange={(key) => {
              setPeriod(key as Period);
              setBack(0);
            }}
          />
        </div>
        <div className="flex items-center gap-2">
          {/* step back to an earlier day, week or month */}
          <button type="button" className={arrow} onClick={() => setBack(back + 1)} disabled={back >= data.buckets.length - 1} aria-label={t('common.prev')}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="flex h-10 min-w-[6.5rem] xl:min-w-[8.5rem] items-center justify-center whitespace-nowrap rounded-xl border border-gray-200 bg-card px-3 text-sm font-bold tabular-nums text-gray-900">{label}</span>
          <button type="button" className={arrow} onClick={() => setBack(back - 1)} disabled={back === 0} aria-label={t('common.next')}>
            <ChevronRight className="h-4 w-4" />
          </button>
          {can('data.export') ? (
            <Button variant="outline" onClick={download} title={t('common.exportCsv')} aria-label={t('common.exportCsv')} className="whitespace-nowrap">
              <Download className="h-4 w-4 shrink-0" /> <span className="hidden 2xl:inline">{t('common.exportCsv')}</span>
            </Button>
          ) : null}
        </div>
      </div>

      <div className={clsx('grid grid-cols-2 gap-3', cards.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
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
                <p className="truncate text-[11px] font-semibold text-gray-600">{c.note}</p>
              </div>
            </div>
            <FitText min={14} className="mt-2 text-3xl font-extrabold leading-none tracking-tight tabular-nums text-gray-900 xl:text-3xl 2xl:text-4xl">
              {c.value}
              {c.money ? <span className="ml-1 text-[0.45em] font-semibold text-gray-600">so&apos;m</span> : null}
            </FitText>
          </div>
        ))}
      </div>

      <div className={clsx('grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-rows-[minmax(0,1fr)]', data.showsExpenses ? 'lg:grid-cols-3' : 'lg:grid-cols-2')}>
        <Card className="flex min-h-0 flex-col">
          <CardHeader title={t('reports.byMethod')} />
          <div className="min-h-0 flex-1 p-3">
            {bucket.methods.some((m) => m.amount > 0) ? (
              <RaisedRing
                className="h-full min-h-[14rem] w-full lg:min-h-0"
                total={short(bucket.income)}
                caption={t('fin.income')}
                slices={bucket.methods.map((m) => ({
                  key: m.name,
                  label: tEnum('paymentMethod', m.name),
                  value: m.amount,
                  text: money(m.amount),
                  color: PIE_COLORS[Math.max(0, METHODS.indexOf(m.name)) % PIE_COLORS.length]!,
                }))}
              />
            ) : (
              <p className="flex h-full min-h-[8rem] items-center justify-center text-sm text-gray-400">{t('fin.none')}</p>
            )}
          </div>
        </Card>

        <Card className="flex min-h-0 flex-col">
          <CardHeader title={t('fin.from')} />
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {origins.length === 0 ? (
              <p className="flex h-full min-h-[8rem] items-center justify-center text-sm text-gray-400">{t('fin.none')}</p>
            ) : (
              <ul className="space-y-2">
                {origins.map((o, index) => {
                  const color = TILE_COLORS[index % TILE_COLORS.length]!;
                  const share = bucket.income ? Math.round((o.amount / bucket.income) * 100) : 0;
                  return (
                    <li key={o.name} className="flex items-center gap-3 rounded-2xl border bg-card/80 py-1.5 pl-2 pr-4" style={stageSurface(color)}>
                      <StageChip color={color}>
                        <o.icon className="h-4 w-4" />
                      </StageChip>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <span className="min-w-0 truncate text-sm font-bold text-gray-900">{o.name}</span>
                          <span className="shrink-0 text-base font-bold tabular-nums text-gray-900">{money(o.amount)}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100">
                            <span className="block h-full rounded-full" style={{ width: `${share}%`, backgroundColor: color }} />
                          </span>
                          <span className="w-9 shrink-0 text-right text-xs font-bold tabular-nums text-gray-700">{share}%</span>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Card>

        {/* money out has its own column: salaries and advances by name, the rest by category */}
        {data.showsExpenses ? (
          <Card className="flex min-h-0 flex-col">
            <CardHeader title={t('fin.expenseBy')} />
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {spent.length === 0 ? (
                <p className="flex h-full min-h-[8rem] items-center justify-center text-sm text-gray-400">{t('fin.noExpense')}</p>
              ) : (
                <ul className="space-y-2">
                  {spent.map((c) => (
                    <li key={c.key} className="rounded-2xl border bg-card/80 px-3 py-2" style={stageSurface(RED)}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-bold text-gray-900">{c.name}</span>
                        {c.tag ? <span className="shrink-0 rounded-lg bg-card px-2 py-0.5 text-xs font-bold text-gray-700">{c.tag}</span> : null}
                      </div>
                      <p className="mt-0.5 text-base font-bold tabular-nums text-gray-900">{money(c.amount)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
