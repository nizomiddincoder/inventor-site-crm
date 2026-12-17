'use client';

import { useState } from 'react';
import { CalendarDays, CircleHelp, Download, Percent } from 'lucide-react';
import { toDateInput } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { downloadCsv } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { PageTitle } from '@/components/layout/page-header';
import { Badge, Button, Card, CardHeader, ErrorState, Skeleton } from '@/components/ui';
import { Table, Td, Th, Tr } from '@/components/table';
import { TabsList } from '@/components/tabs';
import { GroupAttendanceBars } from '@/components/charts';
import { FinanceReport } from '@/components/reports/finance-report';
import { PayrollReport } from '@/components/reports/payroll-report';
import { LeadFunnel } from '@/components/reports/lead-funnel';
import { SOURCE_ICON, STAGE_ICON, StageChip, stageSurface } from '@/components/dashboard/lead-overview';
import { LEAD_STAGE_HEX } from '@/lib/constants';
import { useAuth } from '@/lib/auth';
import { FitText } from '@/components/fit-text';

type ReportTab = 'revenue' | 'accounting' | 'leads' | 'attendance' | 'debts' | 'teachers';

interface LeadsReport {
  total: number;
  conversionRate: number;
  journey: { key: string; count: number }[];
  lost: number;
  revenue: number | null;
  funnel: { status: string; count: number }[];
  bySource: { source: string; count: number }[];
}
interface AttendanceReport {
  overall: number;
  byGroup: { id: string; name: string; total: number; percentage: number }[];
  students: { id: string; name: string; total: number; percentage: number }[];
}
interface DebtsReport {
  totalDebt: number;
  debtorsCount: number;
  topDebtors: { studentId: string; studentName: string; phone: string; course?: string; debt: number }[];
}
interface TeachersReport {
  teachers: { id: string; name: string; specialization?: string | null; groupsCount: number; studentsCount: number; completedLessons: number }[];
}

const COURSE_COLORS = ['rgb(var(--c-brand-500))', '#4f9eab', '#8b7cc8', '#cf9a45', '#c9759f', '#4a9d7f', '#d4686a'];
/** One part of a whole as its own tile: what it is, how many, and its share. */
function ShareRow({ color, icon: Icon, label, count, total }: { color: string; icon: typeof CircleHelp; label: string; count: number; total: number }) {
  const share = total ? Math.round((count / total) * 100) : 0;
  return (
    <li className="flex items-center gap-3 rounded-2xl border bg-card/80 py-2 pl-2.5 pr-4" style={stageSurface(color)}>
      <StageChip color={color}>
        <Icon className="h-4 w-4" />
      </StageChip>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-bold text-gray-900">{label}</p>
        <div className="mt-1.5 flex items-center gap-2">
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
            <span className="block h-full rounded-full" style={{ width: `${share}%`, backgroundColor: color }} />
          </span>
          <span className="w-9 shrink-0 text-right text-xs font-bold tabular-nums text-gray-700">{share}%</span>
        </div>
      </div>
      <span className="w-12 shrink-0 text-right text-3xl font-bold leading-none tabular-nums text-gray-900">{count}</span>
    </li>
  );
}

