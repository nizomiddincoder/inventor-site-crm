'use client';

import { useEffect, useState } from 'react';
import { Download, FileText, ImageOff } from 'lucide-react';
import clsx from 'clsx';
import { fetchBlobUrl } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { sizeLabel, type ChatMessage } from './types';

const filePath = (id: string) => `/chat/messages/${id}/file`;

/** Private chat files come through the API with the bearer token, so they are loaded as blobs. */
function ChatImage({ message, mine }: { message: ChatMessage; mine: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let created: string | null = null;
    fetchBlobUrl(filePath(message.id))
      .then((u) => {
        created = u;
        if (alive) setUrl(u);
        else URL.revokeObjectURL(u);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [message.id]);

  if (failed) {
    return (
      <div className={clsx('flex h-24 w-40 items-center justify-center rounded-lg', mine ? 'bg-white/15' : 'bg-gray-100')}>
        <ImageOff className="h-5 w-5 opacity-60" />
      </div>
    );
  }
  if (!url) return <div className={clsx('h-40 w-56 animate-pulse rounded-lg', mine ? 'bg-white/15' : 'bg-gray-100')} />;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={message.file?.name ?? ''} className="max-h-72 max-w-full rounded-lg object-contain" />
    </a>
  );
}

function ChatFileCard({ message, mine }: { message: ChatMessage; mine: boolean }) {
  const { t } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const file = message.file!;

  const download = async () => {
    setBusy(true);
    try {
      const url = await fetchBlobUrl(filePath(message.id));
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      toast.error(t('chat.downloadFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void download()}
      disabled={busy}
      className={clsx(
        'flex w-64 max-w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors disabled:opacity-60',
        mine ? 'bg-white/15 hover:bg-white/25' : 'bg-gray-100 hover:bg-gray-200'
      )}
      title={t('chat.download')}
    >
      <FileText className="h-8 w-8 shrink-0 opacity-80" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{file.name}</span>
        <span className="block text-[11px] opacity-70">{sizeLabel(file.size)}</span>
      </span>
      <Download className="h-4 w-4 shrink-0 opacity-70" />
    </button>
  );
}

export function Attachment({ message, mine }: { message: ChatMessage; mine: boolean }) {
  if (!message.file) return null;
  return message.file.image ? <ChatImage message={message} mine={mine} /> : <ChatFileCard message={message} mine={mine} />;
}
