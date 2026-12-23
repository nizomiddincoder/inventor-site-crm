'use client';

import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { TabsList } from '@/components/tabs';

type SettingsTab = 'account' | 'organization' | 'branches' | 'rooms' | 'telegram' | 'ai' | 'integrations' | 'users';

/** Top-level Settings navigation; tabs the user may not open are hidden. */
export function SettingsTabs({ active, className = 'mb-4' }: { active: SettingsTab; className?: string }) {
  const router = useRouter();
  const { can } = useAuth();
  const { t } = useI18n();

  const tabs = [
    { key: 'account', label: t('settings.tab.account') },
    ...(can('settings.manage')
      ? [
          { key: 'organization', label: t('settings.tab.org') },
          { key: 'branches', label: t('settings.tab.branches') },
          { key: 'rooms', label: t('settings.tab.rooms') },
          { key: 'telegram', label: t('settings.tab.telegram') },
          { key: 'ai', label: t('settings.tab.ai') },
          { key: 'integrations', label: t('settings.tab.integrations') },
        ]
      : []),
    ...(can('users.manage') ? [{ key: 'users', label: t('settings.tab.users') }] : []),
  ];

  return (
    <TabsList
      tabs={tabs}
      active={active}
      onChange={(key) => {
        if (key !== active) router.push(`/settings/${key}`);
      }}
      className={className}
    />
  );
}
