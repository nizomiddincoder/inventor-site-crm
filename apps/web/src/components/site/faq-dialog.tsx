'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Dialog, ConfirmDialog } from '@/components/dialog';
import { Button, Field, Input, Select, Textarea } from '@/components/ui';
import { Toggle, TranslationsEditor, type Translations } from './site-ui';

export interface FaqRow {
  id: string;
  courseId?: string | null;
  course?: { id: string; name: string } | null;
  question: string;
  answer: string;
  showOnSite: boolean;
  position: number;
  translations: Translations;
}
/** Add / edit / delete one FAQ entry (also used on the general FAQ page). */
export function FaqDialog({
  value,
  courseId,
  courses,
  onClose,
  onSaved,
}: {
  value: (Partial<FaqRow> & { courseId?: string | null }) | null;
  courseId?: string | null;
  courses?: { id: string; name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState<Partial<FaqRow> & { courseId?: string | null }>({});
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (value) setForm({ ...value, courseId: value.courseId ?? courseId ?? null });
  }, [value, courseId]);

  const save = async () => {
    const body = {
      courseId: form.courseId ?? null,
      question: form.question ?? '',
      answer: form.answer ?? '',
      showOnSite: form.showOnSite ?? true,
      position: form.position ?? 0,
      translations: form.translations ?? null,
    };
    try {
      const res = form.id ? await api.patch(`/site/faqs/${form.id}`, body) : await api.post('/site/faqs', body);
      toast.success(tMsg(res.message));
      onClose();
      onSaved();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };
  const remove = async () => {
    if (!form.id) return;
    try {
      await api.delete(`/site/faqs/${form.id}`);
      setConfirm(false);
      onClose();
      onSaved();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  return (
    <>
      <Dialog
        open={Boolean(value)}
        onClose={onClose}
        title={form.id ? t('site.faq.edit') : t('site.faq.add')}
        width="max-w-2xl"
        footer={
          <>
            {form.id ? (
              <Button variant="danger" className="mr-auto" onClick={() => setConfirm(true)}>
                {t('common.delete')}
              </Button>
            ) : null}
            <Button variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button onClick={save}>{t('common.save')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          {courses ? (
            <Field label={t('site.faq.course')}>
              <Select value={form.courseId ?? ''} onChange={(e) => setForm({ ...form, courseId: e.target.value || null })}>
                <option value="">{t('site.faq.general')}</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label={t('site.faq.question')} required>
            <Input value={form.question ?? ''} onChange={(e) => setForm({ ...form, question: e.target.value })} />
          </Field>
          <Field label={t('site.faq.answer')} required hint={t('site.markupHint')}>
            <Textarea rows={4} value={form.answer ?? ''} onChange={(e) => setForm({ ...form, answer: e.target.value })} />
          </Field>
          <div className="flex flex-wrap items-center gap-6">
            <Toggle checked={form.showOnSite ?? true} onChange={(v) => setForm({ ...form, showOnSite: v })} label={t('site.showOnSite')} />
            <Field label={t('site.field.sitePosition')} className="w-32">
              <Input type="number" min={0} value={form.position ?? 0} onChange={(e) => setForm({ ...form, position: Number(e.target.value) || 0 })} />
            </Field>
          </div>
          <TranslationsEditor
            fields={[
              { key: 'question', label: t('site.faq.question') },
              { key: 'answer', label: t('site.faq.answer'), multiline: true },
            ]}
            base={{ question: form.question, answer: form.answer }}
            value={form.translations ?? null}
            onChange={(v) => setForm({ ...form, translations: v })}
          />
        </div>
      </Dialog>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={remove} title={t('common.delete')} message={t('site.confirmDelete')} />
    </>
  );
}
