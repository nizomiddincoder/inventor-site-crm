'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { AlertTriangle, ArrowLeft, AtSign, Clock, Instagram, MessageCircle, MessagesSquare, Search, Send, UserRound } from 'lucide-react';
import { api } from '@/lib/api';
import { qs, useDebounce } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton } from '@/components/ui';

/**
 * Inbox (Xabarlar): Telegram chats (Instagram Direct / comments from stage 6) of leads and
 * students. Reply goes out through the same channel. Lists refresh every 15 s.
 */
type ChannelKey = 'TELEGRAM' | 'INSTAGRAM_DM' | 'INSTAGRAM_COMMENT';
type Tab = 'all' | ChannelKey;

interface Person {
  lead: { id: string; fullName: string; phone: string; status: string; course: { name: string } | null } | null;
  student: { id: string; fullName: string; phone: string | null } | null;
}

interface ConvRow extends Person {
  id: string;
  channel: ChannelKey;
  title: string | null;
  username: string | null;
  unreadCount: number;
  lastMessageAt: string;
  lastInboundAt: string | null;
  replyBlocked: string | null;
  last: { text: string | null; direction: 'IN' | 'OUT'; mediaType: string | null } | null;
}

interface Msg {
  id: string;
  direction: 'IN' | 'OUT';
  text: string | null;
  mediaType: string | null;
  ai?: boolean;
  status: 'RECEIVED' | 'PENDING' | 'SENT' | 'FAILED';
  error: string | null;
  sentBy: string | null;
  createdAt: string;
}

interface ConvDetail extends ConvRow {
  messages: Msg[];
}

const CHANNEL_ICON: Record<ChannelKey, { icon: React.ReactNode; tone: string }> = {
  TELEGRAM: { icon: <Send className="h-3.5 w-3.5" />, tone: 'bg-sky-50 text-sky-600' },
  INSTAGRAM_DM: { icon: <Instagram className="h-3.5 w-3.5" />, tone: 'bg-pink-50 text-pink-600' },
  INSTAGRAM_COMMENT: { icon: <AtSign className="h-3.5 w-3.5" />, tone: 'bg-orange-50 text-orange-600' },
};
const TABS: Tab[] = ['all', 'TELEGRAM', 'INSTAGRAM_DM', 'INSTAGRAM_COMMENT'];

function personName(c: Person & { title: string | null; username: string | null }): string {
  return c.lead?.fullName ?? c.student?.fullName ?? c.title ?? c.username ?? '—';
}

function timeLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { day: '2-digit', month: '2-digit' });
}

