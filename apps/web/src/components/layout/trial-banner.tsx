'use client';

import Link from 'next/link';
import { Clock } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { trialDaysLeft } from '@/lib/signup';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Thin bar above the page for the centre's Super admin: days left of the free
 * demo, or of a paid period ending within 7 days — with a link to Billing.
 */
export function TrialBanner() {
  const { user, can } = useAuth();
  const { t } = useI18n();
  const org = user?.organization;
  if (!org || !can('billing.manage') || org.accessBlocked || user?.tariffsEnabled === false) return null;

  let label: string | null = null;
  let hint = '';
  let days: number | null = trialDaysLeft(org.planStatus, org.trialEndsAt);
  if (days !== null) {
    label = days === 0 ? t('trial.lastDay') : t('trial.daysLeft', { n: days });
    hint = t('trial.hint');
  } else if (org.planStatus === 'ACTIVE' && org.subscriptionEndsAt) {
    const ms = new Date(org.subscriptionEndsAt).getTime() - Date.now();
    days = ms > 0 ? Math.ceil(ms / DAY) : 0;
    if (days <= 7) {
      label = days <= 1 ? t('sub.lastDay') : t('sub.daysLeft', { n: days });
      hint = t('sub.hint');
    }
  }
  if (!label || days === null) return null;
  const urgent = days <= 2;
  return (
    <div
      className={`mx-4 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-4 py-2 text-sm lg:mx-8 ${
        urgent ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-brand-200 bg-brand-50 text-brand-800'
      }`}
    >
      <span className="flex items-center gap-2 font-semibold">
        <Clock className="h-4 w-4" />
        {label}
      </span>
      <span className="text-xs opacity-80">{hint}</span>
      <Link href="/billing" className="ml-auto text-xs font-semibold underline underline-offset-2">
        {t('trial.billing')}
      </Link>
    </div>
  );
}
