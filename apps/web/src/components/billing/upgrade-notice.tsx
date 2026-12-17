'use client';

import { Lock } from 'lucide-react';
import { PLAN_FEATURE_LABELS, type PlanFeature } from '@edu-crm/shared';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { ButtonLink, Card } from '@/components/ui';

/** Shown instead of a page whose feature is not in the centre's tariff. */
export function UpgradeNotice({ feature }: { feature: PlanFeature }) {
  const { t, lang } = useI18n();
  const { can } = useAuth();
  return (
    <Card className="mx-auto mt-10 max-w-lg p-8 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
        <Lock className="h-7 w-7" />
      </div>
      <h2 className="text-lg font-semibold text-gray-900">{t('upgrade.title')}</h2>
      <p className="mt-2 text-sm text-gray-500">
        {t('upgrade.text', { feature: PLAN_FEATURE_LABELS[feature]?.[lang] ?? feature })}
      </p>
      {can('billing.manage') ? (
        <ButtonLink href="/billing" variant="primary" className="mt-6">
          {t('upgrade.cta')}
        </ButtonLink>
      ) : null}
    </Card>
  );
}
