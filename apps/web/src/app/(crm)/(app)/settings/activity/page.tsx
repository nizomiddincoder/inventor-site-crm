'use client';

import { useState } from 'react';
import { formatDate, formatTime } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Card, EmptyState, ErrorState, Input, TableSkeleton } from '@/components/ui';
import { Pagination, Table, Td, Th, Tr } from '@/components/table';

interface ActivityLog {
  id: string;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  ip?: string | null;
  createdAt: string;
  user?: { fullName: string; role: string } | null;
}

const ACTION_COLORS: Record<string, 'green' | 'red' | 'amber' | 'blue' | 'gray'> = {
  'auth.login': 'blue',
  'auth.logout': 'gray',
  'student.created': 'green',
  'student.deleted': 'red',
  'payment.created': 'green',
  'payment.deleted': 'red',
  'lead.deleted': 'red',
  'user.created': 'green',
  'user.deleted': 'red',
};

export default function ActivityLogPage() {
  const { t, tEnum } = useI18n();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const query = `/activity?page=${page}&limit=25` + (q ? `&action=${encodeURIComponent(q)}` : '');
  const { data, meta, loading, error, refetch } = useApiQuery<ActivityLog[]>(query, [query]);

  return (
    <div>
      <PageHeader title={t('settings.activity.title')} description={t('settings.activity.subtitle')} />

      <div className="mb-4 w-64">
        <Input placeholder={t('settings.activity.filterPh')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      </div>

      <Card>
        {loading && !data ? (
          <TableSkeleton rows={10} cols={4} />
        ) : error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : (data ?? []).length === 0 ? (
          <EmptyState title={t('settings.activity.empty')} />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t('settings.activity.col.when')}</Th>
                  <Th>{t('settings.activity.col.user')}</Th>
                  <Th>{t('settings.activity.col.action')}</Th>
                  <Th>{t('settings.activity.col.entity')}</Th>
                  <Th>IP</Th>
                </tr>
              </thead>
              <tbody>
                {(data ?? []).map((log) => (
                  <Tr key={log.id}>
                    <Td className="whitespace-nowrap text-gray-500">
                      {formatDate(log.createdAt)} · {formatTime(log.createdAt)}
                    </Td>
                    <Td>{log.user?.fullName ?? '—'}</Td>
                    <Td>
                      <Badge color={ACTION_COLORS[log.action] ?? 'gray'}>{log.action.replace(/[._]/g, ' ')}</Badge>
                    </Td>
                    <Td className="text-gray-500">{log.entityType ?? '—'}</Td>
                    <Td className="text-xs text-gray-400">{log.ip ?? '—'}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            {meta ? <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onChange={setPage} /> : null}
          </>
        )}
      </Card>
    </div>
  );
}
