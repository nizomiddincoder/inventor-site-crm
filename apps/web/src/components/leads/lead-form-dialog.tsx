'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { Field, Input, Select, Textarea } from '@/components/ui';
import { Dialog } from '@/components/dialog';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { useBranch } from '@/lib/branch';
import { BranchSelectField } from '@/components/branch-select';
import { LEAD_PIPELINE, LeadSource, LABELS } from '@edu-crm/shared';

/** ISO (or already local) value → what <input type="datetime-local"> expects. */
function toLocalInput(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}

export interface LeadFormValues {
  fullName: string;
  phone: string;
  telegramUsername?: string | null;
  region?: string | null;
  amount?: number | string | null;
  courseId?: string | null;
  source?: LeadSource;
  assignedToId?: string | null;
  notes?: string | null;
  nextContactAt?: string | null;
  branchId?: string | null;
}

export interface CourseOption {
  id: string;
  name: string;
}
export interface ManagerOption {
  id: string;
  fullName: string;
}

export function LeadFormDialog({
  open,
  onClose,
  onSaved,
  lead,
  courses,
  managers,
  initialStatus,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  lead?: (Partial<LeadFormValues> & { id: string }) | null;
  courses: CourseOption[];
  managers: ManagerOption[];
  /** Pipeline column the new card is added to. */
  initialStatus?: string;
}) {
  const toast = useToast();
  const { t, tEnum, tMsg } = useI18n();
  const { branchId: currentBranch } = useBranch();
  const [values, setValues] = useState<LeadFormValues>(
    lead
      ? {
          fullName: lead.fullName ?? '',
          phone: lead.phone ?? '',
          source: lead.source,
          telegramUsername: lead.telegramUsername,
          region: lead.region,
          amount: lead.amount,
          courseId: lead.courseId,
          assignedToId: lead.assignedToId,
          notes: lead.notes,
          nextContactAt: lead.nextContactAt,
          branchId: lead.branchId,
        }
      : { fullName: '', phone: '', source: LeadSource.OTHER, branchId: currentBranch }
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [key, setKey] = useState(0);

  // Reset local state when a different lead opens
  const [lastLeadId, setLastLeadId] = useState<string | null>(null);
  if ((lead?.id ?? null) !== lastLeadId) {
    setLastLeadId(lead?.id ?? null);
    setValues(
      lead
        ? {
            fullName: lead.fullName ?? '',
            phone: lead.phone ?? '',
            source: lead.source,
            telegramUsername: lead.telegramUsername,
            region: lead.region,
            amount: lead.amount,
            courseId: lead.courseId,
            assignedToId: lead.assignedToId,
            notes: lead.notes,
            nextContactAt: lead.nextContactAt,
            branchId: lead.branchId,
          }
        : { fullName: '', phone: '', source: LeadSource.OTHER, branchId: currentBranch }
    );
    setErrors({});
    setKey((k) => k + 1);
  }

  const set = (patch: Partial<LeadFormValues>) => setValues((v) => ({ ...v, ...patch }));

  const submit = async () => {
    setErrors({});
    if (!values.fullName.trim()) return setErrors({ fullName: t('common.required') });
    if (!values.phone.trim()) return setErrors({ phone: t('common.required') });
    setSaving(true);
    try {
      const body = {
        ...values,
        telegramUsername: values.telegramUsername?.replace(/^@/, '') || null,
        region: values.region === undefined ? undefined : values.region?.trim() || null,
        amount: values.amount === undefined ? undefined : values.amount === null || values.amount === '' ? null : Number(values.amount),
        courseId: values.courseId || null,
        assignedToId: values.assignedToId || null,
        nextContactAt: values.nextContactAt ? new Date(values.nextContactAt).toISOString() : null,
        // undefined = the form doesn't know the branch → leave it unchanged on edit.
        branchId: values.branchId === undefined ? undefined : values.branchId || null,
      };
      if (lead) {
        const res = await api.patch(`/leads/${lead.id}`, body);
        toast.success(tMsg(res.message));
      } else {
        const res = await api.post('/leads', { ...body, ...(initialStatus ? { status: initialStatus } : {}) });
        toast.success(tMsg(res.message), t('leads.createdMsg'));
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
      title={lead ? t('leads.editLead') : t('leads.newLead')}
      description={lead ? t('leads.editHint') : t('leads.newHint')}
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
            {saving ? t('common.saving') : lead ? t('common.save') : t('leads.add')}
          </button>
        </>
      }
    >
      <div key={key} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('leads.f.fullName')} required error={errors.fullName}>
            <Input value={values.fullName} onChange={(e) => set({ fullName: e.target.value })} placeholder="Ali Valiyev" />
          </Field>
          <Field label={t('leads.col.phone')} required error={errors.phone}>
            <Input value={values.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="+998 90 000 00 00" />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('leads.f.telegram')}>
            <Input value={values.telegramUsername ?? ''} onChange={(e) => set({ telegramUsername: e.target.value })} placeholder="@username" />
          </Field>
          <Field label={t('leads.f.source')}>
            <Select value={values.source} onChange={(e) => set({ source: e.target.value as LeadSource })}>
              {Object.values(LeadSource).map((value) => (
                <option key={value} value={value}>
                  {tEnum('leadSource', value)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('leads.f.course')}>
            <Select value={values.courseId ?? ''} onChange={(e) => set({ courseId: e.target.value })}>
              <option value="">—</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('leads.f.manager')}>
            <Select value={values.assignedToId ?? ''} onChange={(e) => set({ assignedToId: e.target.value })}>
              <option value="">{t('leads.f.unassigned')}</option>
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('lb.region')}>
            <Input value={values.region ?? ''} onChange={(e) => set({ region: e.target.value })} placeholder={t('lb.regionPh')} />
          </Field>
          <Field label={t('lb.amount')} hint={t('lb.amountHint')}>
            <Input type="number" min={0} value={values.amount ?? ''} onChange={(e) => set({ amount: e.target.value })} />
          </Field>
        </div>
        <BranchSelectField value={values.branchId ?? ''} onChange={(id) => set({ branchId: id || null })} />
        <Field label={t('leads.f.nextContact')}>
          <Input
            type="datetime-local"
            value={values.nextContactAt ? toLocalInput(values.nextContactAt) : ''}
            onChange={(e) => set({ nextContactAt: e.target.value || null })}
          />
        </Field>
        <Field label={t('leads.f.notes')}>
          <Textarea value={values.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} placeholder={t('leads.f.notesPh')} />
        </Field>
      </div>
    </Dialog>
  );
}

export { LEAD_PIPELINE };
