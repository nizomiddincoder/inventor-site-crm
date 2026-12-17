'use client';

import { useState, type ComponentType } from 'react';
import clsx from 'clsx';
import {
  BookOpen,
  CalendarCheck,
  CalendarX,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  GraduationCap,
  Percent,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCurrency, formatDate } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { Card, CardHeader, ErrorState, Skeleton } from '@/components/ui';
import { Table, Td, Th, Tr } from '@/components/table';
import { FitText } from '@/components/fit-text';

export interface TeacherStats {
  teacher: { id: string; fullName: string };
  month: string;
  salary: {
    type: 'FIXED' | 'HOURLY' | 'PERCENT';
    rate: number;
    base: number | null;
    accrued: number;
    paid: number;
    balance: number;
    payouts: { id: string; amount: number; paidAt: string; method: string; description: string; receiptNo: string | null }[];
  } | null;
  kpi: {
    groups: number;
    activeStudents: number;
    newStudents: number;
    lessonsPlanned: number;
    lessonsConducted: number;
    lessonsCancelled: number;
    hours: number;
    attendanceRate: number | null;
    attendance: { present: number; late: number; absent: number; excused: number };
    materials: number;
    quizzes: number;
    quizAttempts: number;
    quizAverage: number | null;
    quizPassRate: number | null;
  };
  trend: { month: string; lessons: number; attendanceRate: number | null; accrued?: number }[];
}

function currentMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function shift(key: string, delta: number): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y!, m! - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const BRAND = 'rgb(var(--c-brand-500))';
const SKY = 'rgb(var(--c-sky-500))';
const axisStyle = { fontSize: 11, fill: 'rgb(var(--c-gray-400))' } as const;
const tooltipStyle = {
  borderRadius: 10,
  border: '1px solid rgb(var(--c-gray-200))',
  background: 'rgb(var(--card))',
  color: 'rgb(var(--c-gray-900))',
  fontSize: 12,
} as const;

