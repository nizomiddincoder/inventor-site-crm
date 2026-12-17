'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ACCESS_BLOCKED_KEY } from '@/lib/api';
import { homePathFor, useAuth } from '@/lib/auth';
import { Button, Field, Input } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { Lock, Mail, Send, ShieldCheck } from 'lucide-react';
import { TelegramLogin } from '@/components/auth/telegram-login';
import { AuthShell } from '@/components/auth/auth-shell';

export default function LoginPage() {
  const { login, loginMfa, user, status } = useAuth();
  // Two-factor: the password was accepted, the code is the second step.
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const { t, tMsg } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [viaTelegram, setViaTelegram] = useState(false);

  // Sent here because the demo ended / the centre was suspended (HTTP 402).
  useEffect(() => {
    try {
      const reason = window.sessionStorage.getItem(ACCESS_BLOCKED_KEY);
      if (reason) {
        window.sessionStorage.removeItem(ACCESS_BLOCKED_KEY);
        setError(tMsg(reason));
      }
    } catch {
      /* private mode */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Already signed in → go to dashboard
  if (status === 'authenticated' && user) {
    if (typeof window !== 'undefined') window.location.href = homePathFor(user);
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const result = await login(email.trim(), password, remember);
      if (result) {
        setMfaToken(result.mfaToken);
        setMfaCode('');
      }
    } catch (err) {
      setError(tMsg(err instanceof Error ? err.message : null) || t('login.error.generic'));
    } finally {
      setLoading(false);
    }
  };

  const submitMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaToken) return;
    setError(null);
    setLoading(true);
    try {
      await loginMfa(mfaToken, mfaCode.trim());
    } catch (err) {
      const message = err instanceof Error ? err.message : null;
      setError(tMsg(message) || t('login.error.generic'));
      // The 5-minute proof is gone: start over with the password.
      if (message?.startsWith('Sign-in expired')) setMfaToken(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
          <h2 className="text-center text-2xl font-bold tracking-tight text-gray-900">{t('login.welcome')}</h2>
          <p className="mt-1 text-center text-sm text-gray-600">{t('login.subtitle')}</p>

          {mfaToken ? (
            <form onSubmit={submitMfa} className="mt-8 space-y-4" noValidate>
              <div className="flex items-start gap-3 rounded-xl bg-brand-50 p-4 text-sm text-gray-700">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
                <div>
                  <p className="font-semibold text-gray-900">{t('login.mfa.title')}</p>
                  <p className="mt-1 text-gray-600">{t('login.mfa.hint')}</p>
                </div>
              </div>
              <Field label={t('sec.2fa.codeOrRecovery')} htmlFor="mfa" required>
                <Input
                  id="mfa"
                  autoFocus
                  inputMode="text"
                  autoComplete="one-time-code"
                  placeholder="123456"
                  className="text-center text-lg tracking-widest"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                />
              </Field>
              {error ? (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700" role="alert">
                  {error}
                </div>
              ) : null}
              <Button type="submit" size="lg" className="w-full" loading={loading} disabled={mfaCode.trim().length < 6}>
                {t('login.mfa.submit')}
              </Button>
              <button
                type="button"
                className="w-full text-center text-sm text-gray-500 hover:text-gray-800"
                onClick={() => {
                  setMfaToken(null);
                  setError(null);
                }}
              >
                ← {t('login.mfa.back')}
              </button>
            </form>
          ) : viaTelegram ? (
            <TelegramLogin onBack={() => setViaTelegram(false)} />
          ) : (
          <>
          <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
            <Field label={t('login.email')} htmlFor="email" required>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  id="email"
                  type="text"
                  autoComplete="username"
                  placeholder={t('login.loginPh')}
                  className="rounded-xl border-white/80 bg-card/80 pl-9 shadow-sm"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
            </Field>

            <Field label={t('login.password')} htmlFor="password" required>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className="rounded-xl border-white/80 bg-card/80 pl-9 shadow-sm"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
            </Field>

            <div className="flex items-center justify-between">
              <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-600">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                />
                {t('login.remember')}
              </label>
              <Link href="/forgot-password" className="text-sm font-medium text-brand-600 hover:text-brand-700">
                {t('login.forgot')}
              </Link>
            </div>

            {error ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700" role="alert">
                {error}
              </div>
            ) : null}

            <Button type="submit" size="lg" className="w-full" loading={loading}>
              {loading ? t('login.signingIn') : t('login.signIn')}
            </Button>
          </form>

          <div className="my-5 flex items-center gap-3 text-xs uppercase text-gray-400">
            <span className="h-px flex-1 bg-gray-200" />
            {t('login.or')}
            <span className="h-px flex-1 bg-gray-200" />
          </div>
          <Button type="button" variant="outline" size="lg" className="w-full gap-2 border-white/80 bg-card/70" onClick={() => setViaTelegram(true)}>
            <Send className="h-4 w-4 text-sky-500" /> {t('login.tg.button')}
          </Button>
          </>
          )}

          <p className="mt-6 text-center text-sm text-gray-500">
            {t('login.noAccount')}{' '}
            <Link href="/register" className="font-semibold text-brand-600 hover:text-brand-700">
              {t('login.startDemo')}
            </Link>
          </p>
          <p className="mt-2 text-center text-xs">
          </p>
    </AuthShell>
  );
}
