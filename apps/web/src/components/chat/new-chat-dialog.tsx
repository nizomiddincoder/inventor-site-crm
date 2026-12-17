'use client';

import { useEffect, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { useDebounce } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Dialog } from '@/components/dialog';
import { TabsList } from '@/components/tabs';
import { Avatar, Input } from '@/components/ui';
import { ChatAvatar } from './chat-avatar';
import type { ChatGroupOption, ChatUser } from './types';

type Tab = 'people' | 'groups';

export function NewChatDialog({ open, onClose, onOpened }: { open: boolean; onClose: () => void; onOpened: (conversationId: string) => void }) {
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('people');
  const [q, setQ] = useState('');
  const query = useDebounce(q, 250);
  const [contacts, setContacts] = useState<ChatUser[] | null>(null);
  const [groups, setGroups] = useState<ChatGroupOption[] | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  useEffect(() => {
    if (!open || tab !== 'people') return;
    let alive = true;
    setContacts(null);
    api
      .get<ChatUser[]>(`/chat/contacts${query ? `?q=${encodeURIComponent(query)}` : ''}`)
      .then((r) => alive && setContacts(r.data))
      .catch(() => alive && setContacts([]));
    return () => {
      alive = false;
    };
  }, [open, tab, query]);

  useEffect(() => {
    if (!open || tab !== 'groups' || groups !== null) return;
    api
      .get<ChatGroupOption[]>('/chat/groups')
      .then((r) => setGroups(r.data))
      .catch(() => setGroups([]));
  }, [open, tab, groups]);

  useEffect(() => {
    if (!open) {
      setQ('');
      setTab('people');
      setGroups(null);
    }
  }, [open]);

  const start = async (key: string, request: () => Promise<{ data: { id: string } }>) => {
    setOpening(key);
    try {
      const res = await request();
      onOpened(res.data.id);
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setOpening(null);
    }
  };

  const needle = q.trim().toLowerCase();
  const shownGroups = (groups ?? []).filter((g) => !needle || g.name.toLowerCase().includes(needle));
  const loading = tab === 'people' ? contacts === null : groups === null;
  const empty = tab === 'people' ? contacts?.length === 0 : shownGroups.length === 0;

  return (
    <Dialog open={open} onClose={onClose} title={t('chat.newTitle')} description={t('chat.newHint')}>
      <TabsList
        className="mb-3"
        tabs={[
          { key: 'people', label: t('chat.tabPeople') },
          { key: 'groups', label: t('chat.tabGroups') },
        ]}
        active={tab}
        onChange={(k) => setTab(k as Tab)}
      />
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <Input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={tab === 'people' ? t('chat.searchPeople') : t('chat.searchGroups')}
          className="pl-9"
        />
      </div>
      <div className="max-h-[50vh] overflow-y-auto">
        {loading ? (
          <div className="flex justify-center py-8 text-gray-400">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : empty ? (
          <p className="py-8 text-center text-sm text-gray-400">{tab === 'people' ? t('chat.noContacts') : t('chat.noGroups')}</p>
        ) : tab === 'people' ? (
          <ul className="divide-y divide-gray-100">
            {contacts!.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => void start(c.id, () => api.post<{ id: string }>('/chat/conversations', { userId: c.id }))}
                  disabled={opening !== null}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-gray-50 disabled:opacity-60"
                >
                  <Avatar name={c.fullName} src={c.avatarUrl} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-gray-900">{c.fullName}</span>
                    <span className="block text-xs text-gray-500">{tEnum('role', c.role)}</span>
                  </span>
                  {opening === c.id ? <Loader2 className="h-4 w-4 animate-spin text-gray-400" /> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="divide-y divide-gray-100">
            {shownGroups.map((g) => (
              <li key={g.id}>
                <button
                  type="button"
                  onClick={() => void start(g.id, () => api.post<{ id: string }>(`/chat/groups/${g.id}`))}
                  disabled={opening !== null}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-gray-50 disabled:opacity-60"
                >
                  <ChatAvatar group={g} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-gray-900">{g.name}</span>
                    <span className="block text-xs text-gray-500">{g.conversationId ? t('chat.groupOpen') : t('chat.groupCreate')}</span>
                  </span>
                  {opening === g.id ? <Loader2 className="h-4 w-4 animate-spin text-gray-400" /> : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
