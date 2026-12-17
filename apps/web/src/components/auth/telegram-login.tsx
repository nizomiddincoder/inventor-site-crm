'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Building2, Phone, Send } from 'lucide-react';
import { api, type TelegramLoginStart } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { Button, Field, Input } from '@/components/ui';

type Centre = Extract<TelegramLoginStart, { step: 'choose' }>['centres'][number];
type Waiting = Extract<TelegramLoginStart, { step: 'sent' }>;

const POLL_MS = 2500;

/**
 * "Sign in with Telegram" on the login page: phone → (centre, if several) →
 * the centre's bot asks "is this you?" → the page signs in by itself.
 */
export function TelegramLogin({ onBack }: { onBack: () => void }) {
  const { acceptSession } = useAuth();
  const { t, tMsg } = useI18n();
  const [phone, setPhone] = useState('+998 ');
  const [centres, setCentres] = useState<Centre[] | null>(null);
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const stopped = useRef(false);

  const start = async (organizationId?: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.auth.telegramLoginStart(phone.trim(), organizationId);
      if (res.step === 'choose') {
        setCentres(res.centres);
      } else {
        setCentres(null);
        setWaiting(res);
      }
    } catch (err) {
      setError(tMsg(err instanceof Error ? err.message : null));
    } finally {
      setLoading(false);
    }
  };

  // Wait for the answer in Telegram.
  useEffect(() => {
    if (!waiting) return;
    stopped.current = false;
    const deadline = new Date(waiting.expiresAt).getTime();
    const tick = () => setSecondsLeft(Math.max(0, Math.round((deadline - Date.now()) / 1000)));
    tick();
    const clock = setInterval(tick, 1000);
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (stopped.current) return;
      try {
        const res = await api.auth.telegramLoginPoll(waiting.requestId, waiting.secret);
        if (stopped.current) return;
        if (res.status === 'done') {
          acceptSession(res.user);
          return;
        }
        timer = setTimeout(poll, POLL_MS);
      } catch (err) {
        if (stopped.current) return;
        setError(tMsg(err instanceof Error ? err.message : null));
        setWaiting(null);
      }
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      stopped.current = true;
      clearInterval(clock);
      clearTimeout(timer);
    };
  }, [waiting, acceptSession, tMsg]);

  const cancel = () => {
    setWaiting(null);
    setCentres(null);
  };

  return (
    <div className="mt-8 space-y-4">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-500">
          <Send className="h-5 w-5" />
        </div>
        <div>
          <p className="font-semibold text-gray-900">{t('login.tg.title')}</p>
          <p className="text-xs text-gray-500">{t('login.tg.subtitle')}</p>
        </div>
      </div>

      {waiting ? (
        <div className="space-y-3 rounded-xl border border-sky-100 bg-sky-50/60 p-4 text-sm text-gray-700">
          <p>{t('login.tg.waiting', { centre: waiting.centre })}</p>
          <div className="flex items-center gap-2 text-xs text-gray-500">
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-sky-300 border-t-transparent" />
            {t('login.tg.expiresIn', { time: `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}` })}
          </div>
          <div className="flex flex-wrap gap-2">
            {waiting.botUsername ? (
              <a
                href={`https://t.me/${waiting.botUsername}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-600"
              >
                <Send className="h-3.5 w-3.5" /> {t('login.tg.openBot')}
              </a>
            ) : null}
            <Button variant="secondary" size="sm" onClick={cancel}>
              {t('login.tg.cancel')}
            </Button>
          </div>
        </div>
      ) : centres ? (
        <div className="space-y-2">
          <p className="text-sm text-gray-600">{t('login.tg.choose')}</p>
          {centres.map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={loading}
              onClick={() => void start(c.id)}
              className="flex w-full items-center gap-3 rounded-xl border border-gray-200 px-4 py-3 text-left text-sm font-medium text-gray-800 hover:border-brand-300 hover:bg-brand-50 disabled:opacity-60"
            >
              <Building2 className="h-4 w-4 text-gray-400" />
              {c.name}
            </button>
          ))}
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
          className="space-y-4"
          noValidate
        >
          <Field label={t('login.tg.phone')} htmlFor="tg-phone" required>
            <div className="relative">
              <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                id="tg-phone"
                type="tel"
                autoComplete="tel"
                className="pl-9"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
            </div>
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={loading}>
            {t('login.tg.send')}
          </Button>
        </form>
      )}

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700" role="alert">
          {error}
        </div>
      ) : null}

      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
        <ArrowLeft className="h-4 w-4" /> {t('login.tg.back')}
      </button>
    </div>
  );
}
