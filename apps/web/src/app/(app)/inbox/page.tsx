'use client';

import { useState } from 'react';
import clsx from 'clsx';
import { AtSign, Instagram, MessageCircle, MessagesSquare, Paperclip, PlugZap, Search, Send, UserPlus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Button, Card, EmptyState } from '@/components/ui';

/**
 * Unified inbox: Instagram Direct, Instagram comments and Telegram chats.
 * Stage 1 — UI only. Channels are connected in the next stage (Meta Graph API
 * webhooks + Telegram bot), then conversations will be loaded from /api/inbox.
 */
type Channel = 'all' | 'ig_direct' | 'ig_comments' | 'telegram';

const CHANNELS: { key: Exclude<Channel, 'all'>; icon: React.ReactNode; tone: string }[] = [
  { key: 'ig_direct', icon: <Instagram className="h-4 w-4" />, tone: 'bg-pink-50 text-pink-500' },
  { key: 'ig_comments', icon: <AtSign className="h-4 w-4" />, tone: 'bg-orange-50 text-orange-500' },
  { key: 'telegram', icon: <Send className="h-4 w-4" />, tone: 'bg-sky-50 text-sky-500' },
];

export default function InboxPage() {
  const { can } = useAuth();
  const { t } = useI18n();
  const [channel, setChannel] = useState<Channel>('all');
  const [q, setQ] = useState('');
  const canReply = can('inbox.write');

  return (
    <div>
      <PageHeader title={t('inbox.title')} description={t('inbox.subtitle')} />

      {/* Not connected yet */}
      <div className="mb-4 flex flex-wrap items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4">
        <PlugZap className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-amber-800">{t('inbox.banner.title')}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-amber-700">{t('inbox.banner.text')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {CHANNELS.map((c) => (
            <span key={c.key} className="inline-flex items-center gap-1.5 rounded-md bg-card px-3 py-1 text-xs font-medium text-gray-600 ring-1 ring-inset ring-gray-200">
              <span className={clsx('flex h-5 w-5 items-center justify-center rounded-full', c.tone)}>{c.icon}</span>
              {t(`inbox.tab.${c.key}`)}
              <Badge color="amber">{t('inbox.status.soon')}</Badge>
            </span>
          ))}
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="grid min-h-[560px] grid-cols-1 md:grid-cols-[340px_1fr]">
          {/* Conversation list */}
          <div className="flex flex-col border-b border-gray-100 md:border-b-0 md:border-r">
            <div className="space-y-3 border-b border-gray-100 p-4">
              <div className="flex flex-wrap gap-1.5">
                {(['all', ...CHANNELS.map((c) => c.key)] as Channel[]).map((key) => (
                  <button
                    key={key}
                    onClick={() => setChannel(key)}
                    className={clsx(
                      'rounded-xl px-3 py-1.5 text-xs font-medium transition-colors',
                      channel === key ? 'bg-primary text-primary-fg' : 'bg-gray-50 text-gray-600 hover:bg-gray-100'
                    )}
                  >
                    {t(`inbox.tab.${key}`)}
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
            <div className="flex flex-1 items-center justify-center p-6">
              <EmptyState title={t('inbox.empty')} description={t('inbox.emptyHint')} icon={<MessagesSquare className="h-6 w-6" />} />
            </div>
          </div>

          {/* Conversation pane */}
          <div className="flex flex-col">
            <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-3.5">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gray-100 text-gray-400">
                  <MessageCircle className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-gray-900">{t('inbox.selectConv')}</p>
                  <p className="text-xs text-gray-400">{t('inbox.selectHint')}</p>
                </div>
              </div>
              {can('leads.write') ? (
                <Button size="sm" variant="outline" disabled>
                  <UserPlus className="h-3.5 w-3.5" /> {t('inbox.toLead')}
                </Button>
              ) : null}
            </div>

            <div className="flex flex-1 items-center justify-center bg-gray-50/50 p-8">
              <div className="max-w-sm text-center">
                <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-500">
                  <MessagesSquare className="h-7 w-7" />
                </div>
                <p className="text-sm font-medium text-gray-700">{t('inbox.howTitle')}</p>
                <ul className="mt-3 space-y-1.5 text-left text-xs leading-relaxed text-gray-500">
                  <li>• {t('inbox.how1')}</li>
                  <li>• {t('inbox.how2')}</li>
                  <li>• {t('inbox.how3')}</li>
                </ul>
              </div>
            </div>

            {canReply ? (
              <div className="flex items-center gap-2 border-t border-gray-100 p-3">
                <button disabled className="rounded-lg p-2 text-gray-300" aria-label="attach">
                  <Paperclip className="h-4 w-4" />
                </button>
                <input
                  disabled
                  placeholder={t('inbox.replyPh')}
                  className="h-10 flex-1 rounded-lg border border-gray-200 bg-gray-50 px-3 text-sm placeholder:text-gray-400 disabled:cursor-not-allowed"
                />
                <Button disabled>
                  <Send className="h-4 w-4" /> {t('inbox.send')}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </Card>
    </div>
  );
}
