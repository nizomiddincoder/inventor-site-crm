'use client';

import { useRef, useState } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { api, uploadFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Avatar } from '@/components/ui';

const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

/** Own profile photo (Settings → My account) — any role. */
export function AvatarPicker({ name, avatarUrl, onChanged }: { name: string; avatarUrl: string | null; onChanged: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { updateUser } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const done = (url: string | null, message?: string) => {
    updateUser({ avatarUrl: url });
    toast.success(tMsg(message));
    onChanged();
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!ACCEPT.split(',').includes(file.type)) {
      toast.error(t('settings.brand.logoType'));
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error(t('settings.brand.logoSize'));
      return;
    }
    setBusy(true);
    try {
      const res = await uploadFile<{ avatarUrl: string }>(file, '/auth/account/avatar');
      done(res.data.avatarUrl, res.message);
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const res = await api.delete<{ avatarUrl: null }>('/auth/account/avatar');
      done(null, res.message);
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-4">
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        disabled={busy}
        title={t('settings.account.photoUpload')}
        className="group relative h-20 w-20 shrink-0 rounded-full"
      >
        <Avatar name={name} src={avatarUrl} className="h-20 w-20 text-xl" />
        <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40 opacity-0 transition group-hover:opacity-100">
          <Camera className="h-6 w-6 text-white" />
        </span>
      </button>
      <div className="min-w-0">
        <p className="text-sm font-medium text-gray-800">{t('settings.account.photo')}</p>
        <p className="mt-0.5 text-xs text-gray-400">{t('settings.account.photoHint')}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-card px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60"
          >
            <Camera className="h-3.5 w-3.5" />
            {busy ? t('settings.brand.uploading') : avatarUrl ? t('settings.brand.change') : t('settings.account.photoUpload')}
          </button>
          {avatarUrl ? (
            <button
              type="button"
              onClick={() => void remove()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-60"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t('settings.brand.remove')}
            </button>
          ) : null}
        </div>
      </div>
      <input ref={fileRef} type="file" accept={ACCEPT} className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
    </div>
  );
}
