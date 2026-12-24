'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AI_KNOWLEDGE_MAX_CHARS, AI_MODELS } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { SettingsTabs } from '@/components/settings-tabs';
import { Badge, Button, Card, CardHeader, ErrorState, Field, Input, Select, Skeleton } from '@/components/ui';
import { BusinessAccounts, type BusinessAccountRow } from './business-accounts';
import { KnowledgeFiles, type Doc } from './knowledge-files';

interface AiState {
  enabled: boolean;
  businessEnabled: boolean;
  model: string;
  dailyLimit: number;
  hasApiKey: boolean;
  documents: Doc[];
  accounts: BusinessAccountRow[];
  botUsername: string | null;
}

export default function AiAssistantSettingsPage() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data, loading, error, refetch } = useApiQuery<AiState>('/ai-assistant');
  const [form, setForm] = useState({ enabled: false, businessEnabled: false, model: '', dailyLimit: '300' });
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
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
              <div className="px-5 pb-5">
                <KnowledgeFiles documents={data.documents} onChange={() => void refetch()} />
              </div>
            </Card>
          </div>

          <Card className="h-fit">
            <CardHeader title={t('ai.howTitle')} />
            <p className="px-5 pb-3 text-sm text-gray-900">
              {data.botUsername ? (
                <>
                  {t('ai.yourBot')}{' '}
                  <a className="font-semibold underline" href={`https://t.me/${data.botUsername}`} target="_blank" rel="noreferrer">
                    @{data.botUsername}
                  </a>
                </>
              ) : (
                <Link className="font-semibold underline" href="/settings/telegram">{t('ai.noBot')}</Link>
              )}
            </p>
            <ol className="list-decimal space-y-2 px-5 pb-5 pl-9 text-sm text-gray-600">
              {[1, 2, 3, 4, 5].map((n) => (
                <li key={n}>{t(`ai.how${n}`)}</li>
              ))}
            </ol>
          </Card>
        </div>
      ) : null}

    </div>
  );
}
