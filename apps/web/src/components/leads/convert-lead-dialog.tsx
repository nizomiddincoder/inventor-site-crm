'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Dialog } from '@/components/dialog';
import { Field, Input, Select } from '@/components/ui';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { formatCurrency } from '@edu-crm/shared';
import { toDateInput } from '@edu-crm/shared';

interface GroupOption {
  id: string;
  name: string;
  courseId: string;
  studentsCount?: number;
  maxStudents?: number | null;
}

export function ConvertLeadDialog({
  lead,
  onClose,
  onConverted,
}: {
  lead: { id: string; fullName: string; courseId?: string | null } | null;
  onClose: () => void;
  onConverted: () => void;
}) {
  const toast = useToast();
  const { t, tMsg } = useI18n();
  const [courses, setCourses] = useState<{ id: string; name: string; price: number }[]>([]);
  const [groups, setGroups] = useState<GroupOption[]>([]);
  const [courseId, setCourseId] = useState('');
  const [groupId, setGroupId] = useState('');
  const [price, setPrice] = useState('');
  const [discount, setDiscount] = useState('0');
  const [startDate, setStartDate] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!lead) return;
    let cancelled = false;
    void api.get<{ id: string; name: string; price: number }[]>('/courses?limit=100').then((res) => {
      if (cancelled) return;
      setCourses(res.data);
      const initial = lead.courseId ?? res.data[0]?.id ?? '';
      setCourseId(initial);
      const course = res.data.find((c) => c.id === initial);
      setPrice(course ? String(course.price) : '0');
    });
    void api.get<GroupOption[]>('/groups?limit=100').then((res) => {
      if (cancelled) return;
      setGroups(res.data);
    });
    setDiscount('0');
    setGroupId('');
    setStartDate(toDateInput(new Date()));
    return () => {
      cancelled = true;
    };
  }, [lead]);

  const selectedGroups = groups.filter((g) => g.courseId === courseId);
  const finalPrice = Math.max(0, (Number(price) || 0) - (Number(discount) || 0));

  if (!lead) return null;

  const submit = async () => {
    setSaving(true);
    try {
      await api.post(`/leads/${lead.id}/convert`, {
        courseId: courseId || undefined,
        groupId: groupId || undefined,
        price: Number(price) || 0,
        discount: Number(discount) || 0,
        startDate: startDate ? new Date(startDate).toISOString() : undefined,
      });
      toast.success(tMsg('Lead converted to student'), `${lead.fullName} — ${t('nav.students').toLowerCase()}`);
      onConverted();
      onClose();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={Boolean(lead)}
      onClose={onClose}
      title={t('leads.convertTitle')}
      description={t('leads.convertDesc', { name: lead.fullName })}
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
            disabled={saving || !courseId}
            className="rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-fg hover:bg-primary/90 disabled:opacity-60"
          >
            {saving ? t('leads.convert.converting') : `${t('students.enroll')} · ${formatCurrency(finalPrice)}`}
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
              const course = courses.find((c) => c.id === e.target.value);
              if (course) setPrice(String(course.price));
            }}
          >
            <option value="">{t('schedule.dialog.selectGroup')}</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('leads.convert.group')} hint={t('leads.convert.groupHint')}>
          <Select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">{t('leads.convert.noGroup')}</option>
            {selectedGroups.map((g) => (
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
        <Field label={t('leads.convert.startDate')}>
          <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <div className="rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-800">
          {t('leads.convert.finalPrice')}: <span className="font-semibold">{formatCurrency(finalPrice)}</span>{' '}
          {t('leads.convert.debtNote')}
        </div>
      </div>
    </Dialog>
  );
}
