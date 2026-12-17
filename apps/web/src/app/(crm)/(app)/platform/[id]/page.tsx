'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useParams } from 'next/navigation';
import { ArrowLeft, Mail, Phone } from 'lucide-react';
import { formatDate, formatNumber, toDateInput } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, CardHeader, ErrorState, Field, Input, Select, Skeleton } from '@/components/ui';
import { OrgStatusBadge } from '@/components/platform/org-status';
import { PaymentsPanel } from '@/components/platform/payments-panel';
import type { Tariff } from '@/components/billing/plan-card';

interface Person {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: string;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
}

interface OrgDetail {
  id: string;
  name: string;
  slug: string;
  phone: string | null;
  address: string | null;
  createdAt: string;
  planStatus: 'ACTIVE' | 'TRIAL' | 'SUSPENDED';
  tariff: Tariff | null;
  trialEndsAt: string | null;
  subscriptionEndsAt: string | null;
  endsAt: string | null;
  daysLeft: number | null;
  lifetime: boolean;
  accessBlocked: string | null;
  owner: Person | null;
  staff: Person[];
  usage: { students: number; branches: number; users: number };
  stats: Record<string, number>;
  activity: { id: string; action: string; entityType: string; createdAt: string; user: { fullName: string } | null }[];
}

/** One centre in the platform admin panel: contacts, usage, subscription controls, payments. */
export default function PlatformCentrePage() {
  const { id } = useParams<{ id: string }>();
  const { t, tMsg, tEnum } = useI18n();
  const toast = useToast();
  // Tariffs switched off on the server: only suspend / un-suspend remain.
  const tariffsOn = useAuth().user?.tariffsEnabled !== false;
  const { data: o, loading, error, refetch } = useApiQuery<OrgDetail>(`/platform/organizations/${id}`, [id]);
  const tariffs = useApiQuery<Tariff[]>('/platform/tariffs');
  const [busy, setBusy] = useState(false);
  const [tariffId, setTariffId] = useState<string | null>(null);
  const [trialDays, setTrialDays] = useState('7');
  const [months, setMonths] = useState('1');
  const [endDate, setEndDate] = useState<string | null>(null);
  const [rec, setRec] = useState({ tariffId: '', months: '1', amount: '', method: 'CASH' });

  const patch = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await api.patch(`/platform/organizations/${id}`, body);
      toast.success(t('padm.saved'));
      await refetch();
    } catch (err) {
      toast.error(tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  const record = async () => {
    setBusy(true);
    try {
      await api.post(`/platform/organizations/${id}/payments`, {
        tariffId: rec.tariffId || o?.tariff?.id,
        months: Number(rec.months),
        amount: rec.amount ? Number(rec.amount) : undefined,
        method: rec.method,
      });
      toast.success(t('padm.saved'));
      setRec({ tariffId: '', months: '1', amount: '', method: 'CASH' });
      await refetch();
    } catch (err) {
      toast.error(tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={refetch} />;
  if (loading || !o) return <Skeleton className="h-96" />;

  const statCards: [string, number][] = [
    ['padm.org.students', o.stats.students],
    ['padm.org.newStudents', o.stats.newStudents30],
    ['padm.org.leads', o.stats.leads],
    ['padm.org.groups', o.stats.groups],
    ['padm.org.teachers', o.stats.teachers],
    ['padm.org.courses', o.stats.courses],
    ['padm.org.lessons', o.stats.lessons],
    ['padm.org.actions', o.stats.actions30],
  ];
  const tariffList = tariffs.data ?? [];
  const currentTariffId = tariffId ?? o.tariff?.id ?? '';

  return (
    <div className="space-y-6">
      <div>
        <Link href="/platform" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800">
          <ArrowLeft className="h-4 w-4" /> {t('padm.back')}
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-gray-900">{o.name}</h1>
          <Badge color="gray">{o.slug}</Badge>
        </div>
        <p className="text-sm text-gray-500">{t('padm.org.created', { d: formatDate(o.createdAt) })}</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5">
          <p className="mb-3 text-sm font-semibold text-gray-900">{t('padm.org.contacts')}</p>
          {o.owner ? (
            <div className="space-y-1.5 text-sm">
              <p className="font-medium text-gray-900">{o.owner.fullName}</p>
              <a href={`mailto:${o.owner.email}`} className="flex items-center gap-2 text-gray-600 hover:text-brand-600">
                <Mail className="h-4 w-4" /> {o.owner.email}
              </a>
              {o.owner.phone || o.phone ? (
                <a href={`tel:${o.owner.phone ?? o.phone}`} className="flex items-center gap-2 text-gray-600 hover:text-brand-600">
                  <Phone className="h-4 w-4" /> {o.owner.phone ?? o.phone}
                </a>
              ) : null}
              <p className="pt-1 text-xs text-gray-500">
                {t('padm.org.lastLogin', { d: o.owner.lastLoginAt ? formatDate(o.owner.lastLoginAt) : t('padm.org.never') })}
              </p>
            </div>
          ) : (
            <p className="text-sm text-gray-500">—</p>
          )}
        </Card>

        <Card className="p-5">
          <p className="mb-3 text-sm font-semibold text-gray-900">{t('padm.org.subscription')}</p>
          {tariffsOn ? <p className="text-lg font-bold text-gray-900">{o.tariff?.name ?? t('billing.noTariff')}</p> : null}
          <div className="mt-2">
            <OrgStatusBadge o={o} />
          </div>
          {o.accessBlocked ? <p className="mt-2 text-xs text-red-600">{tMsg(o.accessBlocked)}</p> : null}
          <div className="mt-4 space-y-1 text-xs text-gray-500">
            <p>
              {t('billing.usage.students')}: <b className="text-gray-800">{o.usage.students}</b>
              {tariffsOn && o.tariff?.maxStudents ? ` / ${o.tariff.maxStudents}` : ''}
            </p>
            <p>
              {t('billing.usage.branches')}: <b className="text-gray-800">{o.usage.branches}</b>
              {tariffsOn && o.tariff?.maxBranches ? ` / ${o.tariff.maxBranches}` : ''}
            </p>
            <p>
              {t('billing.usage.users')}: <b className="text-gray-800">{o.usage.users}</b>
              {tariffsOn && o.tariff?.maxUsers ? ` / ${o.tariff.maxUsers}` : ''}
            </p>
          </div>
        </Card>

        <Card className="p-5">
          <p className="mb-3 text-sm font-semibold text-gray-900">{t('padm.org.stats')}</p>
          <div className="grid grid-cols-2 gap-3">
            {statCards.map(([k, v]) => (
              <div key={k}>
                <p className="text-xs text-gray-500">{t(k)}</p>
                <p className="text-lg font-bold text-gray-900">{formatNumber(v)}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-500">
            {t('padm.org.studentPayments')}: <b className="text-gray-800">{formatNumber(o.stats.studentPaymentsSum)} so'm</b> ({o.stats.studentPaymentsCount})
          </p>
        </Card>
      </div>

      {/* Manual controls */}
      <Card className="p-5">
        <div className={tariffsOn ? 'grid gap-6 lg:grid-cols-2' : ''}>
          <div className="space-y-4">
            {tariffsOn ? (
            <>
            <div className="flex items-end gap-2">
              <Field label={t('padm.org.setTariff')} className="flex-1">
                <Select value={currentTariffId} onChange={(e) => setTariffId(e.target.value)}>
                  <option value="">—</option>
                  {tariffList.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button variant="secondary" disabled={busy || currentTariffId === (o.tariff?.id ?? '')} onClick={() => patch({ tariffId: currentTariffId || null })}>
                {t('padm.apply')}
              </Button>
            </div>
            <div className="flex items-end gap-2">
              <Field label={`${t('padm.org.extendTrial')} (${t('padm.days')})`} className="flex-1">
                <Input type="number" min={1} max={365} value={trialDays} onChange={(e) => setTrialDays(e.target.value)} />
              </Field>
              <Button variant="secondary" disabled={busy} onClick={() => patch({ extendTrialDays: Number(trialDays) })}>
                {t('padm.apply')}
              </Button>
            </div>
            <div className="flex items-end gap-2">
              <Field label={`${t('padm.org.extendMonths')} (${t('padm.months')})`} className="flex-1">
                <Input type="number" min={1} max={120} value={months} onChange={(e) => setMonths(e.target.value)} />
              </Field>
              <Button variant="secondary" disabled={busy} onClick={() => patch({ extendMonths: Number(months) })}>
                {t('padm.apply')}
              </Button>
            </div>
            <div className="flex items-end gap-2">
              <Field label={t('padm.org.setEnd')} className="flex-1">
                <Input type="date" value={endDate ?? toDateInput(o.subscriptionEndsAt)} onChange={(e) => setEndDate(e.target.value)} />
              </Field>
              <Button variant="secondary" disabled={busy || !endDate} onClick={() => patch({ subscriptionEndsAt: endDate })}>
                {t('padm.apply')}
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => patch({ subscriptionEndsAt: null })}>
                {t('billing.period.0')}
              </Button>
            </div>
            </>
            ) : null}
            <div className="flex flex-wrap gap-2 pt-1">
              {o.planStatus === 'SUSPENDED' ? (
                <Button disabled={busy} onClick={() => patch({ planStatus: 'ACTIVE' })}>
                  {t('padm.org.unsuspend')}
                </Button>
              ) : (
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(t('platform.confirmSuspend', { name: o.name }))) void patch({ planStatus: 'SUSPENDED' });
                  }}
                >
                  {t('padm.org.suspend')}
                </Button>
              )}
            </div>
          </div>

          {tariffsOn ? (
          <div className="rounded-xl border border-gray-200 p-4">
            <p className="text-sm font-semibold text-gray-900">{t('padm.org.recordPayment')}</p>
            <p className="mb-4 text-xs text-gray-500">{t('padm.org.recordHint')}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('billing.col.tariff')}>
                <Select value={rec.tariffId || o.tariff?.id || ''} onChange={(e) => setRec({ ...rec, tariffId: e.target.value })}>
                  <option value="">—</option>
                  {tariffList.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('billing.payPeriod')}>
                <Select value={rec.months} onChange={(e) => setRec({ ...rec, months: e.target.value })}>
                  {[1, 2, 3, 6, 12, 24, 0].map((m) => (
                    <option key={m} value={m}>
                      {m === 0 ? t('billing.period.0') : t('billing.period.n', { n: m })}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('padm.amountReceived')}>
                <Input type="number" min={0} value={rec.amount} placeholder="auto" onChange={(e) => setRec({ ...rec, amount: e.target.value })} />
              </Field>
              <Field label={t('billing.method')}>
                <Select value={rec.method} onChange={(e) => setRec({ ...rec, method: e.target.value })}>
                  {['CASH', 'CARD', 'TRANSFER', 'OTHER'].map((m) => (
                    <option key={m} value={m}>
                      {t(`billing.method.${m}`)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Button className="mt-4 w-full" disabled={busy || !(rec.tariffId || o.tariff?.id)} onClick={record}>
              {t('padm.org.recordPayment')}
            </Button>
          </div>
          ) : null}
        </div>
      </Card>

      {tariffsOn ? (
        <div>
          <h2 className="mb-3 text-lg font-semibold text-gray-900">{t('padm.org.payments')}</h2>
          <PaymentsPanel organizationId={o.id} onChanged={refetch} />
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t('padm.org.staff')} />
          <div className="divide-y divide-gray-100">
            {o.staff.map((u) => (
              <div key={u.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium text-gray-900">{u.fullName}</p>
                  <p className="truncate text-xs text-gray-500">
                    {u.email}
                    {u.phone ? ` · ${u.phone}` : ''}
                  </p>
                </div>
                <div className="text-right">
                  <Badge color={u.status === 'ACTIVE' ? 'green' : 'gray'}>{tEnum('role', u.role)}</Badge>
                  <p className="mt-1 text-xs text-gray-400">{u.lastLoginAt ? formatDate(u.lastLoginAt) : t('padm.org.never')}</p>
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title={t('padm.org.activity')} />
          <div className="divide-y divide-gray-100">
            {o.activity.length === 0 ? <p className="px-5 py-4 text-sm text-gray-500">—</p> : null}
            {o.activity.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs text-gray-700">{a.action}</p>
                  <p className="truncate text-xs text-gray-500">{a.user?.fullName ?? '—'}</p>
                </div>
                <p className="shrink-0 text-xs text-gray-400">{formatDate(a.createdAt)}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
