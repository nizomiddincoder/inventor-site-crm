'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import clsx from 'clsx';
import { ArrowLeft, CalendarClock, ContactRound, MessageSquare, MessagesSquare, Phone, PhoneCall, Send, Trash2 } from 'lucide-react';
import { LEAD_PIPELINE, LeadSource, formatDate, type LeadStatus } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { LEAD_STAGE_HEX } from '@/lib/constants';
import { useToast } from '@/components/toast';
import { Button, ErrorState, Field, Input, Select, Skeleton, Textarea } from '@/components/ui';
import { STAGE_ICON, StageChip, stageSurface } from '@/components/dashboard/lead-overview';
import { ConvertLeadDialog } from '@/components/leads/convert-lead-dialog';
import { TrialDialog } from '@/components/leads/trial-dialog';
import type { CourseOption, ManagerOption } from '@/components/leads/lead-form-dialog';
import type { Lead } from '@/components/leads/lead-card';

interface Activity {
  id: string;
  type: string;
  message: string;
  createdAt: string;
  user?: { fullName: string } | null;
}

type LeadDetail = Lead & { lostReason?: string | null; activities: Activity[] };

/** Who wrote the message being added: a member of staff, or the client. */
type Tab = 'note' | 'client';

// history entries: one colour per kind (hex, for the tinted surface)
const NOTE_COLOR = '#4a9d7f';
const CLIENT_COLOR = '#8b7cc8';
const CALL_COLOR = 'rgb(var(--c-brand-500))';

