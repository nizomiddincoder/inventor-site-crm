'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, Plus, Trash2 } from 'lucide-react';
import type { StudentStatus } from '@edu-crm/shared';
import { StudentStatus as StudentStatusEnum, formatCurrency, formatDate } from '@edu-crm/shared';
import { useApiQuery, useDebounce } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api, downloadCsv } from '@/lib/api';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { PageTitle } from '@/components/layout/page-header';
import { Badge, Button, Card, EmptyState, ErrorState, Input, Select, TableSkeleton } from '@/components/ui';
import { Checkbox, Pagination, Table, Td, Th, Tr } from '@/components/table';
import { STATUS_BADGE_COLORS } from '@/lib/constants';
import { StudentFormDialog } from '@/components/students/student-form-dialog';

export interface StudentRow {
  id: string;
  fullName: string;
  phone: string;
  status: StudentStatus;
  createdAt: string;
  enrollments: { id: string; course?: { name: string } | null; group?: { name: string } | null }[];
  totalFinal: number;
  totalPaid: number;
  totalDebt: number;
  paymentStatus: 'PAID' | 'PARTIALLY_PAID' | 'UNPAID';
}

export default function StudentsPage() {
  const { can } = useAuth();
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const [q, setQ] = useState('');
  const debouncedQ = useDebounce(q);
  const [status, setStatus] = useState('');
  const [courseId, setCourseId] = useState('');
  const [groupId, setGroupId] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [formOpen, setFormOpen] = useState(false);

  const query =
    `/students?page=${page}&limit=15` +
    (debouncedQ ? `&q=${encodeURIComponent(debouncedQ)}` : '') +
    (status ? `&status=${status}` : '') +
    (courseId ? `&courseId=${courseId}` : '') +
    (groupId ? `&groupId=${groupId}` : '') +
    (paymentStatus ? `&paymentStatus=${paymentStatus}` : '');

  const { data, meta, loading, error, refetch } = useApiQuery<StudentRow[]>(query, [query]);
  const courses = useApiQuery<{ id: string; name: string }[]>('/courses?limit=100');
  const groups = useApiQuery<{ id: string; name: string }[]>('/groups?limit=100');

  const canWrite = can('students.write');
  const allChecked = useMemo(
    () => (data ?? []).length > 0 && (data ?? []).every((s) => selected.has(s.id)),
    [data, selected]
  );

  const toggleAll = (checked: boolean) => {
    setSelected(checked ? new Set((data ?? []).map((s) => s.id)) : new Set());
  };
  const toggleOne = (id: string, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const bulkStatus = async (newStatus: StudentStatus) => {
    try {
      const res = await api.post('/students/bulk', { ids: [...selected], action: 'status', status: newStatus });
      toast.success(tMsg(res.message));
      setSelected(new Set());
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  const bulkDelete = async () => {
    if (!confirm(`${selected.size} ${t('students.title').toLowerCase()} — ${t('common.delete')}?`)) return;
    try {
      const res = await api.post('/students/bulk', { ids: [...selected], action: 'delete' });
      toast.success(tMsg(res.message));
      setSelected(new Set());
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  return (
    <div>
      <PageTitle title={t('students.title')} description={t('students.subtitle')} />

      {/* Filters and the page's actions share one row on wide screens; the fields give way to fit */}
      <div className="mb-4 mt-3 flex flex-wrap items-center gap-2 md:mt-0 lg:flex-nowrap">
        <div className="w-64 lg:w-auto lg:min-w-[11rem] lg:max-w-xs lg:flex-1">
          <Input placeholder={t('students.search')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-40 min-w-0">
          <option value="">{t('students.allStatuses')}</option>
          {Object.values(StudentStatusEnum).map((v) => <option key={v} value={v}>{tEnum('studentStatus', v)}</option>)}
        </Select>
        <Select value={courseId} onChange={(e) => { setCourseId(e.target.value); setPage(1); }} className="w-40 min-w-0">
          <option value="">{t('students.allCourses')}</option>
          {(courses.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Select value={groupId} onChange={(e) => { setGroupId(e.target.value); setPage(1); }} className="w-40 min-w-0">
          <option value="">{t('students.allGroups')}</option>
          {(groups.data ?? []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </Select>
        <Select value={paymentStatus} onChange={(e) => { setPaymentStatus(e.target.value); setPage(1); }} className="w-40 min-w-0">
          <option value="">{t('students.anyPayment')}</option>
          {(['PAID', 'PARTIALLY_PAID', 'UNPAID'] as const).map((v) => (
            <option key={v} value={v}>{tEnum('paymentStatus', v)}</option>
          ))}
        </Select>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {can('data.export') ? (
            <Button
              variant="outline"
              className="whitespace-nowrap"
              title={t('common.exportCsv')}
              onClick={() => void downloadCsv(`/students/export${query.replace('/students', '')}`, 'students')}
            >
              <Download className="h-4 w-4" /> <span className="lg:hidden 2xl:inline">{t('common.exportCsv')}</span>
            </Button>
          ) : null}
          {canWrite ? (
            <Button className="whitespace-nowrap" onClick={() => setFormOpen(true)}>
              <Plus className="h-4 w-4" /> {t('students.add')}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Bulk action bar */}
      {canWrite && selected.size > 0 ? (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5">
          <p className="text-sm font-medium text-brand-800">{selected.size} {t('common.selected')}</p>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Select
              className="w-40"
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) void bulkStatus(e.target.value as StudentStatus);
                e.target.value = '';
              }}
              aria-label={t('students.bulk.changeStatus')}
            >
              <option value="">{t('students.bulk.changeStatus')}</option>
              {Object.values(StudentStatusEnum).map((v) => <option key={v} value={v}>{tEnum('studentStatus', v)}</option>)}
            </Select>
            {can('students.delete') ? (
              <Button size="sm" variant="danger" onClick={() => void bulkDelete()}>
                <Trash2 className="h-3.5 w-3.5" /> {t('common.delete')}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      <Card>
        {loading && !data ? (
          <TableSkeleton rows={8} cols={7} />
        ) : error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : (data ?? []).length === 0 ? (
          <EmptyState
            title={t('students.empty')}
            description={t('students.emptyHint')}
            action={canWrite ? <Button onClick={() => setFormOpen(true)}><Plus className="h-4 w-4" /> {t('students.add')}</Button> : undefined}
          />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  {canWrite ? (
                    <Th className="w-10">
                      <Checkbox checked={allChecked} onChange={toggleAll} />
                    </Th>
                  ) : null}
                  <Th>{t('students.col.name')}</Th>
                  <Th>{t('students.col.phone')}</Th>
                  <Th>{t('students.col.courses')}</Th>
                  <Th>{t('students.col.status')}</Th>
                  <Th>{t('students.col.payment')}</Th>
                  <Th align="right">{t('students.col.debt')}</Th>
                  <Th>{t('students.col.registered')}</Th>
                </tr>
              </thead>
              <tbody>
                {(data ?? []).map((s) => (
                  <Tr key={s.id}>
                    {canWrite ? (
                      <Td>
                        <Checkbox checked={selected.has(s.id)} onChange={(c) => toggleOne(s.id, c)} />
                      </Td>
                    ) : null}
                    <Td>
                      <Link href={`/students/${s.id}`} className="font-medium text-gray-900 hover:text-brand-600">
                        {s.fullName}
                      </Link>
                    </Td>
                    <Td className="whitespace-nowrap tabular-nums">{s.phone}</Td>
                    <Td className="max-w-[220px] truncate">
                      {s.enrollments.map((e) => e.course?.name).filter(Boolean).join(', ') || '—'}
                    </Td>
                    <Td>
                      <Badge color={STATUS_BADGE_COLORS[s.status]}>{tEnum('studentStatus', s.status)}</Badge>
                    </Td>
                    <Td>
                      <Badge color={STATUS_BADGE_COLORS[s.paymentStatus]}>{tEnum('paymentStatus', s.paymentStatus)}</Badge>
                    </Td>
                    <Td align="right" className={s.totalDebt > 0 ? 'font-medium text-red-600' : 'text-gray-400'}>
                      {s.totalDebt > 0 ? formatCurrency(s.totalDebt) : '—'}
                    </Td>
                    <Td className="whitespace-nowrap">{formatDate(s.createdAt)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            {meta ? (
              <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onChange={setPage} />
            ) : null}
          </>
        )}
      </Card>

      <StudentFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onSaved={refetch}
      />
    </div>
  );
}
