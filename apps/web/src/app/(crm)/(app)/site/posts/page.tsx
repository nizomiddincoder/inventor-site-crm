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
  instagramMediaType: 'IMAGE' | 'CAROUSEL' | 'REELS' | null;
  videoUrl: string | null;
  deliveries?: Delivery[];
  seoTitle: string | null;
  seoDescription: string | null;
  translations: Translations;
  createdAt: string;
}

/** Month calendar of published and scheduled posts (the «Kontent» plan). */
function ContentCalendar({ posts, onOpen, onNew }: { posts: Post[]; onOpen: (p: Post) => void; onNew?: (d: Date) => void }) {
  const { t } = useI18n();
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const start = new Date(month);
  start.setDate(1 - ((month.getDay() + 6) % 7)); // Monday
  const days = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const byDay = new Map<string, Post[]>();
  for (const p of posts) {
    const at = p.publishedAt ?? p.publishAt;
    if (!at) continue;
    const k = key(new Date(at));
    byDay.set(k, [...(byDay.get(k) ?? []), p]);
  }
  const today = key(new Date());
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'short' }));
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center justify-between">
        <Button variant="outline" size="sm" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>‹</Button>
        <p className="text-sm font-semibold capitalize text-gray-900">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</p>
        <Button variant="outline" size="sm" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>›</Button>
      </div>
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border border-gray-100 bg-gray-100 text-xs">
        {weekdays.map((w) => (
          <div key={w} className="bg-gray-50 px-2 py-1.5 text-center font-medium text-gray-500">{w}</div>
        ))}
        {days.map((d) => {
          const items = byDay.get(key(d)) ?? [];
          const other = d.getMonth() !== month.getMonth();
          return (
            <div key={key(d)} className={`group min-h-[96px] bg-card p-1.5 ${other ? 'opacity-40' : ''}`}>
              <div className="mb-1 flex items-center justify-between">
                <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full ${key(d) === today ? 'bg-primary text-primary-fg' : 'text-gray-500'}`}>{d.getDate()}</span>
                {onNew ? (
                  <button title={t('site.posts.add')} onClick={() => onNew(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 10))} className="hidden h-5 w-5 items-center justify-center rounded text-gray-400 hover:bg-gray-100 group-hover:flex">
                    <Plus className="h-3 w-3" />
                  </button>
                ) : null}
              </div>
              <div className="space-y-1">
                {items.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => onOpen(p)}
                    className={`block w-full truncate rounded-md px-1.5 py-0.5 text-left ${p.status === 'PUBLISHED' ? 'bg-emerald-50 text-emerald-700' : p.status === 'SCHEDULED' ? 'bg-sky-50 text-sky-700' : 'bg-gray-50 text-gray-600'}`}
                    title={p.title}
                  >
                    {new Date(p.publishedAt ?? p.publishAt!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} {p.title}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

interface Delivery {
  channel: 'TELEGRAM' | 'INSTAGRAM';
  status: 'PENDING' | 'SENDING' | 'SENT' | 'FAILED';
  url: string | null;
  error: string | null;
  attempts: number;
  sentAt: string | null;
}

const DELIVERY_COLOR = { PENDING: 'amber', SENDING: 'sky', SENT: 'green', FAILED: 'red' } as const;

/** Channel chips; external ones coloured by delivery status. */
function ChannelChips({ post }: { post: Post }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap gap-1">
      {post.channels.map((ch) => {
        const d = post.deliveries?.find((x) => x.channel === ch);
        const color = ch === 'SITE' ? (post.status === 'PUBLISHED' ? 'green' : 'gray') : d ? DELIVERY_COLOR[d.status] : 'gray';
        return (
          <Badge key={ch} color={color}>
            <span title={d?.error ?? undefined}>{t(`site.channel.${ch}`)}</span>
          </Badge>
        );
      })}
    </div>
  );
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
  const [view, setView] = useState<'list' | 'calendar'>('list');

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
      <div className="mb-4 inline-flex rounded-xl bg-gray-100 p-1">
        {(['list', 'calendar'] as const).map((v) => (
          <button key={v} onClick={() => setView(v)} className={`rounded-lg px-3 py-1.5 text-xs font-medium ${view === v ? 'bg-card text-gray-900 shadow-sm' : 'text-gray-500'}`}>
            {t(`site.posts.view.${v}`)}
          </button>
        ))}
      </div>
      {error ? <ErrorState message={error} onRetry={refetch} /> : null}
      {view === 'calendar' ? (
        <ContentCalendar posts={data ?? []} onOpen={setEdit} onNew={canPublish ? (d) => setEdit({ status: 'SCHEDULED', channels: ['SITE'], images: [], publishAt: d.toISOString() }) : undefined} />
      ) : (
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
                  <Td>
                    <ChannelChips post={p} />
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      )}
      <PostDialog value={edit} onClose={() => setEdit(null)} onSaved={refetch} readOnly={!canPublish} />
    </div>
  );
}

/** Where the post went: status, link, error, retry. */
function Deliveries({ post, onChanged }: { post: Post; onChanged: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const retry = async (channel: string) => {
    setBusy(channel);
    try {
      const res = await api.post<Delivery>(`/site/posts/${post.id}/deliveries/${channel}/retry`);
      if (res.data.status === 'FAILED') toast.error(t('site.posts.deliveryFailed'), res.data.error ?? undefined);
      else toast.success(t('site.posts.deliveryOk'));
      onChanged();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="space-y-2 rounded-xl border border-gray-100 bg-gray-50/60 p-3">
      {post.deliveries!.map((d) => (
        <div key={d.channel} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="w-24 font-medium text-gray-700">{t(`site.channel.${d.channel}`)}</span>
          <Badge color={DELIVERY_COLOR[d.status]}>{t(`site.delivery.${d.status}`)}</Badge>
          {d.url ? (
            <a href={d.url} target="_blank" rel="noreferrer" className="text-xs text-brand-600 hover:underline">
              {t('site.posts.openPost')}
            </a>
          ) : null}
          {d.error ? <span className="min-w-0 flex-1 truncate text-xs text-red-600" title={d.error}>{d.error}</span> : null}
          {d.status === 'FAILED' || d.status === 'PENDING' ? (
            <Button size="sm" variant="outline" className="ml-auto" loading={busy === d.channel} onClick={() => void retry(d.channel)}>
              {t('site.posts.retry')}
            </Button>
          ) : null}
        </div>
      ))}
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
        instagramMediaType: form.channels?.includes('INSTAGRAM') ? form.instagramMediaType ?? null : null,
        videoUrl: form.videoUrl?.trim() || null,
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
          {form.channels?.includes('INSTAGRAM') ? (
            <div className="grid gap-4 md:grid-cols-2">
              <Field label={t('site.posts.igType')} hint={t('site.posts.igHint')}>
                <Select value={form.instagramMediaType ?? ''} onChange={(e) => setForm({ ...form, instagramMediaType: (e.target.value || null) as Post['instagramMediaType'] })}>
                  <option value="">{t('site.auto')}</option>
                  <option value="IMAGE">{t('site.posts.ig.IMAGE')}</option>
                  <option value="CAROUSEL">{t('site.posts.ig.CAROUSEL')}</option>
                  <option value="REELS">{t('site.posts.ig.REELS')}</option>
                </Select>
              </Field>
              {form.instagramMediaType === 'REELS' ? (
                <Field label={t('site.posts.videoUrl')}>
                  <Input placeholder="https://…mp4" value={form.videoUrl ?? ''} onChange={(e) => setForm({ ...form, videoUrl: e.target.value })} />
                </Field>
              ) : null}
            </div>
          ) : null}
          {form.id && form.deliveries?.length ? <Deliveries post={form as Post} onChanged={onSaved} /> : null}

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
