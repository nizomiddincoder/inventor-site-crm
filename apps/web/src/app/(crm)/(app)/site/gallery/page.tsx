'use client';

import { useRef, useState } from 'react';
import { EyeOff, ImagePlus, Trash2 } from 'lucide-react';
import { api, uploadFile } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { TabsList } from '@/components/tabs';
import { ConfirmDialog } from '@/components/dialog';
import { Button, Card, EmptyState, ErrorState, Input, Skeleton } from '@/components/ui';
import { SITE_MAX_IMAGE_MB, Toggle } from '@/components/site/site-ui';

type Kind = 'CLASSROOM' | 'CERTIFICATE' | 'EVENT';

interface GalleryItem {
  id: string;
  kind: Kind;
  imageUrl: string;
  caption: string | null;
  showOnSite: boolean;
  position: number;
}

export default function SiteGalleryPage() {
  const { t, tMsg } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const canWrite = can('site.write');
  const { data, loading, error, refetch } = useApiQuery<GalleryItem[]>('/site/gallery');
  const [kind, setKind] = useState<Kind>('CLASSROOM');
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState<GalleryItem | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const items = (data ?? []).filter((g) => g.kind === kind);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    let n = 0;
    for (const file of Array.from(files).slice(0, 20)) {
      if (!/^image\/(png|jpe?g|webp)$/.test(file.type) || file.size > SITE_MAX_IMAGE_MB * 1024 * 1024) {
        toast.error(t('site.image.skipped', { name: file.name }));
        continue;
      }
      try {
        const up = await uploadFile<{ url: string }>(file, '/site/uploads');
        await api.post('/site/gallery', { kind, imageUrl: up.data.url, position: items.length + n });
        n++;
      } catch (err) {
        toast.error(file.name, tMsg(err instanceof Error ? err.message : null));
      }
    }
    setBusy(false);
    if (input.current) input.current.value = '';
    if (n) toast.success(t('site.gallery.added', { n }));
    void refetch();
  };

  const patch = async (item: GalleryItem, body: Partial<GalleryItem>) => {
    try {
      await api.patch(`/site/gallery/${item.id}`, body);
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  const remove = async () => {
    if (!del) return;
    try {
      await api.delete(`/site/gallery/${del.id}`);
      setDel(null);
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  return (
    <div>
      <PageHeader
        title={t('site.gallery.title')}
        description={t('site.gallery.hint')}
        actions={
          canWrite ? (
            <>
              <input ref={input} type="file" multiple accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void upload(e.target.files)} />
              <Button loading={busy} onClick={() => input.current?.click()}>
                <ImagePlus className="h-4 w-4" /> {t('site.gallery.upload')}
              </Button>
            </>
          ) : null
        }
      />
      <TabsList
        className="mb-4"
        active={kind}
        onChange={(k) => setKind(k as Kind)}
        tabs={(['CLASSROOM', 'CERTIFICATE', 'EVENT'] as const).map((k) => ({ key: k, label: `${t(`site.gallery.kind.${k}`)} (${(data ?? []).filter((g) => g.kind === k).length})` }))}
      />
      {error ? <ErrorState message={error} onRetry={refetch} /> : null}
      {loading && !data ? (
        <Skeleton className="h-48" />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState title={t('site.gallery.empty')} />
        </Card>
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {items.map((g) => (
            <Card key={g.id} className="overflow-hidden">
              <div className="relative aspect-[4/3] bg-gray-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={g.imageUrl} alt={g.caption ?? ''} className={`h-full w-full object-cover ${g.showOnSite ? '' : 'opacity-40'}`} />
                {!g.showOnSite ? <EyeOff className="absolute right-2 top-2 h-5 w-5 text-gray-700" /> : null}
              </div>
              {canWrite ? (
                <div className="space-y-2 p-3">
                  <Input
                    defaultValue={g.caption ?? ''}
                    placeholder={t('site.gallery.caption')}
                    onBlur={(e) => e.target.value !== (g.caption ?? '') && void patch(g, { caption: e.target.value })}
                  />
                  <div className="flex items-center justify-between">
                    <Toggle checked={g.showOnSite} onChange={(v) => void patch(g, { showOnSite: v })} label={t('site.showOnSite')} />
                    <button type="button" className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600" onClick={() => setDel(g)} aria-label="delete">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ) : g.caption ? (
                <p className="p-3 text-sm text-gray-600">{g.caption}</p>
              ) : null}
            </Card>
          ))}
        </div>
      )}
      <ConfirmDialog open={Boolean(del)} onClose={() => setDel(null)} onConfirm={remove} title={t('common.delete')} message={t('site.confirmDelete')} />
    </div>
  );
}
