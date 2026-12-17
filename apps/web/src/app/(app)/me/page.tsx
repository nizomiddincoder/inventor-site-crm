'use client';

import { BookOpen, CalendarClock, CreditCard, UserCheck, Wallet } from 'lucide-react';
import clsx from 'clsx';
import { formatCurrency, formatDate } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { Badge, Card, CardHeader, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { STATUS_BADGE_COLORS } from '@/lib/constants';

interface Overview {
  student: { id: string; fullName: string; phone: string; status: string; branch?: { name: string; address?: string | null; phone?: string | null } | null };
  enrollments: {
    id: string;
    status: string;
    startDate: string;
    endDate?: string | null;
    finalPrice: number;
    paidAmount: number;
    debt: number;
    course?: { name: string } | null;
    group?: { id: string; name: string; days: number[]; startTime?: string | null; endTime?: string | null; teacher?: { fullName: string } | null; room?: { name: string } | null } | null;
  }[];
  totals: { debt: number; paid: number; attendancePercent: number | null };
  upcomingLessons: { id: string; date: string; startTime: string; endTime: string; topic?: string | null; group: { name: string }; room?: { name: string } | null }[];
  attendance: { id: string; status: string; lesson: { date: string; topic?: string | null; group: { name: string } } }[];
  payments: { id: string; amount: number; method: string; paidAt: string; enrollment?: { course?: { name: string } | null } | null }[];
}

const WEEK: Record<'uz' | 'ru' | 'en', string[]> = {
  ru: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
  uz: ['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'],
  en: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'],
};

export default function StudentCabinetPage() {
  const { t, tEnum, lang } = useI18n();
  const { data, loading, error, refetch } = useApiQuery<Overview>('/portal/overview');
  const week = WEEK[lang];

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }
  if (error || !data) return <ErrorState message={error ?? t('common.none')} onRetry={refetch} />;

  const { student, enrollments, totals } = data;
  const firstName = student.fullName.split(' ')[0];

  return (
    <div className="space-y-5">
      <div className="relative overflow-hidden rounded-2xl bg-primary px-6 py-6 text-primary-fg sm:px-8">
        <div className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-white/10" />
        <h1 className="relative text-2xl font-semibold">{t('me.hello', { name: firstName })}</h1>
        <p className="relative mt-1 text-[13px] text-white/90">{t('me.subtitle')}</p>
        {student.branch ? (
          <p className="relative mt-3 text-xs text-white/80">
            {t('me.branch')}: {student.branch.name}
            {student.branch.phone ? ` · ${student.branch.phone}` : ''}
          </p>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat icon={<Wallet className="h-5 w-5" />} tone={totals.debt > 0 ? 'bg-red-50 text-red-500' : 'bg-brand-50 text-brand-500'} label={t('me.debt')} value={totals.debt > 0 ? formatCurrency(totals.debt) : t('me.noDebt')} />
        <Stat icon={<CreditCard className="h-5 w-5" />} tone="bg-sky-50 text-sky-500" label={t('me.paid')} value={formatCurrency(totals.paid)} />
        <Stat icon={<UserCheck className="h-5 w-5" />} tone="bg-orange-50 text-orange-500" label={t('me.attendance')} value={totals.attendancePercent === null ? '—' : `${totals.attendancePercent}%`} />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title={t('me.courses')} />
          {enrollments.length === 0 ? (
            <EmptyState title={t('me.noCourses')} icon={<BookOpen className="h-6 w-6" />} />
          ) : (
            <ul className="divide-y divide-gray-100 px-5 pb-3">
              {enrollments.map((e) => (
                <li key={e.id} className="py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-gray-900">{e.course?.name ?? '—'}</p>
                      <p className="text-xs text-gray-500">
                        {e.group ? e.group.name : ''}
                        {e.group?.days?.length ? ` · ${e.group.days.map((d) => week[d]).join(', ')}` : ''}
                        {e.group?.startTime ? ` · ${e.group.startTime}–${e.group.endTime ?? ''}` : ''}
                      </p>
                      <p className="text-xs text-gray-400">
                        {e.group?.teacher ? `${t('me.teacher')}: ${e.group.teacher.fullName}` : ''}
                        {e.group?.room ? ` · ${t('me.room')}: ${e.group.room.name}` : ''}
                      </p>
                    </div>
                    <Badge color={STATUS_BADGE_COLORS[e.status]}>{tEnum('enrollmentStatus', e.status)}</Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-gray-500">
                    <span>{t('me.price')}: <b className="text-gray-800">{formatCurrency(e.finalPrice)}</b></span>
                    <span>{t('me.paid')}: <b className="text-brand-600">{formatCurrency(e.paidAmount)}</b></span>
                    {e.debt > 0 ? <span>{t('me.debt')}: <b className="text-red-600">{formatCurrency(e.debt)}</b></span> : null}
                    {e.endDate ? <span>{t('me.dueDate')}: <b className="text-gray-800">{formatDate(e.endDate)}</b></span> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title={t('me.upcoming')} />
          {data.upcomingLessons.length === 0 ? (
            <EmptyState title={t('me.noLessons')} icon={<CalendarClock className="h-6 w-6" />} />
          ) : (
            <ul className="space-y-2.5 px-5 pb-4">
              {data.upcomingLessons.map((l) => (
                <li key={l.id} className="flex items-center gap-3 rounded-xl bg-gray-50 px-3 py-2.5">
                  <div className="w-12 shrink-0 text-center">
                    <p className="text-[11px] text-gray-400">{week[new Date(`${l.date.slice(0, 10)}T00:00:00Z`).getUTCDay()]}</p>
                    <p className="text-sm font-semibold text-gray-900">{formatDate(l.date).slice(0, 5)}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-gray-900">{l.group.name}</p>
                    <p className="truncate text-[11px] text-gray-500">
                      {l.startTime}–{l.endTime}
                      {l.room ? ` · ${l.room.name}` : ''}
                      {l.topic ? ` · ${l.topic}` : ''}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title={t('me.attendanceHistory')} />
          {data.attendance.length === 0 ? (
            <EmptyState title={t('me.noAttendance')} />
          ) : (
            <ul className="divide-y divide-gray-100 px-5 pb-3">
              {data.attendance.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-gray-800">{a.lesson.group.name}</p>
                    <p className="truncate text-xs text-gray-400">{formatDate(a.lesson.date)}{a.lesson.topic ? ` · ${a.lesson.topic}` : ''}</p>
                  </div>
                  <Badge color={STATUS_BADGE_COLORS[a.status]}>{tEnum('attendanceStatus', a.status)}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title={t('me.payments')} />
          {data.payments.length === 0 ? (
            <EmptyState title={t('me.noPayments')} />
          ) : (
            <ul className="divide-y divide-gray-100 px-5 pb-3">
              {data.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-gray-800">{p.enrollment?.course?.name ?? '—'}</p>
                    <p className="truncate text-xs text-gray-400">{formatDate(p.paidAt)} · {tEnum('paymentMethod', p.method)}</p>
                  </div>
                  <span className="shrink-0 font-semibold text-gray-900">{formatCurrency(p.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function Stat({ icon, tone, label, value }: { icon: React.ReactNode; tone: string; label: string; value: string }) {
  return (
    <Card className="flex items-center gap-4 p-5">
      <span className={clsx('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', tone)}>{icon}</span>
      <div className="min-w-0">
        <p className="text-xs text-gray-500">{label}</p>
        <p className="truncate text-lg font-semibold text-gray-900">{value}</p>
      </div>
    </Card>
  );
}
