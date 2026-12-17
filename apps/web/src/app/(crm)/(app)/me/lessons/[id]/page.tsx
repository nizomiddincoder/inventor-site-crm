'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import clsx from 'clsx';
import { ArrowLeft, CircleCheck, CircleX, ClipboardCheck, Coins, Download, FileText, Lock, Send, Video } from 'lucide-react';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Button, Card, CardHeader, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { GroupDot } from '@/components/group-color';
import { dayLabel, type AttemptView, type PortalLessonDetail, type PortalMaterial } from '@/components/portal/types';

/** "12.12 18:30" in the viewer's local time. */
function shortDateTime(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fileSize(bytes: number | null): string {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function StudentLessonPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useI18n();
  const { data, loading, error, refetch, setData } = useApiQuery<PortalLessonDetail>(`/portal/lessons/${id}`);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }
  if (error || !data) return <ErrorState message={error ?? t('common.none')} onRetry={refetch} />;

  const setAttempt = (attempt: AttemptView) =>
    setData((prev) => (prev && prev.quiz ? { ...prev, quiz: { ...prev.quiz, attempt } } : prev));

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href="/me/lessons" className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800">
        <ArrowLeft className="h-4 w-4" /> {t('portalLessons.back')}
      </Link>

      <Card className="p-5">
        <p className="flex items-center gap-1.5 text-xs text-gray-500">
          <GroupDot group={data.group} />
          {data.group.course} · {data.group.name}
          {data.group.teacher ? ` · ${data.group.teacher}` : ''}
        </p>
        <h1 className="mt-1 text-xl font-semibold text-gray-900">
          {data.number ? `${t('portalLessons.lessonN', { n: data.number })}. ` : ''}
          {data.plan?.title ?? data.topic ?? t('portalLessons.noTopic')}
        </h1>
        <p className="mt-1 text-sm text-gray-500">
          {dayLabel(data.date)} · {data.startTime}–{data.endTime}
        </p>
        {data.plan?.description ? <p className="mt-3 whitespace-pre-line text-sm text-gray-700">{data.plan.description}</p> : null}
      </Card>

      <Card>
        <CardHeader title={t('portalLessons.materialsTitle')} />
        {!data.open ? (
          <EmptyState
            icon={<Lock className="h-6 w-6" />}
            title={t('portalLessons.lockedTitle')}
            description={data.opensAt ? t('portalLessons.opensAt', { at: shortDateTime(data.opensAt) }) : undefined}
          />
        ) : data.materials.length === 0 ? (
          <EmptyState icon={<FileText className="h-6 w-6" />} title={t('portalLessons.noMaterials')} />
        ) : (
          <ul className="space-y-3 px-5 pb-5">
            {data.materials.map((m) => (
              <MaterialItem key={m.id} m={m} />
            ))}
          </ul>
        )}
      </Card>

      {data.quiz ? <QuizCard lessonId={data.id} quiz={data.quiz} open={data.open} onAttempt={setAttempt} onReload={refetch} /> : null}
    </div>
  );
}