function Kpi({
  icon: Icon,
  label,
  value,
  hint,
  tone = 'brand',
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  value: string | number;
  hint?: string;
  tone?: 'brand' | 'sky' | 'amber' | 'violet' | 'red';
}) {
  const tones = {
    brand: 'bg-brand-50 text-brand-600',
    sky: 'bg-sky-50 text-sky-600',
    amber: 'bg-amber-50 text-amber-600',
    violet: 'bg-violet-50 text-violet-600',
    red: 'bg-red-50 text-red-600',
  };
  return (
    <Card className="flex items-start gap-3 p-4">
      <span className={clsx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', tones[tone])}>
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <p className="text-xs text-gray-500">{label}</p>
        <p className="text-xl font-semibold text-gray-900">{value}</p>
        {hint ? <p className="mt-0.5 text-[11px] text-gray-400">{hint}</p> : null}
      </div>
    </Card>
  );
}

const MONTH_NAMES = {
  uz: ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  ru: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
};

/**
 * Salary + KPI dashboard of one teacher for a month.
 * `path` — `/teacher-stats/me` (the teacher) or `/teacher-stats/<id>` (admins).
 */
export function TeacherStatsView({ path, showName = false }: { path: string; showName?: boolean }) {
  const { t, lang } = useI18n();
  const salaryTypeLabel = (s: string) => t(`tstats.type.${s}`);
  const [month, setMonth] = useState(currentMonthKey);
  const { data, loading, error, refetch } = useApiQuery<TeacherStats>(`${path}?month=${month}`);
  // Own month names: browsers often lack uz-UZ locale data ("M12").
  const monthName = (key: string, long = false) => {
    const [y, m] = key.split('-').map(Number);
    const names = MONTH_NAMES[lang];
    const name = names[m! - 1] ?? key;
    // Short labels keep names up to 5 letters whole, so Iyun / Iyul stay distinct.
    return long ? `${name} ${y}` : name.length <= 5 ? name : name.slice(0, 3);
  };
  const pct = (v: number | null) => (v === null ? '—' : `${v}%`);

  const salaryFormula = (s: NonNullable<TeacherStats['salary']>) => {
    if (s.type === 'FIXED') return t('tstats.formula.FIXED', { rate: formatCurrency(s.rate) });
    if (s.type === 'HOURLY') return t('tstats.formula.HOURLY', { rate: formatCurrency(s.rate), hours: s.base ?? 0 });
    return t('tstats.formula.PERCENT', { rate: s.rate, base: formatCurrency(s.base ?? 0) });
  };

  return (
    <div className="space-y-4">
      {/* Month picker */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {showName && data ? <h2 className="text-base font-semibold text-gray-900">{t('tstats.title')}</h2> : <span />}
        <div className="flex items-center gap-1 rounded-xl border border-gray-200 bg-card p-1">
          <button type="button" onClick={() => setMonth((m) => shift(m, -1))} className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100" aria-label={t('tstats.prev')}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[140px] text-center text-sm font-medium capitalize text-gray-800">{monthName(month, true)}</span>
          <button
            type="button"
            onClick={() => setMonth((m) => shift(m, 1))}
            disabled={month >= currentMonthKey()}
            className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-40"
            aria-label={t('tstats.next')}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : error || !data ? (
        <Card>
          <ErrorState message={error ?? 'Error'} onRetry={refetch} />
        </Card>
      ) : (
        <>
          {/* Salary */}
          {data.salary ? (
            <Card>
              <CardHeader title={t('tstats.salary')} subtitle={`${salaryTypeLabel(data.salary.type)} · ${salaryFormula(data.salary)}`} />
              <div className="grid grid-cols-1 gap-3 px-5 pb-5 sm:grid-cols-3">
                <div className="rounded-xl bg-brand-50 px-4 py-3">
                  <p className="text-xs text-brand-700">{t('tstats.accrued')}</p>
                  <FitText className="text-2xl font-semibold text-brand-700">{formatCurrency(data.salary.accrued)}</FitText>
                </div>
                <div className="rounded-xl bg-emerald-50 px-4 py-3">
                  <p className="text-xs text-emerald-700">{t('tstats.paid')}</p>
                  <FitText className="text-2xl font-semibold text-emerald-700">{formatCurrency(data.salary.paid)}</FitText>
                </div>
                <div className={clsx('rounded-xl px-4 py-3', data.salary.balance > 0 ? 'bg-amber-50' : 'bg-gray-50')}>
                  <p className={clsx('text-xs', data.salary.balance > 0 ? 'text-amber-700' : 'text-gray-500')}>
                    {data.salary.balance >= 0 ? t('tstats.balance') : t('tstats.overpaid')}
                  </p>
                  <FitText className={clsx('text-2xl font-semibold', data.salary.balance > 0 ? 'text-amber-700' : 'text-gray-700')}>
                    {formatCurrency(Math.abs(data.salary.balance))}
                  </FitText>
                </div>
              </div>
              {data.salary.type !== 'FIXED' ? (
                <p className="-mt-2 px-5 pb-4 text-[11px] text-gray-400">{t('tstats.estimateHint')}</p>
              ) : null}
              {data.salary.payouts.length > 0 ? (
                <div className="border-t border-gray-100">
                  <Table>
                    <thead>
                      <tr>
                        <Th>{t('tstats.payDate')}</Th>
                        <Th>{t('tstats.payNote')}</Th>
                        <Th align="right">{t('tstats.payAmount')}</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.salary.payouts.map((p) => (
                        <Tr key={p.id}>
                          <Td className="whitespace-nowrap">{formatDate(p.paidAt)}</Td>
                          <Td>
                            {p.description}
                            {p.receiptNo ? <span className="ml-1 text-xs text-gray-400">· {p.receiptNo}</span> : null}
                          </Td>
                          <Td className="whitespace-nowrap text-right font-medium">{formatCurrency(p.amount)}</Td>
                        </Tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
              ) : (
                <p className="border-t border-gray-100 px-5 py-3 text-xs text-gray-400">{t('tstats.noPayouts')}</p>
              )}
            </Card>
          ) : null}

          {/* KPIs */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              icon={CalendarCheck}
              label={t('tstats.kpi.lessons')}
              value={`${data.kpi.lessonsConducted} / ${data.kpi.lessonsPlanned}`}
              hint={t('tstats.kpi.lessonsHint')}
            />
            <Kpi icon={Clock} label={t('tstats.kpi.hours')} value={data.kpi.hours} tone="sky" />
            <Kpi
              icon={Percent}
              label={t('tstats.kpi.attendance')}
              value={pct(data.kpi.attendanceRate)}
              hint={t('tstats.kpi.attendanceHint', {
                present: data.kpi.attendance.present + data.kpi.attendance.late,
                absent: data.kpi.attendance.absent,
              })}
              tone={data.kpi.attendanceRate !== null && data.kpi.attendanceRate < 75 ? 'red' : 'brand'}
            />
            <Kpi icon={CalendarX} label={t('tstats.kpi.cancelled')} value={data.kpi.lessonsCancelled} tone={data.kpi.lessonsCancelled ? 'red' : 'sky'} />
            <Kpi icon={Users} label={t('tstats.kpi.groups')} value={data.kpi.groups} tone="violet" />
            <Kpi icon={GraduationCap} label={t('tstats.kpi.students')} value={data.kpi.activeStudents} tone="violet" />
            <Kpi icon={UserPlus} label={t('tstats.kpi.newStudents')} value={data.kpi.newStudents} tone="amber" />
            <Kpi
              icon={ClipboardCheck}
              label={t('tstats.kpi.quiz')}
              value={pct(data.kpi.quizAverage)}
              hint={t('tstats.kpi.quizHint', { n: data.kpi.quizAttempts, pass: pct(data.kpi.quizPassRate) })}
              tone="amber"
            />
            <Kpi icon={BookOpen} label={t('tstats.kpi.materials')} value={data.kpi.materials} hint={t('tstats.kpi.quizzesSent', { n: data.kpi.quizzes })} tone="sky" />
            {data.salary ? <Kpi icon={Wallet} label={t('tstats.rate')} value={data.salary.type === 'PERCENT' ? `${data.salary.rate}%` : formatCurrency(data.salary.rate)} hint={salaryTypeLabel(data.salary.type)} /> : null}
          </div>

          {/* Trend */}
          <Card>
            <CardHeader title={t('tstats.trend')} subtitle={t('tstats.trendHint')} />
            <div className="px-2 pb-4">
              <ResponsiveContainer width="100%" height={240}>
                <ComposedChart data={data.trend} margin={{ top: 10, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--c-gray-100))" vertical={false} />
                  <XAxis dataKey="month" tickFormatter={(k: string) => monthName(k)} tick={axisStyle} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="l" allowDecimals={false} tick={axisStyle} axisLine={false} tickLine={false} width={30} />
                  <YAxis yAxisId="r" orientation="right" domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} tick={axisStyle} axisLine={false} tickLine={false} width={38} />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    labelFormatter={(k) => monthName(String(k), true)}
                    formatter={(value, name) => (name === t('tstats.kpi.attendance') ? [`${value}%`, name] : [value, name])}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar yAxisId="l" dataKey="lessons" name={t('tstats.kpi.lessonsShort')} fill={BRAND} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Line yAxisId="r" type="monotone" dataKey="attendanceRate" name={t('tstats.kpi.attendance')} stroke={SKY} strokeWidth={2} connectNulls dot={{ r: 3 }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
