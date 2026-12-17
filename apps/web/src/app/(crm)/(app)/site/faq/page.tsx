'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Button, Card, EmptyState, ErrorState, Select, Skeleton } from '@/components/ui';
import { FaqDialog, type FaqRow } from '@/components/site/faq-dialog';

export default function SiteFaqPage() {
  const { t } = useI18n();
  const { can } = useAuth();
  const canWrite = can('site.write');
  const { data, loading, error, refetch } = useApiQuery<FaqRow[]>('/site/faqs');
  const { data: courses } = useApiQuery<{ id: string; name: string }[]>('/site/courses');
  const [filter, setFilter] = useState<string>('general');
  const [edit, setEdit] = useState<(Partial<FaqRow> & { courseId?: string | null }) | null>(null);

  const rows = (data ?? []).filter((f) => (filter === 'all' ? true : filter === 'general' ? !f.courseId : f.courseId === filter));

  return (
    <div>
      <PageHeader
        title={t('site.faq.title')}
        description={t('site.faq.hint')}
        actions={
          canWrite ? (
            <Button onClick={() => setEdit({ showOnSite: true, courseId: filter === 'general' || filter === 'all' ? null : filter })}>
              <Plus className="h-4 w-4" /> {t('site.faq.add')}
            </Button>
          ) : null
        }
      />
      <div className="mb-4 w-72">
        <Select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="general">{t('site.faq.general')}</option>
          <option value="all">{t('common.all')}</option>
          {(courses ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>
      {error ? <ErrorState message={error} onRetry={refetch} /> : null}
      <Card>
        {loading && !data ? (
          <Skeleton className="m-4 h-32" />
        ) : rows.length === 0 ? (
          <EmptyState title={t('site.faq.empty')} />
        ) : (
          <ul className="divide-y divide-gray-100">
            {rows.map((f) => (
              <li key={f.id}>
                <button type="button" className="flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-gray-50" onClick={() => canWrite && setEdit(f)}>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-gray-900">{f.question}</p>
                    <p className="mt-0.5 line-clamp-2 text-sm text-gray-500">{f.answer}</p>
                  </div>
                  {f.course ? <Badge color="blue">{f.course.name}</Badge> : null}
                  {!f.showOnSite ? <Badge>{t('site.course.hidden')}</Badge> : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <FaqDialog value={edit} courses={courses ?? []} onClose={() => setEdit(null)} onSaved={refetch} />
    </div>
  );
}
