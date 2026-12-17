'use client';

import { useState } from 'react';
import clsx from 'clsx';
import { Download, Pencil, Plus, Receipt, Tags, Trash2 } from 'lucide-react';
import { formatCurrency, formatDate } from '@edu-crm/shared';
import { api, downloadCsv } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiQuery, useDebounce } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { Button, Card, CardHeader, EmptyState, ErrorState, Input, TableSkeleton } from '@/components/ui';
import { Pagination, Table, Td, Th, Tr } from '@/components/table';
import { ConfirmDialog } from '@/components/dialog';
import { ExpenseDialog } from '@/components/expenses/expense-dialog';
import { CategoryDialog } from '@/components/expenses/category-dialog';
import { EXPENSE_UNITS, ExpenseCharts } from '@/components/expenses/expense-charts';
import { FALLBACK_COLOR, type ExpenseCategory, type ExpenseDynamics, type ExpenseRow, type ExpenseUnit } from '@/components/expenses/types';

export default function ExpensesPage() {
  const { can } = useAuth();
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const canWrite = can('expenses.write');
  const canManage = can('expenses.manage');

  const [unit, setUnit] = useState<ExpenseUnit>('day');
  /** A bar picked in the chart: the donut and the list show only that day / week / month. */
  const [bucket, setBucket] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const debouncedQ = useDebounce(q);
  const [categoryId, setCategoryId] = useState('');
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseRow | null>(null);
  const [catOpen, setCatOpen] = useState(false);
  const [deleting, setDeleting] = useState<ExpenseRow | null>(null);
  const [busy, setBusy] = useState(false);

  const dynamicsPath = `/expenses/dynamics?unit=${unit}`;
  const dynamics = useApiQuery<ExpenseDynamics>(dynamicsPath, [dynamicsPath]);
  const chart = dynamics.data?.unit === unit ? dynamics.data : null;
  const first = chart?.buckets[bucket ?? 0];
  const last = chart?.buckets[bucket ?? chart.buckets.length - 1];

  const filters = [
    first && last ? `from=${encodeURIComponent(first.from)}&to=${encodeURIComponent(last.to)}` : '',
    debouncedQ ? `q=${encodeURIComponent(debouncedQ)}` : '',
    categoryId ? `categoryId=${categoryId}` : '',
  ].filter(Boolean).join('&');
  const listPath = `/expenses?page=${page}&limit=20&${filters}`;

  const list = useApiQuery<ExpenseRow[]>(listPath, [listPath]);
  const categories = useApiQuery<ExpenseCategory[]>('/expense-categories');

  const refreshAll = () => {
    void list.refetch();
    void dynamics.refetch();
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      const res = await api.delete(`/expenses/${deleting.id}`);
      toast.success(tMsg(res.message));
      setDeleting(null);
      refreshAll();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  const totalAmount = (list.meta as { totalAmount?: number } | null | undefined)?.totalAmount;

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('expenses.title')}
        description={t('expenses.subtitle')}
        actions={
          <>
            {can('data.export') ? (<button
              onClick={() => void downloadCsv(`/expenses/export?${filters}`, 'expenses')}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-gray-300 bg-card px-3.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              <Download className="h-4 w-4" /> <span className="lg:hidden 2xl:inline">{t('common.exportCsv')}</span>
            </button>) : null}
            {canManage ? (
              <Button variant="outline" onClick={() => setCatOpen(true)}>
                <Tags className="h-4 w-4" /> <span className="lg:hidden 2xl:inline">{t('expenses.categories')}</span>
              </Button>
            ) : null}
            {canWrite ? (
              <Button onClick={() => { setEditing(null); setFormOpen(true); }}>
                <Plus className="h-4 w-4" /> {t('expenses.add')}
              </Button>
            ) : null}
          </>
        }
      >
          <div className="inline-flex rounded-lg bg-gray-100 p-1">
            {EXPENSE_UNITS.map((u) => (
              <button
                key={u}
                type="button"
                aria-pressed={unit === u}
                onClick={() => { setUnit(u); setBucket(null); setPage(1); }}
                className={clsx('rounded-md px-3 py-1.5 text-xs font-medium transition-colors', unit === u ? 'bg-card text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800')}
              >
                {t(`xp.unit.${u}`)}
              </button>
            ))}
          </div>
          <div className="w-56 lg:w-auto lg:max-w-[15rem] lg:flex-1">
            <Input placeholder={t('expenses.search')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          </div>
      </PageHeader>

      <ExpenseCharts
        data={chart}
        categoryId={categoryId}
        onCategory={(id) => { setCategoryId(id); setPage(1); }}
        bucket={bucket}
        onBucket={(i) => { setBucket(i); setPage(1); }}
      />

      {/* Table */}
      <Card>
        <CardHeader
          title={t('expenses.list')}
          subtitle={totalAmount !== undefined && (categoryId || debouncedQ) ? `${t('common.total')}: ${formatCurrency(totalAmount)}` : undefined}
        />
        {list.loading && !list.data ? (
          <TableSkeleton rows={8} cols={7} />
        ) : list.error ? (
          <ErrorState message={list.error} onRetry={list.refetch} />
        ) : (list.data ?? []).length === 0 ? (
          <EmptyState
            title={t('expenses.empty')}
            description={t('expenses.emptyHint')}
            icon={<Receipt className="h-6 w-6" />}
            action={canWrite ? <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus className="h-4 w-4" /> {t('expenses.add')}</Button> : undefined}
          />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t('expenses.col.date')}</Th>
                  <Th>{t('expenses.col.whatFor')}</Th>
                  <Th>{t('expenses.col.toWhom')}</Th>
                  <Th align="right">{t('expenses.col.amount')}</Th>
                  <Th className="w-20">{''}</Th>
                </tr>
              </thead>
              <tbody>
                {(list.data ?? []).map((e) => (
                  <Tr key={e.id}>
                    <Td className="whitespace-nowrap text-gray-600">{formatDate(e.paidAt)}</Td>
                    <Td className="max-w-[280px]">
                      <span className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: `${e.category.color ?? FALLBACK_COLOR}1f`, color: e.category.color ?? FALLBACK_COLOR }}>
                        {e.category.name}
                      </span>
                      <p className="mt-1 truncate text-[13px] text-gray-800" title={e.description}>{e.description}</p>
                      {e.receiptNo || e.note ? (
                        <p className="truncate text-[11px] text-gray-400" title={e.note ?? undefined}>
                          {e.receiptNo ? `№ ${e.receiptNo}` : ''}{e.receiptNo && e.note ? ' · ' : ''}{e.note ?? ''}
                        </p>
                      ) : null}
                    </Td>
                    <Td>
                      <p className="font-medium text-gray-900">{e.payeeName}</p>
                      <p className="text-[11px] text-gray-400">{t(`expenses.payee.${e.payeeType}`)}</p>
                    </Td>
                    <Td align="right" className="whitespace-nowrap text-base font-extrabold text-red-600">−{formatCurrency(e.amount)}</Td>
                    <Td align="right">
                      <div className="flex justify-end gap-1">
                        {e.canEdit ? (
                          <button onClick={() => { setEditing(e); setFormOpen(true); }} className="rounded p-1.5 text-gray-400 hover:bg-gray-50 hover:text-gray-700" aria-label={t('common.edit')}>
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                        {e.canDelete ? (
                          <button onClick={() => setDeleting(e)} className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-500" aria-label={t('common.delete')}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            {list.meta ? <Pagination page={list.meta.page} totalPages={list.meta.totalPages} total={list.meta.total} onChange={setPage} /> : null}
          </>
        )}
      </Card>

      <ExpenseDialog
        open={formOpen}
        expense={editing}
        categories={(categories.data ?? []).filter((c) => c.isActive || c.id === editing?.category.id)}
        onClose={() => setFormOpen(false)}
        onSaved={refreshAll}
      />
      {canManage ? (
        <CategoryDialog open={catOpen} onClose={() => setCatOpen(false)} onChanged={() => { void categories.refetch(); refreshAll(); }} />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => void remove()}
        title={t('expenses.deleteTitle')}
        message={deleting ? t('expenses.deleteConfirm', { amount: formatCurrency(deleting.amount), payee: deleting.payeeName }) : ''}
        confirmLabel={t('common.delete')}
        loading={busy}
      />
    </div>
  );
}
