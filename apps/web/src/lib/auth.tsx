'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { AuthUser } from '@edu-crm/shared';
import type { Permission, PlanFeature } from '@edu-crm/shared';
import { api, isMfaChallenge, type MfaChallenge, type RegisterInput, type RegisterResult } from './api';
import { applyBrandColor } from './brand-theme';

interface AuthState {
  user: AuthUser | null;
  /** undefined = bootstrapping, null = logged out */
  status: 'loading' | 'authenticated' | 'unauthenticated';
  /** Resolves with a challenge when the account has two-factor on (finish with loginMfa), otherwise signs in. */
  login: (email: string, password: string, remember: boolean) => Promise<MfaChallenge | void>;
  /** Second sign-in step: the authenticator / recovery code. */
  loginMfa: (mfaToken: string, code: string) => Promise<void>;
  /** Sign in from a centre's Telegram bot (Mini App initData). */
  loginWithTelegram: (botId: string, initData: string) => Promise<void>;
  /** A session obtained elsewhere (e.g. confirmed in Telegram): keep it and go home. */
  acceptSession: (user: AuthUser) => void;
  /** Self-signup (new centre on a free demo), then signs in. */
  register: (input: RegisterInput) => Promise<RegisterResult>;
  /** Second sign-up step: the 6-digit code from the email. */
  verifyRegistration: (verificationId: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
  can: (permission: Permission) => boolean;
  /** Is the feature in the centre's tariff? (demo / no tariff = everything) */
  hasFeature: (feature: PlanFeature) => boolean;
  /** Merge changed profile fields (e.g. after Settings → Account). */
  updateUser: (patch: Partial<Pick<AuthUser, 'fullName' | 'email' | 'avatarUrl'>>) => void;
  /** Merge changed organization fields (name, logo, brand colour) after Settings → Organization. */
  updateOrganization: (patch: Partial<NonNullable<AuthUser['organization']>>) => void;
}

/** Where a user lands after sign-in (and when a page is not allowed for their role). */
export function homePathFor(
  user: Pick<AuthUser, 'role' | 'permissions' | 'organization' | 'tariffsEnabled'> | null
): string {
  if (!user) return '/login';
  // Demo / subscription ended: the owner can only pay.
  if (user.organization?.accessBlocked && user.tariffsEnabled !== false && user.permissions.includes('billing.manage')) {
    return '/billing';
  }
  if (user.permissions.includes('portal.self')) return '/me';
  if (user.permissions.includes('portal.guest')) return '/guest';
  // Platform owner has no centre of its own — start on the list of centres.
  if (user.role === 'SUPER_ADMIN') return '/platform';
  if (user.permissions.includes('dashboard.read')) return '/dashboard';
  if (user.permissions.includes('schedule.read')) return '/schedule';
  return '/settings/account';
}

const AuthContext = createContext<AuthState>({
  user: null,
  status: 'loading',
  login: async () => undefined,
  loginMfa: async () => undefined,
  loginWithTelegram: async () => undefined,
  acceptSession: () => undefined,
  register: async () => ({ step: 'verify', verificationId: '', email: '', expiresInMinutes: 0 }),
  verifyRegistration: async () => undefined,
  logout: async () => undefined,
  can: () => false,
  hasFeature: () => true,
  updateUser: () => undefined,
  updateOrganization: () => undefined,
});

export function AuthProvider({
  children,
  initialUser = null,
}: {
  children: React.ReactNode;
  initialUser?: AuthUser | null;
}) {
  const [user, setUser] = useState<AuthUser | null>(initialUser);
  const [status, setStatus] = useState<AuthState['status']>(
    initialUser ? 'authenticated' : 'loading'
  );
  const router = useRouter();
  // A sign-in that finished while the session restore was still running wins over its result.
  const signedIn = useRef(false);

  useEffect(() => {
    if (initialUser) return;
    let cancelled = false;
    api.auth
      .bootstrap()
      .then((bootstrapped) => {
        if (cancelled || signedIn.current) return;
        setUser(bootstrapped);
        setStatus(bootstrapped ? 'authenticated' : 'unauthenticated');
      })
      .catch(() => {
        if (!cancelled && !signedIn.current) setStatus('unauthenticated');
      });
    return () => {
      cancelled = true;
    };
  }, [initialUser]);

  const login = useCallback(
    async (email: string, password: string, remember: boolean) => {
      const result = await api.auth.login(email, password, remember);
      if (isMfaChallenge(result)) return result;
      signedIn.current = true;
      setUser(result);
      setStatus('authenticated');
      router.replace(homePathFor(result));
    },
    [router]
  );

  const loginMfa = useCallback(
    async (mfaToken: string, code: string) => {
      const loggedIn = await api.auth.loginMfa(mfaToken, code);
      signedIn.current = true;
      setUser(loggedIn);
      setStatus('authenticated');
      router.replace(homePathFor(loggedIn));
    },
    [router]
  );

  const loginWithTelegram = useCallback(
    async (botId: string, initData: string) => {
      const loggedIn = await api.auth.telegramWebApp(botId, initData);
      signedIn.current = true;
      setUser(loggedIn);
      setStatus('authenticated');
      router.replace(homePathFor(loggedIn));
    },
    [router]
  );

  const acceptSession = useCallback(
    (loggedIn: AuthUser) => {
      signedIn.current = true;
      setUser(loggedIn);
      setStatus('authenticated');
      router.replace(homePathFor(loggedIn));
    },
    [router]
  );

  const register = useCallback(
    async (input: RegisterInput) => {
      const result = await api.auth.register(input);
      if (result.step === 'done') {
        setUser(result.user);
        setStatus('authenticated');
        router.replace(homePathFor(result.user));
      }
      return result;
    },
    [router]
  );

  const verifyRegistration = useCallback(
    async (verificationId: string, code: string) => {
      const result = await api.auth.verifyRegistration(verificationId, code);
      if (result.step === 'done') {
        setUser(result.user);
        setStatus('authenticated');
        router.replace(homePathFor(result.user));
      }
    },
    [router]
  );

  const logout = useCallback(async () => {
    await api.auth.logout();
    setUser(null);
    setStatus('unauthenticated');
    router.replace('/login');
  }, [router]);

  const can = useCallback(
    (permission: Permission) => Boolean(user?.permissions?.includes(permission)),
    [user]
  );

  const hasFeature = useCallback(
    (feature: PlanFeature) => {
      const features = user?.organization?.features;
      return !features || features.includes(feature);
    },
    [user]
  );

  const updateUser = useCallback(
    (patch: Partial<Pick<AuthUser, 'fullName' | 'email' | 'avatarUrl'>>) =>
      setUser((prev) => (prev ? { ...prev, ...patch } : prev)),
    []
  );

  const updateOrganization = useCallback(
    (patch: Partial<NonNullable<AuthUser['organization']>>) =>
      setUser((prev) => (prev?.organization ? { ...prev, organization: { ...prev.organization, ...patch } } : prev)),
    []
  );

  // The centre's brand colour follows the signed-in organization (cached for the login page / next load).
  const brandColor = user?.organization?.brandColor;
  const hasOrg = !!user?.organization;
  useEffect(() => {
    if (hasOrg) applyBrandColor(brandColor ?? null);
  }, [hasOrg, brandColor]);

  const value = useMemo(
    () => ({ user, status, login, loginMfa, loginWithTelegram, acceptSession, register, verifyRegistration, logout, can, hasFeature, updateUser, updateOrganization }),
    [user, status, login, loginMfa, loginWithTelegram, acceptSession, register, verifyRegistration, logout, can, hasFeature, updateUser, updateOrganization]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}

/** Redirects to /login when the session is not present. */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { status } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === 'unauthenticated') router.replace('/login');
  }, [status, router]);

  if (status !== 'authenticated') {
    return <FullPageLoader label="Loading your workspace…" />;
  }
  return <>{children}</>;
}

export function FullPageLoader({ label }: { label?: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-gray-50">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-500" />
      {label ? <p className="text-sm text-gray-500">{label}</p> : null}
    </div>
  );
}
