'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { formatNumber } from '@edu-crm/shared';
import { ArrowLeft, Building2, KeyRound, Lock, Mail, Phone, User } from 'lucide-react';
import { homePathFor, useAuth } from '@/lib/auth';
import { Button, Field, Input, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSignupInfo } from '@/lib/signup';
import { AuthShell } from '@/components/auth/auth-shell';

/** useSearchParams needs a Suspense boundary for the static build. */
export default function RegisterPage() {
  return (
    <Suspense fallback={null}>
      <RegisterForm />
    </Suspense>
  );
}

function RegisterForm() {
  const { register, verifyRegistration, user, status } = useAuth();
  const { t, tMsg } = useI18n();
  const { enabled, trialDays, tariffs } = useSignupInfo();
  const params = useSearchParams();
  const [form, setForm] = useState({ centerName: '', fullName: '', phone: '+998 ', email: '', password: '', tariffCode: '' });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Email code step
  const [verify, setVerify] = useState<{ id: string; email: string; minutes: number } | null>(null);
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [info, setInfo] = useState<string | null>(null);

  // ?plan=BUSINESS from the landing pricing section
  useEffect(() => {
    const plan = params.get('plan');
    if (plan) setForm((f) => ({ ...f, tariffCode: plan.toUpperCase() }));
  }, [params]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  if (status === 'authenticated' && user) {
    if (typeof window !== 'undefined') window.location.href = homePathFor(user);
  }

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (form.password.length < 8) {
      setError(t('reg.error.password'));
      return;
    }
    setLoading(true);
    try {
      const result = await register({
        centerName: form.centerName.trim(),
        fullName: form.fullName.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        password: form.password,
        tariffCode: form.tariffCode || null,
      });
      if (result.step === 'verify') {
        setVerify({ id: result.verificationId, email: result.email, minutes: result.expiresInMinutes });
        setCode('');
        setCooldown(60);
      }
    } catch (err) {
      setError(tMsg(err instanceof Error ? err.message : null) || t('reg.error.generic'));
    } finally {
      setLoading(false);
    }
  };

  const submitCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verify) return;
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      await verifyRegistration(verify.id, code.trim());
    } catch (err) {
      setError(tMsg(err instanceof Error ? err.message : null) || t('reg.error.generic'));
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    if (!verify || cooldown > 0) return;
    setError(null);
    try {
      const r = await api.auth.resendRegistrationCode(verify.id);
      if (r.step === 'verify') setVerify({ id: r.verificationId, email: r.email, minutes: r.expiresInMinutes });
      setInfo(t('reg.resent'));
      setCooldown(60);
    } catch (err) {
      setError(tMsg(err instanceof Error ? err.message : null));
    }
  };

  return (
    <AuthShell wide>
          <h2 className="text-center text-2xl font-bold tracking-tight text-gray-900">{t('reg.title', { n: trialDays })}</h2>
          <p className="mt-1 text-center text-sm text-gray-600">{t('reg.subtitle')}</p>

          {!enabled ? (
            <div className="mt-8 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
              {tMsg('Registration is closed')}
            </div>
          ) : verify ? (
            <form onSubmit={submitCode} className="mt-8 space-y-4" noValidate>
              <div className="rounded-xl border border-brand-200 bg-brand-50 p-4">
                <p className="flex items-center gap-2 font-semibold text-brand-800">
                  <Mail className="h-4 w-4" /> {t('reg.codeTitle')}
                </p>
                <p className="mt-1 text-sm text-brand-800/80">{t('reg.codeSent', { email: verify.email, n: verify.minutes })}</p>
                <p className="mt-1 text-xs text-brand-800/60">{t('reg.spamHint')}</p>
              </div>
              <Field label={t('reg.code')} htmlFor="code" required>
                <IconInput
                  icon={KeyRound}
                  id="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                  className="pl-9 text-lg tracking-[0.4em]"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  autoFocus
                />
              </Field>
              {error ? (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700" role="alert">
                  {error}
                </div>
              ) : null}
              {info ? <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{info}</div> : null}
              <Button type="submit" size="lg" className="w-full" loading={loading} disabled={code.length !== 6}>
                {t('reg.verify')}
              </Button>
              <div className="flex items-center justify-between text-sm">
                <button type="button" onClick={() => { setVerify(null); setError(null); setInfo(null); }} className="flex items-center gap-1 text-gray-500 hover:text-gray-700">
                  <ArrowLeft className="h-3.5 w-3.5" /> {t('reg.changeEmail')}
                </button>
                <button type="button" onClick={resend} disabled={cooldown > 0} className="font-semibold text-brand-600 hover:text-brand-700 disabled:font-normal disabled:text-gray-400">
                  {cooldown > 0 ? t('reg.resendIn', { n: cooldown }) : t('reg.resend')}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={submit} className="mt-6 grid gap-3 sm:grid-cols-2" noValidate>
              <Field label={t('reg.centerName')} htmlFor="centerName" required>
                <IconInput icon={Building2} id="centerName" placeholder={t('reg.centerNamePh')} value={form.centerName} onChange={set('centerName')} autoComplete="organization" />
              </Field>
              <Field label={t('reg.fullName')} htmlFor="fullName" required>
                <IconInput icon={User} id="fullName" placeholder={t('reg.fullNamePh')} value={form.fullName} onChange={set('fullName')} autoComplete="name" />
              </Field>
              <Field label={t('reg.phone')} htmlFor="phone" required>
                <IconInput icon={Phone} id="phone" type="tel" placeholder="+998 90 123 45 67" value={form.phone} onChange={set('phone')} autoComplete="tel" />
              </Field>
              <Field label={t('reg.email')} htmlFor="email" required>
                <IconInput icon={Mail} id="email" type="email" placeholder="email@markaz.uz" value={form.email} onChange={set('email')} autoComplete="email" />
              </Field>
              <div className="sm:col-span-2">
                <Field label={t('reg.password')} htmlFor="password" required hint={t('reg.passwordHint')}>
                  <IconInput icon={Lock} id="password" type="password" placeholder="••••••••" value={form.password} onChange={set('password')} autoComplete="new-password" />
                </Field>
              </div>
              {tariffs.length > 0 ? (
                <div className="sm:col-span-2">
                <Field label={t('reg.tariff')} htmlFor="tariff" hint={t('reg.tariffHint')}>
                  <Select id="tariff" value={form.tariffCode} onChange={set('tariffCode')}>
                    <option value="">{t('reg.noTariff')}</option>
                    {tariffs.map((tr) => (
                      <option key={tr.code} value={tr.code}>
                        {tr.name} — {t('reg.perMonth', { p: formatNumber(tr.priceMonthly) })}
                      </option>
                    ))}
                  </Select>
                </Field>
                </div>
              ) : null}

              {error ? (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700 sm:col-span-2" role="alert">
                  {error}
                </div>
              ) : null}

              <Button type="submit" size="lg" className="w-full sm:col-span-2" loading={loading}>
                {loading ? t('reg.submitting') : t('reg.submit')}
              </Button>
              <p className="text-center text-xs leading-5 text-gray-500 sm:col-span-2">{t('reg.terms')}</p>
            </form>
          )}

          <p className="mt-6 text-center text-sm text-gray-500">
            {t('reg.haveAccount')}{' '}
            <Link href="/login" className="font-semibold text-brand-600 hover:text-brand-700">
              {t('reg.signIn')}
            </Link>
          </p>
          <p className="mt-2 text-center text-xs">
          </p>
    </AuthShell>
  );
}

function IconInput({
  icon: Icon,
  ...props
}: { icon: React.ComponentType<{ className?: string }> } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="relative">
      <Icon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
      <Input required {...props} className={`rounded-xl border-white/80 bg-card/80 shadow-sm ${props.className ?? 'pl-9'}`} />
    </div>
  );
}
