'use client';

import { useEffect, useState } from 'react';
import { Copy, Plus, Send, Trash2 } from 'lucide-react';
import { formatDate } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { TabsList } from '@/components/tabs';
import { ConfirmDialog, Dialog } from '@/components/dialog';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Select, TableSkeleton, Textarea } from '@/components/ui';
import { Table, Td, Th, Tr } from '@/components/table';
import { Toggle } from '@/components/site/site-ui';

/**
 * Fikr-mulohaza (Admin): surveys & NPS, message templates, mass messages via the bot.
 * Reviews of graduates are moderated in Sayt → Fikrlar.
 */
type QType = 'nps' | 'rating' | 'text' | 'choice';
interface Question {
  id: string;
  type: QType;
  text: string;
  options?: string[];
  required?: boolean;
}
interface SurveyRow {
  id: string;
  title: string;
  description: string | null;
  questions: Question[];
  trigger: 'MANUAL' | 'MODULE_END' | 'COURSE_END';
  courseId: string | null;
  groupId: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'CLOSED';
  course: { name: string } | null;
  group: { name: string } | null;
  invited: number;
  answered: number;
  nps: number | null;
  createdAt: string;
}
interface Option {
  id: string;
  name: string;
}

const STATUS_COLOR = { DRAFT: 'gray', ACTIVE: 'green', CLOSED: 'amber' } as const;

function npsColor(n: number | null) {
  if (n === null) return 'gray' as const;
  return n >= 50 ? ('green' as const) : n >= 0 ? ('amber' as const) : ('red' as const);
}

export default function FeedbackPage() {
  const { t } = useI18n();
  const [tab, setTab] = useState('surveys');
  return (
    <div>
      <PageHeader title={t('fb.title')} description={t('fb.subtitle')} />
      <TabsList
        tabs={[
          { key: 'surveys', label: t('fb.tab.surveys') },
          { key: 'templates', label: t('fb.tab.templates') },
          { key: 'broadcast', label: t('fb.tab.broadcast') },
        ]}
        active={tab}
        onChange={setTab}
        className="mb-4"
      />
      {tab === 'surveys' ? <Surveys /> : tab === 'templates' ? <Templates /> : <Broadcasts />}
    </div>
  );
}

// ─────────────── surveys ───────────────

