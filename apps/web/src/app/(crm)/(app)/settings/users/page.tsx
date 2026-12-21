'use client';

import { useState } from 'react';
import { Copy, Eye, KeyRound, Laptop, Link2, Pencil, ShieldCheck, Users } from 'lucide-react';
import { SessionsList, type SessionRow } from '@/components/settings/sessions-list';
import clsx from 'clsx';
import Link from 'next/link';
import { ASSIGNABLE_STAFF_ROLES, ALL_BRANCH_ROLES, formatDate, roleHasPermission, PERMISSION_GROUPS, Role } from '@edu-crm/shared';
import type { Permission } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/layout/page-header';
import { Avatar, Badge, Button, Card, ErrorState, Field, Input, Select, Skeleton } from '@/components/ui';
import { ConfirmDialog, Dialog } from '@/components/dialog';
import { Table, Td, Th, Tr } from '@/components/table';
import { SettingsTabs } from '@/components/settings-tabs';
import { SecretDialog, loginLink, type Credentials } from '@/components/secret-dialog';
import { QuestionnaireField, uploadQuestionnaire } from '@/components/questionnaire-field';

const MATRIX_ROLES: Role[] = [Role.ORG_ADMIN, Role.OPERATOR, Role.TEACHER, Role.STUDENT];
const STAFF_ROLES = ASSIGNABLE_STAFF_ROLES as Role[];
const ROLE_COLORS: Partial<Record<Role, 'violet' | 'blue' | 'green' | 'amber' | 'sky'>> = {
  ORG_ADMIN: 'violet',
  MANAGER: 'blue',
  OPERATOR: 'green',
  CASHIER: 'green',
  CALL_CENTER: 'amber',
  TEACHER: 'sky',
};

interface UserRow {
  id: string;
  fullName: string;
  email: string;
  phone?: string | null;
  avatarUrl?: string | null;
  /** The Super admin can look the issued password up. */
  hasStoredPassword?: boolean;
  role: Role;
  status: string;
  lastLoginAt?: string | null;
  passwordChangedAt?: string | null;
  twoFactorEnabled?: boolean;
  activeSessions?: number;
  lastSeenAt?: string | null;
  lastIp?: string | null;
  lastDevice?: string | null;
  createdAt: string;
  branches: { id: string; name: string }[];
}

interface FormState {
  fullName: string;
  email: string;
  phone: string;
  role: Role;
  password: string;
  branchIds: string[];
}

const EMPTY_FORM: FormState = { fullName: '', email: '', phone: '', role: Role.OPERATOR, password: '', branchIds: [] };

