'use client';

import Link from 'next/link';
import { Eye, EyeOff } from 'lucide-react';
import { SITE_CATEGORY_LABELS, formatCurrency, type SiteCategory } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Card, EmptyState, ErrorState, TableSkeleton } from '@/components/ui';
import { Table, Td, Th, Tr } from '@/components/table';
import { SITE_STATUS_COLOR } from '@/components/site/site-ui';

interface SiteCourseRow {
  id: string;
  name: string;
  slug: string | null;
  status: string;
  price: number;
  showPrice: boolean;
  siteCategory: string | null;
  siteStatus: 'OPEN' | 'CLOSED' | 'SOON';
  showOnSite: boolean;
  modulesCount: number;
  topicsCount: number;
  mentorsCount: number;
  missing: string[];
}

export default function SiteCoursesPage() {
  const { t, lang } = useI18n();
  const { data, loading, error, refetch } = useApiQuery<SiteCourseRow[]>('/site/courses');
  const catLabel = (c: string | null) => (c ? SITE_CATEGORY_LABELS[c as SiteCategory]?.[lang === 'ru' ? 'ru' : 'uz'] ?? c : '—');

  return (
    <div>
      <PageHeader title={t('site.courses.title')} description={t('site.courses.hint')} />
      {error ? <ErrorState message={error} onRetry={refetch} /> : null}
      <Card>
        {loading && !data ? (
          <TableSkeleton rows={8} cols={6} />
        ) : !data || data.length === 0 ? (
          <EmptyState title={t('site.courses.empty')} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t('site.courses.col.course')}</Th>
                <Th>{t('site.courses.col.category')}</Th>
                <Th>{t('site.courses.col.status')}</Th>
                <Th>{t('site.courses.col.price')}</Th>
                <Th>{t('site.courses.col.program')}</Th>
                <Th>{t('site.courses.col.missing')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.map((c) => (
                <Tr key={c.id}>
                  <Td>
                    <Link href={`/site/courses/${c.id}`} className="flex items-center gap-2 font-medium text-gray-900 hover:text-brand-600">
                      {c.showOnSite ? <Eye className="h-4 w-4 text-emerald-600" /> : <EyeOff className="h-4 w-4 text-gray-300" />}
                      {c.name}
                    </Link>
                    <p className="ml-6 text-xs text-gray-400">{c.slug ? `/kurslar/${c.slug}` : t('site.courses.noSlug')}</p>
                  </Td>
                  <Td>{catLabel(c.siteCategory)}</Td>
                  <Td>
                    <Badge color={SITE_STATUS_COLOR[c.siteStatus]}>{t(`site.siteStatus.${c.siteStatus}`)}</Badge>
                  </Td>
                  <Td>{c.showPrice && c.price > 0 ? formatCurrency(c.price) : <span className="text-gray-400">{t('site.courses.priceHidden')}</span>}</Td>
                  <Td>
                    <span className="text-xs text-gray-600">
                      {t('site.courses.programStat', { m: c.modulesCount, n: c.topicsCount, k: c.mentorsCount })}
                    </span>
                  </Td>
                  <Td>
                    {c.missing.length === 0 ? (
                      <Badge color="green">{t('site.courses.complete')}</Badge>
                    ) : (
                      <span className="flex flex-wrap gap-1">
                        {c.missing.map((f) => (
                          <Badge key={f} color="amber">
                            {t(`site.field.${f}`)}
                          </Badge>
                        ))}
                      </span>
                    )}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
