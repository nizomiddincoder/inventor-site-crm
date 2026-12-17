'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Building2, ChevronRight, Search } from 'lucide-react';
import { formatDate, formatNumber } from '@edu-crm/shared';
import { useApiQuery, useDebounce, qs } from '@/lib/hooks';
import { api } from '@/lib/api';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';
import { PageHeader } from '@/components/layout/page-header';
import { TabsList } from '@/components/tabs';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Skeleton, Textarea } from '@/components/ui';
import { PaymentsPanel } from '@/components/platform/payments-panel';
import { TariffsPanel } from '@/components/platform/tariffs-panel';
import { OrgStatusBadge, type OrgRow } from '@/components/platform/org-status';

interface Stats {
  total: number;
  trial: number;
  active: number;
  blocked: number;
  suspended: number;
  endingSoon: number;
  pendingPayments: number;
  revenueMonth: number;
  revenueTotal: number;
  signups: { date: string; count: number }[];
}

/** Platform owner's admin panel: centres, payments, tariffs, payment details. */
export default function PlatformPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  // Tariffs switched off on the server: only the list of centres.
  const tariffsOn = user?.tariffsEnabled !== false;
  const [tab, setTab] = useState('centres');
  const stats = useApiQuery<Stats>('/platform/stats');

  if (!tariffsOn) {
    return (
      <div className="space-y-6">
        <PageHeader title={t('padm.title')} description={t('padm.subtitle')} />
        <StatsRow stats={stats.data} />
        <CentresPanel />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t('padm.title')} description={t('padm.subtitle')} />
      <StatsRow stats={stats.data} />
      <TabsList
        tabs={[
          { key: 'centres', label: t('padm.tab.centres') },
          {
            key: 'payments',
            label: stats.data?.pendingPayments ? `${t('padm.tab.payments')} (${stats.data.pendingPayments})` : t('padm.tab.payments'),
          },
          { key: 'tariffs', label: t('padm.tab.tariffs') },
          { key: 'settings', label: t('padm.tab.settings') },
        ]}
        active={tab}
        onChange={setTab}
      />
      {tab === 'centres' ? <CentresPanel /> : null}
      {tab === 'payments' ? <PaymentsPanel onChanged={stats.refetch} /> : null}
      {tab === 'tariffs' ? <TariffsPanel /> : null}
      {tab === 'settings' ? <SettingsPanel /> : null}
    </div>
  );
}

function StatsRow({ stats }: { stats: Stats | null }) {
  const { t } = useI18n();
  if (!stats) return <Skeleton className="h-28" />;
  const cards: [string, string, string][] = [
    ['padm.stat.total', formatNumber(stats.total), 'text-gray-900'],
    ['padm.stat.trial', formatNumber(stats.trial), 'text-sky-600'],
    ['padm.stat.active', formatNumber(stats.active), 'text-emerald-600'],
    ['padm.stat.blocked', formatNumber(stats.blocked + stats.suspended), 'text-red-600'],
    ['padm.stat.endingSoon', formatNumber(stats.endingSoon), 'text-amber-600'],
    ['padm.stat.pending', formatNumber(stats.pendingPayments), 'text-amber-600'],
    ['padm.stat.revenueMonth', `${formatNumber(stats.revenueMonth)}`, 'text-brand-600'],
    ['padm.stat.revenueTotal', `${formatNumber(stats.revenueTotal)}`, 'text-brand-600'],
  ];
  const max = Math.max(1, ...stats.signups.map((s) => s.count));
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {cards.map(([key, value, tint]) => (
          <Card key={key} className="p-4">
            <p className="text-xs text-gray-500">{t(key)}</p>
            <p className={`mt-1 text-xl font-bold ${tint}`}>{value}</p>
          </Card>
        ))}
      </div>
      <Card className="flex flex-col p-4">
        <p className="text-xs text-gray-500">{t('padm.signups')}</p>
        <div className="mt-3 flex h-20 flex-1 items-end gap-[3px]">
          {stats.signups.map((s) => (
            <div
              key={s.date}
              title={`${s.date}: ${s.count}`}
              className={`flex-1 rounded-sm ${s.count ? 'bg-brand-500' : 'bg-gray-100'}`}
              style={{ height: `${Math.max(6, (s.count / max) * 100)}%`, minHeight: 4 }}
            />
          ))}
        </div>
      </Card>
    </div>
  );
}

const FILTERS = ['', 'trial', 'active', 'ending', 'blocked', 'suspended', 'pending'] as const;

