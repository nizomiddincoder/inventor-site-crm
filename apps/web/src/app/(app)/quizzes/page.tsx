'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus } from 'lucide-react';
import { formatDate } from '@edu-crm/shared';
import { useAuth } from '@/lib/auth';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Button, Card, EmptyState, ErrorState, Pagination, Select, TableSkeleton } from '@/components/ui';
import { Table, Td, Th, Tr } from '@/components/table';
import { GroupCards } from '@/components/groups/group-cards';

interface QuizRow {
  id: string;
  lesson: { id: string; date: string; startTime: string; group: { id: string; name: string } };
  questionsCount: number;
  passPercent: number;
  deliveredAt: string | null;
  closesAt: string | null;
  students: number;
  finished: number;
  passed: number;
  failed: number;
  notTaken: number;
  averagePercent: number;
}

export default function QuizzesPage() {
  const { t } = useI18n();
  const { can } = useAuth();
  const [groupId, setGroupId] = useState('');
  const [page, setPage] = useState(1);
  const groups = useApiQuery<{ id: string; name: string }[]>('/groups?limit=100');
  const query = `/quizzes?page=${page}&limit=20` + (groupId ? `&groupId=${groupId}` : '');
  const { data, meta, loading, error, refetch } = useApiQuery<QuizRow[]>(query, [query]);
  // every quiz, to count them on the group cards
  const all = useApiQuery<QuizRow[]>(groupId ? null : '/quizzes?limit=100');
  const perGroup = new Map<string, number>();
  for (const quiz of all.data ?? []) perGroup.set(quiz.lesson.group.id, (perGroup.get(quiz.lesson.group.id) ?? 0) + 1);

  return (
    <div>
      <PageHeader
        title={t('quizzes.title')}
        description={t('quizzes.subtitle')}
        actions={
          can('teacher.self') ? (
            <Link href="/lessons" className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-sm font-medium text-primary-fg hover:bg-primary/90">
              <Plus className="h-4 w-4" /> {t('quizzes.create')}
            </Link>
          ) : null
        }
      >
          {groupId ? (
            <Button variant="outline" onClick={() => { setGroupId(''); setPage(1); }}>
              <ArrowLeft className="h-4 w-4" /> {t('gc.all')}
            </Button>
          ) : null}
          <Select value={groupId} onChange={(e) => { setGroupId(e.target.value); setPage(1); }} className="w-60">
            <option value="">{t('quizzes.allGroups')}</option>
            {(groups.data ?? []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </Select>
      </PageHeader>

      {!groupId ? (
        <GroupCards figure={(g) => ({ value: perGroup.get(g.id) ?? 0, label: t('gc.quizzes') })} onPick={(g) => { setGroupId(g.id); setPage(1); }} />
      ) : (
      <Card>
        {loading && !data ? (
          <TableSkeleton rows={6} cols={7} />
        ) : error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : (data ?? []).length === 0 ? (
          <EmptyState title={t('quizzes.empty')} description={t('quizzes.emptyHint')} />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t('quizzes.col.lesson')}</Th>
                  <Th>{t('quizzes.col.group')}</Th>
                  <Th align="right">{t('quizzes.col.questions')}</Th>
                  <Th align="right">{t('quizzes.col.passed')}</Th>
                  <Th align="right">{t('quizzes.col.failed')}</Th>
                  <Th align="right">{t('quizzes.col.notTaken')}</Th>
                  <Th align="right">{t('quizzes.col.average')}</Th>
                  <Th>{t('quizzes.col.deadline')}</Th>
                </tr>
              </thead>
              <tbody>
                {(data ?? []).map((q) => (
                  <Tr key={q.id}>
                    <Td>
                      <Link href={`/quizzes/${q.id}`} className="font-medium text-gray-900 hover:text-brand-600">
                        {formatDate(q.lesson.date)} {q.lesson.startTime}
                      </Link>
                    </Td>
                    <Td className="text-gray-600">{q.lesson.group.name}</Td>
                    <Td align="right">{q.questionsCount}</Td>
                    <Td align="right" className="font-semibold text-brand-600">{q.passed}</Td>
                    <Td align="right" className={q.failed ? 'font-semibold text-red-600' : ''}>{q.failed}</Td>
                    <Td align="right" className="text-gray-500">{q.notTaken}</Td>
                    <Td align="right">{q.finished ? `${q.averagePercent}%` : '—'}</Td>
                    <Td className="text-gray-500">
                      {q.closesAt ? formatDate(q.closesAt) : <Badge color="gray">{t('quizzes.notDelivered')}</Badge>}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            {meta ? <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onChange={setPage} /> : null}
          </>
        )}
      </Card>
      )}
    </div>
  );
}
