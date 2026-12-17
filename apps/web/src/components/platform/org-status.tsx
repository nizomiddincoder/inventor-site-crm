'use client';

import { formatDate } from '@edu-crm/shared';
import { useI18n } from '@/lib/i18n';
import { Badge } from '@/components/ui';

export interface OrgRow {
  id: string;
  name: string;
  slug: string;
  phone: string | null;
  planStatus: 'ACTIVE' | 'TRIAL' | 'SUSPENDED';
  tariff: { id: string; code: string; name: string } | null;
  endsAt: string | null;
  daysLeft: number | null;
  lifetime: boolean;
  accessBlocked: string | null;
  createdAt: string;
  lastActivityAt: string | null;
  owner: { fullName: string; email: string; phone: string | null } | null;
  usersCount: number;
  studentsCount: number;
  groupsCount: number;
  pendingPayments: number;
}

/** Status badge shared by the list and the centre page. */
export function OrgStatusBadge({ o }: { o: Pick<OrgRow, 'planStatus' | 'accessBlocked' | 'daysLeft' | 'lifetime' | 'endsAt'> }) {
  const { t } = useI18n();
  const color = o.planStatus === 'SUSPENDED' || o.accessBlocked ? 'red' : o.planStatus === 'TRIAL' ? 'blue' : 'green';
  const label =
    o.planStatus === 'SUSPENDED'
      ? t('platform.status.SUSPENDED')
      : o.accessBlocked
        ? o.planStatus === 'TRIAL'
          ? t('platform.trialEnded')
          : t('billing.expired')
        : t(`platform.status.${o.planStatus}`);
  return (
    <div>
      <Badge color={color}>{label}</Badge>
      <p className="mt-1 text-xs text-gray-500">
        {o.lifetime
          ? t('billing.lifetime')
          : o.endsAt
            ? `${formatDate(o.endsAt)}${o.daysLeft !== null && o.daysLeft >= 0 && !o.accessBlocked ? ` · ${t('padm.daysLeft', { n: o.daysLeft })}` : ''}`
            : null}
      </p>
    </div>
  );
}

