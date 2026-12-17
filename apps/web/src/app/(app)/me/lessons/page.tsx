'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { BookOpen, ChevronRight, ClipboardCheck, FileText, Lock } from 'lucide-react';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { Badge, Card, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { GroupDot } from '@/components/group-color';
import { STATUS_BADGE_COLORS } from '@/lib/constants';
import { dayLabel, type PortalLessonRow, type QuizListState } from '@/components/portal/types';
import { PageTitle } from '@/components/layout/page-header';

const QUIZ_COLORS: Record<QuizListState, 'gray' | 'green' | 'red' | 'amber' | 'blue' | 'sky'> = {
  NONE: 'gray',
  LOCKED: 'gray',
  AVAILABLE: 'blue',
  IN_PROGRESS: 'amber',
  DONE: 'green',
  CLOSED: 'gray',
};

export default function StudentLessonsPage() {
  const { t, tEnum } = useI18n();
  const { data, loading, error, refetch } = useApiQuery<PortalLessonRow[]>('/portal/lessons');
  const [filter, setFilter] = useState<'all' | 'quiz'>('all');

  const rows = useMemo(() => {
    const list = data ?? [];
    return filter === 'quiz' ? list.filter((l) => l.quiz && ['AVAILABLE', 'IN_PROGRESS'].includes(l.quiz.state)) : list;
  }, [data, filter]);
  const todo = (data ?? []).filter((l) => l.quiz && ['AVAILABLE', 'IN_PROGRESS'].includes(l.quiz.state)).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageTitle title={t('portalLessons.title')} description={t('portalLessons.subtitle')} />
        <div className="ml-auto flex rounded-xl bg-gray-100 p-1 text-[13px] font-medium">
          {(['all', 'quiz'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={clsx('rounded-lg px-3 py-1.5 transition-colors', filter === f ? 'bg-card text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800')}
            >
              {f === 'all' ? t('portalLessons.filter.all') : t('portalLessons.filter.quiz', { n: todo })}
            </button>
          ))}
        </div>
      </div>

      {loading && !data ? (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-20 rounded-2xl" />
          ))}
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            title={filter === 'quiz' ? t('portalLessons.emptyQuiz') : t('portalLessons.empty')}
            icon={<BookOpen className="h-6 w-6" />}
          />
        </Card>
      ) : (
        <div className="space-y-2.5">
          {rows.map((l) => (
            <Link key={l.id} href={`/me/lessons/${l.id}`} className="block">
              <Card className="flex items-center gap-4 p-4 transition-shadow hover:shadow-md">
                <div className="w-14 shrink-0 text-center">
                  <p className="text-sm font-semibold text-gray-900">{dayLabel(l.date).slice(0, 5)}</p>
                  <p className="text-[11px] text-gray-400">{l.startTime}</p>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-xs text-gray-500">
                    <GroupDot group={l.group} />
                    <span className="truncate">
                      {l.group.course} · {l.group.name}
                    </span>
                  </p>
                  <p className="mt-0.5 truncate text-[14px] font-semibold text-gray-900">
                    {l.number ? `${t('portalLessons.lessonN', { n: l.number })}. ` : ''}
                    {l.planTitle ?? l.topic ?? t('portalLessons.noTopic')}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {l.attendance ? <Badge color={STATUS_BADGE_COLORS[l.attendance]}>{tEnum('attendanceStatus', l.attendance)}</Badge> : null}
                    {!l.open ? (
                      <Badge color="gray">
                        <Lock className="h-3 w-3" /> {t('portalLessons.locked')}
                      </Badge>
                    ) : l.materials > 0 ? (
                      <Badge color="sky">
                        <FileText className="h-3 w-3" /> {t('portalLessons.materials', { n: l.materials })}
                      </Badge>
                    ) : null}
                    {l.quiz ? (
                      <Badge color={l.quiz.state === 'DONE' && l.quiz.result && !l.quiz.result.passed ? 'red' : QUIZ_COLORS[l.quiz.state]}>
                        <ClipboardCheck className="h-3 w-3" />
                        {l.quiz.state === 'DONE' && l.quiz.result
                          ? t('portalLessons.quizDone', { p: l.quiz.result.percent })
                          : t(`portalLessons.quiz.${l.quiz.state}`)}
                      </Badge>
                    ) : null}
                  </div>
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-gray-300" />
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