export default function InboxPage() {
  const { can } = useAuth();
  const { t } = useI18n();
  const canReply = can('inbox.write');
  const [tab, setTab] = useState<Tab>('all');
  const [q, setQ] = useState('');
  const query = useDebounce(q, 300);
  const [list, setList] = useState<{ items: ConvRow[]; unread: number } | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConvDetail | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  // deep link: /inbox?c=<id> (from the lead / student page)
  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get('c');
    if (c) setSelected(c);
  }, []);

  const loadList = useCallback(async () => {
    try {
      const res = await api.get<{ items: ConvRow[]; unread: number }>(`/inbox${qs({ channel: tab === 'all' ? undefined : tab, q: query || undefined })}`);
      setList(res.data);
      setListError(null);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Error');
    }
  }, [tab, query]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const res = await api.get<ConvDetail>(`/inbox/${id}`);
      setDetail(res.data);
    } catch {
      setDetail(null);
    }
  }, []);

  useEffect(() => {
    void loadList();
    const timer = setInterval(() => void loadList(), 15_000);
    return () => clearInterval(timer);
  }, [loadList]);

  useEffect(() => {
    setSendError(null);
    if (!selected) return setDetail(null);
    void loadDetail(selected);
    const timer = setInterval(() => void loadDetail(selected), 15_000);
    return () => clearInterval(timer);
  }, [selected, loadDetail]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [detail?.messages.length]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !text.trim()) return;
    setSending(true);
    setSendError(null);
    try {
      await api.post(`/inbox/${detail.id}/reply`, { text: text.trim() });
      setText('');
    } catch (err) {
      setSendError(err instanceof Error ? err.message : t('inbox.sendFailed'));
    } finally {
      setSending(false);
      void loadDetail(detail.id);
      void loadList();
    }
  };

  const blocked = detail?.replyBlocked;

  return (
    <div>
      <PageHeader title={t('inbox.title')} description={t('inbox.subtitle')} />
      <Card className="overflow-hidden">
        <div className="grid min-h-[600px] grid-cols-1 md:grid-cols-[340px_1fr]">
          {/* Conversation list */}
          <div className={clsx('flex flex-col border-b border-gray-100 md:border-b-0 md:border-r', selected && 'hidden md:flex')}>
            <div className="space-y-3 border-b border-gray-100 p-4">
              <div className="flex flex-wrap gap-1.5">
                {TABS.map((key) => (
                  <button
                    key={key}
                    onClick={() => setTab(key)}
                    className={clsx(
                      'rounded-xl px-3 py-1.5 text-xs font-medium transition-colors',
                      tab === key ? 'bg-primary text-primary-fg' : 'bg-gray-50 text-gray-600 hover:bg-gray-100'
                    )}
                  >
                    {t(`inbox.ch.${key}`)}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={t('inbox.search')}
                  className="h-9 w-full rounded-lg border border-gray-200 bg-card pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-brand-400 focus:outline-none"
                />
              </div>
            </div>
            <div className="max-h-[640px] flex-1 overflow-y-auto">
              {listError ? (
                <ErrorState message={listError} onRetry={() => void loadList()} />
              ) : !list ? (
                <div className="space-y-2 p-4">
                  {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full" />)}
                </div>
              ) : list.items.length === 0 ? (
                <div className="p-6">
                  <EmptyState title={t('inbox.empty')} description={t('inbox.emptyHint')} icon={<MessagesSquare className="h-6 w-6" />} />
                </div>
              ) : (
                <ul>
                  {list.items.map((c) => (
                    <li key={c.id}>
                      <button
                        onClick={() => setSelected(c.id)}
                        className={clsx('flex w-full items-start gap-3 border-b border-gray-50 px-4 py-3 text-left hover:bg-gray-50', selected === c.id && 'bg-brand-50/60')}
                      >
                        <span className={clsx('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full', CHANNEL_ICON[c.channel].tone)}>{CHANNEL_ICON[c.channel].icon}</span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <span className={clsx('truncate text-sm', c.unreadCount ? 'font-bold text-gray-900' : 'font-medium text-gray-800')}>{personName(c)}</span>
                            <span className="shrink-0 text-[11px] text-gray-400">{timeLabel(c.lastMessageAt)}</span>
                          </span>
                          <span className="mt-0.5 flex items-center justify-between gap-2">
                            <span className="truncate text-xs text-gray-500">
                              {c.last?.direction === 'OUT' ? `${t('inbox.you')}: ` : ''}
                              {c.last?.text ?? (c.last?.mediaType ? `[${c.last.mediaType}]` : '')}
                            </span>
                            {c.unreadCount ? <Badge color="blue">{c.unreadCount}</Badge> : null}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Conversation pane */}
          <div className={clsx('flex min-h-[600px] flex-col', !selected && 'hidden md:flex')}>
            {!detail ? (
              <div className="flex flex-1 items-center justify-center p-8 text-center">
                <div>
                  <MessageCircle className="mx-auto h-10 w-10 text-gray-300" />
                  <p className="mt-3 text-sm font-semibold text-gray-700">{t('inbox.selectConv')}</p>
                  <p className="text-xs text-gray-400">{t('inbox.selectHint')}</p>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-4 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <button className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 md:hidden" onClick={() => setSelected(null)} aria-label={t('inbox.back')}>
                      <ArrowLeft className="h-4 w-4" />
                    </button>
                    <span className={clsx('flex h-10 w-10 shrink-0 items-center justify-center rounded-full', CHANNEL_ICON[detail.channel].tone)}>{CHANNEL_ICON[detail.channel].icon}</span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-gray-900">{personName(detail)}</p>
                      <p className="truncate text-xs text-gray-500">
                        {[detail.username, detail.lead?.phone ?? detail.student?.phone, detail.lead?.course?.name].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {detail.lead ? (
                      <Link href={`/leads/${detail.lead.id}`} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
                        <UserRound className="h-3.5 w-3.5" /> {t('inbox.openLead')}
                      </Link>
                    ) : null}
                    {detail.student ? (
                      <Link href={`/students/${detail.student.id}`} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
                        <UserRound className="h-3.5 w-3.5" /> {t('inbox.openStudent')}
                      </Link>
                    ) : null}
                  </div>
                </div>

                <div className="max-h-[520px] flex-1 space-y-2 overflow-y-auto bg-gray-50/60 p-4">
                  {detail.messages.map((m) => (
                    <div key={m.id} className={clsx('flex', m.direction === 'OUT' ? 'justify-end' : 'justify-start')}>
                      <div
                        className={clsx(
                          'max-w-[80%] rounded-2xl px-3.5 py-2 text-sm shadow-sm',
                          m.direction === 'OUT' ? 'rounded-br-md bg-primary text-primary-fg' : 'rounded-bl-md bg-card text-gray-900'
                        )}
                      >
                        {m.mediaType ? <p className="text-xs italic opacity-80">[{m.mediaType}]</p> : null}
                        {m.text ? <p className="whitespace-pre-wrap break-words">{m.text}</p> : null}
                        <p className={clsx('mt-1 flex items-center gap-1 text-[10px]', m.direction === 'OUT' ? 'text-primary-fg/70' : 'text-gray-400')}>
                          {m.ai ? 'AI · ' : m.sentBy ? `${m.sentBy} · ` : ''}
                          {timeLabel(m.createdAt)}
                          {m.status === 'FAILED' ? (
                            <span className="ml-1 inline-flex items-center gap-0.5 font-semibold text-red-200" title={m.error ?? ''}>
                              <AlertTriangle className="h-3 w-3" /> {t('inbox.failed')}
                            </span>
                          ) : null}
                        </p>
                      </div>
                    </div>
                  ))}
                  <div ref={bottomRef} />
                </div>

                {canReply ? (
                  <div className="border-t border-gray-100 p-3">
                    {blocked ? (
                      <p className="mb-2 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                        <Clock className="h-4 w-4 shrink-0" /> {t(`inbox.blocked.${blocked}`)}
                      </p>
                    ) : detail.channel === 'INSTAGRAM_DM' && detail.lastInboundAt ? (
                      <p className="mb-2 text-xs text-gray-500">
                        {t('inbox.igWindow', { time: new Date(new Date(detail.lastInboundAt).getTime() + 864e5).toLocaleString() })}
                      </p>
                    ) : null}
                    {sendError ? <p className="mb-2 text-xs font-medium text-red-600">{sendError}</p> : null}
                    <form onSubmit={send} className="flex items-end gap-2">
                      <textarea
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void send(e as unknown as React.FormEvent);
                          }
                        }}
                        disabled={Boolean(blocked) || sending}
                        rows={2}
                        maxLength={4000}
                        placeholder={t('inbox.replyPh')}
                        className="min-h-[44px] flex-1 resize-none rounded-lg border border-gray-200 bg-card px-3 py-2 text-sm placeholder:text-gray-400 focus:border-brand-400 focus:outline-none disabled:cursor-not-allowed disabled:bg-gray-50"
                      />
                      <Button type="submit" disabled={Boolean(blocked) || sending || !text.trim()}>
                        <Send className="h-4 w-4" /> {t('inbox.send')}
                      </Button>
                    </form>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
