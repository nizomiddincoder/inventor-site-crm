'use client';

import type { ReactNode } from 'react';
import { Check, Sparkles } from 'lucide-react';
import { ALL_PLAN_FEATURES, PLAN_FEATURE_LABELS, formatNumber, type PlanFeature } from '@edu-crm/shared';
import { useI18n } from '@/lib/i18n';

export interface Tariff {
  id: string;
  code: string;
  name: string;
  description: string | null;
  priceMonthly: number;
  yearlyPaidMonths: number;
  priceLifetime: number | null;
  maxStudents: number | null;
  maxBranches: number | null;
  maxUsers: number | null;
  features: string[];
  highlighted: boolean;
  isActive: boolean;
  position: number;
}

/** "Up to 100 students" etc. */
export function limitLines(t: Tariff, tr: (k: string, v?: Record<string, string | number>) => string): string[] {
  return [
    t.maxStudents ? tr('billing.limit.students', { n: formatNumber(t.maxStudents) }) : tr('billing.limit.studentsInf'),
    t.maxBranches ? tr('billing.limit.branches', { n: t.maxBranches }) : tr('billing.limit.branchesInf'),
    t.maxUsers ? tr('billing.limit.users', { n: t.maxUsers }) : tr('billing.limit.usersInf'),
  ];
}

/** Pricing card used on the landing page and in Billing. */
export function PlanCard({
  tariff,
  action,
  current,
  compact,
}: {
  tariff: Tariff;
  action?: ReactNode;
  current?: boolean;
  compact?: boolean;
}) {
  const { t, lang } = useI18n();
  const l = lang;
  const free = 12 - tariff.yearlyPaidMonths;
  return (
    <div
      className={`relative flex flex-col rounded-2xl border bg-card p-6 ${
        tariff.highlighted ? 'border-brand-400 shadow-lg ring-1 ring-brand-300' : 'border-gray-200'
      } ${current ? 'ring-2 ring-emerald-400' : ''}`}
    >
      {tariff.highlighted ? (
        <span className="absolute -top-3 left-6 inline-flex items-center gap-1 rounded-md bg-primary px-3 py-0.5 text-xs font-semibold text-primary-fg">
          <Sparkles className="h-3 w-3" /> {t('billing.popular')}
        </span>
      ) : null}
      <h3 className="text-lg font-semibold text-gray-900">{tariff.name}</h3>
      {tariff.description ? <p className="mt-1 min-h-[2.5rem] text-sm text-gray-500">{tariff.description}</p> : null}
      <p className="mt-4 flex items-baseline gap-1">
        <span className="text-3xl font-bold text-gray-900">{formatNumber(tariff.priceMonthly)}</span>
        <span className="text-sm text-gray-500">{t('billing.month')}</span>
      </p>
      {free > 0 ? <p className="mt-1 text-xs font-medium text-emerald-600">{t('billing.yearly', { n: free })}</p> : null}
      {tariff.priceLifetime ? (
        <p className="mt-0.5 text-xs text-gray-500">{t('billing.lifetimePrice', { p: formatNumber(tariff.priceLifetime) })}</p>
      ) : null}
      <ul className="mt-5 space-y-2 text-sm">
        {limitLines(tariff, t).map((line) => (
          <li key={line} className="flex gap-2 font-medium text-gray-800">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
            {line}
          </li>
        ))}
        {!compact ? (
          <li className="flex gap-2 text-gray-700">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
            {t('billing.base')}
          </li>
        ) : null}
        {ALL_PLAN_FEATURES.filter((f) => tariff.features.includes(f)).map((f: PlanFeature) => (
          <li key={f} className="flex gap-2 text-gray-700">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
            {PLAN_FEATURE_LABELS[f][l]}
          </li>
        ))}
      </ul>
      {action ? <div className="mt-auto pt-6">{action}</div> : null}
    </div>
  );
}
