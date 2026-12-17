'use client';

import { useState } from 'react';
import { Bot, CheckCircle2, Copy, ExternalLink, Unplug } from 'lucide-react';
import { formatDate } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { SettingsTabs } from '@/components/settings-tabs';
import { Badge, Button, Card, CardHeader, ErrorState, Field, Input, Skeleton } from '@/components/ui';
import { ConfirmDialog } from '@/components/dialog';

interface BotInfo {
  connected: boolean;
  username: string | null;
  botId: string | null;
  status: 'NONE' | 'ACTIVE' | 'ERROR';
  error: string | null;
  updatedAt: string | null;
  link: string | null;
}

export default function TelegramBotSettingsPage() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { can } = useAuth();
  const { data: bot, loading, error, refetch } = useApiQuery<BotInfo>('/organizations/current/telegram-bot');
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [removing, setRemoving] = useState(false);
  const canManage = can('settings.manage');

  const connect = async () => {
    if (!token.trim()) return;
    setSaving(true);
    try {
      const res = await api.put('/organizations/current/telegram-bot', { token: token.trim() });
      toast.success(tMsg(res.message));
      setToken('');
      setReplacing(false);
      void refetch();
    } catch (err) {
      toast.error(t('tgbot.connectFailed'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  const disconnect = async () => {
    setRemoving(true);
    try {
      const res = await api.delete('/organizations/current/telegram-bot');
      toast.success(tMsg(res.message));
      setConfirmOff(false);
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setRemoving(false);
    }
  };

  const copyLink = async () => {
    if (!bot?.link) return;
    try {
      await navigator.clipboard.writeText(bot.link);
      toast.success(t('billing.copied'));
    } catch {
      /* clipboard blocked */
    }
  };

  const showForm = !bot?.connected || replacing;

  return (
    <div>
      <PageHeader title={t('nav.settings')} description={t('settings.subtitle')} />
      <SettingsTabs active="telegram" />

      {loading && !bot ? (
        <Skeleton className="h-64" />
      ) : error ? (
        <Card><ErrorState message={error} /></Card>
      ) : bot ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <Card>
              <CardHeader
                title={t('tgbot.title')}
                subtitle={t('tgbot.subtitle')}
                action={
                  bot.status === 'ACTIVE' ? (
                    <Badge color="green">{t('tgbot.status.ACTIVE')}</Badge>
                  ) : bot.status === 'ERROR' ? (
                    <Badge color="red">{t('tgbot.status.ERROR')}</Badge>
                  ) : (
                    <Badge>{t('tgbot.status.NONE')}</Badge>
                  )
                }
              />
              <div className="space-y-4 px-5 pb-5">
                {bot.connected ? (
                  <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-100 bg-gray-50 p-4">
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-sky-100 text-sky-600">
                      <Bot className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-gray-900">@{bot.username}</p>
                      <p className="text-xs text-gray-500">
                        {bot.updatedAt ? t('tgbot.connectedAt', { d: formatDate(bot.updatedAt) }) : null}
                      </p>
                    </div>
                    {bot.link ? (
                      <div className="flex items-center gap-2">
                        <Button variant="secondary" size="sm" onClick={() => void copyLink()}>
                          <Copy className="h-4 w-4" /> {t('billing.copy')}
                        </Button>
                        <a
                          href={bot.link}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-600"
                        >
                          <ExternalLink className="h-4 w-4" /> {t('tgbot.open')}
                        </a>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {bot.status === 'ERROR' && bot.error ? (
                  <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{tMsg(bot.error)}</p>
                ) : null}

                {canManage && showForm ? (
                  <div className="space-y-3">
                    <Field label={t('tgbot.token')} hint={t('tgbot.tokenHint')}>
                      <Input
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        placeholder="1234567890:AAH…"
                        spellCheck={false}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void connect();
                        }}
                      />
                    </Field>
                    <div className="flex justify-end gap-2">
                      {replacing ? (
                        <Button variant="secondary" onClick={() => { setReplacing(false); setToken(''); }}>
                          {t('common.cancel')}
                        </Button>
                      ) : null}
                      <Button onClick={() => void connect()} loading={saving} disabled={!token.trim()}>
                        {saving ? t('tgbot.checking') : t('tgbot.connect')}
                      </Button>
                    </div>
                  </div>
                ) : null}

                {canManage && bot.connected && !replacing ? (
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button variant="secondary" onClick={() => setReplacing(true)}>
                      {t('tgbot.replace')}
                    </Button>
                    <Button variant="danger" onClick={() => setConfirmOff(true)}>
                      <Unplug className="h-4 w-4" /> {t('tgbot.disconnect')}
                    </Button>
                  </div>
                ) : null}
              </div>
            </Card>
          </div>

          <Card className="h-fit">
            <CardHeader title={t('tgbot.howTitle')} />
            <ol className="space-y-3 px-5 pb-5 text-sm text-gray-600">
              {[1, 2, 3, 4].map((n) => (
                <li key={n} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-600">
                    {n}
                  </span>
                  <span>{t(`tgbot.how${n}`)}</span>
                </li>
              ))}
              <li className="flex gap-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-700">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{t('tgbot.oneTokenOnePlace')}</span>
              </li>
            </ol>
          </Card>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmOff}
        onClose={() => setConfirmOff(false)}
        onConfirm={() => void disconnect()}
        title={t('tgbot.disconnect')}
        message={t('tgbot.disconnectConfirm', { bot: bot?.username ? `@${bot.username}` : '' })}
        confirmLabel={t('tgbot.disconnect')}
        loading={removing}
      />
    </div>
  );
}
