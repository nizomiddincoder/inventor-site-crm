'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { BookOpenCheck, ClipboardList, ListChecks, Paperclip, Send } from 'lucide-react';
import clsx from 'clsx';
import { formatDate } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Card, EmptyState, ErrorState, Select, Skeleton } from '@/components/ui';
import { GroupDot } from '@/components/group-color';

interface LessonRow {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  topic: string | null;
  status: 'PLANNED' | 'COMPLETED' | 'CANCELLED';
  group: { id: string; name: string; color: string | null; course: { name: string } | null };
  materialsCount: number;
  quiz: { status: 'DRAFT' | 'PUBLISHED'; delivered: boolean; questions: number } | null;
  /** N-th lesson of the group = course plan item N. */
  number: number | null;
  plan: { title: string; materials: number; questions: number } | null;
  contentSentAt: string | null;
}

type Range = 'upcoming' | 'past';

/** Local calendar day "YYYY-MM-DD" shifted by `offset` days. */
function dayKey(offset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Teacher's lessons with their materials and quiz status — the main entry point
 * for posting lesson materials and quizzes (each row opens /lessons/[id]).
 */
export default function MyLessonsPage() {
  const { t } = useI18n();
  const [range, setRange] = useState<Range>('upcoming');
  const [groupId, setGroupId] = useState('');
  const today = dayKey();
  const [from, to] = range === 'upcoming' ? [today, dayKey(28)] : [dayKey(-42), dayKey(-1)];
  const query = `/lessons?from=${from}&to=${to}` + (groupId ? `&groupId=${groupId}` : '');
  const { data, loading, error, refetch } = useApiQuery<LessonRow[]>(query, [query]);
  const groups = useApiQuery<{ id: string; name: string }[]>('/groups?limit=100');

  // Upcoming: nearest first; past: latest first.
  const days = useMemo(() => {
    const map = new Map<string, LessonRow[]>();
    for (const l of data ?? []) {
      const k = l.date.slice(0, 10);
      map.set(k, [...(map.get(k) ?? []), l]);
    }
    const entries = [...map.entries()];
    return range === 'past' ? entries.reverse() : entries;
  }, [data, range]);

  const quizBadge = (l: LessonRow) => {
    const q = l.quiz;
    if (!q && l.plan?.questions) return <Badge color={l.contentSentAt ? 'blue' : 'green'}>{t('myLessons.quizReady', { n: l.plan.questions })}</Badge>;
    if (!q) return <Badge color="gray">{t('myLessons.noQuiz')}</Badge>;
    if (q.delivered) return <Badge color="blue">{t('myLessons.quizSent', { n: q.questions })}</Badge>;
    if (q.status === 'PUBLISHED') return <Badge color="green">{t('myLessons.quizReady', { n: q.questions })}</Badge>;
    return <Badge color="amber">{t('myLessons.quizDraft', { n: q.questions })}</Badge>;
  };

  return (
    <div>
      <PageHeader
        title={t('nav.lessons')}
        description={t('myLessons.subtitle')}
        actions={
          <Link href="/course-plans" className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-[13px] font-medium text-primary-fg hover:bg-primary/90">
            <ListChecks className="h-4 w-4" /> {t('nav.coursePlans')}
          </Link>
        }
      >
          <div className="flex rounded-xl border border-gray-200 bg-card p-1">
            {(['upcoming', 'past'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={clsx(
                  'rounded-lg px-3 py-1.5 text-sm font-medium',
                  range === r ? 'bg-primary text-primary-fg' : 'text-gray-600 hover:bg-gray-100'
                )}
              >
                {t(`myLessons.${r}`)}
              </button>
            ))}
          </div>
          <Select value={groupId} onChange={(e) => setGroupId(e.target.value)} className="w-60">
            <option value="">{t('quizzes.allGroups')}</option>
            {(groups.data ?? []).map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </Select>
      </PageHeader>

      {loading && !data ? (
        <div className="space-y-3">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : error ? (
        <Card>
          <ErrorState message={error} onRetry={refetch} />
        </Card>
      ) : days.length === 0 ? (
        <Card>
          <EmptyState
            title={t(range === 'upcoming' ? 'myLessons.emptyUpcoming' : 'myLessons.emptyPast')}
            description={t('myLessons.emptyHint')}
            icon={<BookOpenCheck className="h-6 w-6" />}
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {days.map(([day, lessons]) => (
            <Card key={day}>
              <div className="flex items-center gap-2 border-b border-gray-100 px-5 py-2.5">
                <p className="text-sm font-semibold text-gray-800">{formatDate(day)}</p>
                {day === today ? <Badge color="green">{t('myLessons.today')}</Badge> : null}
              </div>
              <ul className="divide-y divide-gray-100">
                {lessons.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                    <span className="w-24 text-sm font-semibold text-gray-700">{l.startTime}–{l.endTime}</span>
                    <div className="min-w-[180px] flex-1">
                      <p className="flex items-center gap-2 text-sm font-medium text-gray-900">
                        <GroupDot group={l.group} /> {l.group.name}
                      </p>
                      <p className="text-xs text-gray-500">
                        {l.number ? <span className="font-medium text-gray-700">{t('myLessons.lessonNo', { n: l.number })}</span> : null}
                        {l.number ? ' · ' : ''}
                        {l.plan?.title || l.topic || l.group.course?.name || ''}
                      </p>
                    </div>
                    <span className={clsx('inline-flex items-center gap-1 text-xs', l.materialsCount + (l.plan?.materials ?? 0) ? 'text-gray-700' : 'text-gray-400')}>
                      <Paperclip className="h-3.5 w-3.5" /> {t('myLessons.materials', { n: l.materialsCount + (l.plan?.materials ?? 0) })}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <ClipboardList className="h-3.5 w-3.5 text-gray-400" /> {quizBadge(l)}
                    </span>
                    {l.contentSentAt ? (
                      <span className="inline-flex items-center gap-1 text-xs text-blue-600">
                        <Send className="h-3.5 w-3.5" /> {t('myLessons.sent')}
                      </span>
                    ) : null}
                    <Link
                      href={`/lessons/${l.id}`}
                      className="ml-auto rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-fg hover:bg-primary/90"
                    >
                      {t('myLessons.open')}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
