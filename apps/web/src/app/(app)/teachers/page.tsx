'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Pencil, Plus } from 'lucide-react';
import type { SalaryType, TeacherStatus } from '@edu-crm/shared';
import { SalaryType as SalaryTypeEnum, TeacherStatus as TeacherStatusEnum, formatCurrency } from '@edu-crm/shared';
import { useApiQuery, useDebounce } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Select, TableSkeleton } from '@/components/ui';
import { Dialog } from '@/components/dialog';
import { Pagination, Table, Td, Th, Tr } from '@/components/table';
import { STATUS_BADGE_COLORS } from '@/lib/constants';
import { useBranch } from '@/lib/branch';
import { BranchMultiField } from '@/components/branch-multi-field';
import { SpecializationSelect } from '@/components/specialization-select';
import { QuestionnaireField, uploadQuestionnaire } from '@/components/questionnaire-field';

interface TeacherRow {
  id: string;
  fullName: string;
  phone?: string | null;
  email?: string | null;
  specialization?: string | null;
  experienceYears?: number | null;
  salaryType: SalaryType;
  salaryAmount?: number | null;
  status: TeacherStatus;
  groupsCount: number;
  userId?: string | null;
  branches?: { id: string; name: string }[];
}

export default function TeachersPage() {
  const { can } = useAuth();
  const { branches, branchId } = useBranch();
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const [q, setQ] = useState('');
  const debounced = useDebounce(q);
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<TeacherRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [docFile, setDocFile] = useState<File | null>(null);
  const [form, setForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    specialization: '',
    experienceYears: '',
    salaryType: SalaryTypeEnum.FIXED,
    salaryAmount: '',
    loginEmail: '',
    loginPassword: '',
    branchIds: [] as string[],
  });

  const query = `/teachers?page=${page}&limit=15` + (debounced ? `&q=${encodeURIComponent(debounced)}` : '');
  const { data, meta, loading, error, refetch } = useApiQuery<TeacherRow[]>(query, [query]);
  const canWrite = can('teachers.write');
  const canSalary = can('teachers.salary');

  const salaryTypeKey = (s: SalaryType) =>
    s === 'FIXED' ? 'teachers.salary.fixed' : s === 'HOURLY' ? 'teachers.salary.hourly' : 'teachers.salary.percent';

  const openDialog = (tt?: TeacherRow) => {
    setEditing(tt ?? null);
    setDocFile(null);
    setForm({
      fullName: tt?.fullName ?? '',
      phone: tt?.phone ?? '',
      email: tt?.email ?? '',
      specialization: tt?.specialization ?? '',
      experienceYears: tt?.experienceYears ? String(tt.experienceYears) : '',
      salaryType: tt?.salaryType ?? SalaryTypeEnum.FIXED,
      salaryAmount: tt?.salaryAmount != null ? String(tt.salaryAmount) : '',
      loginEmail: '',
      loginPassword: '',
      branchIds: tt ? (tt.branches ?? []).map((b) => b.id) : branchId ? [branchId] : [],
    });
    setDialogOpen(true);
  };

  const submit = async () => {
    if (!form.fullName.trim()) {
      toast.error(t('common.required'), t('leads.f.fullName'));
      return;
    }
    if ((form.loginEmail.trim() ? 1 : 0) !== (form.loginPassword ? 1 : 0)) {
      toast.error(t('common.required'), t('teachers.form.loginHint'));
      return;
    }
    setSaving(true);
    const body: Record<string, unknown> = {
      fullName: form.fullName.trim(),
      phone: form.phone || null,
      email: form.email || null,
      specialization: form.specialization || null,
      experienceYears: form.experienceYears ? Number(form.experienceYears) : null,
      salaryType: form.salaryType,
      salaryAmount: form.salaryAmount ? Number(form.salaryAmount) : null,
      ...(branches.length ? { branchIds: form.branchIds } : {}),
    };
    // Only send login credentials when they were entered (create, or edit of a
    // teacher that has no user account yet).
    if (form.loginEmail.trim() && form.loginPassword && !(editing && editing.userId)) {
      body.loginEmail = form.loginEmail.trim();
      body.loginPassword = form.loginPassword;
    }
    try {
      let teacherId = editing?.id;
      if (editing) {
        const res = await api.patch(`/teachers/${editing.id}`, body);
        toast.success(tMsg(res.message));
      } else {
        const res = await api.post<{ id: string }>('/teachers', body);
        teacherId = res.data.id;
        toast.success(tMsg(res.message));
      }
      // The employee is saved at this point; a failed file must not look like a failed hire.
      if (docFile && teacherId) {
        try {
          await uploadQuestionnaire(docFile, { teacherId });
        } catch (err) {
          toast.error(t('doc.failed'), tMsg(err instanceof Error ? err.message : null));
        }
      }
      setDialogOpen(false);
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={t('teachers.title')}
        description={t('teachers.subtitle')}
        actions={canWrite ? <Button onClick={() => openDialog()}><Plus className="h-4 w-4" /> {t('teachers.add')}</Button> : undefined}
      >
        <div className="w-64">
          <Input placeholder={t('teachers.search')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
      </PageHeader>

      <Card>
        {loading && !data ? (
          <TableSkeleton rows={6} cols={5} />
        ) : error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : (data ?? []).length === 0 ? (
          <EmptyState title={t('teachers.empty')} description={t('teachers.emptyHint')} action={canWrite ? <Button onClick={() => openDialog()}><Plus className="h-4 w-4" /> {t('teachers.add')}</Button> : undefined} />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t('teachers.col.teacher')}</Th>
                  <Th>{t('teachers.col.specialization')}</Th>
                  <Th>{t('teachers.col.contact')}</Th>
                  <Th align="center">{t('teachers.col.groups')}</Th>
                  {canSalary ? <Th>{t('teachers.col.salary')}</Th> : null}
                  <Th>{t('teachers.col.status')}</Th>
                  {canWrite ? <Th align="center">{t('common.actions')}</Th> : null}
                </tr>
              </thead>
              <tbody>
                {(data ?? []).map((tt) => (
                  <Tr key={tt.id}>
                    <Td>
                      <Link href={`/teachers/${tt.id}`} className="font-medium text-gray-900 hover:text-brand-600">{tt.fullName}</Link>
                      <span className="block text-xs text-gray-400">{tt.experienceYears ? `${tt.experienceYears} ${t('teachers.yrsExp')}` : ''}</span>
                    </Td>
                    <Td>
                      {tt.specialization ?? '—'}
                      {tt.branches?.length ? <span className="block text-xs text-gray-400">{tt.branches.map((b) => b.name).join(', ')}</span> : null}
                    </Td>
                    <Td className="text-gray-500">{[tt.phone, tt.email].filter(Boolean).join(' · ') || '—'}</Td>
                    <Td align="center">{tt.groupsCount}</Td>
                    {canSalary ? <Td>
                      {tt.salaryAmount != null ? (
                        <>
                          {formatCurrency(tt.salaryAmount)}
                          <span className="block text-xs text-gray-400">{t(salaryTypeKey(tt.salaryType))}</span>
                        </>
                      ) : '—'}
                    </Td> : null}
                    <Td>
                      <Badge color={STATUS_BADGE_COLORS[tt.status]}>
                        {tt.status === 'ACTIVE' ? tEnum('courseStatus', 'ACTIVE') : tEnum('courseStatus', 'INACTIVE')}
                      </Badge>
                    </Td>
                    {canWrite ? (
                      <Td align="center">
                        <button
                          onClick={() => openDialog(tt)}
                          title={t('common.edit')}
                          className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-brand-50 hover:text-brand-600"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                      </Td>
                    ) : null}
                  </Tr>
                ))}
              </tbody>
            </Table>
            {meta ? <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onChange={setPage} /> : null}
          </>
        )}
      </Card>

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editing ? t('teachers.form.edit') : t('teachers.form.new')}
        footer={
          <>
            <button onClick={() => setDialogOpen(false)} className="rounded-lg border border-gray-300 bg-card px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">{t('common.cancel')}</button>
            <button onClick={submit} disabled={saving} className="rounded-xl bg-primary px-3.5 py-2 text-sm font-medium text-primary-fg hover:bg-primary/90 disabled:opacity-60">
              {saving ? t('common.saving') : t('common.save')}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t('leads.f.fullName')} required>
              <Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </Field>
            <SpecializationSelect value={form.specialization} onChange={(specialization) => setForm((f) => ({ ...f, specialization }))} />
          </div>
          <BranchMultiField value={form.branchIds} onChange={(ids) => setForm({ ...form, branchIds: ids })} hint={t('teachers.form.branchesHint')} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t('teachers.form.phone')}>
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            <Field label={t('teachers.form.email')}>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
          </div>
          <div className={`grid grid-cols-1 gap-4 ${canSalary ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
            <Field label={t('teachers.form.experience')}>
              <Input type="number" min={0} value={form.experienceYears} onChange={(e) => setForm({ ...form, experienceYears: e.target.value })} />
            </Field>
            {canSalary ? <>
            <Field label={t('teachers.form.salaryType')}>
              <Select value={form.salaryType} onChange={(e) => setForm({ ...form, salaryType: e.target.value as SalaryType })}>
                <option value="FIXED">{t('teachers.salary.fixed')}</option>
                <option value="HOURLY">{t('teachers.salary.hourly')}</option>
                <option value="PERCENT">{t('teachers.salary.percent')}</option>
              </Select>
            </Field>
            <Field label={t('teachers.form.salaryAmount')}>
              <Input type="number" min={0} value={form.salaryAmount} onChange={(e) => setForm({ ...form, salaryAmount: e.target.value })} />
            </Field>
            </> : null}
          </div>
          {!(editing && editing.userId) && can('users.manage') ? (
            <div className="rounded-xl border border-gray-200 bg-gray-50/60 p-4">
              <p className="text-sm font-semibold text-gray-900">{t('teachers.form.loginSection')}</p>
              <p className="mb-3 mt-0.5 text-xs text-gray-500">{t('teachers.form.loginHint')}</p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label={t('teachers.form.loginEmail')}>
                  <Input type="email" value={form.loginEmail} onChange={(e) => setForm({ ...form, loginEmail: e.target.value })} />
                </Field>
                <Field label={t('teachers.form.loginPassword')}>
                  <Input type="password" autoComplete="new-password" value={form.loginPassword} onChange={(e) => setForm({ ...form, loginPassword: e.target.value })} />
                </Field>
              </div>
            </div>
          ) : (
            <p className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-xs text-brand-700">{t('teachers.form.hasLogin')}</p>
          )}
          <QuestionnaireField owner={editing ? { teacherId: editing.id } : null} file={docFile} onFile={setDocFile} />
        </div>
      </Dialog>
    </div>
  );
}
