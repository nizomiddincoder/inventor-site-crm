'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, Eye, X } from 'lucide-react';
import { formatCurrency, formatDate } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api, fetchBlobUrl } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Pagination, TableSkeleton, Textarea } from '@/components/ui';
import { Table, Td, Th, Tr } from '@/components/table';
import { Dialog } from '@/components/dialog';

type Status = 'PENDING' | 'CONFIRMED' | 'REJECTED';

interface RequestRow {
  id: string;
  amount: number;
  method: string;
  status: Status;
  createdAt: string;
  reviewedAt: string | null;
  rejectReason: string | null;
  hasReceipt: boolean;
  student: { id: string; fullName: string; phone: string };
  enrollment: { course: { name: string }; group?: { name: string } | null; debt: number };
  reviewedBy?: { fullName: string } | null;
}

const STATUSES: Status[] = ['PENDING', 'CONFIRMED', 'REJECTED'];

export default function PaymentRequestsPage() {
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState<Status>('PENDING');
  const [page, setPage] = useState(1);
  const query = `/payment-requests?status=${status}&page=${page}&limit=20`;
  const { data, meta, loading, error, refetch } = useApiQuery<RequestRow[]>(query, [query]);
  const canWrite = can('payments.confirm');

  const [confirming, setConfirming] = useState<RequestRow | null>(null);
  const [rejecting, setRejecting] = useState<RequestRow | null>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);

  const openReceipt = async (r: RequestRow) => {
    try {
      const url = await fetchBlobUrl(`/payment-requests/${r.id}/receipt`);
      setReceiptUrl(url);
    } catch (err) {
      toast.error(t('payreq.col.receipt'), (err as Error).message);
    }
  };

  const doConfirm = async () => {
    if (!confirming) return;
    setSaving(true);
    try {
      const value = Number(amount.replace(/\s/g, ''));
      await api.post(`/payment-requests/${confirming.id}/confirm`, value > 0 ? { amount: value } : {});
      toast.success(t('payreq.confirmed'), `${confirming.student.fullName} — ${formatCurrency(value > 0 ? value : confirming.amount)}`);
      setConfirming(null);
      void refetch();
    } catch (err) {
      toast.error(t('payreq.confirmTitle'), (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const doReject = async () => {
    if (!rejecting) return;
    setSaving(true);
    try {
      await api.post(`/payment-requests/${rejecting.id}/reject`, { reason });
      toast.success(t('payreq.rejected'), rejecting.student.fullName);
      setRejecting(null);
      void refetch();
    } catch (err) {
      toast.error(t('payreq.rejectTitle'), (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const pendingCount = (meta as unknown as { pendingCount?: number } | undefined)?.pendingCount ?? 0;

  return (
    <div>
      <Link href="/payments" className="mb-3 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800">
        <ArrowLeft className="h-4 w-4" /> {t('payments.title')}
      </Link>
      <PageHeader title={t('payreq.title')} description={t('payreq.subtitle')} />

      <div className="mb-4 flex flex-wrap gap-2">
        {STATUSES.map((s) => (
          <button
            key={s}
            onClick={() => { setStatus(s); setPage(1); }}
            className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-medium ${
              status === s ? 'bg-primary text-primary-fg' : 'border border-gray-300 bg-card text-gray-700 hover:bg-gray-50'
            }`}
          >
            {t(`payreq.tab.${s}`)}
            {s === 'PENDING' && pendingCount > 0 ? (
              <span className={`rounded-full px-1.5 text-xs ${status === s ? 'bg-card/25' : 'bg-red-100 text-red-700'}`}>{pendingCount}</span>
            ) : null}
          </button>
        ))}
      </div>

      <Card>
        {loading && !data ? (
          <TableSkeleton rows={6} cols={6} />
        ) : error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : (data ?? []).length === 0 ? (
          <EmptyState title={t('payreq.empty')} description={t('payreq.emptyHint')} />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t('payreq.col.date')}</Th>
                  <Th>{t('payreq.col.student')}</Th>
                  <Th>{t('payreq.col.course')}</Th>
                  <Th align="right">{t('payreq.col.amount')}</Th>
                  <Th align="right">{t('payreq.col.debt')}</Th>
                  <Th>{t('payreq.col.receipt')}</Th>
                  <Th>{status === 'PENDING' ? '' : t('payreq.col.reviewed')}</Th>
                </tr>
              </thead>
              <tbody>
                {(data ?? []).map((r) => (
                  <Tr key={r.id}>
                    <Td className="whitespace-nowrap text-gray-500">{formatDate(r.createdAt)}</Td>
                    <Td>
                      <Link href={`/students/${r.student.id}`} className="font-medium text-gray-900 hover:text-brand-600">
                        {r.student.fullName}
                      </Link>
                      <span className="block text-xs text-gray-400">{r.student.phone}</span>
                    </Td>
                    <Td className="text-gray-600">{[r.enrollment.course.name, r.enrollment.group?.name].filter(Boolean).join(' · ')}</Td>
                    <Td align="right" className="whitespace-nowrap font-semibold text-gray-900">{formatCurrency(r.amount)}</Td>
                    <Td align="right" className="whitespace-nowrap text-red-600">{formatCurrency(r.enrollment.debt)}</Td>
                    <Td>
                      {r.hasReceipt ? (
                        <button onClick={() => void openReceipt(r)} className="inline-flex items-center gap-1 text-sm text-brand-600 hover:underline">
                          <Eye className="h-4 w-4" /> {t('payreq.viewReceipt')}
                        </button>
                      ) : (
                        <span className="text-gray-400">{t('payreq.noReceipt')}</span>
                      )}
                    </Td>
                    <Td>
                      {status === 'PENDING' ? (
                        canWrite ? (
                          <div className="flex justify-end gap-1.5">
                            <Button size="sm" onClick={() => { setConfirming(r); setAmount(String(r.amount)); }}>
                              <Check className="h-4 w-4" /> {t('payreq.confirm')}
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => { setRejecting(r); setReason(''); }}>
                              <X className="h-4 w-4" /> {t('payreq.reject')}
                            </Button>
                          </div>
                        ) : null
                      ) : (
                        <span className="text-sm text-gray-500">
                          {r.reviewedBy?.fullName ?? '—'}
                          {r.reviewedAt ? ` · ${formatDate(r.reviewedAt)}` : ''}
                          {r.rejectReason ? <span className="block text-xs text-red-500">{r.rejectReason}</span> : null}
                        </span>
                      )}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            {meta ? <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onChange={setPage} /> : null}
          </>
        )}
      </Card>

      <Dialog
        open={Boolean(confirming)}
        onClose={() => setConfirming(null)}
        title={t('payreq.confirmTitle')}
        description={t('payreq.confirmDesc')}
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirming(null)} disabled={saving}>{t('common.cancel')}</Button>
            <Button onClick={() => void doConfirm()} loading={saving}>{t('payreq.confirm')}</Button>
          </>
        }
      >
        {confirming ? (
          <div className="space-y-3">
            <p className="text-sm text-gray-700">
              <strong>{confirming.student.fullName}</strong> · {confirming.enrollment.course.name}
              <Badge color="red" className="ml-2">{t('payreq.col.debt')}: {formatCurrency(confirming.enrollment.debt)}</Badge>
            </p>
            <Field label={t('payreq.amount')}>
              <Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={Boolean(rejecting)}
        onClose={() => setRejecting(null)}
        title={t('payreq.rejectTitle')}
        footer={
          <>
            <Button variant="outline" onClick={() => setRejecting(null)} disabled={saving}>{t('common.cancel')}</Button>
            <Button variant="danger" onClick={() => void doReject()} loading={saving} disabled={reason.trim().length < 2}>
              {t('payreq.reject')}
            </Button>
          </>
        }
      >
        <Field label={t('payreq.reason')}>
          <Textarea rows={3} value={reason} placeholder={t('payreq.reasonPh')} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </Dialog>

      <Dialog open={Boolean(receiptUrl)} onClose={() => { if (receiptUrl) URL.revokeObjectURL(receiptUrl); setReceiptUrl(null); }} title={t('payreq.col.receipt')} width="max-w-2xl">
        {receiptUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={receiptUrl} alt="receipt" className="mx-auto max-h-[55vh] rounded-lg" onError={() => window.open(receiptUrl, '_blank')} />
        ) : null}
      </Dialog>
    </div>
  );
}
