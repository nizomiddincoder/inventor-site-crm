'use client';

import { useState } from 'react';
import { BookOpen, CheckCircle2, Clock3, Globe, Instagram, MapPin, Phone, Send, XCircle } from 'lucide-react';
import { formatCurrency } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Dialog } from '@/components/dialog';
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, Field, Skeleton, Textarea } from '@/components/ui';

interface Course {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  price: number;
  durationMonths: number | null;
  lessonsCount: number | null;
  lessonDuration: number | null;
}

interface Overview {
  lead: { id: string; fullName: string; phone: string; status: string; createdAt: string; course: { id: string; name: string } | null };
  organization: {
    name: string;
    logoUrl: string | null;
    phone: string | null;
    address: string | null;
    telegram: string | null;
    instagram: string | null;
    website: string | null;
  } | null;
  courses: Course[];
}

/** Guest cabinet: a lead signed in from the centre's Telegram bot. */
export default function GuestCabinetPage() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data, loading, error, refetch } = useApiQuery<Overview>('/guest/overview');
  const [applyFor, setApplyFor] = useState<Course | null>(null);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }
  if (error || !data) return <ErrorState message={error ?? t('common.none')} onRetry={refetch} />;

  const { lead, organization: org, courses } = data;
  const firstName = lead.fullName.split(' ')[0];

  const send = async () => {
    if (!applyFor) return;
    setSending(true);
    try {
      const res = await api.post('/guest/apply', { courseId: applyFor.id, comment: comment.trim() || undefined });
      toast.success(tMsg(res.message ?? 'Application sent'));
      setApplyFor(null);
      setComment('');
      refetch();
    } catch (err) {
      toast.error(tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSending(false);
    }
  };

  const status =
    lead.status === 'ENROLLED'
      ? { icon: <CheckCircle2 className="h-5 w-5 text-brand-500" />, text: t('guest.status.ENROLLED') }
      : lead.status === 'LOST'
        ? { icon: <XCircle className="h-5 w-5 text-red-500" />, text: t('guest.status.LOST') }
        : { icon: <Clock3 className="h-5 w-5 text-amber-500" />, text: t('guest.status.review') };

  return (
    <div className="space-y-5">
      <div className="relative overflow-hidden rounded-2xl bg-primary px-6 py-6 text-primary-fg sm:px-8">
        <div className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-white/10" />
        <h1 className="relative text-2xl font-semibold">{t('guest.hello', { name: firstName })}</h1>
        <p className="relative mt-1 text-[13px] text-white/90">{t('guest.subtitle', { org: org?.name ?? '' })}</p>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title={t('guest.application')} />
          <div className="px-5 pb-5">
            {lead.course ? (
              <div className="flex items-start gap-3 rounded-xl bg-gray-50 px-4 py-3">
                {status.icon}
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900">{lead.course.name}</p>
                  <p className="text-sm text-gray-500">{status.text}</p>
                </div>
              </div>
            ) : (
              <p className="text-sm text-gray-500">{t('guest.noApplication')}</p>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title={t('guest.contacts')} />
          <ul className="space-y-2 px-5 pb-5 text-sm text-gray-700">
            <li className="font-semibold text-gray-900">{org?.name}</li>
            {org?.phone ? (
              <li className="flex items-center gap-2">
                <Phone className="h-4 w-4 text-gray-400" />
                <a href={`tel:${org.phone.replace(/[^\d+]/g, '')}`} className="hover:underline">{org.phone}</a>
              </li>
            ) : null}
            {org?.address ? (
              <li className="flex items-center gap-2"><MapPin className="h-4 w-4 text-gray-400" />{org.address}</li>
            ) : null}
            {org?.telegram ? (
              <li className="flex items-center gap-2"><Send className="h-4 w-4 text-gray-400" />{org.telegram}</li>
            ) : null}
            {org?.instagram ? (
              <li className="flex items-center gap-2"><Instagram className="h-4 w-4 text-gray-400" />{org.instagram}</li>
            ) : null}
            {org?.website ? (
              <li className="flex items-center gap-2"><Globe className="h-4 w-4 text-gray-400" />{org.website}</li>
            ) : null}
          </ul>
        </Card>
      </div>

      <Card>
        <CardHeader title={t('guest.courses')} />
        {courses.length === 0 ? (
          <EmptyState title={t('guest.noCourses')} icon={<BookOpen className="h-6 w-6" />} />
        ) : (
          <ul className="grid grid-cols-1 gap-3 px-5 pb-5 md:grid-cols-2">
            {courses.map((c) => {
              const selected = lead.course?.id === c.id && lead.status !== 'LOST';
              const meta = [
                c.durationMonths ? t('guest.months', { n: c.durationMonths }) : null,
                c.lessonsCount ? t('guest.lessons', { n: c.lessonsCount }) : null,
                c.category,
              ].filter(Boolean);
              return (
                <li key={c.id} className="flex flex-col rounded-xl border border-gray-100 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-gray-900">{c.name}</p>
                    {selected ? <Badge color="green">{t('guest.selected')}</Badge> : null}
                  </div>
                  {meta.length ? <p className="mt-0.5 text-xs text-gray-400">{meta.join(' · ')}</p> : null}
                  {c.description ? <p className="mt-2 line-clamp-4 text-sm text-gray-600">{c.description}</p> : null}
                  <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                    <span className="font-semibold text-brand-600">{c.price > 0 ? formatCurrency(c.price) : ''}</span>
                    {lead.status !== 'ENROLLED' && !selected ? (
                      <Button size="sm" onClick={() => setApplyFor(c)}>{t('guest.apply')}</Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Dialog
        open={Boolean(applyFor)}
        onClose={() => setApplyFor(null)}
        title={t('guest.applyTitle', { course: applyFor?.name ?? '' })}
        footer={
          <Button onClick={send} loading={sending}>
            {t('guest.send')}
          </Button>
        }
      >
        <Field label={t('guest.comment')} hint={t('guest.commentHint')}>
          <Textarea rows={3} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} />
        </Field>
      </Dialog>
    </div>
  );
}
