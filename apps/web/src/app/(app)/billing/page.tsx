'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, Copy, FileText, Hourglass, Infinity as InfinityIcon, Upload, WalletCards } from 'lucide-react';
import { formatDate, formatNumber, tariffPrice, type PlanLimitKey } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { api, fetchBlobUrl, uploadFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { Dialog } from '@/components/dialog';
import { Badge, Button, Card, CardHeader, ErrorState, Field, Input, Select, Skeleton, Textarea } from '@/components/ui';
import { PlanCard, type Tariff } from '@/components/billing/plan-card';

interface Payment {
  id: string;
  tariffName: string;
  months: number;
  amount: number;
  method: string;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  hasReceipt: boolean;
  rejectReason: string | null;
  periodEnd: string | null;
  createdAt: string;
}

interface BillingInfo {
  status: 'TRIAL' | 'ACTIVE' | 'SUSPENDED';
  tariff: Tariff | null;
  endsAt: string | null;
  lifetime: boolean;
  daysLeft: number | null;
  accessBlocked: string | null;
  usage: Record<PlanLimitKey, number>;
  limits: Record<PlanLimitKey, number | null>;
  tariffs: Tariff[];
  payableMonths: number[];
  paymentDetails: { cardNumber?: string; cardHolder?: string; bankName?: string; phone?: string; telegram?: string; instructions?: string };
  payments: Payment[];
}

/** Price of a period (0 = lifetime). */
function priceOf(t: Tariff, months: number): number {
  return months === 0 ? t.priceLifetime ?? 0 : tariffPrice(t, months);
}

export default function BillingPage() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { user } = useAuth();
  const { data, loading, error, refetch } = useApiQuery<BillingInfo>('/billing');
  const [paying, setPaying] = useState<Tariff | null>(null);

  const periodLabel = (m: number) => (m === 0 ? t('billing.period.0') : t('billing.period.n', { n: m }));
  const pending = data?.payments.find((p) => p.status === 'PENDING');

  const cancelPending = async () => {
    if (!pending) return;
    try {
      await api.delete(`/billing/payments/${pending.id}`);
      await refetch();
    } catch (err) {
      toast.error(tMsg(err instanceof Error ? err.message : null));
    }
  };

  const openReceipt = async (id: string) => {
    try {
      window.open(await fetchBlobUrl(`/billing/payments/${id}/receipt`), '_blank', 'noopener');
    } catch (err) {
      toast.error(tMsg(err instanceof Error ? err.message : null));
    }
  };

  if (error) return <ErrorState message={error} onRetry={refetch} />;
  if (loading || !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-40" />
        <Skeleton className="h-96" />
      </div>
    );
  }

  const blocked = Boolean(data.accessBlocked);
  const statusLabel = blocked ? t('billing.blocked') : t(`billing.status.${data.status}`);

  return (
    <div className="space-y-6">
      <PageHeader title={t('billing.title')} description={t('billing.subtitle')} />

      {blocked ? (
        <div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-red-800">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">{tMsg(data.accessBlocked)}</p>
            <p className="text-sm opacity-90">{t('billing.blockedText')}</p>
          </div>
        </div>
      ) : null}

      {pending ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-800">
          <Hourglass className="h-5 w-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{t('billing.pending')}</p>
            <p className="text-sm opacity-90">
              {t('billing.pendingText', {
                tariff: pending.tariffName,
                period: periodLabel(pending.months),
                amount: `${formatNumber(pending.amount)} so'm`,
              })}
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={cancelPending}>
            {t('billing.cancelPending')}
          </Button>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-1">
          <p className="text-xs uppercase tracking-wide text-gray-500">{t('billing.currentTariff')}</p>
          <p className="mt-1 text-2xl font-bold text-gray-900">{data.tariff?.name ?? t('billing.noTariff')}</p>
          <div className="mt-2">
            <Badge color={blocked || data.status === 'SUSPENDED' ? 'red' : data.status === 'TRIAL' ? 'blue' : 'green'}>{statusLabel}</Badge>
          </div>
          {data.status === 'TRIAL' && !blocked ? <p className="mt-2 text-xs text-gray-500">{t('billing.trialAll')}</p> : null}
          <div className="mt-5 flex items-center gap-3 rounded-xl bg-gray-50 p-3">
            {data.lifetime ? <InfinityIcon className="h-8 w-8 text-brand-500" /> : <CalendarClock className="h-8 w-8 text-brand-500" />}
            <div>
              {data.lifetime ? (
                <p className="font-semibold text-gray-900">{t('billing.lifetime')}</p>
              ) : data.daysLeft !== null ? (
                <>
                  <p className={`text-xl font-bold ${blocked ? 'text-red-600' : data.daysLeft <= 3 ? 'text-amber-600' : 'text-gray-900'}`}>
                    {blocked ? t('billing.expired') : data.daysLeft <= 0 ? t('billing.lastDay') : t('billing.daysLeft', { n: data.daysLeft })}
                  </p>
                  {data.endsAt ? <p className="text-xs text-gray-500">{t('billing.endsOn', { d: formatDate(data.endsAt) })}</p> : null}
                </>
              ) : (
                <p className="text-sm text-gray-500">—</p>
              )}
            </div>
          </div>
        </Card>

        <Card className="p-5 lg:col-span-2">
          <p className="mb-4 text-sm font-semibold text-gray-900">{t('billing.usage')}</p>
          <div className="space-y-4">
            {(['students', 'branches', 'users'] as PlanLimitKey[]).map((k) => {
              const used = data.usage[k];
              const max = data.limits[k];
              const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
              return (
                <div key={k}>
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-600">{t(`billing.usage.${k}`)}</span>
                    <span className="font-medium text-gray-900">
                      {formatNumber(used)} / {max ? formatNumber(max) : t('billing.unlimited')}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-gray-100">
                    <div
                      className={`h-full rounded-full ${pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-500' : 'bg-brand-500'}`}
                      style={{ width: max ? `${pct}%` : '8%' }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <div>
        <h2 className="mb-1 text-lg font-semibold text-gray-900">{t('billing.plans')}</h2>
        <p className="mb-4 text-sm text-gray-500">{t('billing.howItWorks')}</p>
        <div className="grid gap-5 pt-3 md:grid-cols-3">
          {data.tariffs.map((tariff) => {
            const isCurrent = data.tariff?.id === tariff.id && data.status === 'ACTIVE' && !blocked;
            return (
              <PlanCard
                key={tariff.id}
                tariff={tariff}
                current={isCurrent}
                action={
                  <Button
                    className="w-full"
                    variant={tariff.highlighted || isCurrent ? 'primary' : 'secondary'}
                    disabled={Boolean(pending) || (isCurrent && data.lifetime)}
                    onClick={() => setPaying(tariff)}
                  >
                    {isCurrent ? t('billing.renew') : t('billing.choose')}
                  </Button>
                }
              />
            );
          })}
        </div>
      </div>

      <Card>
        <CardHeader title={t('billing.history')} />
        {data.payments.length === 0 ? (
          <p className="px-5 pb-6 text-sm text-gray-500">{t('billing.noPayments')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-4 py-3">{t('billing.col.date')}</th>
                  <th className="px-4 py-3">{t('billing.col.tariff')}</th>
                  <th className="px-4 py-3">{t('billing.col.period')}</th>
                  <th className="px-4 py-3 text-right">{t('billing.col.amount')}</th>
                  <th className="px-4 py-3">{t('billing.col.status')}</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {data.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 text-gray-600">{formatDate(p.createdAt)}</td>
                    <td className="px-4 py-3 font-medium text-gray-900">{p.tariffName}</td>
                    <td className="px-4 py-3 text-gray-600">
                      {periodLabel(p.months)}
                      {p.status === 'CONFIRMED' && p.periodEnd ? <span className="block text-xs text-gray-400">→ {formatDate(p.periodEnd)}</span> : null}
                    </td>
                    <td className="px-4 py-3 text-right font-medium">{formatNumber(p.amount)}</td>
                    <td className="px-4 py-3">
                      <Badge color={p.status === 'CONFIRMED' ? 'green' : p.status === 'REJECTED' ? 'red' : 'amber'}>
                        {t(`billing.pay.status.${p.status}`)}
                      </Badge>
                      {p.status === 'REJECTED' && p.rejectReason ? (
                        <p className="mt-1 text-xs text-red-600">{t('billing.rejected', { reason: p.rejectReason })}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {p.hasReceipt ? (
                        <Button size="sm" variant="ghost" onClick={() => openReceipt(p.id)}>
                          <FileText className="h-4 w-4" /> {t('billing.receipt')}
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {paying ? (
        <PayDialog
          tariff={paying}
          months={data.payableMonths}
          details={data.paymentDetails}
          defaultPayer={user?.organization?.name ?? ''}
          onClose={() => setPaying(null)}
          onDone={async () => {
            setPaying(null);
            await refetch();
          }}
        />
      ) : null}
    </div>
  );
}

function PayDialog({
  tariff,
  months,
  details,
  defaultPayer,
  onClose,
  onDone,
}: {
  tariff: Tariff;
  months: number[];
  details: BillingInfo['paymentDetails'];
  defaultPayer: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const options = months.filter((m) => m !== 0 || tariff.priceLifetime);
  const [period, setPeriod] = useState(options.includes(1) ? 1 : options[0]);
  const [method, setMethod] = useState('CARD');
  const [payerName, setPayerName] = useState(defaultPayer);
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const amount = priceOf(tariff, period);
  const full = period === 0 ? 0 : tariff.priceMonthly * period;
  const saved = full - amount;
  const hasDetails = useMemo(() => Object.values(details ?? {}).some(Boolean), [details]);

  const copy = (v: string) => {
    void navigator.clipboard?.writeText(v.replace(/\s/g, '')).then(() => toast.success(t('billing.copied')));
  };

  const submit = async () => {
    setBusy(true);
    try {
      const fields = { tariffId: tariff.id, months: String(period), method, payerName, note };
      if (file) await uploadFile(file, '/billing/payments', fields);
      else await api.post('/billing/payments', { ...fields, months: period });
      toast.success(t('billing.submitted'));
      onDone();
    } catch (err) {
      toast.error(tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  const rows: [string, string | undefined][] = [
    ['billing.card', details?.cardNumber],
    ['billing.holder', details?.cardHolder],
    ['billing.bank', details?.bankName],
    ['billing.contactPhone', details?.phone],
    ['billing.contactTelegram', details?.telegram],
  ];

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('billing.payTitle', { tariff: tariff.name })}
      width="max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={submit} loading={busy} disabled={amount <= 0}>
            <WalletCards className="h-4 w-4" /> {t('billing.submit')}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div>
          <p className="mb-2 text-sm font-medium text-gray-700">{t('billing.payPeriod')}</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {options.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setPeriod(m)}
                className={`rounded-xl border px-2 py-2 text-sm font-medium transition ${
                  period === m ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-gray-200 text-gray-700 hover:border-gray-300'
                }`}
              >
                {m === 0 ? t('billing.period.0') : t('billing.period.n', { n: m })}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-end justify-between rounded-xl bg-gray-50 p-4">
          <div>
            <p className="text-xs text-gray-500">{t('billing.payTotal')}</p>
            <p className="text-2xl font-bold text-gray-900">{formatNumber(amount)} so'm</p>
          </div>
          {saved > 0 ? <p className="text-sm font-medium text-emerald-600">{t('billing.paySave', { p: formatNumber(saved) })}</p> : null}
        </div>

        <div className="rounded-xl border border-gray-200 p-4">
          <p className="mb-2 text-sm font-semibold text-gray-900">{t('billing.details')}</p>
          {hasDetails ? (
            <div className="space-y-1.5 text-sm">
              {rows
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-3">
                    <span className="text-gray-500">{t(k)}</span>
                    <span className="flex items-center gap-1.5 font-medium text-gray-900">
                      {v}
                      {k === 'billing.card' ? (
                        <button type="button" onClick={() => copy(v!)} className="text-gray-400 hover:text-brand-600" title={t('billing.copy')}>
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </span>
                  </div>
                ))}
              {details?.instructions ? <p className="whitespace-pre-line pt-2 text-xs text-gray-500">{details.instructions}</p> : null}
            </div>
          ) : (
            <p className="text-sm text-gray-500">{t('billing.detailsEmpty')}</p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('billing.method')}>
            <Select value={method} onChange={(e) => setMethod(e.target.value)}>
              {['CARD', 'TRANSFER', 'CASH', 'OTHER'].map((m) => (
                <option key={m} value={m}>
                  {t(`billing.method.${m}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('billing.payerName')}>
            <Input value={payerName} onChange={(e) => setPayerName(e.target.value)} maxLength={120} />
          </Field>
        </div>

        <Field label={t('billing.receiptFile')} hint={t('billing.receiptHint')}>
          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-gray-300 px-4 py-3 text-sm text-gray-600 hover:border-brand-400">
            <Upload className="h-4 w-4" />
            <span className="truncate">{file ? file.name : t('billing.receiptFile')}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="hidden"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </label>
        </Field>

        <Field label={t('billing.note')}>
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        </Field>
      </div>
    </Dialog>
  );
}
