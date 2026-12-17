'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, ClipboardList, ExternalLink, FileText, Film, ListChecks, Paperclip, Send, Type } from 'lucide-react';
import { formatDate, formatTime } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, ButtonLink, Card, CardHeader, ErrorState, Skeleton } from '@/components/ui';
import { TabsList } from '@/components/tabs';
import { MaterialsPanel } from '@/components/lessons/materials-panel';
import { QuizPanel } from '@/components/lessons/quiz-panel';
import { MIN_QUESTIONS, type LessonDetail, type LessonMaterialRow } from '@/components/lessons/types';

function KindIcon({ kind }: { kind: LessonMaterialRow['kind'] }) {
  if (kind === 'VIDEO') return <Film className="h-4 w-4" />;
  if (kind === 'DOCUMENT') return <FileText className="h-4 w-4" />;
  return <Type className="h-4 w-4" />;
}

/**
 * One lesson: what the course plan gives it (main content, edited on
 * /course-plans) plus optional extras for this lesson only.
 */
export default function LessonPage() {
  const params = useParams<{ id: string }>();
  const { t, tMsg } = useI18n();
  const [tab, setTab] = useState<'materials' | 'quiz'>('materials');
  const { data, loading, error, refetch } = useApiQuery<LessonDetail>(`/lessons/${params.id}`);

  if (loading && !data) return <Skeleton className="h-64 w-full" />;
  if (error || !data) return <ErrorState message={tMsg(error ?? 'Lesson not found')} onRetry={refetch} />;

  const plan = data.plan;
  const item = plan?.item ?? null;
  const planHref = plan ? `/course-plans/${plan.courseId}${item ? `?item=${item.id}` : ''}` : '/course-plans';
  const quizLabel = data.quiz ? `${t('lessons.quiz.title')} (${data.quiz.questions.length})` : t('lessons.quiz.title');

  return (
    <div>
      <Link href="/lessons" className="mb-3 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800">
        <ArrowLeft className="h-4 w-4" /> {t('lessons.back')}
      </Link>
      <PageHeader
        title={`${data.group.name} — ${formatDate(data.date)}`}
        description={`${data.startTime}–${data.endTime}${data.topic ? ` · ${data.topic}` : ''}`}
      />

      {/* ── Course plan content for this lesson ── */}
      <Card className="mb-6">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <ListChecks className="h-4 w-4 text-brand-600" />
              {plan ? t('lessonPlan.title', { n: plan.number }) : t('lessonPlan.titleNone')}
            </span>
          }
          subtitle={item ? item.title : plan ? t('lessonPlan.notWritten') : t('lessonPlan.cancelled')}
          action={
            <ButtonLink href={planHref} size="sm" variant="secondary">
              {t('lessonPlan.edit')}
            </ButtonLink>
          }
        />
        <div className="space-y-3 px-5 pb-5">
          {item?.description ? <p className="whitespace-pre-wrap text-sm text-gray-600">{item.description}</p> : null}
          {item && item.materials.length ? (
            <ul className="divide-y divide-gray-100 rounded-xl border border-gray-100">
              {item.materials.map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                    <KindIcon kind={m.kind} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm text-gray-800">{m.fileName ?? m.text}</span>
                  {m.url ? (
                    <a href={m.url} target="_blank" rel="noreferrer" className="rounded p-1 text-gray-400 hover:text-gray-700" title={t('lessons.openFile')}>
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge color={item?.materials.length ? 'green' : 'gray'}>
              <Paperclip className="mr-1 inline h-3 w-3" />
              {t('myLessons.materials', { n: item?.materials.length ?? 0 })}
            </Badge>
            <Badge color={item && item.questions >= MIN_QUESTIONS ? 'green' : item?.questions ? 'amber' : 'gray'}>
              <ClipboardList className="mr-1 inline h-3 w-3" />
              {item?.questions ? t('lessonPlan.questions', { n: item.questions }) : t('myLessons.noQuiz')}
            </Badge>
            {data.contentSentAt ? (
              <Badge color="blue">
                <Send className="mr-1 inline h-3 w-3" />
                {t('lessonPlan.sentAt', { at: `${formatDate(data.contentSentAt)} ${formatTime(data.contentSentAt)}` })}
              </Badge>
            ) : (
              <span className="text-gray-400">{t('lessonPlan.autoSend')}</span>
            )}
          </div>
        </div>
      </Card>

      {/* ── Extras for this lesson only ── */}
      <h2 className="mb-1 text-sm font-semibold text-gray-800">{t('lessonPlan.extras')}</h2>
      <p className="mb-3 text-xs text-gray-500">{t('lessonPlan.extrasHint')}</p>
      <TabsList
        className="mb-4"
        tabs={[
          { key: 'materials', label: `${t('lessons.materials')} (${data.materials.length})` },
          { key: 'quiz', label: quizLabel },
        ]}
        active={tab}
        onChange={(k) => setTab(k as 'materials' | 'quiz')}
      />
      {tab === 'materials' ? (
        <MaterialsPanel materials={data.materials} basePath={`/lessons/${data.id}/materials`} onChanged={() => void refetch()} />
      ) : (
        <QuizPanel lesson={data} onChanged={() => void refetch()} />
      )}
    </div>
  );
}
