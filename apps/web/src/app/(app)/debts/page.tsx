'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Clock, Download, Wallet } from 'lucide-react';
import { formatCurrency, formatDate } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { downloadCsv } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Card, EmptyState, ErrorState, Input, Select, TableSkeleton } from '@/components/ui';
import { Pagination, Table, Td, Th, Tr } from '@/components/table';
import { useAuth } from '@/lib/auth';
import { FitText } from '@/components/fit-text';

interface DebtRow {
  id: string;
  student: { id: string; fullName: string; phone: string };
  course?: { name: string } | null;
  group?: { name: string } | null;
  totalPrice: number;
  paid: number;
  debt: number;
  endDate?: string | null;
  lastPayment?: { paidAt: string; amount: number } | null;
  overdue: boolean;
}

export default function DebtsPage() {
  const { can } = useAuth();
  const { t } = useI18n();
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);

  const query = `/debts?page=${page}&limit=15&filter=${filter}` + (q ? `&q=${encodeURIComponent(q)}` : '');
  const { data, meta, loading, error, refetch } = useApiQuery<DebtRow[]>(query, [query]);

  const summary = meta as unknown as { totalDebt?: number; debtorsCount?: number; overdueCount?: number } | undefined;

  const filters = [
    { value: 'all', key: 'debts.filter.all' },
    { value: 'overdue', key: 'debts.filter.overdue' },
    { value: 'due_soon', key: 'debts.filter.dueSoon' },
    { value: 'high', key: 'debts.filter.high' },
  ];

  return (
    <div>
      <PageHeader
        title={t('debts.title')}
        description={t('debts.subtitle')}
        actions={
          can('data.export') ? (<button
            onClick={() => void downloadCsv('/debts/export', 'debts')}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-gray-300 bg-card px-3.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            <Download className="h-4 w-4" /> {t('common.exportCsv')}
          </button>) : undefined
        }
      >
        <Select value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }} className="w-52">
          {filters.map((f) => <option key={f.value} value={f.value}>{t(f.key)}</option>)}
        </Select>
        <div className="w-60">
          <Input placeholder={t('debts.search')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
      </PageHeader>

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="flex items-center gap-4 p-5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 text-red-600">
            <Wallet className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-gray-500">{t('debts.totalDebt')}</p>
            <FitText className="mt-1 text-4xl font-extrabold leading-none tracking-tight tabular-nums text-gray-900">{formatCurrency(summary?.totalDebt ?? 0)}</FitText>
          </div>
        </Card>
        <Card className="flex items-center gap-4 p-5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
            <Clock className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-gray-500">{t('debts.dueSoon')}</p>
            <FitText className="mt-1 text-4xl font-extrabold leading-none tabular-nums text-gray-900">{summary?.debtorsCount ?? 0} <span className="text-[0.45em] font-semibold text-gray-500">{t('debts.debtors')}</span></FitText>
          </div>
        </Card>
        <Card className="flex items-center gap-4 p-5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 text-red-600">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-gray-500">{t('debts.overdue')}</p>
            <FitText className="mt-1 text-4xl font-extrabold leading-none tabular-nums text-red-600">{summary?.overdueCount ?? 0}</FitText>
          </div>
        </Card>
      </div>


      <Card>
        {loading && !data ? (
          <TableSkeleton rows={8} cols={6} />
        ) : error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : (data ?? []).length === 0 ? (
          <EmptyState title={t('debts.empty')} description={t('debts.emptyHint')} />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t('debts.col.student')}</Th>
                  <Th>{t('debts.col.course')}</Th>
                  <Th align="right">{t('debts.col.total')}</Th>
                  <Th align="right">{t('debts.col.paid')}</Th>
                  <Th align="right">{t('debts.col.debt')}</Th>
                  <Th>{t('debts.col.dueDate')}</Th>
                  <Th>{t('debts.col.lastPayment')}</Th>
                </tr>
              </thead>
              <tbody>
                {(data ?? []).map((d) => (
                  <Tr key={d.id}>
                    <Td>
                      <Link href={`/students/${d.student.id}`} className="font-medium text-gray-900 hover:text-brand-600">
                        {d.student.fullName}
                      </Link>
                      <span className="block text-xs text-gray-400">{d.student.phone}</span>
                    </Td>
                    <Td className="text-gray-500">{[d.course?.name, d.group?.name].filter(Boolean).join(' · ') || '—'}</Td>
                    <Td className="whitespace-nowrap" align="right">{formatCurrency(d.totalPrice)}</Td>
                    <Td align="right" className="whitespace-nowrap text-brand-600">{formatCurrency(d.paid)}</Td>
                    <Td align="right" className="whitespace-nowrap text-base font-extrabold text-red-600">{formatCurrency(d.debt)}</Td>
                    <Td>
                      {d.endDate ? (
                        <span className="inline-flex items-center gap-1.5">
                          {formatDate(d.endDate)}
                          {d.overdue ? <Badge color="red">{t('debts.overdueBadge')}</Badge> : null}
                        </span>
                      ) : '—'}
                    </Td>
                    <Td className="whitespace-nowrap text-gray-500">{d.lastPayment ? formatDate(d.lastPayment.paidAt) : t('common.never')}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            {meta ? <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onChange={setPage} /> : null}
          </>
        )}
      </Card>
    </div>
  );
}
