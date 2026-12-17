'use client';

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import clsx from 'clsx';
import { ArrowLeft, Check, CheckCheck, Loader2, Lock, Paperclip, SendHorizontal, Settings2, Trash2 } from 'lucide-react';
import { formatDate } from '@edu-crm/shared';
import { api, uploadFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { CHAT_READ_EVENT } from '@/lib/chat';
import { useToast } from '@/components/toast';
import { Avatar } from '@/components/ui';
import { ConfirmDialog } from '@/components/dialog';
import { Attachment } from './attachment';
import { ChatAvatar } from './chat-avatar';
import { CustomGroupDialog } from './custom-group-dialog';
import { CHAT_ACCEPT, dayKey, timeLabel, type ChatMessage, type ThreadData } from './types';

const POLL_MS = 4000;

export function ChatThread({
  conversationId,
  onBack,
  onActivity,
}: {
  conversationId: string;
  onBack: () => void;
  /** Something changed (sent / read) — the conversation list should refresh. */
  onActivity: () => void;
}) {
  const { user } = useAuth();
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const [info, setInfo] = useState<ThreadData['conversation'] | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState<'text' | 'file' | null>(null);
  const [removing, setRemoving] = useState<ChatMessage | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  messagesRef.current = messages;
  const onActivityRef = useRef(onActivity);
  onActivityRef.current = onActivity;
  /** 'bottom' = stick to the newest message; number = keep position after prepending older ones. */
  const scrollIntent = useRef<'bottom' | number | null>('bottom');

  const markRead = useCallback(async () => {
    try {
      await api.post(`/chat/conversations/${conversationId}/read`);
      window.dispatchEvent(new Event(CHAT_READ_EVENT));
      onActivityRef.current();
    } catch {
      /* not critical */
    }
  }, [conversationId]);

  const merge = (incoming: ChatMessage[]) => {
    if (incoming.length === 0) return;
    setMessages((cur) => {
      const ids = new Set(cur.map((m) => m.id));
      return [...cur, ...incoming.filter((m) => !ids.has(m.id))];
    });
  };

  const nearBottom = () => {
    const el = scrollRef.current;
    return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  // First load of a conversation
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setMessages([]);
    setInfo(null);
    setText('');
    api
      .get<ThreadData>(`/chat/conversations/${conversationId}/messages`)
      .then((res) => {
        if (!alive) return;
        setInfo(res.data.conversation);
        setMessages(res.data.messages);
        setHasMore(res.data.hasMore);
        scrollIntent.current = 'bottom';
        void markRead();
      })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Error'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [conversationId, markRead]);

  // Polling for new messages (and the other side's read state)
  useEffect(() => {
    if (loading || error) return;
    const timer = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      const last = messagesRef.current[messagesRef.current.length - 1];
      const query = last ? `?after=${encodeURIComponent(last.createdAt)}` : '';
      try {
        const res = await api.get<ThreadData>(`/chat/conversations/${conversationId}/messages${query}`);
        setInfo(res.data.conversation);
        const fresh = res.data.messages.filter((m) => !messagesRef.current.some((x) => x.id === m.id));
        if (fresh.length > 0) {
          if (nearBottom()) scrollIntent.current = 'bottom';
          merge(fresh);
          if (fresh.some((m) => m.senderId !== user?.id)) void markRead();
        }
      } catch {
        /* next tick */
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [conversationId, loading, error, markRead, user?.id]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || scrollIntent.current === null) return;
    if (scrollIntent.current === 'bottom') el.scrollTop = el.scrollHeight;
    else el.scrollTop = el.scrollHeight - scrollIntent.current;
    scrollIntent.current = null;
  }, [messages]);

  const loadOlder = async () => {
    const first = messages[0];
    if (!first) return;
    setLoadingOlder(true);
    try {
      const res = await api.get<ThreadData>(`/chat/conversations/${conversationId}/messages?before=${first.id}`);
      const el = scrollRef.current;
      scrollIntent.current = el ? el.scrollHeight - el.scrollTop : null;
      setMessages((cur) => [...res.data.messages.filter((m) => !cur.some((c) => c.id === m.id)), ...cur]);
      setHasMore(res.data.hasMore);
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setLoadingOlder(false);
    }
  };

  const sendText = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending('text');
    try {
      const res = await api.post<ChatMessage>(`/chat/conversations/${conversationId}/messages`, { text: body });
      setText('');
      scrollIntent.current = 'bottom';
      merge([res.data]);
      onActivityRef.current();
      textRef.current?.focus();
    } catch (err) {
      toast.error(t('chat.sendFailed'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSending(null);
    }
  };

  const sendFile = async (file: File | undefined) => {
    if (!file) return;
    setSending('file');
    try {
      const caption = text.trim();
      const res = await uploadFile<ChatMessage>(file, `/chat/conversations/${conversationId}/messages`, caption ? { text: caption } : {});
      setText('');
      scrollIntent.current = 'bottom';
      merge([res.data]);
      onActivityRef.current();
    } catch (err) {
      toast.error(t('chat.sendFailed'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSending(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void sendText();
    }
  };

  const remove = async () => {
    if (!removing) return;
    setDeleting(true);
    try {
      await api.delete(`/chat/messages/${removing.id}`);
      setMessages((cur) => cur.map((m) => (m.id === removing.id ? { ...m, deleted: true, text: null, file: null } : m)));
      setRemoving(null);
      onActivityRef.current();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setDeleting(false);
    }
  };

  const dayLabel = (iso: string) => {
    const today = new Date();
    const yesterday = new Date(Date.now() - 86_400_000);
    if (dayKey(iso) === dayKey(today.toISOString())) return t('chat.today');
    if (dayKey(iso) === dayKey(yesterday.toISOString())) return t('chat.yesterday');
    return formatDate(iso);
  };

  const other = info?.other ?? null;
  const isCustom = info?.type === 'CUSTOM';
  const isGroup = info?.type === 'GROUP' || isCustom;
  const otherRead = info?.otherLastReadAt ? new Date(info.otherLastReadAt).getTime() : 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-gray-100 px-4 py-3">
        <button type="button" onClick={onBack} className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 lg:hidden" aria-label={t('chat.back')}>
          <ArrowLeft className="h-5 w-5" />
        </button>
        {isCustom && info ? (
          <>
            <ChatAvatar custom className="h-10 w-10" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-gray-900">{info.title}</p>
              <p className="truncate text-xs text-gray-500">{t('chat.participants', { n: info.participants })}</p>
            </div>
            {info.canManage ? (
              <button
                type="button"
                onClick={() => setManageOpen(true)}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
                aria-label={t('chat.manage')}
                title={t('chat.manage')}
              >
                <Settings2 className="h-5 w-5" />
              </button>
            ) : null}
          </>
        ) : isGroup && info?.group ? (
          <>
            <ChatAvatar group={info.group} className="h-10 w-10" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-gray-900">{info.group.name}</p>
              <p className="truncate text-xs text-gray-500">{t('chat.participants', { n: info.participants })}</p>
            </div>
          </>
        ) : other ? (
          <>
            <Avatar name={other.fullName} src={other.avatarUrl} className="h-10 w-10" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-gray-900">{other.fullName}</p>
              <p className="truncate text-xs text-gray-500">{tEnum('role', other.role)}</p>
            </div>
          </>
        ) : (
          <div className="h-10" />
        )}
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {loading ? (
          <div className="flex h-full items-center justify-center text-gray-400">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : error ? (
          <p className="py-10 text-center text-sm text-red-500">{tMsg(error)}</p>
        ) : (
          <>
            {hasMore ? (
              <div className="mb-3 flex justify-center">
                <button
                  type="button"
                  onClick={() => void loadOlder()}
                  disabled={loadingOlder}
                  className="rounded-md bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600 hover:bg-gray-200 disabled:opacity-60"
                >
                  {loadingOlder ? t('common.loading') : t('chat.older')}
                </button>
              </div>
            ) : null}
            {messages.length === 0 ? <p className="py-10 text-center text-sm text-gray-400">{t('chat.noMessages')}</p> : null}
            <div className="space-y-1.5">
              {messages.map((m, i) => {
                const mine = m.senderId === user?.id;
                const prev = messages[i - 1];
                const newDay = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt);
                const read = mine && otherRead >= new Date(m.createdAt).getTime();
                // Group chat: name the sender above the first of their consecutive messages.
                const showSender = isGroup && !mine && (newDay || prev?.senderId !== m.senderId);
                return (
                  <Fragment key={m.id}>
                    {newDay ? (
                      <div className="flex justify-center py-2">
                        <span className="rounded-md bg-gray-100 px-3 py-0.5 text-[11px] font-medium text-gray-500">{dayLabel(m.createdAt)}</span>
                      </div>
                    ) : null}
                    <div className={clsx('group flex items-end gap-1.5', mine ? 'justify-end' : 'justify-start')}>
                      {mine && !m.deleted ? (
                        <button
                          type="button"
                          onClick={() => setRemoving(m)}
                          className="mb-1 rounded p-1 text-gray-300 opacity-0 transition-opacity hover:text-red-500 group-hover:opacity-100"
                          title={t('common.delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                      <div
                        className={clsx(
                          'max-w-[78%] rounded-2xl px-3 py-2 text-sm shadow-sm',
                          mine ? 'rounded-br-md bg-brand-500 text-white' : 'rounded-bl-md bg-card text-gray-900 ring-1 ring-gray-100',
                          m.deleted && 'opacity-70'
                        )}
                      >
                        {showSender ? (
                          <p className="mb-0.5 text-xs font-semibold text-brand-600">
                            {m.sender?.fullName ?? t('chat.unknown')}
                            {m.sender?.role === 'TEACHER' ? <span className="ml-1 font-normal text-gray-400">· {tEnum('role', 'TEACHER')}</span> : null}
                          </p>
                        ) : null}
                        {m.deleted ? (
                          <p className="italic">{t('chat.deleted')}</p>
                        ) : (
                          <>
                            <Attachment message={m} mine={mine} />
                            {m.text ? <p className={clsx('whitespace-pre-wrap break-words', m.file && 'mt-1.5')}>{m.text}</p> : null}
                          </>
                        )}
                        <p className={clsx('mt-0.5 flex items-center justify-end gap-1 text-[10px]', mine ? 'text-white/75' : 'text-gray-400')}>
                          {timeLabel(m.createdAt)}
                          {mine ? read ? <CheckCheck className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" /> : null}
                        </p>
                      </div>
                    </div>
                  </Fragment>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Composer */}
      {info && !info.canWrite ? (
        <div className="flex items-center gap-2 border-t border-gray-100 px-4 py-3 text-sm text-gray-500">
          <Lock className="h-4 w-4 shrink-0" /> {t('chat.readOnly')}
        </div>
      ) : (
        <div className="flex items-end gap-2 border-t border-gray-100 px-3 py-3">
          <input ref={fileRef} type="file" accept={CHAT_ACCEPT} className="hidden" onChange={(e) => void sendFile(e.target.files?.[0])} />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={loading || sending !== null}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 hover:text-brand-600 disabled:opacity-50"
            title={t('chat.attach')}
          >
            {sending === 'file' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Paperclip className="h-5 w-5" />}
          </button>
          <textarea
            ref={textRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            rows={1}
            maxLength={4000}
            placeholder={t('chat.placeholder')}
            disabled={loading}
            className="max-h-32 min-h-[40px] flex-1 resize-none rounded-xl border border-gray-300 bg-card px-3 py-2 text-sm text-gray-900 outline-none [field-sizing:content] focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
          />
          <button
            type="button"
            onClick={() => void sendText()}
            disabled={!text.trim() || sending !== null}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-white hover:bg-brand-600 disabled:opacity-50"
            title={t('chat.send')}
          >
            {sending === 'text' ? <Loader2 className="h-5 w-5 animate-spin" /> : <SendHorizontal className="h-5 w-5" />}
          </button>
        </div>
      )}

      {isCustom && info?.canManage ? (
        <CustomGroupDialog
          open={manageOpen}
          onClose={() => setManageOpen(false)}
          existing={{ id: info.id, title: info.title ?? '', members: info.members ?? [] }}
          onSaved={() => {
            setManageOpen(false);
            void api
              .get<ThreadData>(`/chat/conversations/${conversationId}/messages?after=${encodeURIComponent(new Date().toISOString())}`)
              .then((res) => setInfo(res.data.conversation))
              .catch(() => undefined);
            onActivityRef.current();
          }}
          onDeleted={() => {
            setManageOpen(false);
            onActivityRef.current();
            onBack();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={remove}
        title={t('chat.deleteTitle')}
        message={t('chat.deleteConfirm')}
        confirmLabel={t('common.delete')}
        loading={deleting}
      />
    </div>
  );
}
