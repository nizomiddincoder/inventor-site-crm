'use client';

import { useEffect, useState, type ChangeEvent } from 'react';
import { FileText, Pencil, Trash2, Upload } from 'lucide-react';
import { AI_DOCUMENT_MAX_CHARS, AI_KNOWLEDGE_MAX_CHARS, AI_MODELS, formatDate } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { SettingsTabs } from '@/components/settings-tabs';
import { Badge, Button, Card, CardHeader, ErrorState, Field, Input, Select, Skeleton, Textarea } from '@/components/ui';
import { ConfirmDialog } from '@/components/dialog';
import { BusinessAccounts, type BusinessAccountRow } from './business-accounts';

interface Doc {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
}

interface AiState {
  enabled: boolean;
  businessEnabled: boolean;
  model: string;
  dailyLimit: number;
  hasApiKey: boolean;
  documents: Doc[];
  accounts: BusinessAccountRow[];
}

export default function AiAssistantSettingsPage() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data, loading, error, refetch } = useApiQuery<AiState>('/ai-assistant');
  const [form, setForm] = useState({ enabled: false, businessEnabled: false, model: '', dailyLimit: '300' });
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<{ title: string; content: string } | null>(null);
  const [removing, setRemoving] = useState<Doc | null>(null);

  useEffect(() => {
    if (data) setForm({ enabled: data.enabled, businessEnabled: data.businessEnabled, model: data.model, dailyLimit: String(data.dailyLimit) });
  }, [data]);

  const fail = (err: unknown) => toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));

  const saveSettings = async () => {
    setSaving(true);
    try {
      const res = await api.put('/ai-assistant', {
        enabled: form.enabled,
        businessEnabled: form.businessEnabled,
        model: form.model,
        dailyLimit: Number(form.dailyLimit),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      });
      toast.success(tMsg(res.message));
      setApiKey('');
      void refetch();
    } catch (err) {
      fail(err);
    } finally {
      setSaving(false);
    }
  };

  const saveDocument = async (title: string, content: string) => {
    const res = await api.post('/ai-assistant/documents', { title, content });
    toast.success(tMsg(res.message), title);
  };

  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    try {
      for (const file of files) await saveDocument(file.name, await file.text());
    } catch (err) {
      fail(err);
    } finally {
      void refetch();
    }
  };

  const saveDraft = async () => {
    if (!draft?.title.trim() || !draft.content.trim()) return;
    setSaving(true);
    try {
      await saveDocument(draft.title.trim(), draft.content);
      setDraft(null);
      void refetch();
    } catch (err) {
      fail(err);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!removing) return;
    try {
      const res = await api.delete(`/ai-assistant/documents/${removing.id}`);
      toast.success(tMsg(res.message));
      setRemoving(null);
      void refetch();
    } catch (err) {
      fail(err);
    }
  };

  const used = data?.documents.reduce((n, d) => n + d.content.length, 0) ?? 0;

  return (
    <div>
      <PageHeader title={t('nav.settings')} description={t('settings.subtitle')} />
      <SettingsTabs active="ai" />

      {loading && !data ? (
        <Skeleton className="h-64" />
      ) : error ? (
        <Card><ErrorState message={error} /></Card>
      ) : data ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <Card>
              <CardHeader
                title={t('ai.title')}
                subtitle={t('ai.subtitle')}
                action={data.enabled ? <Badge color="green">{t('ai.on')}</Badge> : <Badge>{t('ai.off')}</Badge>}
              />
              <div className="space-y-4 px-5 pb-5">
                <label className="flex items-center gap-2 text-sm text-gray-900">
                  <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
                  {t('ai.enabled')}
                </label>
                <label className="flex items-center gap-2 text-sm text-gray-900">
                  <input type="checkbox" checked={form.businessEnabled} onChange={(e) => setForm({ ...form, businessEnabled: e.target.checked })} />
                  {t('ai.business')}
                </label>
                <Field label={t('ai.key')} hint={t('ai.keyHint')}>
                  <Input
                    type="password"
                    autoComplete="off"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={data.hasApiKey ? t('ai.keySaved') : 'sk-ant-…'}
                  />
                </Field>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label={t('ai.model')} hint={t('ai.modelHint')}>
                    <Select className="w-full" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })}>
                      {AI_MODELS.map((m) => (
                        <option key={m.id} value={m.id}>{`${m.name} (${m.price})`}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t('ai.limit')} hint={t('ai.limitHint')}>
                    <Input type="number" min={1} max={10000} value={form.dailyLimit} onChange={(e) => setForm({ ...form, dailyLimit: e.target.value })} />
                  </Field>
                </div>
                <div className="flex justify-end">
                  <Button onClick={() => void saveSettings()} loading={saving}>{t('ai.save')}</Button>
                </div>
              </div>
            </Card>

            <BusinessAccounts accounts={data.accounts} onChange={() => void refetch()} />

            <Card>
              <CardHeader
                title={t('ai.kb')}
                subtitle={t('ai.kbSubtitle', { used: used.toLocaleString('ru-RU'), max: AI_KNOWLEDGE_MAX_CHARS.toLocaleString('ru-RU') })}
              />
              <div className="space-y-3 px-5 pb-5">
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-900 hover:bg-gray-50">
                    <Upload className="h-4 w-4" /> {t('ai.upload')}
                    <input type="file" accept=".md,.txt,text/markdown,text/plain" multiple className="hidden" onChange={(e) => void upload(e)} />
                  </label>
                  <Button variant="secondary" size="sm" onClick={() => setDraft({ title: '', content: '' })}>{t('ai.write')}</Button>
                </div>

                {draft ? (
                  <div className="space-y-2 rounded-xl border border-gray-100 p-3">
                    <Input value={draft.title} maxLength={150} placeholder={t('ai.docTitle')} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
                    <Textarea rows={12} maxLength={AI_DOCUMENT_MAX_CHARS} value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} />
                    <div className="flex justify-end gap-2">
                      <Button variant="secondary" onClick={() => setDraft(null)}>{t('common.cancel')}</Button>
                      <Button onClick={() => void saveDraft()} loading={saving} disabled={!draft.title.trim() || !draft.content.trim()}>{t('ai.save')}</Button>
                    </div>
                  </div>
                ) : null}

                {data.documents.length === 0 ? <p className="text-sm text-gray-500">{t('ai.empty')}</p> : null}
                <ul className="divide-y divide-gray-100">
                  {data.documents.map((d) => (
                    <li key={d.id} className="flex items-center gap-3 py-2">
                      <FileText className="h-4 w-4 shrink-0 text-gray-400" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-gray-900">{d.title}</p>
                        <p className="text-xs text-gray-500">{formatDate(d.updatedAt)}</p>
                      </div>
                      <Button variant="secondary" size="sm" aria-label={t('ai.edit')} onClick={() => setDraft({ title: d.title, content: d.content })}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button variant="secondary" size="sm" aria-label={t('ai.delete')} onClick={() => setRemoving(d)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            </Card>
          </div>

          <Card className="h-fit">
            <CardHeader title={t('ai.howTitle')} />
            <ol className="list-decimal space-y-2 px-5 pb-5 pl-9 text-sm text-gray-600">
              {[1, 2, 3, 4, 5].map((n) => (
                <li key={n}>{t(`ai.how${n}`)}</li>
              ))}
            </ol>
          </Card>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={() => void remove()}
        title={t('ai.delete')}
        message={removing?.title ?? ''}
        confirmLabel={t('ai.delete')}
      />
    </div>
  );
}
