'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Button, Field, Input, Select } from '@/components/ui';

/** A teacher's speciality is picked from the centre's list; new names can be added to it. */
export function SpecializationSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data, refetch } = useApiQuery<string[]>('/teachers/specializations');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  const list = data ?? [];
  const options = value && !list.includes(value) ? [value, ...list] : list;

  const add = async () => {
    if (name.trim().length < 2) return;
    setSaving(true);
    try {
      const res = await api.post<{ name: string }>('/teachers/specializations', { name: name.trim() });
      await refetch();
      onChange(res.data.name);
      setName('');
      setAdding(false);
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Field label={t('teachers.form.specialization')}>
      <div className="flex gap-2">
        <Select value={value} onChange={(e) => onChange(e.target.value)} className="min-w-0 flex-1">
          <option value="">{t('spec.choose')}</option>
          {options.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
        <Button type="button" variant="outline" title={t('spec.add')} aria-label={t('spec.add')} aria-expanded={adding} onClick={() => setAdding((v) => !v)}>
          <Plus className="h-4 w-4" />
        </Button>
      </div>
      {adding ? (
        <div className="mt-2 flex gap-2">
          <Input
            autoFocus
            value={name}
            placeholder={t('spec.newPh')}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void add();
              }
            }}
          />
          <Button type="button" disabled={saving || name.trim().length < 2} onClick={() => void add()}>
            {t('spec.add')}
          </Button>
        </div>
      ) : null}
    </Field>
  );
}
