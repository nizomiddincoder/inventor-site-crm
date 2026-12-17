'use client';

import { useState } from 'react';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { qs } from '@/lib/hooks';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Card, CardHeader, EmptyState, ErrorState, Input, Skeleton } from '@/components/ui';
import { Table, Td, Th, Tr } from '@/components/table';

/** Marketing report (Admin, Rahbar): channels, UTM, courses, operators, NPS, daily leads. */
interface Report {
  totals: { leads: number; enrolled: number; lost: number; conversion: number; slaMissed: number };
  channels: { source: string; leads: number; enrolled: number; conversion: number }[];
  utm: { source: string | null; campaign: string | null; leads: number; enrolled: number; conversion: number }[];
  courses: { courseId: string | null; name: string | null; leads: number; enrolled: number; conversion: number }[];
  operators: { userId: string | null; name: string | null; leads: number; enrolled: number; lost: number; conversion: number; slaMissed: number; avgFirstResponseMin: number | null }[];
  daily: { day: string; leads: number }[];
  nps: { score: number | null; answers: number; invited: number; promoters: number; passives: number; detractors: number; courses: { courseId: string; name: string; answers: number; score: number | null }[] };
  conversations: { channel: string; count: number }[];
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

function Bar({ value, max }: { value: number; max: number }) {
  return (
    <div className="h-2 w-full min-w-[80px] overflow-hidden rounded-full bg-gray-100">
      <div className="h-full rounded-full bg-primary" style={{ width: `${max ? Math.max(2, (value / max) * 100) : 0}%` }} />
    </div>
  );
}

function minutes(m: number | null): string {
  if (m === null) return '—';
  if (m < 60) return `${m} daq`;
  if (m < 1440) return `${Math.round(m / 6) / 10} soat`;
  return `${Math.round(m / 144) / 10} kun`;
}

export default function MarketingPage() {
  const { t } = useI18n();
  const [from, setFrom] = useState(() => iso(new Date(Date.now() - 29 * 86400_000)));
  const [to, setTo] = useState(() => iso(new Date()));
  const { data, loading, error, refetch } = useApiQuery<Report>(`/marketing/report${qs({ from, to })}`, [from, to]);

  const maxDaily = Math.max(1, ...(data?.daily.map((d) => d.leads) ?? [1]));
  const maxChannel = Math.max(1, ...(data?.channels.map((c) => c.leads) ?? [1]));
  const maxCourse = Math.max(1, ...(data?.courses.map((c) => c.leads) ?? [1]));

  return (
    <div>
      <PageHeader
        title={t('mk.title')}
        description={t('mk.subtitle')}
        actions={
          <div className="flex items-center gap-2">
            <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label={t('mk.from')} />
            <span className="text-gray-400">—</span>
            <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label={t('mk.to')} />
          </div>
        }
      />
      {error ? <ErrorState message={error} onRetry={refetch} /> : null}
      {loading && !data ? (
        <div className="grid gap-4 md:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : !data ? null : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {[
              [t('mk.leads'), data.totals.leads],
              [t('mk.enrolled'), data.totals.enrolled],
              [t('mk.conversion'), `${data.totals.conversion}%`],
              [t('mk.slaMissed'), data.totals.slaMissed],
              ['NPS', data.nps.score ?? '—'],
            ].map(([label, value]) => (
              <Card key={String(label)} className="p-4">
                <p className="text-xs text-gray-500">{label}</p>
                <p className="mt-1 text-2xl font-bold text-gray-900">{value}</p>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader title={t('mk.daily')} />
            {data.daily.length ? (
              <div className="flex h-40 items-end gap-1 px-5 pb-5" role="img" aria-label={t('mk.daily')}>
                {data.daily.map((d) => (
                  <div key={d.day} className="group relative flex-1">
                    <div className="w-full rounded-t bg-primary/80 group-hover:bg-primary" style={{ height: `${(d.leads / maxDaily) * 140}px` }} />
                    <span className="pointer-events-none absolute -top-6 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-gray-900 px-1.5 py-0.5 text-[10px] text-white group-hover:block">
                      {d.day.slice(5)}: {d.leads}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title={t('mk.noData')} />
            )}
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title={t('mk.channels')} />
              <Table>
                <thead>
                  <tr>
                    <Th>{t('mk.channel')}</Th>
                    <Th>{t('mk.leads')}</Th>
                    <Th>{t('mk.enrolled')}</Th>
                    <Th>{t('mk.conversion')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.channels.map((c) => (
                    <Tr key={c.source}>
                      <Td>
                        <p className="font-medium">{t(`mk.source.${c.source}`)}</p>
                        <Bar value={c.leads} max={maxChannel} />
                      </Td>
                      <Td>{c.leads}</Td>
                      <Td>{c.enrolled}</Td>
                      <Td>{c.conversion}%</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Card>
            <Card>
              <CardHeader title={t('mk.courses')} />
              <Table>
                <thead>
                  <tr>
                    <Th>{t('mk.course')}</Th>
                    <Th>{t('mk.leads')}</Th>
                    <Th>{t('mk.enrolled')}</Th>
                    <Th>{t('mk.conversion')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.courses.map((c) => (
                    <Tr key={c.courseId ?? 'none'}>
                      <Td>
                        <p className="font-medium">{c.name ?? t('mk.noCourse')}</p>
                        <Bar value={c.leads} max={maxCourse} />
                      </Td>
                      <Td>{c.leads}</Td>
                      <Td>{c.enrolled}</Td>
                      <Td>{c.conversion}%</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          </div>

          <Card>
            <CardHeader title={t('mk.operators')} subtitle={t('mk.operatorsHint')} />
            <Table>
              <thead>
                <tr>
                  <Th>{t('mk.operator')}</Th>
                  <Th>{t('mk.leads')}</Th>
                  <Th>{t('mk.enrolled')}</Th>
                  <Th>{t('mk.lost')}</Th>
                  <Th>{t('mk.conversion')}</Th>
                  <Th>{t('mk.firstResponse')}</Th>
                  <Th>{t('mk.slaMissed')}</Th>
                </tr>
              </thead>
              <tbody>
                {data.operators.map((o) => (
                  <Tr key={o.userId ?? 'none'}>
                    <Td className="font-medium">{o.name ?? t('mk.unassigned')}</Td>
                    <Td>{o.leads}</Td>
                    <Td>{o.enrolled}</Td>
                    <Td>{o.lost}</Td>
                    <Td>{o.conversion}%</Td>
                    <Td>{minutes(o.avgFirstResponseMin)}</Td>
                    <Td>{o.slaMissed ? <Badge color="red">{o.slaMissed}</Badge> : 0}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title={t('mk.utm')} />
              {data.utm.length ? (
                <Table>
                  <thead>
                    <tr>
                      <Th>utm_source</Th>
                      <Th>utm_campaign</Th>
                      <Th>{t('mk.leads')}</Th>
                      <Th>{t('mk.conversion')}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.utm.map((u, i) => (
                      <Tr key={i}>
                        <Td>{u.source ?? '—'}</Td>
                        <Td>{u.campaign ?? '—'}</Td>
                        <Td>{u.leads}</Td>
                        <Td>{u.conversion}%</Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              ) : (
                <EmptyState title={t('mk.noUtm')} />
              )}
            </Card>
            <Card>
              <CardHeader title={t('mk.nps')} subtitle={t('mk.npsHint', { answers: data.nps.answers, invited: data.nps.invited })} />
              <div className="space-y-3 px-5 pb-5 text-sm">
                <div className="flex gap-2">
                  <Badge color="green">{t('mk.promoters')}: {data.nps.promoters}</Badge>
                  <Badge color="amber">{t('mk.passives')}: {data.nps.passives}</Badge>
                  <Badge color="red">{t('mk.detractors')}: {data.nps.detractors}</Badge>
                </div>
                {data.nps.courses.map((c) => (
                  <div key={c.courseId} className="flex items-center justify-between">
                    <span>{c.name}</span>
                    <span className="font-semibold">
                      {c.score ?? '—'} <span className="text-xs font-normal text-gray-400">({c.answers})</span>
                    </span>
                  </div>
                ))}
                {data.conversations.length ? (
                  <p className="pt-2 text-xs text-gray-500">
                    {t('mk.conversations')}: {data.conversations.map((c) => `${t(`inbox.ch.${c.channel}`)} ${c.count}`).join(' · ')}
                  </p>
                ) : null}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
