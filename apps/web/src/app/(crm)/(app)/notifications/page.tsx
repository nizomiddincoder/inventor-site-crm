'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck } from 'lucide-react';
import { formatDate, formatTime } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { api } from '@/lib/api';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { Pagination } from '@/components/table';
import { notificationMessage, notificationTitle } from '@/lib/notification-text';

interface Notification {
  id: string;
  type: string;
  title: string;
  message?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  readAt?: string | null;
  createdAt: string;
}

const TYPE_COLORS: Record<string, 'green' | 'red' | 'amber' | 'blue' | 'sky' | 'violet' | 'gray'> = {
  NEW_LEAD: 'blue',
  NEW_STUDENT: 'green',
  PAYMENT_RECEIVED: 'green',
  PAYMENT_OVERDUE: 'red',
  UPCOMING_PAYMENT: 'amber',
  NEW_GROUP: 'violet',
  ATTENDANCE_ISSUE: 'sky',
  SYSTEM: 'gray',
};

const TYPE_LABEL_KEYS: Record<string, string> = {
  NEW_LEAD: 'nav.leads',
  NEW_STUDENT: 'nav.students',
  PAYMENT_RECEIVED: 'nav.payments',
  PAYMENT_OVERDUE: 'nav.debts',
  UPCOMING_PAYMENT: 'nav.debts',
  NEW_GROUP: 'nav.groups',
  ATTENDANCE_ISSUE: 'nav.attendance',
  SYSTEM: 'settings.tab.org',
};

function entityHref(n: Notification): string | null {
  switch (n.entityType) {
    case 'Lead': return `/leads/${n.entityId}`;
    case 'Student': return `/students/${n.entityId}`;
    case 'Payment': return '/payments';
    case 'Group': return `/groups/${n.entityId}`;
    case 'Enrollment': return '/debts';
    case 'CoinRedemption': return '/coins';
    case 'PaymentRequest': return '/payments/requests';
    default: return null;
  }
}

export default function NotificationsPage() {
  const { t, tMsg, lang } = useI18n();
  const toast = useToast();
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [page, setPage] = useState(1);
  const query = `/notifications?page=${page}&limit=20` + (onlyUnread ? '&unread=1' : '');
  const { data, meta, loading, error, refetch } = useApiQuery<Notification[]>(query, [query]);

  const unreadCount = (meta as unknown as { unreadCount?: number } | undefined)?.unreadCount ?? 0;

  const markAll = async () => {
    try {
      const res = await api.post('/notifications/read-all');
      toast.success(tMsg(res.message));
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  const markOne = async (n: Notification) => {
    if (n.readAt) return;
    try {
      await api.patch(`/notifications/${n.id}/read`);
      void refetch();
    } catch {
      /* non-critical */
    }
  };

  return (
    <div>
      <PageHeader
        title={t('notifications.title')}
        description={unreadCount ? t('notifications.unread', { n: unreadCount }) : t('notifications.allCaughtUp')}
        actions={
          <>
            <Button variant={onlyUnread ? 'primary' : 'outline'} onClick={() => { setOnlyUnread((v) => !v); setPage(1); }}>
              <Bell className="h-4 w-4" /> {onlyUnread ? t('notifications.showingUnread') : t('notifications.unreadOnly')}
            </Button>
            <Button variant="outline" onClick={() => void markAll()}>
              <CheckCheck className="h-4 w-4" /> {t('notifications.markAll')}
            </Button>
          </>
        }
      />

      <Card>
        {loading && !data ? (
          <div className="space-y-3 px-5 py-4">
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-14" />)}
          </div>
        ) : error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : (data ?? []).length === 0 ? (
          <EmptyState title={t('notifications.empty')} description={t('notifications.emptyHint')} />
        ) : (
          <>
            <ul className="divide-y divide-gray-100">
              {(data ?? []).map((n) => {
                const href = entityHref(n);
                const content = (
                  <div className={`flex items-start gap-3 px-5 py-3.5 ${n.readAt ? '' : 'bg-brand-50/40'}`}>
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.readAt ? 'bg-gray-200' : 'bg-brand-500'}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium text-gray-900">{notificationTitle(n.title, lang)}</p>
                        <Badge color={TYPE_COLORS[n.type] ?? 'gray'}>
                          {t(TYPE_LABEL_KEYS[n.type] ?? 'settings.tab.org')}
                        </Badge>
                      </div>
                      {n.message ? <p className="mt-0.5 text-sm text-gray-500">{notificationMessage(n.message, lang)}</p> : null}
                    </div>
                    <span className="shrink-0 text-xs text-gray-400">
                      {formatDate(n.createdAt)} · {formatTime(n.createdAt)}
                    </span>
                  </div>
                );
                return (
                  <li key={n.id} onClick={() => void markOne(n)}>
                    {href ? <Link href={href} className="block hover:bg-gray-50">{content}</Link> : content}
                  </li>
                );
              })}
            </ul>
            {meta ? <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onChange={setPage} /> : null}
          </>
        )}
      </Card>
    </div>
  );
}
