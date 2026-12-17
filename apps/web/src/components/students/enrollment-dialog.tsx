'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Dialog } from '@/components/dialog';
import { Field, Input, Select } from '@/components/ui';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { formatCurrency } from '@edu-crm/shared';

export function EnrollmentDialog({
  open,
  onClose,
  onSaved,
  studentId,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  studentId: string;
}) {
  const toast = useToast();
  const { t, tMsg } = useI18n();
  const [courses, setCourses] = useState<{ id: string; name: string; price: number }[]>([]);
  const [groups, setGroups] = useState<{ id: string; name: string; courseId: string; studentsCount?: number; maxStudents?: number | null }[]>([]);
  const [courseId, setCourseId] = useState('');
  const [groupId, setGroupId] = useState('');
  const [price, setPrice] = useState('');
  const [discount, setDiscount] = useState('0');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    void api.get<{ id: string; name: string; price: number }[]>('/courses?limit=100').then((r) => setCourses(r.data));
    void api.get<{ id: string; name: string; courseId: string; studentsCount?: number; maxStudents?: number | null }[]>('/groups?limit=100').then((r) => setGroups(r.data));
  }, [open]);

  const finalPrice = Math.max(0, (Number(price) || 0) - (Number(discount) || 0));

  const submit = async () => {
    if (!courseId) return;
    setSaving(true);
    try {
      const res = await api.post(`/students/${studentId}/enrollments`, {
        courseId,
        groupId: groupId || undefined,
        price: Number(price) || 0,
        discount: Number(discount) || 0,
        startDate: new Date().toISOString(),
      });
      toast.success(tMsg(res.message));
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
      title={t('students.enroll')}
      footer={
        <>
          <button onClick={onClose} className="rounded-lg border border-gray-300 bg-card px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            {t('common.cancel')}
          </button>
          <button
            onClick={submit}
            disabled={saving || !courseId}
            className="rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-fg hover:bg-primary/90 disabled:opacity-60"
          >
            {saving ? t('common.saving') : `${t('students.enroll')} · ${formatCurrency(finalPrice)}`}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t('nav.courses')} required>
          <Select
            value={courseId}
            onChange={(e) => {
              setCourseId(e.target.value);
              setGroupId('');
              const c = courses.find((x) => x.id === e.target.value);
              if (c) setPrice(String(c.price));
            }}
          >
            <option value="">{t('schedule.dialog.selectGroup')}</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
        </Field>
        <Field label={t('leads.convert.group')}>
          <Select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">{t('leads.convert.noGroup')}</option>
            {groups
              .filter((g) => g.courseId === courseId)
              .map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                  {g.maxStudents ? ` (${g.studentsCount ?? 0}/${g.maxStudents})` : ''}
                </option>
              ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('leads.convert.price')}>
            <Input type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
          <Field label={t('leads.convert.discount')}>
            <Input type="number" min={0} value={discount} onChange={(e) => setDiscount(e.target.value)} />
          </Field>
        </div>
      </div>
    </Dialog>
  );
}
