'use client';

import { useState } from 'react';
import { KeyRound, ShieldOff, UserRound } from 'lucide-react';
import { formatDate } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, CardHeader } from '@/components/ui';
import { ConfirmDialog } from '@/components/dialog';
import { SecretDialog, type Credentials } from '@/components/secret-dialog';

/** Staff-side control for the student's personal cabinet (phone + password login). */
export function PortalAccessCard({
  studentId,
  studentName,
  login,
  onChanged,
}: {
  studentId: string;
  studentName: string;
  login: { id: string; status: string; lastLoginAt?: string | null } | null;
  onChanged: () => void;
}) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [secret, setSecret] = useState<Credentials | null>(null);

  const active = login?.status === 'ACTIVE';

  const grant = async () => {
    setBusy(true);
    try {
      const res = await api.post<{ login: string; password: string }>(`/students/${studentId}/portal-access`, {});
      toast.success(tMsg(res.message));
      setSecret({ name: studentName, login: res.data.login, password: res.data.password });
      onChanged();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  const block = async () => {
    setBusy(true);
    try {
      const res = await api.delete(`/students/${studentId}/portal-access`);
      toast.success(tMsg(res.message));
      setBlockOpen(false);
      onChanged();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="md:col-span-2">
      <CardHeader
        title={t('portal.card.title')}
        subtitle={t('portal.card.subtitle')}
        action={
          login ? (
            <Badge color={active ? 'green' : 'gray'}>{active ? t('portal.card.active') : t('portal.card.blocked')}</Badge>
          ) : (
            <Badge>{t('portal.card.notCreated')}</Badge>
          )
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="flex items-center gap-3 text-sm text-gray-600">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
            <UserRound className="h-5 w-5" />
          </span>
          <div>
            <p>{login ? (active ? t('portal.card.activeHint') : t('portal.card.blockedHint')) : t('portal.card.none')}</p>
            {login ? (
              <p className="text-xs text-gray-400">
                {t('portal.card.lastLogin')}: {login.lastLoginAt ? formatDate(login.lastLoginAt) : t('common.never')}
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void grant()} disabled={busy}>
            <KeyRound className="h-3.5 w-3.5" /> {login ? (active ? t('portal.card.reset') : t('portal.card.unblock')) : t('portal.card.create')}
          </Button>
          {active ? (
            <Button size="sm" variant="outline" onClick={() => setBlockOpen(true)} disabled={busy}>
              <ShieldOff className="h-3.5 w-3.5" /> {t('portal.card.block')}
            </Button>
          ) : null}
        </div>
      </div>

      <ConfirmDialog
        open={blockOpen}
        onClose={() => setBlockOpen(false)}
        onConfirm={() => void block()}
        title={t('portal.card.block')}
        message={t('portal.card.blockConfirm')}
        confirmLabel={t('portal.card.block')}
        loading={busy}
      />
      <SecretDialog value={secret} onClose={() => setSecret(null)} />
    </Card>
  );
}
