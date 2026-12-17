'use client';

import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { formatDate } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { ConfirmDialog, Dialog } from '@/components/dialog';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Select, TableSkeleton, Textarea } from '@/components/ui';
import { Table, Td, Th, Tr } from '@/components/table';
import { ImageField, SectionTitle, Toggle, TranslationsEditor, type Translations } from '@/components/site/site-ui';

interface Post {
  id: string;
  slug: string;
  title: string;
  body: string;
  excerpt: string | null;
  images: string[];
  category: string | null;
  status: 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'FAILED';
  publishAt: string | null;
  publishedAt: string | null;
  channels: string[];
  seoTitle: string | null;
  seoDescription: string | null;
  translations: Translations;
  createdAt: string;
}

const STATUS_COLOR = { DRAFT: 'gray', SCHEDULED: 'sky', PUBLISHED: 'green', FAILED: 'red' } as const;

/** <input type="datetime-local"> value in the browser's time zone. */
function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function SitePostsPage() {
  const { t } = useI18n();
  const { can } = useAuth();
  const { data, loading, error, refetch } = useApiQuery<Post[]>('/site/posts');
  const [edit, setEdit] = useState<Partial<Post> | null>(null);
  const canPublish = can('content.publish');

  return (
    <div>
      <PageHeader
        title={t('site.posts.title')}
        description={t('site.posts.hint')}
        actions={
          canPublish ? (
            <Button onClick={() => setEdit({ status: 'DRAFT', channels: ['SITE'], images: [] })}>
              <Plus className="h-4 w-4" /> {t('site.posts.add')}
            </Button>
          ) : null
        }
      />
      {error ? <ErrorState message={error} onRetry={refetch} /> : null}
      <Card>
        {loading && !data ? (
          <TableSkeleton rows={6} cols={4} />
        ) : !data?.length ? (
          <EmptyState title={t('site.posts.empty')} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t('site.posts.col.title')}</Th>
                <Th>{t('site.posts.col.status')}</Th>
                <Th>{t('site.posts.col.date')}</Th>
                <Th>{t('site.posts.col.channels')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.map((p) => (
                <Tr key={p.id} onClick={() => setEdit(p)} className="cursor-pointer">
                  <Td>
                    <p className="font-medium text-gray-900">{p.title}</p>
                    <p className="text-xs text-gray-400">/yangiliklar/{p.slug}</p>
                  </Td>
                  <Td>
                    <Badge color={STATUS_COLOR[p.status]}>{t(`site.postStatus.${p.status}`)}</Badge>
                  </Td>
                  <Td>{formatDate(p.publishedAt ?? p.publishAt ?? p.createdAt)}</Td>
                  <Td>{p.channels.join(', ')}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <PostDialog value={edit} onClose={() => setEdit(null)} onSaved={refetch} readOnly={!canPublish} />
    </div>
  );
}

function PostDialog({ value, onClose, onSaved, readOnly }: { value: Partial<Post> | null; onClose: () => void; onSaved: () => void; readOnly: boolean }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState<Partial<Post> & { publishLocal?: string }>({});
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    if (value) setForm({ ...value, images: value.images ?? [], publishLocal: toLocalInput(value.publishAt) });
  }, [value]);

  const save = async () => {
    setSaving(true);
    try {
      const body = {
        title: form.title ?? '',
        slug: form.slug?.trim() || null,
        body: form.body ?? '',
        excerpt: form.excerpt ?? null,
        images: (form.images ?? []).filter(Boolean),
        category: form.category ?? null,
        status: form.status === 'FAILED' ? 'DRAFT' : form.status ?? 'DRAFT',
        publishAt: form.status === 'SCHEDULED' && form.publishLocal ? new Date(form.publishLocal).toISOString() : null,
        channels: form.channels?.length ? form.channels : ['SITE'],
        seoTitle: form.seoTitle ?? null,
        seoDescription: form.seoDescription ?? null,
        translations: form.translations ?? null,
      };
      const res = form.id ? await api.patch(`/site/posts/${form.id}`, body) : await api.post('/site/posts', body);
      toast.success(tMsg(res.message));
      onClose();
      onSaved();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!form.id) return;
    try {
      await api.delete(`/site/posts/${form.id}`);
      setConfirm(false);
      onClose();
      onSaved();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  const images = form.images ?? [];

  return (
    <>
      <Dialog
        open={Boolean(value)}
        onClose={onClose}
        title={form.id ? t('site.posts.edit') : t('site.posts.add')}
        width="max-w-3xl"
        footer={
          readOnly ? (
            <Button variant="outline" onClick={onClose}>
              {t('common.close')}
            </Button>
          ) : (
            <>
              {form.id ? (
                <Button variant="danger" className="mr-auto" onClick={() => setConfirm(true)}>
                  {t('common.delete')}
                </Button>
              ) : null}
              <Button variant="outline" onClick={onClose}>
                {t('common.cancel')}
              </Button>
              <Button onClick={save} loading={saving}>
                {t('common.save')}
              </Button>
            </>
          )
        }
      >
        <div className="space-y-4">
          <Field label={t('site.posts.col.title')} required>
            <Input value={form.title ?? ''} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t('site.field.slug')}>
              <Input value={form.slug ?? ''} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder={t('site.auto')} />
            </Field>
            <Field label={t('site.posts.category')}>
              <Input value={form.category ?? ''} onChange={(e) => setForm({ ...form, category: e.target.value })} />
            </Field>
          </div>
          <Field label={t('site.posts.excerpt')}>
            <Textarea rows={2} maxLength={500} value={form.excerpt ?? ''} onChange={(e) => setForm({ ...form, excerpt: e.target.value })} />
          </Field>
          <Field label={t('site.posts.body')} required hint={t('site.markupHint')}>
            <Textarea rows={10} value={form.body ?? ''} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          </Field>

          <SectionTitle>{t('site.posts.images')}</SectionTitle>
          <div className="space-y-3">
            {images.map((img, i) => (
              <div key={i} className="flex items-start gap-2">
                <div className="flex-1">
                  <ImageField
                    label={`${i + 1}`}
                    value={img}
                    onChange={(v) => setForm({ ...form, images: images.map((x, j) => (j === i ? v ?? '' : x)) })}
                  />
                </div>
                <Button variant="ghost" size="sm" onClick={() => setForm({ ...form, images: images.filter((_, j) => j !== i) })}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            {images.length < 10 ? (
              <Button variant="outline" size="sm" onClick={() => setForm({ ...form, images: [...images, ''] })}>
                <Plus className="h-4 w-4" /> {t('site.posts.addImage')}
              </Button>
            ) : null}
          </div>

          <SectionTitle>{t('site.posts.publish')}</SectionTitle>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t('site.posts.col.status')}>
              <Select value={form.status === 'FAILED' ? 'DRAFT' : form.status ?? 'DRAFT'} onChange={(e) => setForm({ ...form, status: e.target.value as Post['status'] })}>
                {(['DRAFT', 'PUBLISHED', 'SCHEDULED'] as const).map((s) => (
                  <option key={s} value={s}>
                    {t(`site.postStatus.${s}`)}
                  </option>
                ))}
              </Select>
            </Field>
            {form.status === 'SCHEDULED' ? (
              <Field label={t('site.posts.publishAt')}>
                <Input type="datetime-local" value={form.publishLocal ?? ''} onChange={(e) => setForm({ ...form, publishLocal: e.target.value })} />
              </Field>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-6">
            {(['SITE', 'TELEGRAM', 'INSTAGRAM'] as const).map((ch) => (
              <Toggle
                key={ch}
                checked={(form.channels ?? ['SITE']).includes(ch)}
                onChange={(v) => {
                  const cur = form.channels ?? ['SITE'];
                  setForm({ ...form, channels: v ? [...cur.filter((x) => x !== ch), ch] : cur.filter((x) => x !== ch) });
                }}
                label={t(`site.channel.${ch}`)}
              />
            ))}
          </div>
          <p className="text-xs text-gray-500">{t('site.posts.channelsHint')}</p>

          <SectionTitle>SEO</SectionTitle>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t('site.field.seoTitle')}>
              <Input maxLength={160} value={form.seoTitle ?? ''} onChange={(e) => setForm({ ...form, seoTitle: e.target.value })} />
            </Field>
            <Field label={t('site.field.seoDescription')}>
              <Input maxLength={320} value={form.seoDescription ?? ''} onChange={(e) => setForm({ ...form, seoDescription: e.target.value })} />
            </Field>
          </div>
          <SectionTitle>{t('site.tr.title')}</SectionTitle>
          <TranslationsEditor
            fields={[
              { key: 'title', label: t('site.posts.col.title') },
              { key: 'excerpt', label: t('site.posts.excerpt'), multiline: true },
              { key: 'body', label: t('site.posts.body'), multiline: true },
            ]}
            base={{ title: form.title, excerpt: form.excerpt, body: form.body }}
            value={form.translations ?? null}
            onChange={(v) => setForm({ ...form, translations: v })}
          />
        </div>
      </Dialog>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={remove} title={t('common.delete')} message={t('site.confirmDelete')} />
    </>
  );
}
