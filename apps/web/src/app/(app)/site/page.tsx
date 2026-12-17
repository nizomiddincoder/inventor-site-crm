'use client';

import Link from 'next/link';
import { AlertTriangle, CheckCircle2, ExternalLink, Inbox, MessageSquareQuote } from 'lucide-react';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, ButtonLink, Card, CardHeader, ErrorState, Skeleton } from '@/components/ui';
import { siteHref } from '@/components/site/site-ui';

interface Overview {
  siteUrl: string | null;
  isSiteOrg: boolean;
  counts: Record<'courses' | 'mentors' | 'posts' | 'testimonials' | 'gallery' | 'faqs' | 'websiteLeads30d', number>;
  pendingRevisions: number;
  pendingTestimonials: number;
  missing: { type: string; id: string | null; name: string; fields: string[] }[];
}

function fixHref(m: Overview['missing'][number]): string {
  switch (m.type) {
    case 'course':
      return `/site/courses/${m.id}`;
    case 'mentor':
      return `/site/mentors?edit=${m.id}`;
    case 'settings':
      return '/site/settings';
    case 'testimonials':
      return '/site/testimonials';
    case 'gallery':
      return '/site/gallery';
    default:
      return '/site';
  }
}

export default function SiteOverviewPage() {
  const { t } = useI18n();
  const { data, loading, error, refetch } = useApiQuery<Overview>('/site/overview');

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-28" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (error || !data) return <ErrorState message={error ?? t('common.none')} onRetry={refetch} />;

  const stats: [string, number, string][] = [
    ['site.count.courses', data.counts.courses, '/site/courses'],
    ['site.count.mentors', data.counts.mentors, '/site/mentors'],
    ['site.count.posts', data.counts.posts, '/site/posts'],
    ['site.count.testimonials', data.counts.testimonials, '/site/testimonials'],
    ['site.count.gallery', data.counts.gallery, '/site/gallery'],
    ['site.count.leads30d', data.counts.websiteLeads30d, '/leads'],
  ];

  return (
    <div>
      <PageHeader
        title={t('site.title')}
        description={t('site.subtitle')}
        actions={
          <ButtonLink href={siteHref(data.siteUrl, '/')} variant="outline">
            <ExternalLink className="h-4 w-4" /> {t('site.openSite')}
          </ButtonLink>
        }
      />

      {!data.isSiteOrg ? (
        <Card className="mb-4 border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">{t('site.notSiteOrg')}</Card>
      ) : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {stats.map(([key, n, href]) => (
          <Link key={key} href={href}>
            <Card className="p-4 transition-shadow hover:shadow-md">
              <p className="text-xs uppercase tracking-wide text-gray-400">{t(key)}</p>
              <p className="mt-1 text-2xl font-bold text-gray-900">{n}</p>
            </Card>
          </Link>
        ))}
      </div>

      {data.pendingRevisions > 0 || data.pendingTestimonials > 0 ? (
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {data.pendingRevisions > 0 ? (
            <Link href="/site/approvals">
              <Card className="flex items-center gap-3 border-sky-200 bg-sky-50 p-4 text-sm text-sky-900 hover:shadow-md">
                <Inbox className="h-5 w-5" /> {t('site.pendingRevisions', { n: data.pendingRevisions })}
              </Card>
            </Link>
          ) : null}
          {data.pendingTestimonials > 0 ? (
            <Link href="/site/testimonials?status=PENDING">
              <Card className="flex items-center gap-3 border-sky-200 bg-sky-50 p-4 text-sm text-sky-900 hover:shadow-md">
                <MessageSquareQuote className="h-5 w-5" /> {t('site.pendingTestimonials', { n: data.pendingTestimonials })}
              </Card>
            </Link>
          ) : null}
        </div>
      ) : null}

      <Card className="mt-4">
        <CardHeader title={t('site.missing.title')} subtitle={t('site.missing.hint')} />
        {data.missing.length === 0 ? (
          <p className="flex items-center gap-2 px-5 py-8 text-sm text-emerald-700">
            <CheckCircle2 className="h-5 w-5" /> {t('site.missing.none')}
          </p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {data.missing.map((m) => (
              <li key={`${m.type}-${m.id ?? m.name}`}>
                <Link href={fixHref(m)} className="flex flex-wrap items-center gap-3 px-5 py-3 hover:bg-gray-50">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
                  <span className="min-w-[180px] text-sm font-medium text-gray-900">
                    {m.type === 'course' || m.type === 'mentor' ? m.name : t(`site.missing.type.${m.type}`)}
                    {m.type === 'course' || m.type === 'mentor' ? <span className="ml-2 text-xs font-normal text-gray-400">{t(`site.missing.type.${m.type}`)}</span> : null}
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    {m.fields.map((f) => (
                      <Badge key={f} color="amber">
                        {t(`site.field.${f}`)}
                      </Badge>
                    ))}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
