'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { LABELS, formatDate } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { api } from '@/lib/api';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Card, CardHeader, ErrorState, Field, Input, Skeleton } from '@/components/ui';
import { SettingsTabs } from '@/components/settings-tabs';
import { BrandingCard } from '@/components/settings/branding-card';
import { useAuth } from '@/lib/auth';

interface Organization {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string | null;
  brandColor?: string | null;
  phone?: string | null;
  address?: string | null;
  telegram?: string | null;
  instagram?: string | null;
  website?: string | null;
  currency: string;
  timezone: string;
  workStart?: string;
  workEnd?: string;
  lessonMinutes?: number;
  plan: string;
  planStatus: string;
  trialEndsAt?: string | null;
  createdAt?: string;
}

export default function OrganizationSettingsPage() {
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const { can, updateOrganization } = useAuth();
  const { data: org, loading, error, refetch } = useApiQuery<Organization>('/organizations/current');
  const [form, setForm] = useState({ name: '', phone: '', address: '', telegram: '', instagram: '', website: '' });
  const [saving, setSaving] = useState(false);
  const [work, setWork] = useState({ workStart: '09:00', workEnd: '21:00', lessonMinutes: 120 });
  const [savingWork, setSavingWork] = useState(false);

  useEffect(() => {
    if (org) {
      setForm({
        name: org.name,
        phone: org.phone ?? '',
        address: org.address ?? '',
        telegram: org.telegram ?? '',
        instagram: org.instagram ?? '',
        website: org.website ?? '',
      });
    }
    if (org) setWork({ workStart: org.workStart ?? '09:00', workEnd: org.workEnd ?? '21:00', lessonMinutes: org.lessonMinutes ?? 120 });
  }, [org]);

  const submit = async () => {
    setSaving(true);
    try {
      const res = await api.patch('/organizations/current', form);
      toast.success(tMsg(res.message));
      updateOrganization({ name: form.name.trim() });
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  const saveWork = async () => {
    setSavingWork(true);
    try {
      const res = await api.patch('/organizations/current', work);
      toast.success(tMsg(res.message));
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSavingWork(false);
    }
  };

  return (
    <div>
      <PageHeader title={t('nav.settings')} description={t('settings.subtitle')} />

      <SettingsTabs active="organization" />

      {loading && !org ? (
        <div className="space-y-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-72" />
        </div>
      ) : error ? (
        <Card><ErrorState message={error} /></Card>
      ) : org ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <BrandingCard
              name={org.name}
              logoUrl={org.logoUrl ?? null}
              brandColor={org.brandColor ?? null}
              canEdit={can('settings.manage')}
              onSaved={() => void refetch()}
            />
            <Card>
              <CardHeader title={t('settings.org.profile')} subtitle={t('settings.org.profileHint')} />
              <div className="space-y-4 px-5 py-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label={t('settings.org.name')} required>
                    <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  </Field>
                  <Field label={t('settings.org.phone')}>
                    <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                  </Field>
                </div>
                <Field label={t('settings.org.address')}>
                  <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                </Field>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Field label={t('settings.org.telegram')}>
                    <Input value={form.telegram} onChange={(e) => setForm({ ...form, telegram: e.target.value })} />
                  </Field>
                  <Field label={t('settings.org.instagram')}>
                    <Input value={form.instagram} onChange={(e) => setForm({ ...form, instagram: e.target.value })} />
                  </Field>
                  <Field label={t('settings.org.website')}>
                    <Input value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
                  </Field>
                </div>
                <div className="flex justify-end">
                  <button
                    onClick={() => void submit()}
                    disabled={saving}
                    className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:bg-primary/90 disabled:opacity-60"
                  >
                    {saving ? t('common.saving') : t('common.save')}
                  </button>
                </div>
              </div>
            </Card>
            <Card>
              <CardHeader title={t('rd.work.title')} subtitle={t('rd.work.hint')} />
              <div className="space-y-4 px-5 py-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Field label={t('rd.work.start')}>
                    <Input type="time" value={work.workStart} onChange={(e) => setWork({ ...work, workStart: e.target.value })} />
                  </Field>
                  <Field label={t('rd.work.end')}>
                    <Input type="time" value={work.workEnd} onChange={(e) => setWork({ ...work, workEnd: e.target.value })} />
                  </Field>
                  <Field label={t('rd.work.lesson')}>
                    <Input
                      type="number"
                      min={30}
                      max={360}
                      step={15}
                      value={work.lessonMinutes}
                      onChange={(e) => setWork({ ...work, lessonMinutes: Number(e.target.value) || 120 })}
                    />
                  </Field>
                </div>
                <div className="flex justify-end">
                  <button
                    onClick={() => void saveWork()}
                    disabled={savingWork}
                    className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:bg-primary/90 disabled:opacity-60"
                  >
                    {savingWork ? t('common.saving') : t('common.save')}
                  </button>
                </div>
              </div>
            </Card>
          </div>

          <div className="space-y-4">
            <Card>
              <CardHeader title={t('settings.org.workspace')} />
              <dl className="space-y-3 px-5 py-4 text-sm">
                <div className="flex items-center justify-between">
                  <dt className="text-gray-500">{t('settings.org.slug')}</dt>
                  <dd><code className="rounded bg-gray-50 px-1.5 py-0.5 text-xs">{org.slug}</code></dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-gray-500">{t('settings.org.currency')}</dt>
                  <dd className="font-medium text-gray-800">{org.currency}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-gray-500">{t('settings.org.timezone')}</dt>
                  <dd className="font-medium text-gray-800">{org.timezone}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-gray-500">{t('settings.org.plan')}</dt>
                  <dd>
                    <Badge color="green">{LABELS.Plan[org.plan] ?? org.plan}</Badge>
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-gray-500">{t('settings.org.memberSince')}</dt>
                  <dd className="font-medium text-gray-800">{formatDate(org.createdAt ?? new Date())}</dd>
                </div>
              </dl>
            </Card>
            <Card>
              <CardHeader title={t('settings.org.roles')} subtitle={t('settings.org.rolesHint')} />
              <div className="space-y-2 px-5 py-4">
                {(['ORG_ADMIN', 'MANAGER', 'OPERATOR', 'TEACHER'] as const).map((role) => (
                  <div key={role} className="flex items-center justify-between text-sm">
                    <span className="text-gray-700">{tEnum('role', role)}</span>
                    <Link href="/settings/users" className="text-xs font-medium text-brand-600 hover:text-brand-700">
                      {t('settings.org.manage')}
                    </Link>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
}
