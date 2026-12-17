'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, CheckCircle2, CircleSlash, Percent, XCircle } from 'lucide-react';
import { formatDate } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Card, CardHeader, ErrorState, Skeleton } from '@/components/ui';
import { Table, Td, Th, Tr } from '@/components/table';
import { STATUS_BADGE_COLORS } from '@/lib/constants';

interface QuizDetail {
  id: string;
  passPercent: number;
  deliveredAt: string | null;
  closesAt: string | null;
  lesson: {
    date: string;
    startTime: string;
    endTime: string;
    group: { id: string; name: string; teacher?: { fullName: string } | null };
  };
  questions: { position: number; text: string; options: string[]; correctIndex: number; correctRate: number | null }[];
  results: {
    student: { id: string; fullName: string; phone: string };
    status: 'PASSED' | 'FAILED' | 'NOT_TAKEN' | 'IN_PROGRESS';
    score: number | null;
    total: number;
    percent: number | null;
    finishedAt: string | null;
  }[];
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export default function QuizDetailPage() {
  const params = useParams<{ id: string }>();
  const { t } = useI18n();
  const { data, loading, error, refetch } = useApiQuery<QuizDetail>(`/quizzes/${params.id}`);

  if (loading && !data) return <Skeleton className="h-64 w-full" />;
  if (error || !data) return <ErrorState message={error ?? 'Not found'} onRetry={refetch} />;

  const count = (s: string) => data.results.filter((r) => r.status === s).length;
  const finished = data.results.filter((r) => r.percent !== null);
  const average = finished.length ? Math.round(finished.reduce((s, r) => s + (r.percent ?? 0), 0) / finished.length) : 0;
  const stats = [
    { label: t('quizzes.col.passed'), value: count('PASSED'), icon: CheckCircle2, cls: 'bg-brand-50 text-brand-600' },
    { label: t('quizzes.col.failed'), value: count('FAILED'), icon: XCircle, cls: 'bg-red-50 text-red-600' },
    { label: t('quizzes.col.notTaken'), value: count('NOT_TAKEN') + count('IN_PROGRESS'), icon: CircleSlash, cls: 'bg-gray-100 text-gray-600' },
    { label: t('quizzes.col.average'), value: finished.length ? `${average}%` : '—', icon: Percent, cls: 'bg-sky-50 text-sky-600' },
  ];

  return (
    <div>
      <Link href="/quizzes" className="mb-3 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800">
        <ArrowLeft className="h-4 w-4" /> {t('quizzes.back')}
      </Link>
      <PageHeader
        title={`${data.lesson.group.name} — ${formatDate(data.lesson.date)} ${data.lesson.startTime}`}
        description={
          `${t('quizzes.passMark')}: ${data.passPercent}%` +
          (data.lesson.group.teacher ? ` · ${data.lesson.group.teacher.fullName}` : '') +
          (data.closesAt ? ` · ${t('quizzes.col.deadline')}: ${formatDate(data.closesAt)}` : ` · ${t('quizzes.notDelivered')}`)
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label} className="flex items-center gap-4 p-5">
            <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${s.cls}`}>
              <s.icon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-gray-400">{s.label}</p>
              <p className="text-lg font-bold text-gray-900">{s.value}</p>
            </div>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader title={t('quizzes.results')} />
          <Table>
            <thead>
              <tr>
                <Th>{t('quizzes.col.student')}</Th>
                <Th>{t('quizzes.col.status')}</Th>
                <Th align="right">{t('quizzes.col.score')}</Th>
                <Th>{t('quizzes.col.finished')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.results.map((r) => (
                <Tr key={r.student.id}>
                  <Td>
                    <Link href={`/students/${r.student.id}`} className="font-medium text-gray-900 hover:text-brand-600">
                      {r.student.fullName}
                    </Link>
                    <span className="block text-xs text-gray-400">{r.student.phone}</span>
                  </Td>
                  <Td>
                    <Badge color={STATUS_BADGE_COLORS[r.status]}>{t(`quizzes.status.${r.status}`)}</Badge>
                  </Td>
                  <Td align="right">{r.percent !== null ? `${r.score}/${r.total} (${r.percent}%)` : '—'}</Td>
                  <Td className="text-gray-500">{r.finishedAt ? formatDate(r.finishedAt) : '—'}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title={t('quizzes.questions')} />
          <ol className="divide-y divide-gray-100">
            {data.questions.map((q) => (
              <li key={q.position} className="px-5 py-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-medium text-gray-900">{q.position + 1}. {q.text}</p>
                  {q.correctRate !== null ? (
                    <Badge color={q.correctRate >= 60 ? 'green' : q.correctRate >= 40 ? 'amber' : 'red'}>
                      {q.correctRate}% {t('quizzes.correctRate')}
                    </Badge>
                  ) : null}
                </div>
                <ul className="mt-1.5 space-y-0.5 text-xs text-gray-500">
                  {q.options.map((o, i) => (
                    <li key={i} className={i === q.correctIndex ? 'font-semibold text-brand-700' : ''}>
                      {LETTERS[i]}) {o} {i === q.correctIndex ? '✓' : ''}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}
