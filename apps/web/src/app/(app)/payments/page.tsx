'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Download, Inbox, Plus } from 'lucide-react';
import type { PaymentMethod } from '@edu-crm/shared';
import { PaymentMethod as PaymentMethodEnum, formatCurrency, formatDate } from '@edu-crm/shared';
import { useApiQuery, useDebounce } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { downloadCsv } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Card, EmptyState, ErrorState, Input, Select, TableSkeleton } from '@/components/ui';
import { Pagination, Table, Td, Th, Tr } from '@/components/table';
import { STATUS_BADGE_COLORS } from '@/lib/constants';
import { PaymentDialog } from '@/components/payments/payment-dialog';

interface PaymentRow {
  id: string;
  amount: number;
  method: PaymentMethod;
  transactionId?: string | null;
  note?: string | null;
  paidAt: string;
  student: { fullName: string; phone: string };
  enrollment: { course?: { name: string } | null; group?: { name: string } | null };
  createdBy?: { fullName: string } | null;
}

export default function PaymentsPage() {
  const { can } = useAuth();
  const { t, tEnum } = useI18n();
  const [q, setQ] = useState('');
  const debounced = useDebounce(q);
  const [method, setMethod] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);

  const query =
    `/payments?page=${page}&limit=15` +
    (debounced ? `&q=${encodeURIComponent(debounced)}` : '') +
    (method ? `&method=${method}` : '') +
    (from ? `&from=${new Date(from).toISOString()}` : '') +
    (to ? `&to=${new Date(to).toISOString()}` : '');

  const { data, meta, loading, error, refetch } = useApiQuery<PaymentRow[]>(query, [query]);
  const canWrite = can('payments.write');
  // Only the counter is needed here (meta.pendingCount).
  const pendingRequests = useApiQuery<unknown[]>('/payment-requests?status=PENDING&limit=1');
  const pendingCount = (pendingRequests.meta as unknown as { pendingCount?: number } | undefined)?.pendingCount ?? 0;
  const totalAmount = (meta as unknown as { totalAmount?: number } | undefined)?.totalAmount;

  return (
    <div>
      <PageHeader
        title={t('payments.title')}
        description={totalAmount !== undefined ? `${t('payments.totalInFilter')}: ${formatCurrency(totalAmount)}` : t('payments.subtitle')}
        actions={
          <>
            <Link
              href="/payments/requests"
              title={t('payreq.link')}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-gray-300 bg-card px-3.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              <Inbox className="h-4 w-4" /> <span className="lg:hidden 2xl:inline">{t('payreq.link')}</span>
              {pendingCount > 0 ? <Badge color="red">{pendingCount} {t('payreq.pendingBadge')}</Badge> : null}
            </Link>
            {can('data.export') ? (<button
              onClick={() => void downloadCsv(`/payments/export${query.replace('/payments', '')}`, 'payments')}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-gray-300 bg-card px-3.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              <Download className="h-4 w-4" /> <span className="lg:hidden 2xl:inline">{t('common.exportCsv')}</span>
            </button>) : null}
            {canWrite ? (
              <button
                onClick={() => setDialogOpen(true)}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-3.5 text-sm font-medium text-primary-fg hover:bg-primary/90"
              >
                <Plus className="h-4 w-4" /> {t('payments.record')}
              </button>
            ) : null}
          </>
        }
      >
          <div className="w-60 lg:w-auto lg:!min-w-[9rem] lg:flex-1">
            <Input placeholder={t('payments.search')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          </div>
          <Select value={method} onChange={(e) => { setMethod(e.target.value); setPage(1); }} className="w-40 !min-w-[9.5rem]">
            <option value="">{t('payments.allMethods')}</option>
            {Object.values(PaymentMethodEnum).map((v) => (
              <option key={v} value={v}>{tEnum('paymentMethod', v)}</option>
            ))}
          </Select>
          <div className="w-36 shrink-0"><Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /></div>
          <div className="w-36 shrink-0"><Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} /></div>
      </PageHeader>

      <Card>
        {loading && !data ? (
          <TableSkeleton rows={8} cols={5} />
        ) : error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : (data ?? []).length === 0 ? (
          <EmptyState title={t('payments.empty')} description={t('payments.emptyHint')} />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t('payments.col.date')}</Th>
                  <Th>{t('payments.col.student')}</Th>
                  <Th>{t('payments.col.course')}</Th>
                  <Th align="right">{t('payments.col.amount')}</Th>
                  <Th>{t('payments.col.method')}</Th>
                  <Th>{t('payments.col.receivedBy')}</Th>
                </tr>
              </thead>
              <tbody>
                {(data ?? []).map((p) => (
                  <Tr key={p.id}>
                    <Td className="whitespace-nowrap">{formatDate(p.paidAt)}</Td>
                    <Td className="font-medium text-gray-900">{p.student.fullName}</Td>
                    <Td className="text-gray-500">{p.enrollment.course?.name ?? '—'}</Td>
                    <Td align="right" className="whitespace-nowrap font-semibold text-brand-600">{formatCurrency(p.amount)}</Td>
                    <Td><Badge color={STATUS_BADGE_COLORS.PAID}>{tEnum('paymentMethod', p.method)}</Badge></Td>
                    <Td className="text-gray-500">{p.createdBy?.fullName ?? '—'}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            {meta ? <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onChange={setPage} /> : null}
          </>
        )}
      </Card>

      <PaymentDialog open={dialogOpen} onClose={() => setDialogOpen(false)} onSaved={refetch} />
    </div>
  );
}
