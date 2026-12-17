'use client';

import { useState } from 'react';
import { Copy, ShieldCheck, ShieldOff } from 'lucide-react';
import { useApiQuery } from '@/lib/hooks';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, CardHeader, Field, Input, Skeleton } from '@/components/ui';
import { Dialog } from '@/components/dialog';

interface Status {
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesLeft: number;
}

interface Setup {
  secret: string;
  otpauthUrl: string;
  qr: string;
}

type Mode = null | 'start' | 'scan' | 'disable' | 'renew';

/** Settings → Account: optional two-factor sign-in (authenticator app + one-time recovery codes). */
export function TwoFactorCard() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data: status, loading, refetch } = useApiQuery<Status>('/auth/account/2fa');
  const [mode, setMode] = useState<Mode>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setMode(null);
    setPassword('');
    setCode('');
    setSetup(null);
  };
  const fail = (err: unknown) => toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));

  const start = async () => {
    setBusy(true);
    try {
      const res = await api.post<Setup>('/auth/account/2fa/setup', { password });
      setSetup(res.data);
      setMode('scan');
      setPassword('');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const enable = async () => {
    setBusy(true);
    try {
      const res = await api.post<{ recoveryCodes: string[] }>('/auth/account/2fa/enable', { code });
      toast.success(t('sec.2fa.enabledToast'));
      close();
      setCodes(res.data.recoveryCodes);
      void refetch();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      await api.post('/auth/account/2fa/disable', { password, code });
      toast.success(t('sec.2fa.disabledToast'));
      close();
      void refetch();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const renew = async () => {
    setBusy(true);
    try {
      const res = await api.post<{ recoveryCodes: string[] }>('/auth/account/2fa/recovery-codes', { password, code });
      close();
      setCodes(res.data.recoveryCodes);
      void refetch();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const copyCodes = async () => {
    try {
      await navigator.clipboard.writeText((codes ?? []).join('\n'));
      toast.success(t('secret.copied'));
    } catch {
      /* the codes stay visible and selectable */
    }
  };

  return (
    <Card>
      <CardHeader
        title={t('sec.2fa.title')}
        subtitle={t('sec.2fa.hint')}
        action={status ? <Badge color={status.enabled ? 'green' : 'gray'}>{status.enabled ? t('sec.2fa.on') : t('sec.2fa.off')}</Badge> : undefined}
      />
      <div className="space-y-3 px-5 py-4">
        {loading && !status ? (
          <Skeleton className="h-10" />
        ) : status?.enabled ? (
          <>
            <p className="flex items-center gap-2 text-sm text-gray-600">
              <ShieldCheck className="h-4 w-4 text-brand-600" /> {t('sec.2fa.recoveryLeft', { n: status.recoveryCodesLeft })}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setMode('renew')}>
                {t('sec.2fa.newCodes')}
              </Button>
              <Button variant="outline" size="sm" onClick={() => setMode('disable')}>
                <ShieldOff className="h-4 w-4" /> {t('sec.2fa.disable')}
              </Button>
            </div>
          </>
        ) : (
          <Button size="sm" onClick={() => setMode('start')}>
            <ShieldCheck className="h-4 w-4" /> {t('sec.2fa.enable')}
          </Button>
        )}
      </div>

      {/* 1. password */}
      <Dialog
        open={mode === 'start'}
        onClose={close}
        title={t('sec.2fa.title')}
        description={t('sec.2fa.passwordHint')}
        footer={
          <Button onClick={() => void start()} loading={busy} disabled={!password}>
            {t('sec.2fa.start')}
          </Button>
        }
      >
        <Field label={t('settings.account.current')} required>
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
      </Dialog>

      {/* 2. scan + confirm */}
      <Dialog
        open={mode === 'scan' && setup !== null}
        onClose={close}
        title={t('sec.2fa.title')}
        footer={
          <Button onClick={() => void enable()} loading={busy} disabled={code.trim().length < 6}>
            {t('sec.2fa.confirm')}
          </Button>
        }
      >
        {setup ? (
          <div className="space-y-4">
            <p className="text-sm text-gray-700">{t('sec.2fa.step1')}</p>
            <div className="flex justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={setup.qr} alt="QR" className="h-44 w-44 rounded-lg border border-gray-200" />
            </div>
            <div>
              <p className="text-xs text-gray-500">{t('sec.2fa.manual')}</p>
              <code className="mt-1 block select-all break-all rounded-lg bg-gray-50 px-3 py-2 text-sm tracking-wider text-gray-800">{setup.secret}</code>
            </div>
            <p className="text-sm text-gray-700">{t('sec.2fa.step2')}</p>
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder={t('sec.2fa.code')}
              className="text-center text-lg tracking-widest"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
          </div>
        ) : null}
      </Dialog>

      {/* disable / new recovery codes: password + current code */}
      <Dialog
        open={mode === 'disable' || mode === 'renew'}
        onClose={close}
        title={mode === 'disable' ? t('sec.2fa.disable') : t('sec.2fa.newCodes')}
        description={t('sec.2fa.disableHint')}
        footer={
          <Button
            variant={mode === 'disable' ? 'danger' : 'primary'}
            onClick={() => void (mode === 'disable' ? disable() : renew())}
            loading={busy}
            disabled={!password || code.trim().length < 6}
          >
            {mode === 'disable' ? t('sec.2fa.disable') : t('sec.2fa.newCodes')}
          </Button>
        }
      >
        <div className="space-y-4">
          <Field label={t('settings.account.current')} required>
            <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Field label={t('sec.2fa.codeOrRecovery')} required>
            <Input autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
        </div>
      </Dialog>

      {/* recovery codes — shown once */}
      <Dialog
        open={codes !== null}
        onClose={() => setCodes(null)}
        title={t('sec.2fa.recoveryTitle')}
        description={t('sec.2fa.recoveryHint')}
        footer={
          <>
            <Button variant="outline" onClick={() => void copyCodes()}>
              <Copy className="h-4 w-4" /> {t('sec.2fa.copyAll')}
            </Button>
            <Button onClick={() => setCodes(null)}>{t('sec.2fa.saved')}</Button>
          </>
        }
      >
        <ul className="grid grid-cols-2 gap-2">
          {(codes ?? []).map((c) => (
            <li key={c} className="select-all rounded-lg bg-gray-50 px-3 py-2 text-center font-mono text-sm tracking-wider text-gray-800">
              {c}
            </li>
          ))}
        </ul>
      </Dialog>
    </Card>
  );
}
