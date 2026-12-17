'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Copy, MessagesSquare, Send } from 'lucide-react';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';
import { useToast } from '@/components/toast';
import { Button, Card, CardHeader } from '@/components/ui';

/** Student profile: one-time t.me/<bot>?start=link_<token> link + their Telegram conversation. */
export function TelegramLinkCard({ studentId }: { studentId: string }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const [link, setLink] = useState<{ url: string; expiresAt: string; alreadyLinked: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const { data: convs } = useApiQuery<{ items: { id: string }[] }>(can('inbox.read') ? `/inbox?studentId=${studentId}` : null);

  const create = async () => {
    setBusy(true);
    try {
      const res = await api.post<{ url: string; expiresAt: string; alreadyLinked: boolean }>(`/students/${studentId}/telegram-link`);
      setLink(res.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!link) return;
    await navigator.clipboard.writeText(link.url).catch(() => undefined);
    toast.success(t('students.tgLink.copied'));
  };

  return (
    <Card>
      <CardHeader title={t('students.tgLink')} />
      <div className="space-y-3 p-5 pt-0 text-sm">
        <p className="text-xs text-gray-500">{t('students.tgLink.hint')}</p>
        {link ? (
          <div className="space-y-2">
            {link.alreadyLinked ? <p className="text-xs text-amber-700">{t('students.tgLink.linked')}</p> : null}
            <div className="flex items-center gap-2">
              <input readOnly value={link.url} className="h-9 min-w-0 flex-1 rounded-lg border border-gray-200 bg-gray-50 px-2 text-xs" onFocus={(e) => e.target.select()} />
              <Button size="sm" variant="outline" onClick={copy}>
                <Copy className="h-3.5 w-3.5" /> {t('students.tgLink.copy')}
              </Button>
            </div>
          </div>
        ) : (
          <Button size="sm" variant="outline" onClick={create} disabled={busy}>
            <Send className="h-3.5 w-3.5" /> {t('students.tgLink')}
          </Button>
        )}
        {convs?.items[0] ? (
          <Link href={`/inbox?c=${convs.items[0].id}`} className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 hover:underline">
            <MessagesSquare className="h-3.5 w-3.5" /> {t('leads.openChat')}
          </Link>
        ) : null}
      </div>
    </Card>
  );
}
