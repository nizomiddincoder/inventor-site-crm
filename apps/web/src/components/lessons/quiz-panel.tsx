'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Lock, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input } from '@/components/ui';
import { QuestionsEditor, blankQuestion, isComplete, questionsPayload } from './questions-editor';
import { ConfirmDialog } from '@/components/dialog';
import { MAX_QUESTIONS, MIN_QUESTIONS, type LessonDetail, type QuizQuestionRow } from './types';

export function QuizPanel({ lesson, onChanged }: { lesson: LessonDetail; onChanged: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const quiz = lesson.quiz;
  const [passPercent, setPassPercent] = useState(60);
  const [questions, setQuestions] = useState<QuizQuestionRow[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<'create' | 'save' | 'publish' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setPassPercent(quiz?.passPercent ?? 60);
    setQuestions(quiz?.questions.length ? quiz.questions.map((q) => ({ ...q, options: [...q.options] })) : [blankQuestion()]);
    setDirty(false);
  }, [quiz]);

  const locked = Boolean(quiz && (quiz.attempts > 0 || quiz.deliveredAt));

  const fail = (err: unknown) => toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));

  const edit = (fn: (qs: QuizQuestionRow[]) => QuizQuestionRow[]) => {
    setQuestions((qs) => fn(qs.map((q) => ({ ...q, options: [...q.options] }))));
    setDirty(true);
  };

  const payload = () => ({
    passPercent,
    questions: questionsPayload(questions),
  });

  const create = async () => {
    setBusy('create');
    try {
      await api.put(`/lessons/${lesson.id}/quiz`, { passPercent: 60, questions: [] });
      onChanged();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const save = async (silent = false) => {
    const res = await api.put(`/lessons/${lesson.id}/quiz`, payload());
    if (!silent) toast.success(tMsg(res.message));
    setDirty(false);
  };

  const onSave = async () => {
    setBusy('save');
    try {
      await save();
      onChanged();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const onPublish = async () => {
    setBusy('publish');
    try {
      await save(true);
      const res = await api.post(`/lessons/${lesson.id}/quiz/publish`);
      toast.success(tMsg(res.message));
      onChanged();
    } catch (err) {
      fail(err);
      onChanged();
    } finally {
      setBusy(null);
    }
  };

  const onDelete = async () => {
    setBusy('delete');
    try {
      const res = await api.delete(`/lessons/${lesson.id}/quiz`);
      toast.success(tMsg(res.message));
      setConfirmDelete(false);
      onChanged();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  if (!quiz) {
    return (
      <Card>
        <EmptyState
          title={t('lessons.quiz.none')}
          description={t('lessons.quiz.noneHint')}
          action={
            <Button onClick={() => void create()} loading={busy === 'create'}>
              <Plus className="h-4 w-4" /> {t('lessons.quiz.create')}
            </Button>
          }
        />
      </Card>
    );
  }

  const completeCount = questions.filter(isComplete).length;
  const canPublish = completeCount >= MIN_QUESTIONS && completeCount <= MAX_QUESTIONS;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        {locked ? (
          <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-700">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {t('lessons.quiz.locked')}{' '}
              <Link href={`/quizzes/${quiz.id}`} className="font-medium underline">
                {t('lessons.quiz.results')}
              </Link>
            </span>
          </div>
        ) : null}

        <QuestionsEditor questions={questions} locked={locked} onEdit={edit} />
      </div>

      <Card className="h-fit">
        <CardHeader
          title={t('lessons.quiz.title')}
          action={<Badge color={quiz.status === 'PUBLISHED' ? 'green' : 'gray'}>{t(`lessons.quiz.status.${quiz.status}`)}</Badge>}
        />
        <div className="space-y-4 px-5 pb-5">
          <Field label={t('lessons.quiz.passPercent')}>
            <Input
              type="number"
              min={10}
              max={100}
              value={passPercent}
              disabled={locked}
              onChange={(e) => {
                setPassPercent(Math.min(100, Math.max(10, Number(e.target.value) || 10)));
                setDirty(true);
              }}
            />
          </Field>
          <p className="text-xs text-gray-500">
            {t('lessons.quiz.count', { n: completeCount, min: MIN_QUESTIONS, max: MAX_QUESTIONS })}
          </p>
          {quiz.attempts > 0 ? <p className="text-xs text-gray-500">{t('lessons.quiz.attempts', { n: quiz.attempts })}</p> : null}

          {!locked ? (
            <div className="flex flex-col gap-2">
              <Button variant="secondary" onClick={() => void onSave()} loading={busy === 'save'} disabled={busy !== null || !dirty}>
                {t('lessons.quiz.save')}
              </Button>
              <Button
                onClick={() => void onPublish()}
                loading={busy === 'publish'}
                disabled={busy !== null || !canPublish || (quiz.status === 'PUBLISHED' && !dirty)}
              >
                {t('lessons.quiz.publish')}
              </Button>
              {!canPublish ? <p className="text-[11px] text-amber-600">{t('lessons.quiz.needQuestions', { min: MIN_QUESTIONS })}</p> : null}
            </div>
          ) : null}

          {quiz.attempts === 0 ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="text-xs font-medium text-red-500 hover:text-red-600"
            >
              {t('lessons.quiz.delete')}
            </button>
          ) : null}

          <p className="rounded-lg bg-amber-50 px-3 py-2 text-[11px] leading-snug text-amber-700">{t('lessons.quiz.botHint')}</p>
        </div>
      </Card>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={onDelete}
        title={t('lessons.quiz.delete')}
        message={t('lessons.quiz.deleteConfirm')}
        confirmLabel={t('common.delete')}
        loading={busy === 'delete'}
      />
    </div>
  );
}