function CentresPanel() {
  const { t, tMsg } = useI18n();
  const tariffsOn = useAuth().user?.tariffsEnabled !== false;
  const toast = useToast();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<string>('');
  const dq = useDebounce(q, 300);
  const { data, loading, error, refetch } = useApiQuery<OrgRow[]>(`/platform/organizations${qs({ q: dq || undefined, status: status || undefined })}`, [dq, status]);
  const [busy, setBusy] = useState<string | null>(null);

  const extendTrial = async (o: OrgRow) => {
    setBusy(o.id);
    try {
      await api.patch(`/platform/organizations/${o.id}`, { extendTrialDays: 7 });
      toast.success(t('platform.updated'));
      await refetch();
    } catch (err) {
      toast.error(tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 p-4">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input className="pl-9" placeholder={t('platform.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f || 'all'}
              onClick={() => setStatus(f)}
              className={`rounded-md border px-3 py-1 text-xs font-medium ${
                status === f ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
            >
              {t(`padm.filter.${f || 'all'}`)}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <div className="p-6">
          <ErrorState message={error} onRetry={refetch} />
        </div>
      ) : loading && !data ? (
        <div className="space-y-2 p-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      ) : !data?.length ? (
        <EmptyState icon={<Building2 className="h-6 w-6" />} title={t('platform.empty')} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-3">{t('platform.col.center')}</th>
                <th className="px-4 py-3">{t('platform.col.owner')}</th>
                {tariffsOn ? <th className="px-4 py-3">{t('padm.col.tariff')}</th> : null}
                <th className="px-4 py-3">{t('platform.col.status')}</th>
                <th className="px-4 py-3">{t('platform.col.usage')}</th>
                <th className="px-4 py-3">{t('padm.col.activity')}</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {data.map((o) => (
                <tr key={o.id} className="align-top hover:bg-gray-50/60">
                  <td className="px-4 py-3">
                    <Link href={`/platform/${o.id}`} className="font-medium text-gray-900 hover:text-brand-600">
                      {o.name}
                    </Link>
                    <p className="text-xs text-gray-400">{t('padm.org.created', { d: formatDate(o.createdAt) })}</p>
                    {o.pendingPayments ? (
                      <span className="mt-1 inline-block">
                        <Badge color="amber">{t('padm.pendingBadge', { n: o.pendingPayments })}</Badge>
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    {o.owner ? (
                      <>
                        <p className="text-gray-800">{o.owner.fullName}</p>
                        <p className="text-xs text-gray-500">{o.owner.email}</p>
                        {o.owner.phone ? <p className="text-xs text-gray-500">{o.owner.phone}</p> : null}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  {tariffsOn ? <td className="px-4 py-3 text-gray-700">{o.tariff?.name ?? t('padm.noTariff')}</td> : null}
                  <td className="px-4 py-3">
                    <OrgStatusBadge o={o} />
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">{t('platform.usage', { s: o.studentsCount, g: o.groupsCount, u: o.usersCount })}</td>
                  <td className="px-4 py-3 text-xs text-gray-500">{o.lastActivityAt ? formatDate(o.lastActivityAt) : t('padm.org.never')}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1.5">
                      {o.planStatus === 'TRIAL' ? (
                        <Button size="sm" variant="secondary" disabled={busy === o.id} onClick={() => extendTrial(o)}>
                          {t('platform.extend')}
                        </Button>
                      ) : null}
                      <Link
                        href={`/platform/${o.id}`}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-brand-600 hover:bg-brand-50"
                      >
                        {t('padm.open')} <ChevronRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

interface Details {
  cardNumber?: string;
  cardHolder?: string;
  bankName?: string;
  phone?: string;
  telegram?: string;
  instructions?: string;
}

function SettingsPanel() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data, loading, error, refetch } = useApiQuery<{ paymentDetails: Details }>('/platform/settings');
  const [form, setForm] = useState<Details | null>(null);
  const [busy, setBusy] = useState(false);
  const f = form ?? data?.paymentDetails ?? {};
  const set = (k: keyof Details) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...f, [k]: e.target.value });

  const save = async () => {
    setBusy(true);
    try {
      await api.put('/platform/settings', { paymentDetails: f });
      toast.success(t('padm.saved'));
      setForm(null);
      await refetch();
    } catch (err) {
      toast.error(tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={refetch} />;
  if (loading && !data) return <Skeleton className="h-64" />;
  return (
    <Card className="max-w-2xl p-6">
      <p className="mb-5 text-sm text-gray-500">{t('padm.settings.text')}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('billing.card')}>
          <Input value={f.cardNumber ?? ''} onChange={set('cardNumber')} placeholder="8600 0000 0000 0000" />
        </Field>
        <Field label={t('billing.holder')}>
          <Input value={f.cardHolder ?? ''} onChange={set('cardHolder')} />
        </Field>
        <Field label={t('billing.bank')}>
          <Input value={f.bankName ?? ''} onChange={set('bankName')} />
        </Field>
        <Field label={t('billing.contactPhone')}>
          <Input value={f.phone ?? ''} onChange={set('phone')} placeholder="+998 90 123 45 67" />
        </Field>
        <Field label={t('billing.contactTelegram')}>
          <Input value={f.telegram ?? ''} onChange={set('telegram')} placeholder="@username" />
        </Field>
        <Field label={t('padm.settings.instructions')} className="sm:col-span-2">
          <Textarea rows={3} value={f.instructions ?? ''} onChange={set('instructions')} />
        </Field>
      </div>
      <div className="mt-6 flex justify-end">
        <Button onClick={save} loading={busy}>
          {t('common.save')}
        </Button>
      </div>
    </Card>
  );
}
