'use client';

import { useState } from 'react';
import { Check, Copy, KeyRound } from 'lucide-react';
import { Dialog } from '@/components/dialog';
import { useI18n } from '@/lib/i18n';

export interface Credentials {
  name?: string;
  login: string;
  /** Phone works as a login too (last 9 digits). */
  phone?: string | null;
  password: string;
  /** 'view' = the Super admin looked up a stored password; default = freshly issued. */
  mode?: 'issued' | 'view';
}

/** The one sign-in page everyone uses (staff, teachers, students) — handed over with the credentials. */
export function loginLink(): string {
  return typeof window === 'undefined' ? '/login' : `${window.location.origin}/login`;
}

/**
 * Login credentials to hand over: sign-in link + login + password, each copyable,
 * plus "copy all" as a ready message. The Super admin can look the password up
 * again later (Settings → Users), until the person changes it themselves.
 */
export function SecretDialog({
  value,
  onClose,
  canViewLater = false,
}: {
  value: Credentials | null;
  onClose: () => void;
  /** The current user may look stored passwords up again (users.passwords). */
  canViewLater?: boolean;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<string | null>(null);
  const link = loginLink();

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
    } catch {
      /* clipboard may be blocked — the text is still selectable */
    }
  };

  const Row = ({ k, label, text, mono }: { k: string; label: string; text: string; mono?: boolean }) => (
    <div>
      <p className="mb-1 text-xs font-medium text-gray-500">{label}</p>
      <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
        <span className={mono ? 'flex-1 select-all break-all font-mono text-base font-semibold tracking-wide text-gray-900' : 'flex-1 select-all break-all text-sm text-gray-900'}>
          {text}
        </span>
        <button
          type="button"
          onClick={() => void copy(k, text)}
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-brand-600 hover:bg-brand-50"
        >
          {copied === k ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied === k ? t('secret.copied') : t('secret.copy')}
        </button>
      </div>
    </div>
  );

  const message = value
    ? [
        value.name ? `${value.name}` : null,
        `${t('secret.link')}: ${link}`,
        `${t('secret.login')}: ${value.login}`,
        value.phone ? `${t('secret.phoneLogin')}: ${value.phone}` : null,
        `${t('secret.password')}: ${value.password}`,
      ]
        .filter(Boolean)
        .join('\n')
    : '';

  return (
    <Dialog
      open={value !== null}
      onClose={onClose}
      title={value?.mode === 'view' ? t('secret.viewTitle') : t('secret.title')}
      description={value?.name}
      footer={
        <>
          <button
            onClick={() => value && void copy('all', message)}
            className="rounded-lg border border-gray-300 bg-card px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            {copied === 'all' ? t('secret.copied') : t('secret.copyAll')}
          </button>
          <button onClick={onClose} className="rounded-xl bg-primary px-3.5 py-2 text-sm font-medium text-primary-fg hover:bg-primary/90">
            {t('common.close')}
          </button>
        </>
      }
    >
      {value ? (
        <div className="space-y-3">
          <div className="flex gap-3 rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-700">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
            <p>{canViewLater ? t('secret.later') : t('secret.once')}</p>
          </div>
          <Row k="link" label={t('secret.link')} text={link} />
          <div className={value.phone ? 'grid grid-cols-1 gap-3 sm:grid-cols-2' : 'grid grid-cols-1 gap-3'}>
            <Row k="login" label={t('secret.login')} text={value.login} />
            {value.phone ? <Row k="phone" label={t('secret.phoneLogin')} text={value.phone} /> : null}
          </div>
          <Row k="password" label={t('secret.password')} text={value.password} mono />
        </div>
      ) : null}
    </Dialog>
  );
}
