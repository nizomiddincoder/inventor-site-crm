'use client';

import { useState } from 'react';
import { useApiQuery } from '@/lib/hooks';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Button, Card, CardHeader, ErrorState, Skeleton } from '@/components/ui';
import { SessionsList, type SessionRow } from './sessions-list';

/** Settings → Account: where I am signed in, with "end" buttons. */
export function SessionsCard() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data, loading, error, refetch } = useApiQuery<SessionRow[]>('/auth/account/sessions');
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (key: string, request: () => Promise<{ message?: string }>) => {
    setBusy(key);
    try {
      const res = await request();
      toast.success(tMsg(res.message) || t('sec.sessions.ended'));
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(null);
    }
  };

  const others = (data ?? []).filter((s) => !s.current).length;

  return (
    <Card>
      <CardHeader title={t('sec.sessions.title')} subtitle={t('sec.sessions.hint')} />
      {loading && !data ? (
        <div className="space-y-3 px-5 py-4">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : (
        <>
          <SessionsList sessions={data ?? []} busyId={busy} onRevoke={(s) => void run(s.id, () => api.delete(`/auth/account/sessions/${s.id}`))} />
          {others > 0 ? (
            <div className="flex justify-end border-t border-gray-100 px-5 py-3">
              <Button variant="outline" size="sm" loading={busy === 'all'} onClick={() => void run('all', () => api.post('/auth/account/sessions/revoke-others', {}))}>
                {t('sec.sessions.revokeOthers')}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </Card>
  );
}
