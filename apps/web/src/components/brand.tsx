'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export interface Brand {
  name: string | null;
  logoUrl: string | null;
}

const KEY = 'app_brand_v1';

/**
 * The centre this program belongs to: its own name and logo (Settings → Organization).
 * Before anyone signs in the public sign-in pages ask the server for them; the last
 * answer is kept so the page does not flash.
 */
export function useBrand(): Brand {
  const { user } = useAuth();
  const org = user?.organization;
  const [saved, setSaved] = useState<Brand>({ name: null, logoUrl: null });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) setSaved(JSON.parse(raw) as Brand);
    } catch {
      /* no storage: nothing to restore */
    }
  }, []);

  useEffect(() => {
    const keep = (b: Brand) => {
      setSaved(b);
      try {
        localStorage.setItem(KEY, JSON.stringify(b));
      } catch {
        /* ignore */
      }
    };
    if (org) keep({ name: org.name, logoUrl: org.logoUrl ?? null });
    else api.get<Brand>('/auth/brand').then((r) => keep(r.data)).catch(() => undefined);
  }, [org?.name, org?.logoUrl, !!org]); // eslint-disable-line react-hooks/exhaustive-deps

  return org ? { name: org.name, logoUrl: org.logoUrl ?? null } : saved;
}

/** The centre's logo, or its first letter on the brand colour when it has none. */
export function BrandMark({ name, logoUrl, className }: Brand & { className?: string }) {
  if (logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt={name ?? ''} className={clsx('shrink-0 bg-card object-contain p-0.5', className)} />;
  }
  return (
    <span className={clsx('flex shrink-0 items-center justify-center bg-primary text-lg font-extrabold text-primary-fg', className)}>
      {(name ?? '').trim().charAt(0).toUpperCase() || '•'}
    </span>
  );
}
