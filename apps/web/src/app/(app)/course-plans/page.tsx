'use client';

import Link from 'next/link';
import { ListChecks } from 'lucide-react';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Card, EmptyState, ErrorState, Skeleton } from '@/components/ui';

interface CoursePlanRow {
  id: string;
  name: string;
  status: string;
  lessonsCount: number | null;
  items: number;
  filledItems: number;
  activeGroups: number;
}

/**
 * Course lesson plans: materials and quizzes are written once per course, and
 * every group of the course gets them lesson by lesson (plan item N = lesson N).
 */
export default function CoursePlansPage() {
  const { t, tMsg } = useI18n();
  const { data, loading, error, refetch } = useApiQuery<CoursePlanRow[]>('/course-plans');

  return (
    <div>
      <PageHeader title={t('nav.coursePlans')} description={t('plan.subtitle')} />

      <div className="mb-4 rounded-xl bg-brand-50 px-4 py-3 text-sm leading-relaxed text-brand-800">{t('plan.howItWorks')}</div>

      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
      ) : error ? (
        <Card>
          <ErrorState message={tMsg(error)} onRetry={refetch} />
        </Card>
      ) : !data?.length ? (
        <Card>
          <EmptyState title={t('plan.noCourses')} description={t('plan.noCoursesHint')} icon={<ListChecks className="h-6 w-6" />} />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((c) => {
            const target = c.lessonsCount || c.items;
            const pct = target ? Math.min(100, Math.round((c.filledItems / target) * 100)) : 0;
            return (
              <Link key={c.id} href={`/course-plans/${c.id}`} className="group">
                <Card className="h-full transition group-hover:border-brand-300 group-hover:shadow-md">
                  <div className="space-y-3 px-5 py-4">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-gray-900">{c.name}</p>
                      {c.activeGroups ? <Badge color="green">{t('plan.groups', { n: c.activeGroups })}</Badge> : null}
                    </div>
                    <p className="text-sm text-gray-500">
                      {c.items
                        ? t('plan.courseStats', { items: c.items, filled: c.filledItems })
                        : t('plan.empty')}
                      {c.lessonsCount ? ` · ${t('plan.courseLessons', { n: c.lessonsCount })}` : ''}
                    </p>
                    <div className="h-2 overflow-hidden rounded-full bg-gray-100">
                      <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="text-xs font-medium text-brand-600 group-hover:text-brand-700">{t('plan.open')} →</p>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
