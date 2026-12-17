'use client';

import Link from 'next/link';
import { useState } from 'react';
import { KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Button, Field, Input } from '@/components/ui';
import { BrandMark, useBrand } from '@/components/brand';

/** Password recovery: login → one-time code (email / Telegram bot) → new password (+ 2FA code when it is on). */
export default function ForgotPasswordPage() {
  const { t, tMsg, lang, setLang } = useI18n();
  const brand = useBrand();
  const [step, setStep] = useState<'login' | 'reset' | 'done'>('login');
  const [login, setLogin] = useState('');
  const [resetId, setResetId] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [twoFactor, setTwoFactor] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const fail = (err: unknown) => setError(tMsg(err instanceof Error ? err.message : null) || t('login.error.generic'));

  const sendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.auth.forgotPassword(login.trim());
      setResetId(res.resetId);
      setStep('reset');
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  };

  const reset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError(t('forgot.mismatch'));
      return;
    }
    setLoading(true);
    try {
      await api.auth.resetPassword({
        resetId,
        code: code.trim(),
        newPassword: password,
        ...(twoFactor.trim() ? { twoFactorCode: twoFactor.trim() } : {}),
      });
      setStep('done');
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-card px-6 py-12">
      <div className="absolute right-4 top-4 flex items-center rounded-xl border border-gray-200 bg-card p-0.5">
        {(['uz', 'ru', 'en'] as const).map((c) => (
          <button
            key={c}
            onClick={() => setLang(c)}
            aria-pressed={lang === c}
            className={`rounded-[0.375rem] px-2.5 py-1 text-xs font-semibold uppercase transition-colors ${
              lang === c ? 'bg-primary text-primary-fg' : 'text-gray-500 hover:bg-gray-50'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-2.5">
          <BrandMark {...brand} className="h-9 w-9 rounded-xl" />
          <span className="text-base font-bold leading-tight text-gray-900">{brand.name ?? ''}</span>
        </div>

        <h1 className="text-2xl font-bold tracking-tight text-gray-900">{t('forgot.title')}</h1>

        {step === 'login' ? (
          <form onSubmit={sendCode} className="mt-6 space-y-4" noValidate>
            <p className="text-sm text-gray-500">{t('forgot.hint')}</p>
            <Field label={t('forgot.login')} htmlFor="login" required>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input id="login" autoFocus autoComplete="username" className="pl-9" value={login} onChange={(e) => setLogin(e.target.value)} />
              </div>
            </Field>
            {error ? <Alert text={error} /> : null}
            <Button type="submit" size="lg" className="w-full" loading={loading} disabled={login.trim().length < 3}>
              {t('forgot.send')}
            </Button>
          </form>
        ) : step === 'reset' ? (
          <form onSubmit={reset} className="mt-6 space-y-4" noValidate>
            <p className="rounded-xl bg-brand-50 p-3 text-sm text-gray-700">{t('forgot.sentHint')}</p>
            <Field label={t('forgot.code')} htmlFor="code" required>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  id="code"
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                  className="pl-9 tracking-widest"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                />
              </div>
            </Field>
            <Field label={t('forgot.newPassword')} htmlFor="np" required hint={t('settings.users.dialog.passwordHint')}>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input id="np" type="password" autoComplete="new-password" className="pl-9" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
            </Field>
            <Field label={t('forgot.confirm')} htmlFor="np2" required>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input id="np2" type="password" autoComplete="new-password" className="pl-9" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              </div>
            </Field>
            <Field label={t('forgot.twoFactor')} htmlFor="tf" hint={t('forgot.twoFactorHint')}>
              <div className="relative">
                <ShieldCheck className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input id="tf" autoComplete="off" className="pl-9" value={twoFactor} onChange={(e) => setTwoFactor(e.target.value)} />
              </div>
            </Field>
            {error ? <Alert text={error} /> : null}
            <Button type="submit" size="lg" className="w-full" loading={loading} disabled={code.length !== 6 || password.length < 8}>
              {t('forgot.reset')}
            </Button>
            <button
              type="button"
              className="w-full text-center text-sm text-gray-500 hover:text-gray-800"
              onClick={() => {
                setStep('login');
                setError(null);
              }}
            >
              {t('forgot.again')}
            </button>
          </form>
        ) : (
          <div className="mt-6 space-y-4">
            <p className="rounded-xl bg-brand-50 p-4 text-sm font-medium text-gray-800">{t('forgot.done')}</p>
            <Link href="/login">
              <Button size="lg" className="w-full">{t('login.signIn')}</Button>
            </Link>
          </div>
        )}

        {step !== 'done' ? (
          <p className="mt-6 text-center text-sm">
            <Link href="/login" className="text-gray-500 hover:text-gray-800">
              ← {t('forgot.back')}
            </Link>
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Alert({ text }: { text: string }) {
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700" role="alert">
      {text}
    </div>
  );
}
