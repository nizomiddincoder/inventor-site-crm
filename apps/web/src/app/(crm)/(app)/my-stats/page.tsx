'use client';

import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { TeacherStatsView } from '@/components/teacher-stats/teacher-stats-view';

/** The signed-in teacher's own salary and KPIs. */
export default function MyStatsPage() {
  const { t } = useI18n();
  return (
    <div>
      <PageHeader title={t('nav.myStats')} description={t('tstats.myHint')} />
      <TeacherStatsView path="/teacher-stats/me" />
    </div>
  );
}
