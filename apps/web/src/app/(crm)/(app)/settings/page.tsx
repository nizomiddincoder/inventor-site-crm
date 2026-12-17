'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';

export default function SettingsIndex() {
  const router = useRouter();
  const { can } = useAuth();
  useEffect(() => {
    router.replace(can('settings.manage') ? '/settings/organization' : '/settings/account');
  }, [router, can]);
  return null;
}