const two = (n: number) => String(n).padStart(2, '0');
const clock = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;
/** ISO → what <input type="datetime-local"> expects. */
const localInput = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${clock(d)}`;
};

const formOf = (l: LeadDetail) => ({
  fullName: l.fullName,
  phone: l.phone,
  telegramUsername: l.telegramUsername ?? '',
  region: l.region ?? '',
  amount: l.amount === null || l.amount === undefined ? '' : String(Number(l.amount)),
  courseId: l.course?.id ?? '',
  source: l.source as string,
  assignedToId: l.assignedTo?.id ?? '',
  notes: l.notes ?? '',
  nextContactAt: localInput(l.nextContactAt),
});

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-gray-100 bg-card p-4 shadow-sm">
      <h3 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-brand-600">
        {icon} {title}
      </h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/**
 * One lead, full window: its data on the left, the history of talking with the
 * client on the right.
 */
export function LeadWindow({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged?: () => void }) {
  const { can } = useAuth();
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const { data: lead, error, refetch } = useApiQuery<LeadDetail>(`/leads/${id}`, [id]);
  const courses = useApiQuery<CourseOption[]>('/courses?limit=100');
  const managers = useApiQuery<ManagerOption[]>('/users?limit=100');
  // Telegram / Instagram conversations of this lead (Xabarlar)
  const convs = useApiQuery<{ items: { id: string; channel: string; unreadCount: number }[] }>(can('inbox.read') ? `/inbox?leadId=${id}` : null, [id]);
  const canWrite = can('leads.write');

  const [form, setForm] = useState<ReturnType<typeof formOf> | null>(null);
  const [saved, setSaved] = useState('');
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<Tab>('note');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [converting, setConverting] = useState<Lead | null>(null);
  const [trial, setTrial] = useState<{ id: string; fullName: string } | null>(null);
  const [mounted, setMounted] = useState(false);
  const historyRef = useRef<HTMLDivElement>(null);

  useEffect(() => setMounted(true), []);

  // The form follows the lead once; adding a note must not wipe what is being typed.
  useEffect(() => {
    if (lead && lead.id === id && !form) {
      const next = formOf(lead);
      setForm(next);
      setSaved(JSON.stringify(next));
    }
  }, [lead, id, form]);

  // newest entries are at the bottom, like a chat
  useEffect(() => {
    historyRef.current?.scrollTo({ top: historyRef.current.scrollHeight });
  }, [lead?.activities.length]);

  const dirty = Boolean(form) && JSON.stringify(form) !== saved;
  const close = () => {
    if (dirty && !window.confirm(t('lw.unsaved'))) return;
    onClose();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !converting && !trial && close();
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  });

  const fail = (err: unknown) => toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
  const changed = () => {
    void refetch();
    onChanged?.();
  };

  const set = (key: keyof ReturnType<typeof formOf>) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => (f ? { ...f, [key]: e.target.value } : f));

  const save = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const res = await api.patch(`/leads/${id}`, {
        fullName: form.fullName.trim(),
        phone: form.phone.trim(),
        telegramUsername: form.telegramUsername.trim() || null,
        region: form.region.trim() || null,
        amount: form.amount === '' ? null : Number(form.amount),
        courseId: form.courseId || null,
        source: form.source,
        assignedToId: form.assignedToId || null,
        notes: form.notes || null,
        nextContactAt: form.nextContactAt ? new Date(form.nextContactAt).toISOString() : null,
      });
      toast.success(tMsg(res.message));
      setSaved(JSON.stringify(form));
      changed();
    } catch (err) {
      fail(err);
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (status: LeadStatus) => {
    // coming for a trial means joining a group that is being collected
    if (status === 'TRIAL' && lead) {
      try {
        const res = await api.post<{ group: { name: string } }>(`/leads/${id}/trial`, {});
        toast.success(t('trial.added', { group: res.data.group.name }));
        changed();
      } catch {
        setTrial({ id: lead.id, fullName: lead.fullName });
      }
      return;
    }
    let lostReason: string | undefined;
    if (status === 'LOST') {
      lostReason = window.prompt(t('leads.lostReason'))?.trim();
      if (!lostReason) return;
    }
    try {
      const res = await api.patch(`/leads/${id}/status`, { status, ...(lostReason ? { lostReason } : {}) });
      toast.success(tMsg(res.message));
      changed();
    } catch (err) {
      fail(err);
    }
  };

  const send = async () => {
    const message = text.trim();
    if (!message || sending) return;
    setSending(true);
    try {
      await api.post(`/leads/${id}/activities`, { type: tab === 'client' ? 'CLIENT' : 'NOTE', message });
      setText('');
      changed();
    } catch (err) {
      fail(err);
    } finally {
      setSending(false);
    }
  };

  const remove = async () => {
    if (!lead || !window.confirm(t('leads.deleteMsg', { name: lead.fullName }))) return;
    try {
      await api.delete(`/leads/${id}`);
      toast.success(tMsg('Lead deleted'));
      onChanged?.();
      onClose();
    } catch (err) {
      fail(err);
    }
  };

  if (!mounted) return null;

  const StageIcon = STAGE_ICON[lead?.status ?? 'NEW']!;

  const activities = [...(lead?.activities ?? [])].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const tel = (form?.phone ?? '').replace(/[^+\d]/g, '');
  const telegram = (form?.telegramUsername ?? '').replace(/^@/, '').trim();
  const round = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl';

  return createPortal(
    <div className="fixed inset-0 z-40 bg-slate-900/40 p-2 backdrop-blur-sm sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div role="dialog" aria-modal="true" aria-label={lead?.fullName} className="mx-auto flex h-full max-w-[96rem] flex-col overflow-y-auto rounded-3xl border border-white/70 bg-gray-50 shadow-popover lg:flex-row lg:overflow-hidden">
        {!lead || !form ? (
          <div className="flex-1 space-y-4 p-6">
            {error ? <ErrorState message={error} onRetry={refetch} /> : <><Skeleton className="h-10 w-60" /><Skeleton className="h-64" /></>}
            <Button variant="outline" onClick={onClose}>{t('common.close')}</Button>
          </div>
        ) : (
          <>
            {/* ── The lead ── */}
            <div className="flex shrink-0 flex-col border-gray-100 lg:w-[27rem] lg:border-r">
              <header className="border-b border-gray-100 bg-card px-4 py-3">
                <div className="flex items-center gap-2">
                  <button type="button" onClick={close} aria-label={t('common.close')} className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900">
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <h2 className="min-w-0 flex-1 truncate text-lg font-bold text-gray-900">
                    {lead.number ? <span className="mr-2 rounded-md bg-gray-100 px-1.5 py-0.5 text-xs font-bold tabular-nums text-gray-600">#{lead.number}</span> : null}
                    {lead.fullName}
                  </h2>
                  {convs.data?.items.length ? (
                    <Link
                      href={`/inbox?c=${convs.data.items[0]!.id}`}
                      title={t('leads.openChat')}
                      className="relative inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-brand-600 hover:bg-brand-50"
                    >
                      <MessagesSquare className="h-4 w-4" /> {t('leads.conversations')}
                      {convs.data.items.some((c) => c.unreadCount > 0) ? <span className="h-2 w-2 rounded-full bg-red-500" /> : null}
                    </Link>
                  ) : null}
                  {can('leads.delete') ? (
                    <button type="button" onClick={() => void remove()} aria-label={t('common.delete')} title={t('common.delete')} className="rounded-lg p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>
                {/* where the lead stands in the funnel; choosing another stage moves it there */}
                <div className="mt-3 flex items-center gap-2.5">
                  <StageChip color={LEAD_STAGE_HEX[lead.status]!}>
                    <StageIcon className="h-4 w-4" />
                  </StageChip>
                  <Select
                    value={lead.status}
                    // a converted lead stays where it is
                    disabled={!canWrite || Boolean(lead.convertedStudentId)}
                    onChange={(e) => {
                      const next = e.target.value as LeadStatus;
                      // "enrolled" means making a student out of the lead
                      if (next === 'ENROLLED') setConverting({ ...lead, courseId: lead.course?.id ?? null });
                      else void changeStatus(next);
                    }}
                    className="h-10 min-w-0 flex-1 !py-0 font-semibold"
                    style={stageSurface(LEAD_STAGE_HEX[lead.status]!)}
                    aria-label={t('leads.changeStatus')}
                  >
                    {LEAD_PIPELINE.map((s) => (
                      <option key={s} value={s}>{tEnum('leadStatus', s)}</option>
                    ))}
                  </Select>
                </div>
                {lead.convertedStudentId ? (
                  <Link href={`/students/${lead.convertedStudentId}`} className="mt-2 inline-block text-sm font-semibold text-brand-600 hover:underline">
                    {t('leads.viewStudent')}
                  </Link>
                ) : null}
                {lead.lostReason ? <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{t('leads.lostReason')}: {lead.lostReason}</p> : null}
              </header>

              <fieldset disabled={!canWrite} className="min-h-0 flex-1 space-y-3 p-4 lg:overflow-y-auto">
                <Section icon={<CalendarClock className="h-4 w-4" />} title={t('lw.main')}>
                  <Field label={t('leads.col.manager')} htmlFor="lw-manager">
                    <Select id="lw-manager" value={form.assignedToId} onChange={set('assignedToId')}>
                      <option value="">{t('leads.f.unassigned')}</option>
                      {lead.assignedTo && !(managers.data ?? []).some((m) => m.id === lead.assignedTo?.id) ? <option value={lead.assignedTo.id}>{lead.assignedTo.fullName}</option> : null}
                      {(managers.data ?? []).map((m) => (
                        <option key={m.id} value={m.id}>{m.fullName}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t('lb.amount')} htmlFor="lw-amount">
                    <Input id="lw-amount" type="number" min={0} inputMode="numeric" placeholder={lead.course?.price ? String(Number(lead.course.price)) : '0'} value={form.amount} onChange={set('amount')} />
                  </Field>
                  <Field label={t('leads.col.source')} htmlFor="lw-source">
                    <Select id="lw-source" value={form.source} onChange={set('source')}>
                      {Object.values(LeadSource).map((s) => (
                        <option key={s} value={s}>{tEnum('leadSource', s)}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t('leads.nextContact')} htmlFor="lw-next">
                    <Input id="lw-next" type="datetime-local" value={form.nextContactAt} onChange={set('nextContactAt')} />
                  </Field>
                </Section>

                <Section icon={<ContactRound className="h-4 w-4" />} title={t('lw.client')}>
                  <Field label={t('lw.name')} htmlFor="lw-name">
                    <Input id="lw-name" value={form.fullName} onChange={set('fullName')} />
                  </Field>
                  <Field label={t('lw.phone')} htmlFor="lw-phone">
                    <div className="flex gap-2">
                      <Input id="lw-phone" type="tel" value={form.phone} onChange={set('phone')} />
                      <a href={`tel:${tel}`} title={t('lw.callBtn')} aria-label={t('lw.callBtn')} className={clsx(round, 'bg-brand-50 text-brand-700 hover:bg-brand-100')}>
                        <Phone className="h-4 w-4" />
                      </a>
                    </div>
                  </Field>
                  <Field label="Telegram" htmlFor="lw-telegram">
                    <div className="flex gap-2">
                      <Input id="lw-telegram" placeholder="@username" value={form.telegramUsername} onChange={set('telegramUsername')} />
                      {telegram ? (
                        <a href={`https://t.me/${encodeURIComponent(telegram)}`} target="_blank" rel="noreferrer" title={t('lw.openTg')} aria-label={t('lw.openTg')} className={clsx(round, 'bg-sky-50 text-sky-600 hover:bg-sky-100')}>
                          <Send className="h-4 w-4" />
                        </a>
                      ) : null}
                    </div>
                  </Field>
                  <Field label={t('leads.col.course')} htmlFor="lw-course">
                    <Select id="lw-course" value={form.courseId} onChange={set('courseId')}>
                      <option value="">—</option>
                      {lead.course && !(courses.data ?? []).some((c) => c.id === lead.course?.id) ? <option value={lead.course.id}>{lead.course.name}</option> : null}
                      {(courses.data ?? []).map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t('lb.region')} htmlFor="lw-region">
                    <Input id="lw-region" value={form.region} onChange={set('region')} />
                  </Field>
                  <Field label={t('leads.notes')} htmlFor="lw-notes">
                    <Textarea id="lw-notes" rows={2} value={form.notes} onChange={set('notes')} />
                  </Field>
                </Section>
              </fieldset>

              {canWrite ? (
                <footer className="flex justify-end border-t border-gray-100 bg-card px-4 py-3">
                  <Button onClick={() => void save()} loading={saving} disabled={!dirty}>{t('common.save')}</Button>
                </footer>
              ) : null}
            </div>

            {/* ── Talking with the client ── */}
            <div className="flex min-h-[32rem] min-w-0 flex-1 flex-col lg:min-h-0">
              <header className="flex items-center justify-between gap-3 border-b border-gray-100 bg-card px-5 py-4">
                <h3 className="text-sm font-bold text-gray-900">{t('lw.history')}</h3>
                <span className="text-xs text-gray-500">{formatDate(lead.createdAt)}</span>
              </header>

              <div ref={historyRef} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-5">
                {activities.length === 0 ? <p className="py-10 text-center text-sm text-gray-400">{t('lw.empty')}</p> : null}
                {activities.map((a) => {
                  const d = new Date(a.createdAt);
                  // two sides, like a chat: the client on the left, the centre's staff on the right
                  const client = a.type === 'CLIENT';
                  if (!client && a.type !== 'NOTE' && a.type !== 'CALL') {
                    return (
                      <p key={a.id} className="text-center text-[11px] text-gray-400">
                        {a.message} · {a.user?.fullName ? `${a.user.fullName} · ` : ''}{formatDate(d)}, {clock(d)}
                      </p>
                    );
                  }
                  // a note without an author was written by the system (bot, form)
                  if (a.type === 'NOTE' && !a.user) {
                    return (
                      <p key={a.id} className="text-center text-[11px] text-gray-500">
                        {a.message} · {formatDate(d)}, {clock(d)}
                      </p>
                    );
                  }
                  const color = client ? CLIENT_COLOR : a.type === 'CALL' ? CALL_COLOR : NOTE_COLOR;
                  const author = client ? lead.fullName : a.user?.fullName ?? '—';
                  return (
                    <article key={a.id} className={clsx('flex items-end gap-2.5', !client && 'flex-row-reverse')}>
                      <StageChip color={color}>
                        {client ? <ContactRound className="h-4 w-4" /> : a.type === 'CALL' ? <PhoneCall className="h-4 w-4" /> : <MessageSquare className="h-4 w-4" />}
                      </StageChip>
                      <div className={clsx('min-w-[14rem] max-w-[72%] rounded-2xl border bg-card px-3.5 py-2.5 shadow-sm', client ? 'rounded-bl-md' : 'rounded-br-md')} style={stageSurface(color, false)}>
                        <p className="text-[11px] font-bold" style={{ color }}>
                          {author}
                          <span className="ml-1.5 font-medium text-gray-500">{client ? t('lw.fromClient') : t('lw.fromStaff')}</span>
                        </p>
                        <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-gray-900">{a.message}</p>
                        <time className="mt-1 block text-right text-[10px] tabular-nums text-gray-500">{formatDate(d)}, {clock(d)}</time>
                      </div>
                    </article>
                  );
                })}
              </div>

              {canWrite ? (
                <div className="border-t border-gray-100 bg-card p-4">
                  <div className="mb-2 flex flex-wrap gap-2">
                    {([['note', MessageSquare], ['client', ContactRound]] as const).map(([key, Icon]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setTab(key)}
                        aria-pressed={tab === key}
                        className={clsx('inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold', tab === key ? 'border-primary bg-primary text-primary-fg' : 'border-gray-200 text-gray-600 hover:bg-gray-50')}
                      >
                        <Icon className="h-3.5 w-3.5" /> {t(key === 'client' ? 'lw.tabClient' : 'lw.note')}
                      </button>
                    ))}
                  </div>
                  <Textarea
                    rows={3}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void send();
                      }
                    }}
                    placeholder={t(`lw.ph.${tab}`)}
                  />
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <p className="text-[11px] text-gray-400">{t('lw.hint')}</p>
                    <Button size="sm" onClick={() => void send()} loading={sending} disabled={!text.trim()}>{t('common.save')}</Button>
                  </div>
                </div>
              ) : null}
            </div>
          </>
        )}
      </div>
      <TrialDialog
        lead={trial}
        onClose={() => setTrial(null)}
        onDone={() => {
          setTrial(null);
          changed();
        }}
      />
      <ConvertLeadDialog
        lead={converting}
        onClose={() => setConverting(null)}
        onConverted={() => {
          setConverting(null);
          changed();
        }}
      />
    </div>,
    document.body
  );
}
