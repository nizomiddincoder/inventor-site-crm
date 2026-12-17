'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Script from 'next/script';
import { useSearchParams } from 'next/navigation';
import { Send } from 'lucide-react';
import { useAuth, FullPageLoader } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui';

interface TelegramWebApp {
  initData: string;
  ready: () => void;
  expand: () => void;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

/**
 * Mini App entry: opened from a centre's Telegram bot (menu button or
 * "🖥 Sahifamni ochish"). Telegram passes signed initData; the API checks the
 * signature with that bot's token and signs the person in — no password.
 */
function TelegramSignIn() {
  const { loginWithTelegram } = useAuth();
  const { t, tMsg } = useI18n();
  const botId = useSearchParams().get('bot') ?? '';
  const [scriptReady, setScriptReady] = useState(false);
  const [state, setState] = useState<'loading' | 'no-telegram' | 'error'>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const started = useRef(false);

  const signIn = useCallback(async () => {
    const app = window.Telegram?.WebApp;
    if (!app?.initData || !/^\d+$/.test(botId)) {
      setState('no-telegram');
      return;
    }
    app.ready();
    app.expand();
    setState('loading');
    try {
      await loginWithTelegram(botId, app.initData);
    } catch (err) {
      setMessage(tMsg(err instanceof Error ? err.message : null));
      setState('error');
    }
  }, [botId, loginWithTelegram, tMsg]);

  useEffect(() => {
    if (!scriptReady || started.current) return;
    started.current = true;
    void signIn();
  }, [scriptReady, signIn]);

  return (
    <>
      <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" onReady={() => setScriptReady(true)} onError={() => setState('no-telegram')} />
      {state === 'loading' ? (
        <FullPageLoader label={t('tg.signingIn')} />
      ) : (
        <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-gray-50 px-6 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-sky-50 text-sky-500">
            <Send className="h-7 w-7" />
          </div>
          {state === 'error' ? (
            <>
              <p className="text-lg font-semibold text-gray-900">{t('tg.failed')}</p>
              <p className="max-w-sm text-sm text-gray-500">{message}</p>
              <Button onClick={() => void signIn()}>{t('tg.retry')}</Button>
            </>
          ) : (
            <p className="max-w-sm text-sm text-gray-600">{t('tg.openFromBot')}</p>
          )}
        </div>
      )}
    </>
  );
}

export default function TelegramPage() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <TelegramSignIn />
    </Suspense>
  );
}
