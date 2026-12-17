'use client';

import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { Check, Loader2, Search, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useDebounce } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Dialog, ConfirmDialog } from '@/components/dialog';
import { Avatar, Button, Field, Input } from '@/components/ui';
import type { ChatUser } from './types';

/** Only students and teachers can be put into an Admin's group. */
const MEMBER_ROLES = ['STUDENT', 'TEACHER'];

export interface ExistingCustomGroup {
  id: string;
  title: string;
  members: ChatUser[];
}

/**
 * Admin-only: create a chat group of students / teachers, or (with `existing`)
 * rename it, add / remove people, or delete it.
 */
export function CustomGroupDialog({
  open,
  onClose,
  existing,
  onSaved,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  existing?: ExistingCustomGroup;
  /** Created: gets the new conversation id. Edited: nothing. */
  onSaved: (conversationId?: string) => void;
  onDeleted?: () => void;
}) {
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState<Map<string, ChatUser>>(new Map());
  const [q, setQ] = useState('');
  const query = useDebounce(q, 250);
  const [contacts, setContacts] = useState<ChatUser[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Reset on open (prefilled when editing).
  useEffect(() => {
    if (!open) return;
    setTitle(existing?.title ?? '');
    setPicked(new Map((existing?.members ?? []).map((m) => [m.id, m])));
    setQ('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setContacts(null);
    api
      .get<ChatUser[]>(`/chat/contacts${query ? `?q=${encodeURIComponent(query)}` : ''}`)
      .then((r) => alive && setContacts(r.data.filter((c) => MEMBER_ROLES.includes(c.role))))
      .catch(() => alive && setContacts([]));
    return () => {
      alive = false;
    };
  }, [open, query]);

  const toggle = (u: ChatUser) =>
    setPicked((cur) => {
      const next = new Map(cur);
      if (next.has(u.id)) next.delete(u.id);
      else next.set(u.id, u);
      return next;
    });

  // Already-picked people stay visible even when the search hides them.
  const list = useMemo(() => {
    const shown = contacts ?? [];
    const ids = new Set(shown.map((c) => c.id));
    const extra = query ? [] : [...picked.values()].filter((p) => !ids.has(p.id) && MEMBER_ROLES.includes(p.role));
    return [...extra, ...shown];
  }, [contacts, picked, query]);

  const fail = (err: unknown) => toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));

  const save = async () => {
    setSaving(true);
    try {
      if (existing) {
        const before = new Set(existing.members.map((m) => m.id));
        const addIds = [...picked.keys()].filter((id) => !before.has(id));
        const removeIds = [...before].filter((id) => !picked.has(id));
        await api.patch(`/chat/custom/${existing.id}`, { title: title.trim(), addIds, removeIds });
        onSaved();
      } else {
        const res = await api.post<{ id: string }>('/chat/custom', { title: title.trim(), memberIds: [...picked.keys()] });
        onSaved(res.data.id);
      }
    } catch (err) {
      fail(err);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!existing) return;
    setSaving(true);
    try {
      await api.delete(`/chat/custom/${existing.id}`);
      setConfirmDelete(false);
      onDeleted?.();
    } catch (err) {
      fail(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title={existing ? t('chat.manage') : t('chat.newGroup')}
        footer={
          <>
            {existing ? (
              <Button variant="outline" className="mr-auto text-red-600" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="h-4 w-4" /> {t('chat.deleteGroup')}
              </Button>
            ) : null}
            <Button onClick={() => void save()} loading={saving} disabled={title.trim().length < 2 || picked.size === 0}>
              {existing ? t('chat.save') : t('chat.createGroup')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={t('chat.groupName')} required>
            <Input value={title} maxLength={80} placeholder={t('chat.groupNamePh')} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <div>
            <p className="mb-2 flex items-center justify-between text-sm font-medium text-gray-700">
              <span>{t('chat.pickMembers')}</span>
              <span className="text-xs font-normal text-gray-400">{t('chat.membersPicked', { n: picked.size })}</span>
            </p>
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('chat.searchPeople')} className="pl-9" />
            </div>
            <div className="max-h-[40vh] overflow-y-auto rounded-xl border border-gray-100">
              {contacts === null ? (
                <div className="flex justify-center py-8 text-gray-400">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </div>
              ) : list.length === 0 ? (
                <p className="py-8 text-center text-sm text-gray-400">{t('chat.noPeopleToAdd')}</p>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {list.map((c) => {
                    const on = picked.has(c.id);
                    return (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => toggle(c)}
                          className={clsx('flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-gray-50', on && 'bg-brand-50/60')}
                        >
                          <Avatar name={c.fullName} src={c.avatarUrl} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-gray-900">{c.fullName}</span>
                            <span className="block text-xs text-gray-500">{tEnum('role', c.role)}</span>
                          </span>
                          <span
                            className={clsx(
                              'flex h-5 w-5 items-center justify-center rounded-md border',
                              on ? 'border-primary bg-primary text-primary-fg' : 'border-gray-300'
                            )}
                          >
                            {on ? <Check className="h-3.5 w-3.5" /> : null}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      </Dialog>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
        title={t('chat.deleteGroup')}
        message={t('chat.deleteGroupConfirm')}
        confirmLabel={t('common.delete')}
        loading={saving}
      />
    </>
  );
}
