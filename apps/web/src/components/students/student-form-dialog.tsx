'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { Dialog } from '@/components/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { useBranch } from '@/lib/branch';
import { BranchSelectField } from '@/components/branch-select';
import { StudentStatus, StudentStatus as StudentStatusEnum } from '@edu-crm/shared';
import { toDateInput } from '@edu-crm/shared';

export interface StudentFormValues {
  id?: string;
  fullName: string;
  phone: string;
  phone2?: string | null;
  dob?: string | null;
  gender?: string | null;
  address?: string | null;
  telegram?: string | null;
  parentName?: string | null;
  parentPhone?: string | null;
  emergencyContact?: string | null;
  notes?: string | null;
  branchId?: string | null;
}

export function StudentFormDialog({
  open,
  onClose,
  onSaved,
  student,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  student?: (StudentFormValues & { status?: StudentStatus }) | null;
}) {
  const toast = useToast();
  const { t, tEnum, tMsg } = useI18n();
  const { branchId: currentBranch } = useBranch();
  const blank = (): StudentFormValues => ({ fullName: '', phone: '', branchId: currentBranch });
  const [values, setValues] = useState<StudentFormValues>(student ?? blank());
  const [status, setStatus] = useState<StudentStatus>(
    student?.status ?? StudentStatusEnum.ACTIVE
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const [lastId, setLastId] = useState<string | null>(null);
  if ((student?.id ?? null) !== lastId) {
    setLastId(student?.id ?? null);
    setValues(student ?? blank());
    setStatus(student?.status ?? StudentStatusEnum.ACTIVE);
    setErrors({});
  }

  const set = (patch: Partial<StudentFormValues>) => setValues((v) => ({ ...v, ...patch }));

  const submit = async () => {
    setErrors({});
    if (!values.fullName.trim()) return setErrors({ fullName: t('common.required') });
    if (!values.phone.trim()) return setErrors({ phone: t('common.required') });
    setSaving(true);
    const body = {
      fullName: values.fullName,
      phone: values.phone,
      phone2: values.phone2 || null,
      dob: values.dob ? new Date(values.dob).toISOString() : null,
      gender: values.gender || null,
      address: values.address || null,
      telegram: values.telegram || null,
      parentName: values.parentName || null,
      parentPhone: values.parentPhone || null,
      emergencyContact: values.emergencyContact || null,
      notes: values.notes || null,
      // Only sent when the form knows it, so an edit never clears the branch by accident.
      ...(values.branchId !== undefined ? { branchId: values.branchId || null } : {}),
      ...(values.id ? { status } : {}),
    };
    try {
      if (values.id) {
        const res = await api.patch(`/students/${values.id}`, body);
        toast.success(tMsg(res.message));
      } else {
        const res = await api.post('/students', body);
        toast.success(tMsg(res.message));
      }
      onSaved();
      onClose();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={values.id ? t('students.form.edit') : t('students.form.new')}
      width="max-w-2xl"
      footer={
        <>
          <button
            onClick={onClose}
            className="rounded-lg border border-gray-300 bg-card px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            {t('common.cancel')}
          </button>
          <button
            onClick={submit}
            disabled={saving}
            className="rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-fg hover:bg-primary/90 disabled:opacity-60"
          >
            {saving ? t('common.saving') : t('students.form.save')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('leads.f.fullName')} required error={errors.fullName}>
            <Input value={values.fullName} onChange={(e) => set({ fullName: e.target.value })} />
          </Field>
          <Field label={t('students.col.phone')} required error={errors.phone}>
            <Input value={values.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="+998 90 000 00 00" />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('students.form.dob')}>
            <Input type="date" value={values.dob ? toDateInput(values.dob) : ''} onChange={(e) => set({ dob: e.target.value || null })} />
          </Field>
          <Field label={t('students.info.gender')}>
            <Select value={values.gender ?? ''} onChange={(e) => set({ gender: e.target.value || null })}>
              <option value="">—</option>
              <option value="MALE">{t('students.info.male')}</option>
              <option value="FEMALE">{t('students.info.female')}</option>
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('students.form.phone2')}>
            <Input value={values.phone2 ?? ''} onChange={(e) => set({ phone2: e.target.value || null })} />
          </Field>
          <Field label={t('students.info.telegram')}>
            <Input value={values.telegram ?? ''} onChange={(e) => set({ telegram: e.target.value || null })} placeholder="@username" />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('students.form.parent')}>
            <Input value={values.parentName ?? ''} onChange={(e) => set({ parentName: e.target.value || null })} />
          </Field>
          <Field label={t('students.form.parentPhone')}>
            <Input value={values.parentPhone ?? ''} onChange={(e) => set({ parentPhone: e.target.value || null })} />
          </Field>
        </div>
        <BranchSelectField value={values.branchId ?? ''} onChange={(id) => set({ branchId: id || null })} />
        <Field label={t('students.form.address')}>
          <Input value={values.address ?? ''} onChange={(e) => set({ address: e.target.value || null })} />
        </Field>
        <Field label={t('leads.f.notes')}>
          <Textarea value={values.notes ?? ''} onChange={(e) => set({ notes: e.target.value || null })} />
        </Field>
        {values.id ? (
          <Field label={t('students.form.status')}>
            <Select value={status} onChange={(e) => setStatus(e.target.value as StudentStatus)}>
              {Object.values(StudentStatusEnum).map((v) => (
                <option key={v} value={v}>{tEnum('studentStatus', v)}</option>
              ))}
            </Select>
          </Field>
        ) : null}
      </div>
    </Dialog>
  );
}
