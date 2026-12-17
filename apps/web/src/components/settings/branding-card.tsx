'use client';

import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Check, ImagePlus, Palette, RotateCcw, Trash2 } from 'lucide-react';
import { api, uploadFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Card, CardHeader } from '@/components/ui';
import { BRAND_PRESETS, DEFAULT_BRAND, applyBrandColor, isHexColor, readableBase } from '@/lib/brand-theme';

const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

/** Organization logo + app colour (Settings → Organization). */
export function BrandingCard({
  name,
  logoUrl,
  brandColor,
  canEdit,
  onSaved,
}: {
  name: string;
  logoUrl: string | null;
  brandColor: string | null;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { updateOrganization } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);

  const saved = (brandColor ?? DEFAULT_BRAND).toLowerCase();
  const [draft, setDraft] = useState(saved);
  const [hexInput, setHexInput] = useState(saved);
  const [busy, setBusy] = useState<'logo' | 'color' | null>(null);

  useEffect(() => {
    setDraft(saved);
    setHexInput(saved);
  }, [saved]);

  // Live preview of the whole app while picking; leaving the page restores the saved colour.
  useEffect(() => {
    applyBrandColor(draft, false);
  }, [draft]);
  const savedRef = useRef(saved);
  savedRef.current = saved;
  useEffect(() => () => applyBrandColor(savedRef.current, false), []);

  const pick = (hex: string) => {
    const v = hex.toLowerCase();
    setDraft(v);
    setHexInput(v);
  };

  const patch = async (body: { logoUrl?: string | null; brandColor?: string | null }, kind: 'logo' | 'color') => {
    setBusy(kind);
    try {
      const res = await api.patch<{ logoUrl: string | null; brandColor: string | null }>('/organizations/current', body);
      updateOrganization({ logoUrl: res.data.logoUrl, brandColor: res.data.brandColor });
      toast.success(kind === 'logo' ? t('settings.brand.logoSaved') : t('settings.brand.colorSaved'));
      onSaved();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(null);
    }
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
    setBusy('logo');
    try {
      const { data } = await uploadFile(file);
      await patch({ logoUrl: data.url }, 'logo');
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
      setBusy(null);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const adjusted = readableBase(draft) !== draft;
  const dirty = draft !== saved;
  const isPreset = BRAND_PRESETS.some((p) => p.color === draft);

  return (
    <Card>
      <CardHeader title={t('settings.brand.title')} subtitle={t('settings.brand.subtitle')} />
      <div className="grid grid-cols-1 gap-5 px-5 py-4 md:grid-cols-[220px_1fr]">
        {/* Logo */}
        <div>
          <p className="mb-2 text-sm font-medium text-gray-700">{t('settings.brand.logo')}</p>
          <div className="flex items-center gap-3">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-dashed border-gray-300 bg-gray-50">
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoUrl} alt={name} className="h-full w-full object-contain" />
              ) : (
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-500 text-lg font-semibold text-white">
                  {name.trim().charAt(0).toUpperCase() || 'L'}
                </span>
              )}
            </div>
            {canEdit ? (
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={busy !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-card px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  {busy === 'logo' ? t('settings.brand.uploading') : logoUrl ? t('settings.brand.change') : t('settings.brand.upload')}
                </button>
                {logoUrl ? (
                  <button
                    type="button"
                    onClick={() => void patch({ logoUrl: null }, 'logo')}
                    disabled={busy !== null}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-60"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t('settings.brand.remove')}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
          <p className="mt-2 text-[11px] leading-snug text-gray-400">{t('settings.brand.logoHint')}</p>
          <input ref={fileRef} type="file" accept={ACCEPT} className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
        </div>

        {/* Colour */}
        <div>
          <p className="mb-2 text-sm font-medium text-gray-700">{t('settings.brand.color')}</p>
          <div className="flex flex-wrap gap-2">
            {BRAND_PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                disabled={!canEdit}
                title={t(`settings.brand.preset.${p.key}`)}
                onClick={() => pick(p.color)}
                className={clsx(
                  'flex h-8 w-8 items-center justify-center rounded-full ring-offset-2 ring-offset-card transition hover:scale-110 disabled:cursor-default disabled:hover:scale-100',
                  draft === p.color && 'ring-2 ring-gray-900'
                )}
                style={{ backgroundColor: p.color }}
              >
                {draft === p.color ? <Check className="h-4 w-4 text-white" /> : null}
              </button>
            ))}
            {/* Custom colour (native palette) */}
            <label
              title={t('settings.brand.custom')}
              className={clsx(
                'relative flex h-8 w-8 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-gray-300 ring-offset-2 ring-offset-card',
                !isPreset && 'ring-2 ring-gray-900',
                !canEdit && 'pointer-events-none opacity-60'
              )}
              style={
                isPreset
                  ? { background: 'conic-gradient(#ef4444,#f59e0b,#84cc16,#10b981,#06b6d4,#3b82f6,#8b5cf6,#ec4899,#ef4444)' }
                  : { backgroundColor: draft }
              }
            >
              <Palette className="h-4 w-4 text-white drop-shadow" />
              <input
                type="color"
                value={draft}
                disabled={!canEdit}
                onChange={(e) => pick(e.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-lg border border-gray-300 bg-card pl-2">
              <span className="h-4 w-4 rounded" style={{ backgroundColor: draft }} />
              <input
                value={hexInput}
                disabled={!canEdit}
                maxLength={7}
                spellCheck={false}
                onChange={(e) => {
                  const v = e.target.value.trim();
                  setHexInput(v);
                  const full = v.startsWith('#') ? v : `#${v}`;
                  if (isHexColor(full)) setDraft(full.toLowerCase());
                }}
                className="w-24 bg-transparent px-2 py-1.5 font-mono text-xs uppercase text-gray-800 outline-none"
              />
            </div>
            {/* Mini preview */}
            <span className="rounded-lg bg-brand-500 px-3 py-1.5 text-xs font-medium text-white">{t('settings.brand.sampleButton')}</span>
            <span className="rounded-md bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700">{t('settings.brand.sampleBadge')}</span>
            <span className="text-xs font-medium text-brand-600">{t('settings.brand.sampleLink')}</span>
          </div>
          {adjusted ? <p className="mt-2 text-[11px] text-amber-600">{t('settings.brand.adjusted')}</p> : null}
          <p className="mt-2 text-[11px] text-gray-400">{t('settings.brand.colorHint')}</p>

          {canEdit ? (
            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
              {saved !== DEFAULT_BRAND || draft !== DEFAULT_BRAND ? (
                <button
                  type="button"
                  onClick={() => pick(DEFAULT_BRAND)}
                  disabled={busy !== null || draft === DEFAULT_BRAND}
                  className="mr-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-gray-500 hover:bg-gray-50 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t('settings.brand.reset')}
                </button>
              ) : null}
              {dirty ? (
                <button
                  type="button"
                  onClick={() => pick(saved)}
                  disabled={busy !== null}
                  className="rounded-lg border border-gray-300 bg-card px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  {t('common.cancel')}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void patch({ brandColor: draft === DEFAULT_BRAND ? null : draft }, 'color')}
                disabled={!dirty || busy !== null}
                className="rounded-xl bg-primary px-3.5 py-2 text-sm font-medium text-primary-fg hover:bg-primary/90 disabled:opacity-50"
              >
                {busy === 'color' ? t('common.saving') : t('settings.brand.apply')}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
