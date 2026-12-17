'use client';

import { useEffect, useState } from 'react';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { SettingsTabs } from '@/components/settings-tabs';
import { AvatarPicker } from '@/components/settings/avatar-picker';
import { SessionsCard } from '@/components/settings/sessions-card';
import { TwoFactorCard } from '@/components/settings/two-factor-card';
import { Button, Card, CardHeader, ErrorState, Field, Input, Skeleton } from '@/components/ui';

interface Account {
  id: string;
  fullName: string;
  email: string;
  avatarUrl?: string | null;
  canChangeLogin?: boolean;
}

export default function AccountSettingsPage() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { updateUser } = useAuth();
  const { data: account, loading, error, refetch } = useApiQuery<Account>('/auth/account');

  const [profile, setProfile] = useState({ fullName: '', email: '', currentPassword: '' });
  const [savingProfile, setSavingProfile] = useState(false);
  const [pwd, setPwd] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [savingPwd, setSavingPwd] = useState(false);

  useEffect(() => {
    if (account) setProfile({ fullName: account.fullName, email: account.email, currentPassword: '' });
  }, [account]);

  const canChangeLogin = account?.canChangeLogin ?? false;
  const emailChanged = Boolean(account && canChangeLogin && profile.email.trim().toLowerCase() !== account.email);

  const saveProfile = async () => {
    if (profile.fullName.trim().length < 2 || !profile.email.trim()) {
      toast.error(t('common.required'));
      return;
    }
    if (emailChanged && !profile.currentPassword) {
      toast.error(t('settings.account.currentRequired'));
      return;
    }
    setSavingProfile(true);
    try {
      const res = await api.patch<Account>('/auth/account', {
        fullName: profile.fullName,
        ...(canChangeLogin ? { email: profile.email } : {}),
        ...(emailChanged ? { currentPassword: profile.currentPassword } : {}),
      });
      updateUser({ fullName: res.data.fullName, email: res.data.email });
      toast.success(tMsg(res.message));
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSavingProfile(false);
    }
  };

  const changePassword = async () => {
    if (pwd.newPassword.length < 8) {
      toast.error(t('settings.users.dialog.passwordHint'));
      return;
    }
    if (pwd.newPassword !== pwd.confirm) {
      toast.error(t('settings.account.mismatch'));
      return;
    }
    setSavingPwd(true);
    try {
      const res = await api.post('/auth/account/password', {
        currentPassword: pwd.currentPassword,
        newPassword: pwd.newPassword,
      });
      toast.success(tMsg(res.message), t('settings.account.otherSessions'));
      setPwd({ currentPassword: '', newPassword: '', confirm: '' });
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSavingPwd(false);
    }
  };

  return (
    <div>
      <PageHeader title={t('nav.settings')} description={t('settings.account.subtitle')} />
      <SettingsTabs active="account" />

      {loading && !account ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      ) : error ? (
        <Card><ErrorState message={error} onRetry={refetch} /></Card>
      ) : account ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader title={t('settings.account.profile')} subtitle={t('settings.account.profileHint')} />
            <div className="space-y-4 px-5 py-4">
              <AvatarPicker name={account.fullName} avatarUrl={account.avatarUrl ?? null} onChanged={() => void refetch()} />
              <Field label={t('leads.f.fullName')} required>
                <Input value={profile.fullName} onChange={(e) => setProfile({ ...profile, fullName: e.target.value })} />
              </Field>
              <Field label={t('settings.account.email')} required hint={canChangeLogin ? t('sec.login.hint') : undefined}>
                <Input
                  type="email"
                  disabled={!canChangeLogin}
                  readOnly={!canChangeLogin}
                  autoComplete="username"
                  value={profile.email}
                  onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                />
              </Field>
              {emailChanged ? (
                <Field label={t('settings.account.current')} required hint={t('settings.account.emailConfirmHint')}>
                  <Input
                    type="password"
                    autoComplete="current-password"
                    value={profile.currentPassword}
                    onChange={(e) => setProfile({ ...profile, currentPassword: e.target.value })}
                  />
                </Field>
              ) : null}
              <div className="flex justify-end">
                <Button onClick={() => void saveProfile()} loading={savingProfile}>
                  {savingProfile ? t('common.saving') : t('common.save')}
                </Button>
              </div>
            </div>
          </Card>

          {/* Everyone except the platform owner (login fixed by env) and guests (no password) manages their own password. */}
          {!canChangeLogin ? null : (
          <>
          <Card>
            <CardHeader title={t('settings.account.password')} subtitle={t('settings.account.passwordHint')} />
            <div className="space-y-4 px-5 py-4">
              <Field label={t('settings.account.current')} required>
                <Input
                  type="password"
                  autoComplete="current-password"
                  value={pwd.currentPassword}
                  onChange={(e) => setPwd({ ...pwd, currentPassword: e.target.value })}
                />
              </Field>
              <Field label={t('settings.account.new')} required hint={t('settings.users.dialog.passwordHint')}>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={pwd.newPassword}
                  onChange={(e) => setPwd({ ...pwd, newPassword: e.target.value })}
                />
              </Field>
              <Field label={t('settings.account.confirm')} required>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={pwd.confirm}
                  onChange={(e) => setPwd({ ...pwd, confirm: e.target.value })}
                />
              </Field>
              <div className="flex justify-end">
                <Button
                  onClick={() => void changePassword()}
                  loading={savingPwd}
                  disabled={!pwd.currentPassword || !pwd.newPassword}
                >
                  {t('settings.account.change')}
                </Button>
              </div>
            </div>
          </Card>
          <TwoFactorCard />
          <SessionsCard />
          </>
          )}
        </div>
      ) : null}
    </div>
  );
}
