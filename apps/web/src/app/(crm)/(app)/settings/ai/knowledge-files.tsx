'use client';

import { useState, type ChangeEvent } from 'react';
import { FileText, Pencil, Trash2, Upload } from 'lucide-react';
import { AI_DOCUMENT_MAX_CHARS, formatDate } from '@edu-crm/shared';
import { api, uploadFile } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Button, Input, Textarea } from '@/components/ui';
import { ConfirmDialog } from '@/components/dialog';

export interface Doc {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
}

/** Upload (.md, .txt, .pdf), write and edit documents; `accountId` limits them to one account. */
export function KnowledgeFiles({ documents, accountId = '', onChange }: { documents: Doc[]; accountId?: string; onChange: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [draft, setDraft] = useState<{ title: string; content: string } | null>(null);
  const [removing, setRemoving] = useState<Doc | null>(null);
  const [busy, setBusy] = useState(false);

  const fail = (err: unknown) => toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));

  const saveText = async (title: string, content: string) => {
    const res = await api.post('/ai-assistant/documents', { title, content, accountId });
    toast.success(tMsg(res.message ?? null), title);
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
      onChange();
    }
  };

  const upload = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    void run(async () => {
      for (const file of files) {
        if (file.name.toLowerCase().endsWith('.pdf')) {
          const res = await uploadFile<{ id: string }>(file, '/ai-assistant/documents/pdf', accountId ? { accountId } : {});
          toast.success(tMsg(res.message ?? null), file.name);
        } else await saveText(file.name, await file.text());
      }
    });
  };

  const saveDraft = () => {
    if (!draft?.title.trim() || !draft.content.trim()) return;
    void run(async () => {
      await saveText(draft.title.trim(), draft.content);
      setDraft(null);
    });
  };

  const remove = () => {
    if (!removing) return;
    void run(async () => {
      const res = await api.delete(`/ai-assistant/documents/${removing.id}`);
      toast.success(tMsg(res.message ?? null));
      setRemoving(null);
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-900 hover:bg-gray-50">
          <Upload className="h-4 w-4" /> {t('ai.upload')}
          <input type="file" accept=".md,.txt,.pdf,text/markdown,text/plain,application/pdf" multiple disabled={busy} className="hidden" onChange={upload} />
        </label>
        <Button variant="secondary" size="sm" onClick={() => setDraft({ title: '', content: '' })}>{t('ai.write')}</Button>
        <span className="text-xs text-gray-500">{t('ai.fileTypes')}</span>
      </div>

      {draft ? (
        <div className="space-y-2 rounded-xl border border-gray-100 p-3">
          <Input value={draft.title} maxLength={150} placeholder={t('ai.docTitle')} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          <Textarea rows={12} maxLength={AI_DOCUMENT_MAX_CHARS} value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDraft(null)}>{t('common.cancel')}</Button>
            <Button onClick={saveDraft} loading={busy} disabled={!draft.title.trim() || !draft.content.trim()}>{t('ai.save')}</Button>
          </div>
        </div>
      ) : null}

      {documents.length === 0 ? <p className="text-sm text-gray-500">{accountId ? t('ai.accountNoFiles') : t('ai.empty')}</p> : null}
      <ul className="divide-y divide-gray-100">
        {documents.map((d) => (
          <li key={d.id} className="flex items-center gap-3 py-2">
            <FileText className="h-4 w-4 shrink-0 text-gray-400" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-gray-900">{d.title}</p>
              <p className="text-xs text-gray-500">{formatDate(d.updatedAt)}</p>
            </div>
            <Button variant="secondary" size="sm" aria-label={t('ai.edit')} onClick={() => setDraft({ title: d.title, content: d.content })}>
              <Pencil className="h-4 w-4" />
            </Button>
            <Button variant="secondary" size="sm" aria-label={t('ai.delete')} onClick={() => setRemoving(d)}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </li>
        ))}
      </ul>

      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={remove}
        title={t('ai.delete')}
        message={removing?.title ?? ''}
        confirmLabel={t('ai.delete')}
      />
    </div>
  );
}