export default function ReportsPage() {
  const { can, user } = useAuth();
  // the Rahbar follows money and leads; the daily teaching reports are the Admin's
  const owner = user?.role === 'ORG_ADMIN';
  const { t, tEnum } = useI18n();
  const [tab, setTab] = useState<ReportTab>('revenue');
  // salaries are for those who may see them; these two tabs build their own toolbar
  const accounting = can('teachers.salary') && can('expenses.read');
  const ownToolbar = tab === 'revenue' || tab === 'accounting';
  const now = new Date();
  const [from, setFrom] = useState(toDateInput(new Date(now.getFullYear(), now.getMonth() - 1, now.getDate())));
  const [to, setTo] = useState(toDateInput(now));

  const range = `from=${new Date(from).toISOString()}&to=${new Date(to).toISOString()}`;

  const leads = useApiQuery<LeadsReport>(tab === 'leads' ? `/reports/leads?${range}` : null, [tab, range]);
  const attendance = useApiQuery<AttendanceReport>(tab === 'attendance' ? `/reports/attendance?${range}` : null, [tab, range]);
  const debts = useApiQuery<DebtsReport>(tab === 'debts' ? '/reports/debts' : null, [tab]);
  const teachers = useApiQuery<TeachersReport>(tab === 'teachers' ? `/reports/teachers?${range}` : null, [tab, range]);

  const loading = leads.loading || attendance.loading || debts.loading || teachers.loading;
  const activeError = leads.error || attendance.error || debts.error || teachers.error;

  const sections = (
    <TabsList
      tabs={[
        { key: 'revenue', label: t('fin.tab') },
        ...(accounting ? [{ key: 'accounting', label: t('acc.tab') }] : []),
        { key: 'leads', label: t('reports.tab.leads') },
        ...(owner
          ? []
          : [
              { key: 'attendance', label: t('reports.tab.attendance') },
              { key: 'debts', label: t('reports.tab.debts') },
              { key: 'teachers', label: t('reports.tab.teachers') },
            ]),
      ]}
      className={ownToolbar ? '[&>button]:px-2.5 xl:[&>button]:px-3 2xl:[&>button]:px-5' : ''}
      active={tab}
      onChange={(key) => setTab(key as ReportTab)}
    />
  );

  return (
    <div>
      <PageTitle title={t('reports.title')} description={t('reports.subtitle')} />

      {/* one row: the report's tabs, and the period it covers; finance and accounting build their own with the same tabs */}
      <div className={ownToolbar ? 'hidden' : 'mb-4 mt-3 flex flex-wrap items-center justify-between gap-3 md:mt-0'}>
        {sections}
        <div className="flex flex-wrap items-center gap-2">
          {/* debts are as of today, so they have no period */}
          {tab === 'debts' ? null : (
            <div className="flex h-10 items-center gap-1.5 rounded-xl border border-gray-200 bg-card pl-3 pr-1.5 text-[13px]">
              <CalendarDays className="h-4 w-4 shrink-0 text-brand-600" />
              <label className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-gray-500">{t('rep.from')}</span>
                <input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="w-[8.25rem] bg-transparent text-gray-900 outline-none" />
              </label>
              <span aria-hidden className="text-gray-300">—</span>
              <label className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-gray-500">{t('rep.to')}</span>
                <input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} className="w-[8.25rem] bg-transparent text-gray-900 outline-none" />
              </label>
            </div>
          )}
          {can('data.export') ? (
            <Button variant="outline" onClick={() => void downloadCsv(`/reports/${tab}?${tab === 'debts' ? '' : range}&format=csv`, `${tab}-report`)}>
              <Download className="h-4 w-4" /> {t('common.exportCsv')}
            </Button>
          ) : null}
        </div>
      </div>

      {loading && !leads.data && !attendance.data && !debts.data && !teachers.data ? (
        <div className="space-y-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-80" />
        </div>
      ) : activeError ? (
        <Card><ErrorState message={activeError} /></Card>
      ) : null}

      {tab === 'revenue' ? <FinanceReport sections={sections} /> : null}
      {tab === 'accounting' ? <PayrollReport sections={sections} /> : null}

      {tab === 'leads' && leads.data ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              ...leads.data.funnel.slice(0, 3).map((f) => ({ key: f.status, color: LEAD_STAGE_HEX[f.status]!, icon: STAGE_ICON[f.status]!, label: tEnum('leadStatus', f.status), value: String(f.count) })),
              { key: 'conversion', color: '#4a9d7f', icon: Percent, label: t('reports.conversion'), value: `${leads.data.conversionRate}%` },
            ].map((s) => (
              <div key={s.key} className="flex items-center gap-4 rounded-3xl border bg-card/80 px-5 py-4 shadow-card backdrop-blur-xl" style={stageSurface(s.color)}>
                <StageChip color={s.color}>
                  <s.icon className="h-5 w-5" />
                </StageChip>
                {/* the name beside its icon, the figure at the far end */}
                <p className="min-w-0 flex-1 truncate text-lg font-bold text-gray-900">{s.label}</p>
                <FitText min={18} className="max-w-[60%] shrink-0 text-right text-5xl font-extrabold leading-none tracking-tight tabular-nums text-gray-900">{s.value}</FitText>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <LeadFunnel steps={leads.data.journey} lost={leads.data.lost} revenue={leads.data.revenue} />
            <Card>
              <CardHeader title={t('reports.sources')} subtitle={t('reports.sourcesHint')} />
              {leads.data.bySource.length === 0 ? (
                <p className="py-8 text-center text-sm text-gray-400">{t('reports.noData')}</p>
              ) : (
                <ul className="space-y-2 p-4">
                  {leads.data.bySource.map((s, index) => (
                    <ShareRow
                      key={s.source}
                      color={COURSE_COLORS[index % COURSE_COLORS.length]!}
                      icon={SOURCE_ICON[s.source] ?? CircleHelp}
                      label={tEnum('leadSource', s.source)}
                      count={s.count}
                      total={leads.data!.total}
                    />
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      ) : null}

      {tab === 'attendance' && attendance.data ? (
        <div className="space-y-4">
          <Card className="p-5">
            <p className="text-xs uppercase tracking-wide text-gray-400">{t('reports.overallAttendance')}</p>
            <p className="mt-1 text-2xl font-bold text-brand-600">{attendance.data.overall}%</p>
          </Card>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title={t('reports.byGroup')} />
              <div className="p-4">
                {attendance.data.byGroup.length ? <GroupAttendanceBars data={attendance.data.byGroup} /> : <p className="py-8 text-center text-sm text-gray-400">{t('reports.noData')}</p>}
              </div>
            </Card>
            <Card>
              <CardHeader title={t('reports.lowestStudents')} subtitle={t('reports.lowestHint')} />
              {attendance.data.students.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-gray-400">{t('reports.noData')}</p>
              ) : (
                <Table compact>
                  <thead><tr><Th>{t('students.col.name')}</Th><Th align="center">{t('students.stat.totalLessons')}</Th><Th align="right">{t('nav.attendance')}</Th></tr></thead>
                  <tbody>
                    {attendance.data.students.slice(0, 10).map((s) => (
                      <Tr key={s.id}>
                        <Td>{s.name}</Td>
                        <Td align="center">{s.total}</Td>
                        <Td align="right">
                          <Badge color={s.percentage >= 80 ? 'green' : s.percentage >= 60 ? 'amber' : 'red'}>{s.percentage}%</Badge>
                        </Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          </div>
        </div>
      ) : null}

      {tab === 'debts' && debts.data ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Card className="p-5">
              <p className="text-xs uppercase tracking-wide text-gray-400">{t('debts.totalDebt')}</p>
              <p className="mt-1 text-xl font-bold text-red-600">{new Intl.NumberFormat('ru-RU').format(debts.data.totalDebt).replace(/\u00a0/g, ' ')} so&apos;m</p>
            </Card>
            <Card className="p-5">
              <p className="text-xs uppercase tracking-wide text-gray-400">{t('reports.debtors')}</p>
              <p className="mt-1 text-xl font-bold text-gray-900">{debts.data.debtorsCount}</p>
            </Card>
          </div>
          <Card>
            <CardHeader title={t('reports.topDebtors')} />
            {debts.data.topDebtors.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-gray-400">{t('reports.noDebts')}</p>
            ) : (
              <Table compact>
                <thead><tr><Th>{t('debts.col.student')}</Th><Th>{t('debts.col.course')}</Th><Th align="right">{t('debts.col.debt')}</Th></tr></thead>
                <tbody>
                  {debts.data.topDebtors.map((d) => (
                    <Tr key={d.studentId}>
                      <Td>{d.studentName}<span className="block text-xs text-gray-400">{d.phone}</span></Td>
                      <Td className="text-gray-500">{d.course ?? '—'}</Td>
                      <Td align="right" className="font-semibold text-red-600">{new Intl.NumberFormat('ru-RU').format(d.debt).replace(/\u00a0/g, ' ')} so&apos;m</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
      ) : null}

      {tab === 'teachers' && teachers.data ? (
        <Card>
          <CardHeader title={t('reports.teacherWorkload')} />
          <Table>
            <thead>
              <tr><Th>{t('teachers.col.teacher')}</Th><Th>{t('teachers.col.specialization')}</Th><Th align="center">{t('teachers.col.groups')}</Th><Th align="center">{t('teachers.detail.students')}</Th><Th align="center">{t('reports.lessonsCompleted')}</Th></tr>
            </thead>
            <tbody>
              {teachers.data.teachers.map((tt) => (
                <Tr key={tt.id}>
                  <Td className="font-medium text-gray-900">{tt.name}</Td>
                  <Td className="text-gray-500">{tt.specialization ?? '—'}</Td>
                  <Td align="center">{tt.groupsCount}</Td>
                  <Td align="center">{tt.studentsCount}</Td>
                  <Td align="center">{tt.completedLessons}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ) : null}
    </div>
  );
}
