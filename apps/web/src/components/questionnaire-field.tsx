'use client';

import { useRef } from 'react';
import { Download, FileText, Trash2, Upload } from 'lucide-react';
import { api, downloadFile, uploadFile } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';

interface Doc {
  id: string;
  fileName: string;
  size: number;
  createdAt: string;
}

export interface DocOwner {
  teacherId?: string;
  userId?: string;
}

/** Store the picked questionnaire once the employee exists. */
export async function uploadQuestionnaire(file: File, owner: DocOwner): Promise<void> {
  const fields: Record<string, string> = owner.teacherId ? { teacherId: owner.teacherId } : { userId: owner.userId ?? '' };
  await uploadFile(file, '/staff-documents', fields);
}

/** "Anketa PDF" block of the hire / edit forms: saved files and the one waiting to be uploaded. */
export function QuestionnaireField({ owner, file, onFile }: { owner: DocOwner | null; file: File | null; onFile: (file: File | null) => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const query = owner ? `/staff-documents?${owner.teacherId ? `teacherId=${owner.teacherId}` : `userId=${owner.userId}`}` : null;
  const { data, refetch } = useApiQuery<Doc[]>(query);

  const pick = (picked: File | undefined) => {
    if (!picked) return;
    if (picked.type !== 'application/pdf' && !picked.name.toLowerCase().endsWith('.pdf')) {
      toast.error(t('doc.onlyPdf'));
      return;
    }
    onFile(picked);
  };

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  const remove = (d: Doc) => {
    if (!confirm(t('doc.deleteConfirm', { name: d.fileName }))) return;
    void run(async () => {
      await api.delete(`/staff-documents/${d.id}`);
      await refetch();
    });
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-gray-50/60 px-3 py-2.5">
      {/* the name and the upload button share one line, the files follow */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-900">{t('doc.title')}</p>
          <p className="text-xs text-gray-500">{t('doc.hint')}</p>
        </div>
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-dashed border-brand-400 bg-card px-3 py-2 text-sm font-medium text-brand-600 hover:bg-brand-50"
        >
          <Upload className="h-4 w-4" /> {t('doc.upload')}
        </button>
      </div>

      {(owner ? data ?? [] : []).map((d) => (
        <div key={d.id} className="mt-2 flex items-center gap-2 rounded-lg border border-gray-200 bg-card px-3 py-2 text-sm">
          <FileText className="h-4 w-4 shrink-0 text-brand-600" />
          <span className="min-w-0 flex-1 truncate text-gray-800" title={d.fileName}>
            {d.fileName}
          </span>
          <span className="shrink-0 text-xs text-gray-400">{Math.max(1, Math.round(d.size / 1024))} KB</span>
          <button type="button" title={t('doc.download')} aria-label={t('doc.download')} onClick={() => void run(() => downloadFile(`/staff-documents/${d.id}/file`, d.fileName))} className="rounded p-1 text-gray-400 hover:text-brand-600">
            <Download className="h-4 w-4" />
          </button>
          <button type="button" title={t('doc.delete')} aria-label={t('doc.delete')} onClick={() => remove(d)} className="rounded p-1 text-gray-400 hover:text-red-600">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ))}

      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {file ? (
        <p className="mt-2 flex items-center gap-2 text-xs text-gray-600">
          <FileText className="h-3.5 w-3.5 text-brand-600" />
          <span className="min-w-0 truncate">{file.name}</span>
          <span className="shrink-0 text-gray-400">· {t('doc.pending')}</span>
          <button type="button" onClick={() => onFile(null)} className="shrink-0 font-medium text-red-600 hover:underline">
            {t('doc.delete')}
          </button>
        </p>
      ) : null}
    </div>
  );
}
