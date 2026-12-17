'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import clsx from 'clsx';
import { ArrowDown, ArrowLeft, ArrowUp, ClipboardList, ListPlus, Paperclip, Plus, Save, Shuffle, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { Button, Card, CardHeader, EmptyState, ErrorState, Field, Input, Skeleton, Textarea } from '@/components/ui';
import { ConfirmDialog } from '@/components/dialog';
import { TabsList } from '@/components/tabs';
import { MaterialsPanel } from '@/components/lessons/materials-panel';
import { QuestionsEditor, blankQuestion, isComplete, questionsPayload } from '@/components/lessons/questions-editor';
import { MAX_QUESTIONS, MIN_QUESTIONS, type LessonMaterialRow, type QuizQuestionRow } from '@/components/lessons/types';

interface PlanItem {
  id: string;
  position: number;
  title: string;
  description: string | null;
  passPercent: number;
  materials: LessonMaterialRow[];
  questions: QuizQuestionRow[];
}

interface PlanData {
  course: { id: string; name: string; lessonsCount: number | null };
  items: PlanItem[];
}

export default function CoursePlanPage() {
  const params = useParams<{ courseId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data, loading, error, refetch } = useApiQuery<PlanData>(`/course-plans/${params.courseId}`);
  const [newTitle, setNewTitle] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<PlanItem | null>(null);

  const items = data?.items ?? [];
  const selectedId = search.get('item') ?? items[0]?.id ?? null;
  const selected = items.find((i) => i.id === selectedId) ?? items[0] ?? null;
  const select = (id: string) => router.replace(`/course-plans/${params.courseId}?item=${id}`, { scroll: false });

  const fail = (err: unknown) => toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await fn();
      await refetch();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const addOne = () =>
    run('add', async () => {
      await api.post(`/course-plans/${params.courseId}/items`, { title: newTitle.trim() || `${items.length + 1}-${t('plan.lessonSuffix')}` });
      setNewTitle('');
    });

  // Fill the plan up to the course's lesson count in one go.
  const missing = data?.course.lessonsCount ? Math.max(0, data.course.lessonsCount - items.length) : 0;
  const addMissing = () => run('bulk', () => api.post(`/course-plans/${params.courseId}/items`, { count: missing }));

  const move = (item: PlanItem, direction: 'up' | 'down') =>
    run(`move:${item.id}`, () => api.post(`/course-plans/items/${item.id}/move`, { direction }));

  const remove = () =>
    removing
      ? run('remove', async () => {
          await api.delete(`/course-plans/items/${removing.id}`);
          setRemoving(null);
        })
      : Promise.resolve();

  if (loading && !data) return <Skeleton className="h-64 w-full" />;
  if (error || !data) return <ErrorState message={tMsg(error ?? 'Course not found')} onRetry={refetch} />;

  return (
    <div>
      <Link href="/course-plans" className="mb-3 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800">
        <ArrowLeft className="h-4 w-4" /> {t('nav.coursePlans')}
      </Link>
      <PageHeader
        title={data.course.name}
        description={
          t('plan.courseStats', { items: items.length, filled: items.filter((i) => i.materials.length || i.questions.length).length }) +
          (data.course.lessonsCount ? ` · ${t('plan.courseLessons', { n: data.course.lessonsCount })}` : '')
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_1fr]">
        {/* ── Lesson list ── */}
        <Card className="h-fit">
          <CardHeader title={t('plan.lessons')} subtitle={t('plan.lessonsHint')} />
          {items.length === 0 ? (
            <EmptyState title={t('plan.empty')} description={t('plan.emptyHint')} />
          ) : (
            <ul className="max-h-[60vh] divide-y divide-gray-100 overflow-y-auto">
              {items.map((i, idx) => (
                <li key={i.id} className={clsx('group flex items-center gap-2 px-3 py-2', i.id === selected?.id ? 'bg-brand-50' : 'hover:bg-gray-50')}>
                  <button type="button" onClick={() => select(i.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                    <span
                      className={clsx(
                        'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold',
                        i.materials.length || i.questions.length ? 'bg-primary text-primary-fg' : 'bg-gray-100 text-gray-500'
                      )}
                    >
                      {i.position}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-gray-900">{i.title}</span>
                      <span className="flex items-center gap-2 text-[11px] text-gray-400">
                        <span className="inline-flex items-center gap-0.5">
                          <Paperclip className="h-3 w-3" /> {i.materials.length}
                        </span>
                        <span className="inline-flex items-center gap-0.5">
                          <ClipboardList className="h-3 w-3" /> {i.questions.length}
                        </span>
                      </span>
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center opacity-60 group-hover:opacity-100">
                    <button
                      type="button"
                      disabled={idx === 0 || busy !== null}
                      onClick={() => void move(i, 'up')}
                      className="rounded p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30"
                      title={t('plan.moveUp')}
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === items.length - 1 || busy !== null}
                      onClick={() => void move(i, 'down')}
                      className="rounded p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30"
                      title={t('plan.moveDown')}
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRemoving(i)}
                      className="rounded p-1 text-gray-400 hover:text-red-500"
                      title={t('common.delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="space-y-2 border-t border-gray-100 px-3 py-3">
            <div className="flex gap-2">
              <Input
                value={newTitle}
                maxLength={200}
                placeholder={t('plan.newTitlePh')}
                onChange={(e) => setNewTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void addOne();
                }}
              />
              <Button size="icon" onClick={() => void addOne()} loading={busy === 'add'} disabled={busy !== null} title={t('plan.addLesson')}>
                <Plus className="h-4 w-4" />
              </Button>
            </div>
            {missing > 0 ? (
              <Button variant="outline" size="sm" className="w-full" onClick={() => void addMissing()} loading={busy === 'bulk'} disabled={busy !== null}>
                <ListPlus className="h-4 w-4" /> {t('plan.addMissing', { n: missing })}
              </Button>
            ) : null}
          </div>
        </Card>

        {/* ── Selected lesson ── */}
        {selected ? (
          <PlanItemEditor key={selected.id} item={selected} onChanged={() => void refetch()} />
        ) : (
          <Card>
            <EmptyState title={t('plan.pickLesson')} description={t('plan.emptyHint')} />
          </Card>
        )}
      </div>

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={remove}
        title={t('plan.deleteLesson')}
        message={t('plan.deleteLessonConfirm', { n: removing?.position ?? '' })}
        confirmLabel={t('common.delete')}
        loading={busy === 'remove'}
      />
    </div>
  );
}

function PlanItemEditor({ item, onChanged }: { item: PlanItem; onChanged: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [tab, setTab] = useState<'materials' | 'quiz'>('materials');
  const [title, setTitle] = useState(item.title);
  const [description, setDescription] = useState(item.description ?? '');
  const [savingInfo, setSavingInfo] = useState(false);

  const infoDirty = title.trim() !== item.title || (description.trim() || null) !== (item.description ?? null);

  const saveInfo = async () => {
    if (!title.trim()) return;
    setSavingInfo(true);
    try {
      const res = await api.patch(`/course-plans/items/${item.id}`, { title: title.trim(), description: description.trim() || null });
      toast.success(tMsg(res.message));
      onChanged();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSavingInfo(false);
    }
  };

  return (
    <div className="min-w-0 space-y-4">
      <Card>
        <div className="grid grid-cols-1 gap-3 px-5 py-4 xl:grid-cols-[1fr_auto] xl:items-end">
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            <Field label={t('plan.lessonTitle', { n: item.position })}>
              <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label={t('plan.description')}>
              <Textarea rows={1} value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} />
            </Field>
          </div>
          <Button variant="secondary" className="justify-self-end" onClick={() => void saveInfo()} loading={savingInfo} disabled={!infoDirty || !title.trim()}>
            <Save className="h-4 w-4" /> {t('common.save')}
          </Button>
        </div>
      </Card>

      <TabsList
        tabs={[
          { key: 'materials', label: `${t('lessons.materials')} (${item.materials.length})` },
          { key: 'quiz', label: `${t('lessons.quiz.title')} (${item.questions.length})` },
        ]}
        active={tab}
        onChange={(k) => setTab(k as 'materials' | 'quiz')}
      />
      {tab === 'materials' ? (
        <MaterialsPanel
          materials={item.materials}
          basePath={`/course-plans/items/${item.id}/materials`}
          hint={t('plan.materialsHint')}
          onChanged={onChanged}
        />
      ) : (
        <PlanQuizEditor item={item} onChanged={onChanged} />
      )}
    </div>
  );
}

function PlanQuizEditor({ item, onChanged }: { item: PlanItem; onChanged: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const initial = useMemo(
    () => (item.questions.length ? item.questions.map((q) => ({ ...q, options: [...q.options] })) : [blankQuestion()]),
    [item.questions]
  );
  const [questions, setQuestions] = useState<QuizQuestionRow[]>(initial);
  const [passPercent, setPassPercent] = useState(item.passPercent);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setQuestions(initial);
    setPassPercent(item.passPercent);
    setDirty(false);
  }, [initial, item.passPercent]);

  const edit = (fn: (qs: QuizQuestionRow[]) => QuizQuestionRow[]) => {
    setQuestions((qs) => fn(qs.map((q) => ({ ...q, options: [...q.options] }))));
    setDirty(true);
  };

  const complete = questions.filter(isComplete).length;

  const save = async () => {
    setSaving(true);
    try {
      const res = await api.put(`/course-plans/items/${item.id}/quiz`, { passPercent, questions: questionsPayload(questions) });
      toast.success(tMsg(res.message));
      setDirty(false);
      onChanged();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <QuestionsEditor questions={questions} onEdit={edit} />
      </div>
      <Card className="h-fit">
        <CardHeader title={t('lessons.quiz.title')} />
        <div className="space-y-4 px-5 pb-5">
          <Field label={t('lessons.quiz.passPercent')}>
            <Input
              type="number"
              min={10}
              max={100}
              value={passPercent}
              onChange={(e) => {
                setPassPercent(Math.min(100, Math.max(10, Number(e.target.value) || 10)));
                setDirty(true);
              }}
            />
          </Field>
          <p className="text-xs text-gray-500">{t('lessons.quiz.count', { n: complete, min: MIN_QUESTIONS, max: MAX_QUESTIONS })}</p>
          <Button onClick={() => void save()} loading={saving} disabled={!dirty} className="w-full">
            <Save className="h-4 w-4" /> {t('lessons.quiz.save')}
          </Button>
          {complete > 0 && complete < MIN_QUESTIONS ? (
            <p className="text-[11px] text-amber-600">{t('plan.quizNeedMore', { min: MIN_QUESTIONS })}</p>
          ) : null}
          <p className="flex gap-2 rounded-lg bg-brand-50 px-3 py-2 text-[11px] leading-snug text-brand-700">
            <Shuffle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {t('plan.quizHint')}
          </p>
        </div>
      </Card>
    </div>
  );
}