export default function RolesSettingsPage() {
  const { can, user: me } = useAuth();
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const { data: users, loading, error, refetch } = useApiQuery<UserRow[]>('/users?limit=100');
  const { data: branches } = useApiQuery<{ id: string; name: string; isActive?: boolean }[]>('/branches');

  const [editing, setEditing] = useState<UserRow | 'new' | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [docFile, setDocFile] = useState<File | null>(null);
  const [tab, setTab] = useState<'users' | 'matrix'>('users');
  const [secret, setSecret] = useState<Credentials | null>(null);
  const [resetFor, setResetFor] = useState<UserRow | null>(null);
  const [resetting, setResetting] = useState(false);
  // Security: one person's sessions / two-factor
  const [sessionsFor, setSessionsFor] = useState<UserRow | null>(null);
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [busySession, setBusySession] = useState<string | null>(null);
  const [mfaResetFor, setMfaResetFor] = useState<UserRow | null>(null);
  const [allOutFor, setAllOutFor] = useState<UserRow | null>(null);
  const [secBusy, setSecBusy] = useState(false);

  const openSessions = async (u: UserRow) => {
    setSessionsFor(u);
    setSessions(null);
    try {
      const res = await api.get<SessionRow[]>(`/users/${u.id}/sessions`);
      setSessions(res.data);
    } catch {
      setSessions([]);
    }
  };

  const endSession = async (s: SessionRow) => {
    if (!sessionsFor) return;
    setBusySession(s.id);
    try {
      await api.delete(`/users/${sessionsFor.id}/sessions/${s.id}`);
      setSessions((cur) => (cur ?? []).filter((x) => x.id !== s.id));
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusySession(null);
    }
  };

  const secAction = async (request: () => Promise<{ message?: string }>, done: () => void) => {
    setSecBusy(true);
    try {
      const res = await request();
      toast.success(tMsg(res.message));
      done();
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSecBusy(false);
    }
  };

  const canManage = can('users.manage');
  const canSeePasswords = can('users.passwords');
  const [viewing, setViewing] = useState<string | null>(null);

  const viewPassword = async (u: UserRow) => {
    setViewing(u.id);
    try {
      const res = await api.get<{ password: string | null; email: string; phone?: string | null }>(`/users/${u.id}/password`);
      if (!res.data.password) {
        toast.error(t('settings.users.passwordUnknown'), t('settings.users.passwordUnknownHint'));
        return;
      }
      setSecret({ name: u.fullName, login: res.data.email, phone: res.data.phone, password: res.data.password, mode: 'view' });
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setViewing(null);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(loginLink());
      toast.success(t('settings.users.linkCopied'));
    } catch {
      /* clipboard blocked — the link is visible and selectable */
    }
  };
  const branchList = (branches ?? []).filter((b) => b.isActive !== false);
  const roleIsAllBranches = (ALL_BRANCH_ROLES as Role[]).includes(form.role);

  const openNew = () => {
    setForm(EMPTY_FORM);
    setDocFile(null);
    setEditing('new');
  };
  const openEdit = (u: UserRow) => {
    setDocFile(null);
    setForm({ fullName: u.fullName, email: u.email, phone: u.phone ?? '', role: u.role, password: '', branchIds: u.branches.map((b) => b.id) });
    setEditing(u);
  };

  const toggleBranch = (id: string) =>
    setForm((f) => ({ ...f, branchIds: f.branchIds.includes(id) ? f.branchIds.filter((x) => x !== id) : [...f.branchIds, id] }));

  // The employee is saved at this point; a failed file must not look like a failed hire.
  const saveQuestionnaire = async (userId: string) => {
    if (!docFile) return;
    try {
      await uploadQuestionnaire(docFile, { userId });
    } catch (err) {
      toast.error(t('doc.failed'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  const save = async () => {
    if (!form.fullName.trim() || (editing === 'new' && !form.email.trim())) {
      toast.error(t('common.required'));
      return;
    }
    if (form.password && form.password.length < 8) {
      toast.error(t('common.required'), t('settings.users.dialog.passwordHint'));
      return;
    }
    // an Admin runs exactly one branch
    const branchIds = roleIsAllBranches ? [] : form.role === Role.MANAGER ? form.branchIds.slice(0, 1) : form.branchIds;
    if (form.role === Role.MANAGER && !branchIds.length) {
      toast.error(t('settings.users.dialog.chooseBranch'));
      return;
    }
    setSaving(true);
    try {
      if (editing === 'new') {
        const res = await api.post<{ id: string; email: string; password: string; fullName: string }>('/users', {
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          phone: form.phone.trim() || null,
          role: form.role,
          branchIds,
          ...(form.password ? { password: form.password } : {}),
        });
        toast.success(tMsg(res.message));
        await saveQuestionnaire(res.data.id);
        setSecret({ name: res.data.fullName, login: res.data.email, phone: form.phone.trim() || null, password: res.data.password });
      } else if (editing) {
        const res = await api.patch(`/users/${editing.id}`, {
          fullName: form.fullName.trim(),
          phone: form.phone.trim() || null,
          ...(editing.id !== me?.id ? { role: form.role } : {}),
          branchIds,
        });
        toast.success(tMsg(res.message));
        await saveQuestionnaire(editing.id);
      }
      setEditing(null);
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  const resetPassword = async () => {
    if (!resetFor) return;
    setResetting(true);
    try {
      const res = await api.post<{ password: string; email: string; phone?: string | null }>(`/users/${resetFor.id}/reset-password`, {});
      toast.success(tMsg(res.message));
      setSecret({ name: resetFor.fullName, login: res.data.email, phone: res.data.phone, password: res.data.password });
      setResetFor(null);
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setResetting(false);
    }
  };

  const changeStatus = async (id: string, status: string) => {
    try {
      const res = await api.patch(`/users/${id}`, { status });
      toast.success(tMsg(res.message));
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  // the staff section's own two views, set apart from the settings tabs above
  const viewSwitch = (
    <div role="tablist" className="flex gap-1 rounded-2xl border-2 border-brand-500/40 bg-brand-500/10 p-1">
      {(
        [
          { key: 'users', label: t('settings.users.team'), icon: Users },
          { key: 'matrix', label: t('settings.tab.matrix'), icon: ShieldCheck },
        ] as const
      ).map((v) => (
        <button
          key={v.key}
          type="button"
          role="tab"
          aria-selected={tab === v.key}
          onClick={() => setTab(v.key)}
          className={clsx(
            'inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-bold transition-colors',
            tab === v.key ? 'bg-primary text-primary-fg shadow' : 'text-gray-700 hover:bg-brand-500/15',
          )}
        >
          <v.icon className="h-4 w-4 shrink-0" /> {v.label}
        </button>
      ))}
    </div>
  );

  return (
    <div>
      <PageHeader title={t('nav.settings')} description={t('settings.subtitle')} />
      <SettingsTabs active="users" />

      {tab === 'users' ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-5 py-3">
            {viewSwitch}
            <p className="min-w-0 flex-1 text-xs text-gray-500">{t('settings.users.teamHint')}</p>
            {canManage ? <Button size="sm" onClick={openNew}>+ {t('settings.users.add')}</Button> : null}
          </div>
          {/* One sign-in link for everybody — hand it over together with the login and password. */}
          <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 bg-brand-50/40 px-5 py-2.5 text-xs">
            <Link2 className="h-4 w-4 text-brand-600" />
            <span className="font-medium text-gray-700">{t('settings.users.loginLink')}:</span>
            <code suppressHydrationWarning className="select-all rounded bg-card px-2 py-0.5 text-gray-800">{loginLink()}</code>
            <button
              type="button"
              onClick={() => void copyLink()}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-brand-600 hover:bg-brand-50"
            >
              <Copy className="h-3.5 w-3.5" /> {t('secret.copy')}
            </button>
            <span className="text-gray-400">{t('settings.users.loginLinkHint')}</span>
          </div>
          {loading && !users ? (
            <div className="space-y-3 px-5 py-4">
              {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12" />)}
            </div>
          ) : error ? (
            <ErrorState message={error} onRetry={refetch} />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t('settings.users.col.name')}</Th>
                  <Th>{t('settings.users.col.login')}</Th>
                  <Th>{t('settings.users.col.role')}</Th>
                  <Th>{t('settings.users.col.branches')}</Th>
                  <Th>{t('settings.users.col.status')}</Th>
                  <Th>{t('settings.users.col.lastLogin')}</Th>
                  <Th>{t('sec.sessions.title')}</Th>
                  {canManage ? <Th align="right">{t('common.actions')}</Th> : null}
                </tr>
              </thead>
              <tbody>
                {(users ?? []).map((u) => {
                  const allBranches = (ALL_BRANCH_ROLES as Role[]).includes(u.role) || u.branches.length === 0;
                  const isMe = u.id === me?.id;
                  return (
                    <Tr key={u.id}>
                      <Td className="font-medium text-gray-900">
                        <div className="flex items-center gap-2.5">
                          <Avatar name={u.fullName} src={u.avatarUrl} className="h-8 w-8 shrink-0" />
                          <span>{u.fullName}</span>
                        </div>
                      </Td>
                      <Td className="text-gray-500">
                        <div>{u.email}</div>
                        {u.phone ? <div className="text-xs text-gray-400">{u.phone}</div> : null}
                      </Td>
                      <Td>
                        {/* one shape for every role: same size, one line, its own colour */}
                        <Badge color={ROLE_COLORS[u.role] ?? 'gray'} className="h-7 w-28 justify-center whitespace-nowrap !text-xs font-semibold">{tEnum('role', u.role)}</Badge>
                      </Td>
                      <Td>
                        {allBranches ? (
                          <span className="text-xs text-gray-400">{t('settings.users.allBranches')}</span>
                        ) : (
                          <div className="flex max-w-[220px] flex-wrap gap-1">
                            {u.branches.map((b) => <Badge key={b.id} color="green">{b.name}</Badge>)}
                          </div>
                        )}
                      </Td>
                      <Td>
                        {canManage && !isMe ? (
                          <button onClick={() => void changeStatus(u.id, u.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE')} title={t('settings.users.toggleStatus')}>
                            <Badge color={u.status === 'ACTIVE' ? 'green' : 'gray'}>
                              {tEnum('courseStatus', u.status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE')}
                            </Badge>
                          </button>
                        ) : (
                          <Badge color={u.status === 'ACTIVE' ? 'green' : 'gray'}>{tEnum('courseStatus', u.status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE')}</Badge>
                        )}
                      </Td>
                      <Td className="text-gray-400">{u.lastLoginAt ? formatDate(u.lastLoginAt) : t('common.never')}</Td>
                      <Td>
                        <div className="flex flex-col items-start gap-1 text-xs">
                          <button
                            type="button"
                            onClick={() => void openSessions(u)}
                            className="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline"
                            title={u.lastIp ? `${u.lastDevice ?? ''} · ${u.lastIp}` : undefined}
                          >
                            <Laptop className="h-3.5 w-3.5" /> {t('sec.users.online', { n: u.activeSessions ?? 0 })}
                          </button>
                          {u.twoFactorEnabled ? <Badge color="green">2FA</Badge> : null}
                          <span className="text-gray-400">
                            {u.passwordChangedAt ? t('sec.users.passwordChanged', { date: formatDate(u.passwordChangedAt) }) : t('sec.users.passwordNever')}
                          </span>
                        </div>
                      </Td>
                      {canManage ? (
                        <Td align="right">
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="ghost" onClick={() => openEdit(u)}>
                              <Pencil className="h-3.5 w-3.5" /> {t('common.edit')}
                            </Button>
                            {canSeePasswords && !isMe ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={viewing === u.id}
                                title={u.hasStoredPassword ? t('settings.users.viewPassword') : t('settings.users.passwordUnknownHint')}
                                onClick={() => void viewPassword(u)}
                              >
                                <Eye className="h-3.5 w-3.5" /> {t('settings.users.viewPassword')}
                              </Button>
                            ) : null}
                            {!isMe ? (
                              <Button size="sm" variant="outline" onClick={() => setResetFor(u)}>
                                <KeyRound className="h-3.5 w-3.5" /> {t('settings.users.resetPassword')}
                              </Button>
                            ) : null}
                          </div>
                        </Td>
                      ) : null}
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>
      ) : (
        <Card>
          <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-5 py-3">
            {viewSwitch}
            <p className="min-w-0 flex-1 text-xs text-gray-500">{t('settings.matrix.hint')}</p>
          </div>
          <div className="overflow-x-auto px-5 py-4">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr>
                  <th className="px-3 py-2 text-left text-xs font-semibold uppercase text-gray-400">{t('settings.matrix.permission')}</th>
                  {MATRIX_ROLES.map((r) => (
                    <th key={r} className="px-3 py-2 text-center text-xs font-semibold uppercase text-gray-400">
                      {tEnum('role', r)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {PERMISSION_GROUPS.flatMap((group) =>
                  group.permissions.map((permission, idx) => (
                    <tr key={permission} className="border-t border-gray-50">
                      <td className="px-3 py-2 text-gray-700">
                        {idx === 0 ? <span className="mr-2 text-xs font-semibold uppercase text-gray-400">{group.domain}</span> : null}
                        <code className="rounded bg-gray-50 px-1.5 py-0.5 text-xs">{permission}</code>
                      </td>
                      {MATRIX_ROLES.map((role) => {
                        const has = roleHasPermission(role, permission as Permission);
                        return (
                          <td key={role} className="px-3 py-2 text-center">
                            <span className={has ? 'text-brand-600' : 'text-gray-300'}>{has ? '✓' : '—'}</span>
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        width="max-w-2xl"
        title={editing === 'new' ? t('settings.users.dialog.new') : t('settings.users.dialog.edit')}
        description={t('settings.users.dialog.desc')}
        footer={
          <>
            <button onClick={() => setEditing(null)} className="rounded-lg border border-gray-300 bg-card px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">{t('common.cancel')}</button>
            <button onClick={save} disabled={saving} className="rounded-xl bg-primary px-3.5 py-2 text-sm font-medium text-primary-fg hover:bg-primary/90 disabled:opacity-60">
              {saving ? t('common.saving') : editing === 'new' ? t('settings.users.dialog.create') : t('common.save')}
            </button>
          </>
        }
      >
        {/* two columns, so that the whole form is on screen without scrolling */}
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
            <Field label={t('leads.f.fullName')} required>
              <Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </Field>
            <Field label={t('settings.users.dialog.role')} required>
              <Select
                value={form.role}
                className="w-full"
                disabled={editing !== 'new' && editing?.id === me?.id}
                onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
              >
                {/* one main Admin per centre: the role is offered only on his own card */}
                {STAFF_ROLES.filter((r) => r !== Role.ORG_ADMIN || (editing !== 'new' && editing?.role === Role.ORG_ADMIN)).map((r) => (
                  <option key={r} value={r}>{tEnum('role', r)}</option>
                ))}
              </Select>
            </Field>
            <Field label="Email" required={editing === 'new'}>
              <Input type="email" value={form.email} disabled={editing !== 'new'} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label={t('teachers.form.phone')}>
              <Input value={form.phone} placeholder="+998 90 123 45 67" title={t('settings.users.dialog.phoneHint')} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
          </div>
          <p className="text-xs text-gray-500">{t(`settings.users.roleHint.${form.role}`)}</p>

          {form.role === Role.MANAGER ? (
            branchList.length > 0 ? (
              <Field label={t('branch.field')} required>
                <Select value={form.branchIds[0] ?? ''} className="w-full" onChange={(e) => setForm({ ...form, branchIds: e.target.value ? [e.target.value] : [] })}>
                  <option value="">{t('settings.users.dialog.chooseBranch')}</option>
                  {branchList.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </Select>
              </Field>
            ) : (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
                {t('settings.users.dialog.noBranch')}{' '}
                <Link href="/settings/branches" className="font-bold underline">{t('settings.tab.branches')}</Link>
              </p>
            )
          ) : branchList.length > 0 ? (
            <Field label={t('settings.users.dialog.branches')} hint={roleIsAllBranches ? t('settings.users.dialog.branchesAll') : t('settings.users.dialog.branchesHint')}>
              <div className="flex flex-wrap gap-2">
                {branchList.map((b) => {
                  const on = roleIsAllBranches || form.branchIds.includes(b.id);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      disabled={roleIsAllBranches}
                      onClick={() => toggleBranch(b.id)}
                      className={clsx(
                        'rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed',
                        on ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                      )}
                    >
                      {on ? '✓ ' : ''}{b.name}
                    </button>
                  );
                })}
              </div>
            </Field>
          ) : null}

          {editing === 'new' ? (
            <Field label={t('settings.users.dialog.password')}>
              <Input type="text" autoComplete="new-password" placeholder={t('settings.users.dialog.passwordAuto')} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </Field>
          ) : null}

          <QuestionnaireField owner={editing && editing !== 'new' ? { userId: editing.id } : null} file={docFile} onFile={setDocFile} />
        </div>
      </Dialog>

      <ConfirmDialog
        open={resetFor !== null}
        onClose={() => setResetFor(null)}
        onConfirm={resetPassword}
        title={t('settings.users.resetPassword')}
        message={t('settings.users.resetConfirm', { name: resetFor?.fullName ?? '' })}
        confirmLabel={t('settings.users.resetPassword')}
        loading={resetting}
      />

      <Dialog
        open={sessionsFor !== null}
        onClose={() => setSessionsFor(null)}
        title={t('sec.users.sessionsTitle', { name: sessionsFor?.fullName ?? '' })}
        width="max-w-2xl"
        footer={
          <>
            {sessionsFor?.twoFactorEnabled ? (
              <Button variant="outline" onClick={() => setMfaResetFor(sessionsFor)}>
                {t('sec.users.resetTwoFactor')}
              </Button>
            ) : null}
            {sessions && sessions.length > 0 ? (
              <Button variant="danger" onClick={() => setAllOutFor(sessionsFor)}>
                {t('sec.users.signOutAll')}
              </Button>
            ) : null}
          </>
        }
      >
        {sessions === null ? <Skeleton className="h-20" /> : <SessionsList sessions={sessions} busyId={busySession} onRevoke={(s) => void endSession(s)} />}
      </Dialog>

      <ConfirmDialog
        open={mfaResetFor !== null}
        onClose={() => setMfaResetFor(null)}
        onConfirm={() =>
          secAction(
            () => api.post(`/users/${mfaResetFor!.id}/2fa/reset`, {}),
            () => {
              setMfaResetFor(null);
              setSessionsFor(null);
            }
          )
        }
        title={t('sec.users.resetTwoFactor')}
        message={t('sec.users.resetTwoFactorConfirm', { name: mfaResetFor?.fullName ?? '' })}
        confirmLabel={t('sec.users.resetTwoFactor')}
        loading={secBusy}
      />

      <ConfirmDialog
        open={allOutFor !== null}
        onClose={() => setAllOutFor(null)}
        onConfirm={() =>
          secAction(
            () => api.post(`/users/${allOutFor!.id}/sessions/revoke-all`, {}),
            () => {
              setAllOutFor(null);
              setSessions([]);
            }
          )
        }
        title={t('sec.users.signOutAll')}
        message={t('sec.users.signOutAllConfirm', { name: allOutFor?.fullName ?? '' })}
        confirmLabel={t('sec.users.signOutAll')}
        loading={secBusy}
      />

      <SecretDialog value={secret} onClose={() => setSecret(null)} canViewLater={canSeePasswords} />
    </div>
  );
}
