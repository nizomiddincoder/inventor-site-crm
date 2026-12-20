'use client';

import { useState } from 'react';
import { Copy, Eye, KeyRound, Trash2 } from 'lucide-react';
import { SYSTEM_SETTINGS, SYSTEM_SETTING_GROUPS, type SystemSettingDef } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { SettingsTabs } from '@/components/settings-tabs';
import { InstagramCard } from '@/components/settings/instagram-card';
import { Badge, Button, Card, CardHeader, ErrorState, Input, Select, Skeleton } from '@/components/ui';

interface SettingState {
  key: string;
  source: 'db' | 'env' | 'default' | 'none';
  value: string | null;
  hasValue: boolean;
}

interface ChatChoice {
  chatId: string;
  title: string;
  type: string;
}

const SOURCE: Record<SettingState['source'], { label: string; color: 'green' | 'blue' | 'gray' }> = {
  db: { label: 'Shu yerda saqlangan', color: 'green' },
  env: { label: 'Railway o‘zgaruvchisi', color: 'blue' },
  default: { label: 'Standart qiymat', color: 'gray' },
  none: { label: 'Kiritilmagan', color: 'gray' },
};

/** CRM → Settings → Integrations: everything that used to be a Railway variable, editable here. */
export default function IntegrationsSettingsPage() {
  const { t, tMsg } = useI18n();
  const { data, loading, error, refetch } = useApiQuery<SettingState[]>('/system-settings');
  const { data: chats } = useApiQuery<ChatChoice[]>('/system-settings/telegram-chats');
  const states = new Map((data ?? []).map((s) => [s.key, s]));

  return (
    <div>
      <PageHeader title={t('nav.settings')} description={t('settings.subtitle')} />
      <SettingsTabs active="integrations" />

      {loading && !data ? (
        <Skeleton className="h-64" />
      ) : error ? (
        <Card>
          <ErrorState message={tMsg(error)} />
        </Card>
      ) : (
        <div className="space-y-4">
          <Card className="p-5 text-sm text-gray-600">
            Bu sozlamalar avval Railway → Variables ichida turardi. Endi shu yerda o‘zgartirsangiz, qayta deploy qilish shart emas.
            Bu yerda qiymat bo‘lmasa, Railway o‘zgaruvchisi ishlatiladi. Sirlar shifrlab saqlanadi va qayta ko‘rsatilmaydi
            (webhook sirlari bundan mustasno).
          </Card>
          {SYSTEM_SETTING_GROUPS.map((group) => (
            <Card key={group.key}>
              <CardHeader title={group.title} subtitle={group.hint} />
              <div className="divide-y divide-gray-100 px-5 pb-3">
                {SYSTEM_SETTINGS.filter((d) => d.group === group.key).map((def) => (
                  <SettingRow key={def.key} def={def} state={states.get(def.key)} chats={chats ?? []} onChanged={refetch} />
                ))}
              </div>
              {group.key === 'instagram' ? (
                <div className="px-5 pb-5">
                  <InstagramCard />
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function SettingRow({
  def,
  state,
  chats,
  onChanged,
}: {
  def: SystemSettingDef;
  state: SettingState | undefined;
  chats: ChatChoice[];
  onChanged: () => void;
}) {
  const { tMsg, t } = useI18n();
  const toast = useToast();
  const secret = def.kind === 'secret';
  const [draft, setDraft] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const source = state?.source ?? 'none';
  const current = secret ? '' : (state?.value ?? '');
  const text = draft ?? current;
  const dirty = draft !== null && draft !== current && draft.trim() !== '';

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    run(async () => {
      const res = await api.put(`/system-settings/${def.key}`, { value: text });
      toast.success(tMsg(res.message));
      setDraft(null);
      setShown(false);
      onChanged();
    });

  const clear = () =>
    run(async () => {
      const res = await api.delete(`/system-settings/${def.key}`);
      toast.success(tMsg(res.message));
      setDraft(null);
      onChanged();
    });

  const generate = () =>
    run(async () => {
      const res = await api.post<{ value: string }>(`/system-settings/${def.key}/generate`);
      toast.success(tMsg(res.message));
      setDraft(res.data.value);
      setShown(true);
      onChanged();
    });

  const reveal = () =>
    run(async () => {
      const res = await api.get<{ value: string }>(`/system-settings/${def.key}/reveal`);
      setDraft(res.data.value);
      setShown(true);
    });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t('billing.copied'));
    } catch {
      /* clipboard blocked */
    }
  };

  const placeholder = secret
    ? state?.hasValue
      ? '•••••••• saqlangan — almashtirish uchun yangisini kiriting'
      : 'Kiriting'
    : (def.default ?? '');

  let control;
  if (def.kind === 'boolean' || def.kind === 'select') {
    const options = def.kind === 'boolean' ? ['true', 'false'] : (def.options ?? []);
    const label = (o: string) => (def.kind === 'boolean' ? (o === 'true' ? 'Yoqilgan' : 'O‘chirilgan') : o);
    control = (
      <Select className="w-full sm:w-64" value={text} onChange={(e) => setDraft(e.target.value)}>
        {!options.includes(text) ? <option value="">— tanlang —</option> : null}
        {options.map((o) => (
          <option key={o} value={o}>
            {label(o)}
          </option>
        ))}
      </Select>
    );
  } else if (def.kind === 'chat') {
    control = (
      <div className="flex w-full flex-col gap-2 sm:flex-row">
        <Select className="w-full sm:w-64" value={chats.some((c) => c.chatId === text) ? text : ''} onChange={(e) => e.target.value && setDraft(e.target.value)}>
          <option value="">{chats.length ? '— ro‘yxatdan tanlang —' : 'Bot hali guruh/kanalga qo‘shilmagan'}</option>
          {chats.map((c) => (
            <option key={c.chatId} value={c.chatId}>
              {c.title} ({c.type})
            </option>
          ))}
        </Select>
        <Input className="sm:w-56" value={text} onChange={(e) => setDraft(e.target.value)} placeholder="-1001234567890" spellCheck={false} />
      </div>
    );
  } else {
    control = (
      <Input
        className="w-full sm:w-96"
        type={secret && !shown ? 'password' : def.kind === 'number' ? 'number' : 'text'}
        value={text}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="new-password"
      />
    );
  }

  return (
    <div className="grid gap-2 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:gap-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-gray-800">{def.label}</span>
          <Badge color={SOURCE[source].color}>{secret && state?.hasValue && source !== 'db' ? SOURCE.env.label : SOURCE[source].label}</Badge>
        </div>
        {def.hint ? <p className="mt-0.5 text-xs text-gray-400">{def.hint}</p> : null}
        <p className="mt-0.5 font-mono text-[11px] text-gray-300">{def.key}</p>
      </div>
      <div className="space-y-2">
        {control}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => void save()} loading={busy} disabled={!dirty}>
            {t('common.save')}
          </Button>
          {def.generate ? (
            <Button size="sm" variant="secondary" onClick={() => void generate()} disabled={busy}>
              <KeyRound className="h-4 w-4" /> Yaratish
            </Button>
          ) : null}
          {def.revealable && state?.hasValue ? (
            <Button size="sm" variant="secondary" onClick={() => void reveal()} disabled={busy}>
              <Eye className="h-4 w-4" /> Ko‘rsatish
            </Button>
          ) : null}
          {secret && shown && text ? (
            <Button size="sm" variant="secondary" onClick={() => void copy()}>
              <Copy className="h-4 w-4" /> {t('billing.copy')}
            </Button>
          ) : null}
          {source === 'db' ? (
            <Button size="sm" variant="ghost" onClick={() => void clear()} disabled={busy}>
              <Trash2 className="h-4 w-4" /> Tozalash
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
