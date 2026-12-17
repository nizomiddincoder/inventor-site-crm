'use client';

import { Laptop, Smartphone } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { Badge, Button } from '@/components/ui';

export interface SessionRow {
  id: string;
  device: string;
  ip: string | null;
  via: string | null;
  startedAt: string;
  lastUsedAt: string;
  current: boolean;
}

const when = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Devices an account is signed in on. `onRevoke` is omitted for the current session. */
export function SessionsList({
  sessions,
  busyId,
  onRevoke,
}: {
  sessions: SessionRow[];
  busyId?: string | null;
  onRevoke?: (s: SessionRow) => void;
}) {
  const { t } = useI18n();
  if (sessions.length === 0) return <p className="px-5 py-6 text-center text-sm text-gray-400">{t('sec.sessions.empty')}</p>;
  return (
    <ul className="divide-y divide-gray-100">
      {sessions.map((s) => {
        const mobile = /Android|iOS/.test(s.device);
        const Icon = mobile ? Smartphone : Laptop;
        return (
          <li key={s.id} className="flex items-center gap-3 px-5 py-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gray-50 text-gray-500">
              <Icon className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-900">
                {s.device}
                {s.current ? <Badge color="green">{t('sec.sessions.current')}</Badge> : null}
              </p>
              <p className="mt-0.5 text-xs text-gray-500">
                {t('sec.sessions.ip')}: {s.ip ?? '—'}
                {s.via ? ` · ${t(`sec.sessions.via.${s.via}`)}` : ''}
              </p>
              <p className="text-xs text-gray-400">
                {t('sec.sessions.lastActive')}: {when(s.lastUsedAt)} · {t('sec.sessions.signedIn')}: {when(s.startedAt)}
              </p>
            </div>
            {onRevoke && !s.current ? (
              <Button size="sm" variant="outline" loading={busyId === s.id} onClick={() => onRevoke(s)}>
                {t('sec.sessions.revoke')}
              </Button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
