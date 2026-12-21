'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { MessageCircle, Paperclip, Plus, Search, Users } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { CustomGroupDialog } from '@/components/chat/custom-group-dialog';
import { formatDate } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Button, Card, Input } from '@/components/ui';
import { ChatAvatar } from '@/components/chat/chat-avatar';
import { ChatThread } from '@/components/chat/thread';
import { NewChatDialog } from '@/components/chat/new-chat-dialog';
import { dayKey, timeLabel, type ConversationRow } from '@/components/chat/types';
import { PageTitle } from '@/components/layout/page-header';

const LIST_POLL_MS = 10_000;

function readSelected(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('c');
}

export default function ChatPage() {
  const { t, tEnum } = useI18n();
  const [list, setList] = useState<ConversationRow[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const { user } = useAuth();

  const loadList = useCallback(async () => {
    try {
      const res = await api.get<ConversationRow[]>('/chat/conversations');
      setList(res.data);
    } catch {
      setList((cur) => cur ?? []);
    }
  }, []);

  useEffect(() => {
    setSelected(readSelected());
    void loadList();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void loadList();
    }, LIST_POLL_MS);
    return () => clearInterval(timer);
  }, [loadList]);

  const select = (id: string | null) => {
    setSelected(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('c', id);
    else url.searchParams.delete('c');
    window.history.replaceState(null, '', url.toString());
  };

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (list ?? []).filter((c) => !needle || (c.title ?? c.group?.name ?? c.other?.fullName ?? '').toLowerCase().includes(needle));
  }, [list, q]);

  const when = (iso: string) => (dayKey(iso) === dayKey(new Date().toISOString()) ? timeLabel(iso) : formatDate(iso));

  return (
    <div>
      <Card className="flex h-[calc(100vh-150px)] min-h-[480px] overflow-hidden">
        {/* Conversation list */}
        <div className={clsx('flex w-full flex-col border-r border-gray-100 lg:w-80 lg:shrink-0', selected && 'hidden lg:flex')}>
          <div className="space-y-3 border-b border-gray-100 p-4">
            <div className="flex items-center justify-between gap-2">
              <PageTitle title={t('nav.chat')} />
              <div className="ml-auto flex gap-1.5">
                {/* Only the Admin makes groups of students / teachers. */}
                {user?.role === 'MANAGER' || user?.role === 'ORG_ADMIN' ? (
                  <Button size="sm" variant="outline" onClick={() => setGroupOpen(true)}>
                    <Users className="h-4 w-4" /> {t('chat.newGroup')}
                  </Button>
                ) : null}
                <Button size="sm" onClick={() => setNewOpen(true)}>
                  <Plus className="h-4 w-4" /> {t('chat.new')}
                </Button>
              </div>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('chat.search')} className="pl-9" />
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {list === null ? (
              <div className="space-y-2 p-4">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-14 animate-pulse rounded-xl bg-gray-100" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm text-gray-400">{q ? t('chat.notFound') : t('chat.empty')}</p>
            ) : (
              <ul>
                {filtered.map((c) => {
                  const last = c.lastMessage;
                  const preview = !last
                    ? t('chat.noMessages')
                    : last.deleted
                      ? t('chat.deleted')
                      : last.text ?? last.file?.name ?? '';
                  const title = c.title ?? c.group?.name ?? c.other?.fullName ?? t('chat.unknown');
                  // Group chat: "Ali: text" for other people's last message.
                  const author = c.type !== 'DIRECT' && last && !last.mine && last.sender ? last.sender.fullName.split(' ')[0] : null;
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => select(c.id)}
                        className={clsx(
                          'flex w-full items-center gap-3 px-4 py-3 text-left transition-colors',
                          selected === c.id ? 'bg-brand-50' : 'hover:bg-gray-50'
                        )}
                      >
                        <ChatAvatar group={c.group} user={c.other} custom={c.type === 'CUSTOM'} className="h-11 w-11" />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-sm font-semibold text-gray-900">{title}</span>
                            <span className="shrink-0 text-[11px] text-gray-400">{when(c.lastMessageAt)}</span>
                          </span>
                          <span className="mt-0.5 flex items-center justify-between gap-2">
                            <span className={clsx('flex min-w-0 items-center gap-1 truncate text-xs', c.unread ? 'font-medium text-gray-800' : 'text-gray-500')}>
                              {last?.mine ? <span className="shrink-0 text-gray-400">{t('chat.you')}:</span> : null}
                              {author ? <span className="shrink-0 text-gray-400">{author}:</span> : null}
                              {last?.file && !last.deleted ? <Paperclip className="h-3 w-3 shrink-0" /> : null}
                              <span className="truncate">{preview}</span>
                            </span>
                            {c.unread > 0 ? (
                              <span className="shrink-0 rounded-full bg-brand-500 px-1.5 text-[11px] font-semibold leading-[18px] text-white">
                                {c.unread > 99 ? '99+' : c.unread}
                              </span>
                            ) : (
                              <span className="shrink-0 text-[11px] text-gray-400">
                                {c.type !== 'DIRECT' ? t('chat.group') : c.other ? tEnum('role', c.other.role) : ''}
                              </span>
                            )}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Thread */}
        <div className={clsx('min-w-0 flex-1', !selected && 'hidden lg:block')}>
          {selected ? (
            <ChatThread key={selected} conversationId={selected} onBack={() => select(null)} onActivity={() => void loadList()} />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-500">
                <MessageCircle className="h-7 w-7" />
              </span>
              <p className="text-sm font-medium text-gray-700">{t('chat.pick')}</p>
              <p className="max-w-sm text-xs text-gray-400">{t('chat.pickHint')}</p>
            </div>
          )}
        </div>
      </Card>

      <CustomGroupDialog
        open={groupOpen}
        onClose={() => setGroupOpen(false)}
        onSaved={(id) => {
          setGroupOpen(false);
          if (id) select(id);
          void loadList();
        }}
      />

      <NewChatDialog
        open={newOpen}
        onClose={() => setNewOpen(false)}
        onOpened={(id) => {
          setNewOpen(false);
          select(id);
          void loadList();
        }}
      />
    </div>
  );
}
