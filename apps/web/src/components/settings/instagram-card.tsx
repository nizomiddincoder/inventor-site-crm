'use client';

import { useState } from 'react';
import { Instagram } from 'lucide-react';
import { formatDate } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { Badge, Button, Card, CardHeader } from '@/components/ui';

interface MetaStatus {
  configured: boolean;
  webhook: boolean;
  thisOrg: boolean;
  status: 'OK' | 'WARNING' | 'ERROR' | 'OFF' | null;
  igUsername: string | null;
  expiresAt: string | null;
  lastError: string | null;
  lastCheckedAt: string | null;
}

const COLOR = { OK: 'green', WARNING: 'amber', ERROR: 'red', OFF: 'gray' } as const;

/** Settings → Telegram bot page: Instagram connection (tokens live in env, this only shows the state). */
export function InstagramCard() {
  const { t } = useI18n();
  const { data, refetch } = useApiQuery<MetaStatus>('/integrations/meta/status');
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const status = data.configured ? data.status ?? 'OK' : 'OFF';

  const check = async () => {
    setBusy(true);
    try {
      await api.post('/integrations/meta/check');
    } finally {
      setBusy(false);
      refetch();
    }
  };

  return (
    <Card>
      <CardHeader
        title={
          <span className="inline-flex items-center gap-2">
            <Instagram className="h-4 w-4 text-pink-600" /> {t('integrations.ig.title')}
            {data.igUsername ? <span className="text-sm font-normal text-gray-500">@{data.igUsername}</span> : null}
          </span>
        }
        action={<Badge color={COLOR[status]}>{t(`integrations.ig.status.${status}`)}</Badge>}
      />
      <div className="space-y-2 px-5 pb-5 text-sm text-gray-600">
        {!data.configured ? <p>{t('integrations.ig.off')}</p> : null}
        {data.configured && !data.thisOrg ? <p>{t('integrations.ig.otherOrg')}</p> : null}
        {data.expiresAt ? <p>{t('integrations.ig.expires', { date: formatDate(data.expiresAt) })}</p> : null}
        {data.lastError ? <p className="text-xs text-red-600">{data.lastError}</p> : null}
        <p className="text-xs">{data.webhook ? `✓ ${t('integrations.ig.webhook')}` : t('integrations.ig.webhookOff')}</p>
        {data.configured && data.thisOrg ? (
          <Button size="sm" variant="outline" loading={busy} onClick={() => void check()}>
            {t('integrations.ig.check')}
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