function Surveys() {
  const { t } = useI18n();
  const { data, loading, error, refetch } = useApiQuery<SurveyRow[]>('/feedback/surveys');
  const [edit, setEdit] = useState<Partial<SurveyRow> | null>(null);
  const [send, setSend] = useState<SurveyRow | null>(null);
  const [view, setView] = useState<string | null>(null);

  const startNew = async () => {
    const tpl = await api.get<Question[]>('/feedback/surveys/nps-template');
    setEdit({ title: '', trigger: 'MANUAL', status: 'DRAFT', questions: tpl.data });
  };

  return (
    <>
      <div className="mb-3 flex justify-end">
        <Button onClick={() => void startNew()}>
          <Plus className="h-4 w-4" /> {t('fb.survey.add')}
        </Button>
      </div>
      {error ? <ErrorState message={error} onRetry={refetch} /> : null}
      <Card>
        {loading && !data ? (
          <TableSkeleton rows={4} cols={5} />
        ) : !data?.length ? (
          <EmptyState title={t('fb.survey.empty')} description={t('fb.survey.emptyHint')} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t('fb.survey.title')}</Th>
                <Th>{t('fb.survey.trigger')}</Th>
                <Th>{t('fb.survey.status')}</Th>
                <Th>{t('fb.survey.answers')}</Th>
                <Th>NPS</Th>
                <Th>{''}</Th>
              </tr>
            </thead>
            <tbody>
              {data.map((s) => (
                <Tr key={s.id} className="cursor-pointer" onClick={() => setView(s.id)}>
                  <Td>
                    <p className="font-medium text-gray-900">{s.title}</p>
                    <p className="text-xs text-gray-400">{[s.course?.name, s.group?.name].filter(Boolean).join(' · ') || formatDate(s.createdAt)}</p>
                  </Td>
                  <Td>{t(`fb.trigger.${s.trigger}`)}</Td>
                  <Td>
                    <Badge color={STATUS_COLOR[s.status]}>{t(`fb.status.${s.status}`)}</Badge>
                  </Td>
                  <Td>
                    {s.answered} / {s.invited}
                  </Td>
                  <Td>
                    <Badge color={npsColor(s.nps)}>{s.nps ?? '—'}</Badge>
                  </Td>
                  <Td>
                    <div className="flex justify-end gap-2" onClick={(e) => e.stopPropagation()}>
                      <Button size="sm" variant="outline" onClick={() => setEdit(s)}>
                        {t('common.edit')}
                      </Button>
                      {s.status !== 'CLOSED' ? (
                        <Button size="sm" onClick={() => setSend(s)}>
                          <Send className="h-3.5 w-3.5" /> {t('fb.survey.send')}
                        </Button>
                      ) : null}
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <SurveyDialog value={edit} onClose={() => setEdit(null)} onSaved={refetch} />
      <SendDialog survey={send} onClose={() => setSend(null)} onSent={refetch} />
      <SurveyResults id={view} onClose={() => setView(null)} />
    </>
  );
}

function SurveyDialog({ value, onClose, onSaved }: { value: Partial<SurveyRow> | null; onClose: () => void; onSaved: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState<Partial<SurveyRow>>({});
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const courses = useApiQuery<Option[]>(value ? '/courses?limit=100' : null);
  const groups = useApiQuery<Option[]>(value ? '/groups?limit=200' : null);
  useEffect(() => {
    if (value) setForm({ ...value, questions: value.questions ?? [] });
  }, [value]);

  const qs = form.questions ?? [];
  const setQ = (i: number, patch: Partial<Question>) => setForm({ ...form, questions: qs.map((q, j) => (j === i ? { ...q, ...patch } : q)) });
  const addQ = (type: QType) => {
    let n = qs.length + 1;
    while (qs.some((q) => q.id === `q${n}`)) n++;
    setForm({ ...form, questions: [...qs, { id: `q${n}`, type, text: '', options: type === 'choice' ? ['', ''] : undefined }] });
  };

  const save = async () => {
    setSaving(true);
    try {
      const body = {
        title: form.title ?? '',
        description: form.description || null,
        questions: qs.map((q) => ({ ...q, options: q.type === 'choice' ? (q.options ?? []).filter((o) => o.trim()) : undefined })),
        trigger: form.trigger ?? 'MANUAL',
        courseId: form.courseId || null,
        groupId: form.groupId || null,
        status: form.status ?? 'DRAFT',
      };
      if (form.id) await api.patch(`/feedback/surveys/${form.id}`, body);
      else await api.post('/feedback/surveys', body);
      toast.success(t('common.saved'));
      onClose();
      onSaved();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    await api.delete(`/feedback/surveys/${form.id}`);
    setConfirm(false);
    onClose();
    onSaved();
  };

  return (
    <>
      <Dialog
        open={Boolean(value)}
        onClose={onClose}
        title={form.id ? t('fb.survey.edit') : t('fb.survey.add')}
        width="max-w-3xl"
        footer={
          <>
            {form.id ? (
              <Button variant="danger" className="mr-auto" onClick={() => setConfirm(true)}>
                {t('common.delete')}
              </Button>
            ) : null}
            <Button variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button onClick={save} loading={saving}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={t('fb.survey.title')} required>
            <Input value={form.title ?? ''} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <Field label={t('fb.survey.description')}>
            <Textarea rows={2} value={form.description ?? ''} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t('fb.survey.trigger')} hint={t(`fb.trigger.hint.${form.trigger ?? 'MANUAL'}`)}>
              <Select value={form.trigger ?? 'MANUAL'} onChange={(e) => setForm({ ...form, trigger: e.target.value as SurveyRow['trigger'] })}>
                {(['MANUAL', 'MODULE_END', 'COURSE_END'] as const).map((x) => (
                  <option key={x} value={x}>
                    {t(`fb.trigger.${x}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('fb.survey.status')}>
              <Select value={form.status ?? 'DRAFT'} onChange={(e) => setForm({ ...form, status: e.target.value as SurveyRow['status'] })}>
                {(['DRAFT', 'ACTIVE', 'CLOSED'] as const).map((x) => (
                  <option key={x} value={x}>
                    {t(`fb.status.${x}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('fb.survey.course')}>
              <Select value={form.courseId ?? ''} onChange={(e) => setForm({ ...form, courseId: e.target.value || null })}>
                <option value="">{t('fb.any')}</option>
                {(courses.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('fb.survey.group')}>
              <Select value={form.groupId ?? ''} onChange={(e) => setForm({ ...form, groupId: e.target.value || null })}>
                <option value="">{t('fb.any')}</option>
                {(groups.data ?? []).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <p className="text-sm font-semibold text-gray-900">{t('fb.survey.questions')}</p>
          <div className="space-y-3">
            {qs.map((q, i) => (
              <div key={q.id} className="rounded-xl border border-gray-100 p-3">
                <div className="flex items-start gap-2">
                  <Badge color="sky">{t(`fb.q.${q.type}`)}</Badge>
                  <Input className="flex-1" value={q.text} placeholder={t('fb.q.text')} onChange={(e) => setQ(i, { text: e.target.value })} />
                  <Button variant="ghost" size="sm" onClick={() => setForm({ ...form, questions: qs.filter((_, j) => j !== i) })} aria-label={t('common.delete')}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                {q.type === 'choice' ? (
                  <div className="mt-2 space-y-1.5 pl-2">
                    {(q.options ?? []).map((o, k) => (
                      <Input
                        key={k}
                        value={o}
                        placeholder={`${t('fb.q.option')} ${k + 1}`}
                        onChange={(e) => setQ(i, { options: (q.options ?? []).map((x, m) => (m === k ? e.target.value : x)) })}
                      />
                    ))}
                    <Button size="sm" variant="ghost" onClick={() => setQ(i, { options: [...(q.options ?? []), ''] })}>
                      <Plus className="h-3.5 w-3.5" /> {t('fb.q.option')}
                    </Button>
                  </div>
                ) : null}
                <div className="mt-2">
                  <Toggle checked={Boolean(q.required)} onChange={(v) => setQ(i, { required: v })} label={t('fb.q.required')} />
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {(['nps', 'rating', 'text', 'choice'] as const).map((type) => (
              <Button key={type} size="sm" variant="outline" onClick={() => addQ(type)}>
                <Plus className="h-3.5 w-3.5" /> {t(`fb.q.${type}`)}
              </Button>
            ))}
          </div>
        </div>
      </Dialog>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => void remove()} title={t('common.delete')} message={t('fb.survey.deleteConfirm')} />
    </>
  );
}

function SendDialog({ survey, onClose, onSent }: { survey: SurveyRow | null; onClose: () => void; onSent: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const groups = useApiQuery<Option[]>(survey ? '/groups?limit=200&status=ACTIVE' : null);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ invited: number; delivered: number; skipped: number; noTelegram: { name: string; link: string }[] } | null>(null);
  useEffect(() => {
    setGroupIds(survey?.groupId ? [survey.groupId] : []);
    setAll(false);
    setResult(null);
  }, [survey]);

  const send = async () => {
    setBusy(true);
    try {
      const res = await api.post<NonNullable<typeof result>>(`/feedback/surveys/${survey!.id}/send`, { groupIds, allActive: all });
      setResult(res.data);
      onSent();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={Boolean(survey)}
      onClose={onClose}
      title={`${t('fb.survey.send')}: ${survey?.title ?? ''}`}
      width="max-w-xl"
      footer={
        result ? (
          <Button onClick={onClose}>{t('common.close')}</Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button onClick={send} loading={busy} disabled={!all && !groupIds.length}>
              <Send className="h-4 w-4" /> {t('fb.survey.send')}
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-3 text-sm">
          <p>{t('fb.send.result', { invited: result.invited, delivered: result.delivered, skipped: result.skipped })}</p>
          {result.noTelegram.length ? (
            <div className="space-y-1.5">
              <p className="text-xs text-gray-500">{t('fb.send.noTelegram')}</p>
              {result.noTelegram.map((n) => (
                <div key={n.link} className="flex items-center gap-2 text-xs">
                  <span className="w-40 truncate">{n.name}</span>
                  <input readOnly value={n.link} className="h-8 min-w-0 flex-1 rounded border border-gray-200 bg-gray-50 px-2" onFocus={(e) => e.target.select()} />
                  <Button size="sm" variant="ghost" onClick={() => void navigator.clipboard.writeText(n.link)} aria-label="copy">
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-gray-500">{t('fb.send.hint')}</p>
          <Toggle checked={all} onChange={setAll} label={t('fb.send.all')} />
          {!all ? (
            <div className="grid max-h-72 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
              {(groups.data ?? []).map((g) => (
                <Toggle key={g.id} checked={groupIds.includes(g.id)} onChange={(v) => setGroupIds(v ? [...groupIds, g.id] : groupIds.filter((x) => x !== g.id))} label={g.name} />
              ))}
            </div>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}

interface SurveyDetail extends SurveyRow {
  promoters: number;
  passives: number;
  detractors: number;
  summary: { id: string; count: number; avg?: number | null; counts?: Record<string, number> }[];
  responses: {
    id: string;
    nps: number | null;
    answers: Record<string, unknown> | null;
    submittedAt: string | null;
    deliveredAt: string | null;
    student: { id: string; fullName: string; phone: string | null };
    group: { name: string } | null;
  }[];
}

function SurveyResults({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t } = useI18n();
  const { data } = useApiQuery<SurveyDetail>(id ? `/feedback/surveys/${id}` : null, [id]);
  const answered = data?.responses.filter((r) => r.submittedAt) ?? [];
  return (
    <Dialog open={Boolean(id)} onClose={onClose} title={data?.title ?? '…'} width="max-w-4xl" footer={<Button onClick={onClose}>{t('common.close')}</Button>}>
      {!data ? null : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              ['NPS', data.nps ?? '—'],
              [t('fb.res.invited'), data.responses.length],
              [t('fb.res.answered'), answered.length],
              [t('fb.res.promoters'), data.promoters],
              [t('fb.res.detractors'), data.detractors],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-xl bg-gray-50 p-3">
                <p className="text-xs text-gray-500">{label}</p>
                <p className="text-xl font-bold text-gray-900">{value}</p>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            {data.questions.map((q) => {
              const s = data.summary.find((x) => x.id === q.id);
              return (
                <div key={q.id} className="rounded-xl border border-gray-100 p-3 text-sm">
                  <p className="font-medium text-gray-900">{q.text}</p>
                  {s?.avg !== undefined ? <p className="text-gray-600">{t('fb.res.avg')}: {s.avg ?? '—'} · {s.count}</p> : null}
                  {s?.counts ? (
                    <div className="mt-1 flex flex-wrap gap-2">
                      {Object.entries(s.counts).map(([k, v]) => (
                        <Badge key={k} color="sky">
                          {k}: {v}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                  {q.type === 'text' ? (
                    <ul className="mt-1 space-y-1 text-gray-600">
                      {answered
                        .filter((r) => r.answers?.[q.id])
                        .slice(0, 50)
                        .map((r) => (
                          <li key={r.id} className="text-xs">
                            <span className="font-medium">{r.student.fullName}:</span> {String(r.answers![q.id])}
                          </li>
                        ))}
                    </ul>
                  ) : null}
                </div>
              );
            })}
          </div>
          <Table>
            <thead>
              <tr>
                <Th>{t('fb.res.student')}</Th>
                <Th>{t('fb.survey.group')}</Th>
                <Th>NPS</Th>
                <Th>{t('fb.res.state')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.responses.map((r) => (
                <Tr key={r.id}>
                  <Td>{r.student.fullName}</Td>
                  <Td>{r.group?.name ?? '—'}</Td>
                  <Td>{r.nps !== null ? <Badge color={r.nps >= 9 ? 'green' : r.nps >= 7 ? 'amber' : 'red'}>{r.nps}</Badge> : '—'}</Td>
                  <Td className="text-xs text-gray-500">
                    {r.submittedAt ? `${t('fb.res.answeredAt')} ${formatDate(r.submittedAt)}` : r.deliveredAt ? t('fb.res.waiting') : t('fb.res.notDelivered')}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </Dialog>
  );
}

// ─────────────── templates ───────────────

interface SystemTemplate {
  code: string;
  name: string;
  body: string;
  bodyRu: string;
  active: boolean;
  custom: boolean;
  vars: string[];
}

function Templates() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data, refetch } = useApiQuery<{ system: SystemTemplate[]; custom: { id: string; name: string; body: string }[] }>('/feedback/templates');
  const [drafts, setDrafts] = useState<Record<string, SystemTemplate>>({});
  useEffect(() => {
    if (data) setDrafts(Object.fromEntries(data.system.map((s) => [s.code, s])));
  }, [data]);

  const save = async (code: string) => {
    const d = drafts[code]!;
    try {
      await api.put(`/feedback/templates/${code}`, { body: d.body, bodyRu: d.bodyRu, active: d.active });
      toast.success(t('common.saved'));
      refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };
  const reset = async (code: string) => {
    await api.delete(`/feedback/templates/${code}`);
    refetch();
  };

  return (
    <div className="space-y-4">
      {(data?.system ?? []).map((s) => {
        const d = drafts[s.code] ?? s;
        const set = (patch: Partial<SystemTemplate>) => setDrafts({ ...drafts, [s.code]: { ...d, ...patch } });
        return (
          <Card key={s.code} className="space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-gray-900">{t(`fb.tpl.${s.code}`)}</p>
                <p className="text-xs text-gray-500">
                  {t('fb.tpl.vars')}: {s.vars.map((v) => `{${v}}`).join(', ')}
                </p>
              </div>
              <Toggle checked={d.active} onChange={(v) => set({ active: v })} label={t('fb.tpl.active')} />
            </div>
            <Field label="O‘zbekcha">
              <Textarea rows={3} value={d.body} onChange={(e) => set({ body: e.target.value })} />
            </Field>
            <Field label="Русский">
              <Textarea rows={3} value={d.bodyRu} onChange={(e) => set({ bodyRu: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2">
              {s.custom ? (
                <Button size="sm" variant="ghost" onClick={() => void reset(s.code)}>
                  {t('fb.tpl.reset')}
                </Button>
              ) : null}
              <Button size="sm" onClick={() => void save(s.code)}>
                {t('common.save')}
              </Button>
            </div>
          </Card>
        );
      })}
      <p className="text-xs text-gray-500">{t('fb.tpl.botNote')}</p>
    </div>
  );
}

// ─────────────── mass messages ───────────────

interface BroadcastRow {
  id: string;
  text: string | null;
  status: string;
  scheduledAt: string | null;
  totalCount: number;
  sentCount: number;
  failedCount: number;
  createdAt: string;
}

function Broadcasts() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data, refetch } = useApiQuery<BroadcastRow[]>('/feedback/broadcasts');
  const groups = useApiQuery<Option[]>('/groups?limit=200&status=ACTIVE');
  const [text, setText] = useState('');
  const [all, setAll] = useState(false);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [at, setAt] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = setInterval(refetch, 15_000);
    return () => clearInterval(timer);
  }, [refetch]);

  const send = async () => {
    setBusy(true);
    try {
      await api.post('/feedback/broadcasts', { text, allStudents: all, groupIds: all ? [] : groupIds, scheduledAt: at ? new Date(at).toISOString() : null });
      toast.success(t('fb.bc.queued'));
      setText('');
      setGroupIds([]);
      setAt('');
      refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
      <Card className="space-y-3 p-5">
        <Field label={t('fb.bc.text')} required hint={t('fb.bc.hint')}>
          <Textarea rows={6} maxLength={3500} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Toggle checked={all} onChange={setAll} label={t('fb.send.all')} />
        {!all ? (
          <div className="grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
            {(groups.data ?? []).map((g) => (
              <Toggle key={g.id} checked={groupIds.includes(g.id)} onChange={(v) => setGroupIds(v ? [...groupIds, g.id] : groupIds.filter((x) => x !== g.id))} label={g.name} />
            ))}
          </div>
        ) : null}
        <Field label={t('fb.bc.when')} hint={t('fb.bc.whenHint')}>
          <Input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
        </Field>
        <div className="flex justify-end">
          <Button onClick={send} loading={busy} disabled={text.trim().length < 2 || (!all && !groupIds.length)}>
            <Send className="h-4 w-4" /> {t('fb.bc.send')}
          </Button>
        </div>
      </Card>
      <Card>
        {!data?.length ? (
          <EmptyState title={t('fb.bc.empty')} />
        ) : (
          <ul className="divide-y divide-gray-50">
            {data.map((b) => (
              <li key={b.id} className="space-y-1 p-4 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <Badge color={b.status === 'COMPLETED' ? 'green' : b.status === 'CANCELLED' ? 'gray' : 'sky'}>{t(`fb.bc.status.${b.status}`)}</Badge>
                  <span className="text-xs text-gray-400">{formatDate(b.scheduledAt ?? b.createdAt)}</span>
                </div>
                <p className="line-clamp-2 text-gray-700">{b.text}</p>
                <p className="text-xs text-gray-500">
                  {t('fb.bc.stats', { sent: b.sentCount, failed: b.failedCount, total: b.totalCount })}
                  {b.status === 'SCHEDULED' ? (
                    <button className="ml-3 text-red-600 hover:underline" onClick={() => void api.post(`/feedback/broadcasts/${b.id}/cancel`).then(refetch)}>
                      {t('common.cancel')}
                    </button>
                  ) : null}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
