'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Check, FileText, Receipt, X } from 'lucide-react';
import { formatDate, formatNumber } from '@edu-crm/shared';
import { useApiQuery, qs } from '@/lib/hooks';
import { api, fetchBlobUrl } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Dialog } from '@/components/dialog';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Select, Skeleton, Textarea } from '@/components/ui';

export interface SubPayment {
  id: string;
  organizationId: string;
  organization?: { id: string; name: string; slug: string };
  tariffName: string;
  months: number;
  amount: number;
  method: string;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  note: string | null;
  payerName: string | null;
  hasReceipt: boolean;
  rejectReason: string | null;
  reviewedAt: string | null;
  periodEnd: string | null;
  createdAt: string;
}

/** Subscription payments for the platform owner: confirm (switches the tariff on) or reject. */
export function PaymentsPanel({ organizationId, onChanged }: { organizationId?: string; onChanged?: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [status, setStatus] = useState<string>(organizationId ? '' : 'PENDING');
  const { data, loading, error, refetch } = useApiQuery<SubPayment[]>(
    `/platform/payments${qs({ status: status || undefined, organizationId })}`,
    [status, organizationId]
  );
  const [confirming, setConfirming] = useState<SubPayment | null>(null);
  const [rejecting, setRejecting] = useState<SubPayment | null>(null);

  const period = (m: number) => (m === 0 ? t('billing.period.0') : t('billing.period.n', { n: m }));

  const openReceipt = async (id: string) => {
    try {
      window.open(await fetchBlobUrl(`/platform/payments/${id}/receipt`), '_blank', 'noopener');
    } catch (err) {
      toast.error(tMsg(err instanceof Error ? err.message : null));
    }
  };

  const done = async () => {
    setConfirming(null);
    setRejecting(null);
    await refetch();
    onChanged?.();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(['PENDING', 'CONFIRMED', 'REJECTED', ''] as const).map((s) => (
          <button
            key={s || 'all'}
            onClick={() => setStatus(s)}
            className={`rounded-md border px-3 py-1 text-xs font-medium ${
              status === s ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
            }`}
          >
            {s ? t(`billing.pay.status.${s}`) : t('padm.filter.all')}
          </button>
        ))}
      </div>

      {error ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : loading && !data ? (
        <Skeleton className="h-32" />
      ) : !data?.length ? (
        <Card>
          <EmptyState icon={<Receipt className="h-6 w-6" />} title={t('padm.noPayments')} />
        </Card>
      ) : (
        <div className="space-y-3">
          {data.map((p) => (
            <Card key={p.id} className="flex flex-wrap items-center gap-4 p-4">
              <div className="min-w-[200px] flex-1">
                {p.organization && !organizationId ? (
                  <Link href={`/platform/${p.organizationId}`} className="font-semibold text-gray-900 hover:text-brand-600">
                    {p.organization.name}
                  </Link>
                ) : null}
                <p className="text-sm text-gray-700">
                  {p.tariffName} · {period(p.months)} · <span className="font-semibold">{formatNumber(p.amount)} so'm</span>
                </p>
                <p className="text-xs text-gray-500">
                  {formatDate(p.createdAt)} · {t(`billing.method.${p.method}`)}
                  {p.payerName ? ` · ${p.payerName}` : ''}
                </p>
                {p.note ? <p className="mt-1 text-xs italic text-gray-500">“{p.note}”</p> : null}
                {p.status === 'REJECTED' && p.rejectReason ? (
                  <p className="mt-1 text-xs text-red-600">{t('billing.rejected', { reason: p.rejectReason })}</p>
                ) : null}
                {p.status === 'CONFIRMED' && p.periodEnd ? (
                  <p className="mt-1 text-xs text-emerald-700">→ {formatDate(p.periodEnd)}</p>
                ) : null}
              </div>
              <Badge color={p.status === 'CONFIRMED' ? 'green' : p.status === 'REJECTED' ? 'red' : 'amber'}>
                {t(`billing.pay.status.${p.status}`)}
              </Badge>
              <div className="flex flex-wrap gap-2">
                {p.hasReceipt ? (
                  <Button size="sm" variant="secondary" onClick={() => openReceipt(p.id)}>
                    <FileText className="h-4 w-4" /> {t('padm.viewReceipt')}
                  </Button>
                ) : (
                  <span className="self-center text-xs text-gray-400">{t('padm.noReceipt')}</span>
                )}
                {p.status === 'PENDING' ? (
                  <>
                    <Button size="sm" onClick={() => setConfirming(p)}>
                      <Check className="h-4 w-4" /> {t('padm.confirm')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRejecting(p)}>
                      <X className="h-4 w-4" /> {t('padm.reject')}
                    </Button>
                  </>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      )}

      {confirming ? <ConfirmPaymentDialog payment={confirming} onClose={() => setConfirming(null)} onDone={done} /> : null}
      {rejecting ? <RejectPaymentDialog payment={rejecting} onClose={() => setRejecting(null)} onDone={done} /> : null}
    </div>
  );
}

function ConfirmPaymentDialog({ payment, onClose, onDone }: { payment: SubPayment; onClose: () => void; onDone: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [months, setMonths] = useState(String(payment.months));
  const [amount, setAmount] = useState(String(payment.amount));
  const [busy, setBusy] = useState(false);
  const period = (m: number) => (m === 0 ? t('billing.period.0') : t('billing.period.n', { n: m }));
  const submit = async () => {
    setBusy(true);
    try {
      await api.post(`/platform/payments/${payment.id}/confirm`, { months: Number(months), amount: Number(amount) });
      toast.success(t('padm.confirmed'));
      onDone();
    } catch (err) {
      toast.error(tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('padm.confirmTitle')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={submit} loading={busy}>
            {t('padm.confirm')}
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-gray-600">
        {t('padm.confirmText', { org: payment.organization?.name ?? '', tariff: payment.tariffName, period: period(Number(months)) })}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('billing.payPeriod')}>
          <Select value={months} onChange={(e) => setMonths(e.target.value)}>
            {[1, 2, 3, 6, 12, 24, 0].map((m) => (
              <option key={m} value={m}>
                {period(m)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('padm.amountReceived')}>
          <Input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}

function RejectPaymentDialog({ payment, onClose, onDone }: { payment: SubPayment; onClose: () => void; onDone: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await api.post(`/platform/payments/${payment.id}/reject`, { reason });
      toast.success(t('padm.rejected'));
      onDone();
    } catch (err) {
      toast.error(tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('padm.reject')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" onClick={submit} loading={busy} disabled={reason.trim().length < 2}>
            {t('padm.reject')}
          </Button>
        </>
      }
    >
      <Field label={t('padm.rejectReason')}>
        <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} autoFocus />
      </Field>
    </Dialog>
  );
}