function MaterialItem({ m }: { m: PortalMaterial }) {
  const { t } = useI18n();
  if (m.kind === 'TEXT') {
    return <li className="whitespace-pre-line rounded-xl bg-gray-50 px-4 py-3 text-sm leading-6 text-gray-800">{m.text}</li>;
  }
  const isVideo = m.kind === 'VIDEO' || m.mimeType?.startsWith('video/');
  return (
    <li className="rounded-xl border border-gray-100 p-3">
      {m.url && isVideo ? (
        <video src={m.url} controls preload="metadata" controlsList="nodownload" className="mb-2 max-h-[420px] w-full rounded-lg bg-black" />
      ) : null}
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-500">
          {isVideo ? <Video className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-gray-900">{m.fileName ?? (isVideo ? t('portalLessons.video') : t('portalLessons.file'))}</p>
          <p className="truncate text-xs text-gray-400">
            {m.botOnly ? t('portalLessons.botOnly') : fileSize(m.fileSize)}
            {m.text ? ` · ${m.text}` : ''}
          </p>
        </div>
        {m.url && !isVideo ? (
          <a
            href={m.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gray-100 px-3 text-xs font-semibold text-gray-700 hover:bg-gray-200"
          >
            <Download className="h-3.5 w-3.5" /> {t('portalLessons.open')}
          </a>
        ) : m.botOnly ? (
          <Send className="h-4 w-4 shrink-0 text-sky-500" />
        ) : null}
      </div>
    </li>
  );
}

function QuizCard({
  lessonId,
  quiz,
  open,
  onAttempt,
  onReload,
}: {
  lessonId: string;
  quiz: NonNullable<PortalLessonDetail['quiz']>;
  open: boolean;
  onAttempt: (a: AttemptView) => void;
  onReload: () => void;
}) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const attempt = quiz.attempt;

  const run = async (fn: () => Promise<{ data: AttemptView }>) => {
    setBusy(true);
    try {
      const res = await fn();
      onAttempt(res.data);
      if (res.data.status === 'FINISHED') onReload();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
      onReload();
    } finally {
      setBusy(false);
    }
  };

  const start = () => run(() => api.post<AttemptView>(`/portal/lessons/${lessonId}/quiz`));
  const answer = (index: number, option: number) =>
    run(() => api.post<AttemptView>(`/portal/quiz-attempts/${attempt!.attemptId}/answer`, { index, option }));

  return (
    <Card>
      <CardHeader
        title={
          <span className="inline-flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4 text-brand-500" /> {t('portalLessons.quizTitle')}
          </span>
        }
        subtitle={t('portalLessons.quizInfo', { n: quiz.questions, p: quiz.passPercent })}
      />
      <div className="px-5 pb-5">
        {attempt?.status === 'FINISHED' ? (
          <div className={clsx('rounded-2xl p-5 text-center', attempt.result.passed ? 'bg-brand-50' : 'bg-red-50')}>
            {attempt.result.passed ? (
              <CircleCheck className="mx-auto h-10 w-10 text-brand-500" />
            ) : (
              <CircleX className="mx-auto h-10 w-10 text-red-500" />
            )}
            <p className="mt-2 text-3xl font-bold text-gray-900">{attempt.result.percent}%</p>
            <p className="text-sm text-gray-600">
              {t('portalLessons.score', { s: attempt.result.score, n: attempt.result.total })} ·{' '}
              {attempt.result.passed ? t('portalLessons.passed') : t('portalLessons.failed')}
            </p>
            {attempt.coins ? (
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-700">
                <Coins className="h-4 w-4" /> +{attempt.coins} coin
              </p>
            ) : null}
          </div>
        ) : attempt?.status === 'IN_PROGRESS' && attempt.question && !quiz.closed ? (
          <div>
            <div className="mb-3 flex items-center justify-between text-xs text-gray-500">
              <span>{t('portalLessons.questionN', { i: attempt.index + 1, n: attempt.total })}</span>
              {attempt.closesAt ? <span>{t('portalLessons.closesAt', { at: shortDateTime(attempt.closesAt) })}</span> : null}
            </div>
            <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-gray-100">
              <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${(attempt.index / attempt.total) * 100}%` }} />
            </div>
            <p className="mb-4 whitespace-pre-line text-[15px] font-semibold text-gray-900">{attempt.question.text}</p>
            <div className="space-y-2">
              {attempt.question.options.map((o, i) => (
                <button
                  key={`${attempt.index}-${i}`}
                  disabled={busy}
                  onClick={() => answer(attempt.index, i)}
                  className="flex w-full items-center gap-3 rounded-xl border border-gray-200 px-4 py-3 text-left text-sm text-gray-800 transition-colors hover:border-brand-400 hover:bg-brand-50 disabled:opacity-60"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-xs font-bold text-gray-600">
                    {String.fromCharCode(65 + i)}
                  </span>
                  {o}
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs text-gray-400">{t('portalLessons.noGoingBack')}</p>
          </div>
        ) : quiz.closed ? (
          <p className="rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-600">{t('portalLessons.quizClosed')}</p>
        ) : !open ? (
          <p className="rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-600">{t('portalLessons.quizLocked')}</p>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gray-50 px-4 py-3">
            <p className="text-sm text-gray-600">
              {t('portalLessons.oneAttempt')}
              {quiz.closesAt ? ` ${t('portalLessons.closesAt', { at: shortDateTime(quiz.closesAt) })}` : ''}
            </p>
            <Button onClick={start} loading={busy}>
              {attempt ? t('portalLessons.continue') : t('portalLessons.start')}
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
