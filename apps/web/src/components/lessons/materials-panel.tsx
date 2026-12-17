'use client';

import { useRef, useState } from 'react';
import { ExternalLink, FileText, Film, Trash2, Type, Upload } from 'lucide-react';
import { api, uploadFile } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Button, Card, CardHeader, EmptyState, Field, Input } from '@/components/ui';
import { ConfirmDialog } from '@/components/dialog';
import { MATERIAL_ACCEPT, type LessonMaterialRow } from './types';

function sizeLabel(bytes: number | null): string {
  if (!bytes) return '';
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function KindIcon({ kind }: { kind: LessonMaterialRow['kind'] }) {
  const cls = 'h-4 w-4';
  if (kind === 'VIDEO') return <Film className={cls} />;
  if (kind === 'DOCUMENT') return <FileText className={cls} />;
  return <Type className={cls} />;
}

/**
 * Materials list + upload form. `basePath` is the materials endpoint:
 * `/lessons/<id>/materials` (one lesson) or `/course-plans/items/<id>/materials` (course plan).
 */
export function MaterialsPanel({
  materials,
  basePath,
  onChanged,
  hint,
}: {
  materials: LessonMaterialRow[];
  basePath: string;
  onChanged: () => void;
  hint?: string;
}) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState<'text' | 'file' | null>(null);
  const [removing, setRemoving] = useState<LessonMaterialRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const addText = async () => {
    if (!text.trim()) return;
    setBusy('text');
    try {
      const res = await api.post(basePath, { text: text.trim() });
      toast.success(tMsg(res.message));
      setText('');
      onChanged();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(null);
    }
  };

  const addFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy('file');
    try {
      const res = await uploadFile(file, basePath, caption.trim() ? { text: caption.trim() } : {});
      toast.success(tMsg(res.message));
      setCaption('');
      onChanged();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const remove = async () => {
    if (!removing) return;
    setDeleting(true);
    try {
      const res = await api.delete(`${basePath}/${removing.id}`);
      toast.success(tMsg(res.message));
      setRemoving(null);
      onChanged();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader title={t('lessons.materials')} subtitle={hint ?? t('lessons.materialsHint')} />
        {materials.length === 0 ? (
          <EmptyState title={t('lessons.noMaterials')} />
        ) : (
          <ul className="divide-y divide-gray-100">
            {materials.map((m) => (
              <li key={m.id} className="flex items-start gap-3 px-5 py-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                  <KindIcon kind={m.kind} />
                </span>
                <div className="min-w-0 flex-1">
                  {m.kind === 'TEXT' ? (
                    <p className="whitespace-pre-wrap break-words text-sm text-gray-800">{m.text}</p>
                  ) : (
                    <>
                      <p className="truncate text-sm font-medium text-gray-900">{m.fileName ?? t('lessons.file')}</p>
                      {m.text ? <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-gray-600">{m.text}</p> : null}
                      <p className="mt-0.5 text-[11px] text-gray-400">
                        {m.kind === 'VIDEO' ? t('lessons.kind.VIDEO') : t('lessons.kind.DOCUMENT')}
                        {m.fileSize ? ` · ${sizeLabel(m.fileSize)}` : ''}
                      </p>
                    </>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {m.url ? (
                    <a
                      href={m.url}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded p-1.5 text-gray-400 hover:bg-gray-50 hover:text-gray-700"
                      title={t('lessons.openFile')}
                    >
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setRemoving(m)}
                    className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-500"
                    title={t('common.delete')}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title={t('lessons.addMaterial')} />
        <div className="space-y-4 px-5 py-4">
          <Field label={t('lessons.addText')}>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={4000}
              rows={4}
              placeholder={t('lessons.textPh')}
              className="w-full rounded-lg border border-gray-300 bg-card px-3 py-2 text-sm text-gray-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
            />
          </Field>
          <div className="flex justify-end">
            <Button size="sm" onClick={() => void addText()} disabled={!text.trim() || busy !== null} loading={busy === 'text'}>
              {t('lessons.addText')}
            </Button>
          </div>

          <div className="border-t border-gray-100 pt-4">
            <Field label={t('lessons.caption')}>
              <Input value={caption} maxLength={4000} placeholder={t('lessons.captionPh')} onChange={(e) => setCaption(e.target.value)} />
            </Field>
            <input ref={fileRef} type="file" accept={MATERIAL_ACCEPT} className="hidden" onChange={(e) => void addFile(e.target.files?.[0])} />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={busy !== null}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-gray-300 px-3 py-3 text-sm font-medium text-gray-600 hover:border-brand-400 hover:text-brand-600 disabled:opacity-60"
            >
              <Upload className="h-4 w-4" />
              {busy === 'file' ? t('settings.brand.uploading') : t('lessons.addFile')}
            </button>
            <p className="mt-2 text-[11px] leading-snug text-gray-400">{t('lessons.fileHint')}</p>
          </div>

          <p className="rounded-lg bg-brand-50 px-3 py-2 text-[11px] leading-snug text-brand-700">{t('lessons.botHint')}</p>
        </div>
      </Card>

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={remove}
        title={t('lessons.deleteMaterial')}
        message={t('lessons.deleteMaterialConfirm')}
        confirmLabel={t('common.delete')}
        loading={deleting}
      />
    </div>
  );
}
