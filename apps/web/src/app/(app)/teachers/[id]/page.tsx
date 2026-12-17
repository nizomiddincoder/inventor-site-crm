'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Pencil } from 'lucide-react';
import type { SalaryType } from '@edu-crm/shared';
import { SalaryType as SalaryTypeEnum, formatCurrency } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Button, Card, CardHeader, ErrorState, Field, Input, Select, Skeleton } from '@/components/ui';
import { Dialog } from '@/components/dialog';
import { STATUS_BADGE_COLORS } from '@/lib/constants';
import { GroupDot } from '@/components/group-color';
import { TeacherStatsView } from '@/components/teacher-stats/teacher-stats-view';
import { useBranch } from '@/lib/branch';
import { BranchMultiField } from '@/components/branch-multi-field';
import { SpecializationSelect } from '@/components/specialization-select';
import { QuestionnaireField, uploadQuestionnaire } from '@/components/questionnaire-field';

interface TeacherDetail {
  id: string;
  fullName: string;
  phone?: string | null;
  email?: string | null;
  specialization?: string | null;
  experienceYears?: number | null;
  salaryType: string;
  salaryAmount?: number | null;
  status: string;
  userId?: string | null;
  branches?: { id: string; name: string }[];
  groups: {
    id: string;
    name: string;
    status: string;
    startTime: string;
    endTime: string;
    days: number[];
    course?: { name: string } | null;
    studentsCount: number;
  }[];
  stats: {
    groupsCount: number;
    studentsCount: number;
    completedLessons: number;
    totalLessons: number;
    attendancePercentage: number;
  };
}

export default function TeacherDetailPage() {
  const params = useParams<{ id: string }>();
  const { t, tEnum, tMsg } = useI18n();
  const { can } = useAuth();
  const { branches } = useBranch();
  const toast = useToast();
  const { data, loading, error, refetch } = useApiQuery<TeacherDetail>(`/teachers/${params.id}`);
  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [docFile, setDocFile] = useState<File | null>(null);
  const [form, setForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    specialization: '',
    experienceYears: '',
    salaryType: SalaryTypeEnum.FIXED as SalaryType,
    salaryAmount: '',
    loginEmail: '',
    loginPassword: '',
    branchIds: [] as string[],
  });

  const openEdit = () => {
    if (!data) return;
    setDocFile(null);
    setForm({
      fullName: data.fullName,
      phone: data.phone ?? '',
      email: data.email ?? '',
      specialization: data.specialization ?? '',
      experienceYears: data.experienceYears ? String(data.experienceYears) : '',
      salaryType: (data.salaryType as SalaryType) ?? SalaryTypeEnum.FIXED,
      salaryAmount: data.salaryAmount != null ? String(data.salaryAmount) : '',
      loginEmail: '',
      loginPassword: '',
      branchIds: (data.branches ?? []).map((b) => b.id),
    });
    setEditOpen(true);
  };

  const submit = async () => {
    if (!data) return;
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
      status: data.status,
      ...(branches.length ? { branchIds: form.branchIds } : {}),
    };
    if (form.loginEmail.trim() && form.loginPassword && !data.userId) {
      body.loginEmail = form.loginEmail.trim();
      body.loginPassword = form.loginPassword;
    }
    try {
      const res = await api.patch(`/teachers/${params.id}`, body);
      toast.success(tMsg(res.message));
      if (docFile) {
        try {
          await uploadQuestionnaire(docFile, { teacherId: params.id });
        } catch (err) {
          toast.error(t('doc.failed'), tMsg(err instanceof Error ? err.message : null));
        }
      }
      setEditOpen(false);
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-28" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (error || !data) return <ErrorState message={error ?? t('common.none')} onRetry={refetch} />;

  return (
    <div>
      <Link href="/teachers" className="mb-4 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800">
        <ArrowLeft className="h-4 w-4" /> {t('teachers.back')}
      </Link>

      <PageHeader
        title={data.fullName}
        description={[data.specialization, data.phone, data.email, (data.branches ?? []).map((b) => b.name).join(', ')].filter(Boolean).join(' · ')}
        actions={
          <div className="flex items-center gap-2">
            <Badge color={STATUS_BADGE_COLORS[data.status]}>
              {data.status === 'ACTIVE' ? tEnum('courseStatus', 'ACTIVE') : tEnum('courseStatus', 'INACTIVE')}
            </Badge>
            {can('teachers.write') ? (
              <Button variant="outline" onClick={openEdit}>
                <Pencil className="h-4 w-4" /> {t('common.edit')}
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Card className="p-5">
          <p className="text-xs uppercase tracking-wide text-gray-400">{t('teachers.col.groups')}</p>
          <p className="mt-1 text-lg font-bold text-gray-900">{data.stats.groupsCount}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs uppercase tracking-wide text-gray-400">{t('teachers.detail.students')}</p>
          <p className="mt-1 text-lg font-bold text-gray-900">{data.stats.studentsCount}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs uppercase tracking-wide text-gray-400">{t('teachers.detail.completedLessons')}</p>
          <p className="mt-1 text-lg font-bold text-gray-900">{data.stats.completedLessons}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs uppercase tracking-wide text-gray-400">{t('teachers.detail.attendance')}</p>
          <p className="mt-1 text-lg font-bold text-brand-600">{data.stats.attendancePercentage}%</p>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title={t('teachers.detail.groups')} subtitle={t('teachers.detail.groupsHint', { n: data.groups.length })} />
        {data.groups.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-gray-400">{t('teachers.detail.noGroups')}</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {data.groups.map((g) => (
              <li key={g.id}>
                <Link href={`/groups/${g.id}`} className="flex flex-wrap items-center gap-4 px-5 py-3.5 hover:bg-gray-50">
                  <div className="min-w-[160px] flex-1">
                    <p className="flex items-center gap-2 text-sm font-medium text-gray-900"><GroupDot group={g} /> {g.name}</p>
                    <p className="text-xs text-gray-500">{g.course?.name ?? '—'}</p>
                  </div>
                  <span className="text-xs text-gray-500">{g.startTime}–{g.endTime}</span>
                  <span className="text-xs text-gray-500">{g.studentsCount} {t('courses.detail.students')}</span>
                  <Badge color={STATUS_BADGE_COLORS[g.status]}>{tEnum('groupStatus', g.status)}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {data.salaryAmount != null && can('teachers.salary') ? (
        <p className="mt-4 text-xs text-gray-400">
          {t('teachers.detail.salary')}: {formatCurrency(data.salaryAmount)}
          {data.experienceYears ? ` · ${data.experienceYears} ${t('teachers.detail.experience')}` : ''}
        </p>
      ) : null}

      <div className="mt-6">
        <TeacherStatsView path={`/teacher-stats/${params.id}`} showName />
      </div>

      <Dialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={t('teachers.form.edit')}
        footer={
          <>
            <button onClick={() => setEditOpen(false)} className="rounded-lg border border-gray-300 bg-card px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">{t('common.cancel')}</button>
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label={t('teachers.form.experience')}>
              <Input type="number" min={0} value={form.experienceYears} onChange={(e) => setForm({ ...form, experienceYears: e.target.value })} />
            </Field>
            {can('teachers.salary') ? <>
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
          {can('teachers.write') ? <QuestionnaireField owner={{ teacherId: params.id }} file={docFile} onFile={setDocFile} /> : null}
          {!data.userId ? (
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
        </div>
      </Dialog>
    </div>
  );
}
