'use client';

import { useEffect, useState } from 'react';
import type { Tariff } from '@/components/billing/plan-card';

export interface SignupInfo {
  enabled: boolean;
  trialDays: number;
  /** Sign-up asks for a 6-digit code sent by email. */
  emailVerification: boolean;
  /** Public tariff list (landing pricing, register). */
  tariffs: Tariff[];
  loaded: boolean;
}

const DEFAULT_INFO: SignupInfo = { enabled: true, trialDays: 7, emailVerification: false, tariffs: [], loaded: false };

/** Public sign-up settings from the API (SIGNUP_ENABLED, TRIAL_DAYS). */
export function useSignupInfo(): SignupInfo {
  const [info, setInfo] = useState<SignupInfo>(DEFAULT_INFO);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/signup-info', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && json?.data) setInfo({ ...DEFAULT_INFO, ...json.data, loaded: true });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return info;
}

/** Whole days left until `trialEndsAt` (0 = ends today), or null when not on a demo. */
export function trialDaysLeft(planStatus?: string, trialEndsAt?: string | null, now = Date.now()): number | null {
  if (planStatus !== 'TRIAL' || !trialEndsAt) return null;
  const ms = new Date(trialEndsAt).getTime() - now;
  if (Number.isNaN(ms)) return null;
  const DAY = 24 * 60 * 60 * 1000;
  return ms < DAY ? 0 : Math.ceil(ms / DAY);
}
