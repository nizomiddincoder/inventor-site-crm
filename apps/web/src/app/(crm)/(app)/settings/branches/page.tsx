'use client';

import { useEffect, useState } from 'react';
import { Building2, MapPin, Pencil, Phone, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBranch, type Branch } from '@/lib/branch';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { SettingsTabs } from '@/components/settings-tabs';
import { Badge, Button, Card, EmptyState, Field, Input, Skeleton } from '@/components/ui';
import { ConfirmDialog, Dialog } from '@/components/dialog';
import { Table, Td, Th, Tr } from '@/components/table';

const EMPTY = { name: '', address: '', phone: '', isActive: true };

export default function BranchesSettingsPage() {
  const { can } = useAuth();
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { branches, branchId, setBranchId, reload } = useBranch();
  const [loaded, setLoaded] = useState(false);
  const canManage = can('settings.manage');

  const [editing, setEditing] = useState<Branch | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<Branch | null>(null);
  const [deleting, setDeleting] = useState(false);

  // The provider fetched the list on app load; refresh once here for fresh counts.
  useEffect(() => {
    void reload().finally(() => setLoaded(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY);
    setFormOpen(true);
  };
  const openEdit = (b: Branch) => {
    setEditing(b);
    setForm({ name: b.name, address: b.address ?? '', phone: b.phone ?? '', isActive: b.isActive });
    setFormOpen(true);
  };

  const save = async () => {
    if (form.name.trim().length < 2) {
      toast.error(t('common.required'), t('branch.f.nameHint'));
      return;
    }
    setSaving(true);
    try {
      const body = { name: form.name.trim(), address: form.address.trim() || null, phone: form.phone.trim() || null, isActive: form.isActive };
      const res = editing ? await api.patch(`/branches/${editing.id}`, body) : await api.post('/branches', body);
      toast.success(tMsg(res.message));
      setFormOpen(false);
      await reload();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      const res = await api.delete(`/branches/${toDelete.id}`);
      toast.success(tMsg(res.message));
      if (toDelete.id === branchId) setBranchId(null);
      setToDelete(null);
      await reload();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <PageHeader title={t('nav.settings')} description={t('settings.subtitle')} />
      <SettingsTabs active="branches" />

      <Card>
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-3.5">
          <div>
            <p className="text-sm font-semibold text-gray-900">{t('branch.title')}</p>
            <p className="text-xs text-gray-500">{t('branch.subtitle')}</p>
          </div>
          {canManage ? <Button size="sm" onClick={openCreate}>+ {t('branch.add')}</Button> : null}
        </div>

        {!loaded ? (
          <div className="space-y-3 px-5 py-4">
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12" />)}
          </div>
        ) : branches.length === 0 ? (
          <EmptyState
            icon={<Building2 className="h-6 w-6" />}
            title={t('branch.empty.title')}
            description={t('branch.empty.desc')}
            action={canManage ? <Button size="sm" onClick={openCreate}>+ {t('branch.add')}</Button> : undefined}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t('branch.col.name')}</Th>
                <Th>{t('branch.col.contacts')}</Th>
                <Th className="text-right">{t('branch.col.students')}</Th>
                <Th className="text-right">{t('branch.col.groups')}</Th>
                <Th className="text-right">{t('branch.col.leads')}</Th>
                <Th>{t('branch.col.status')}</Th>
                {canManage ? <Th className="w-24">{''}</Th> : null}
              </tr>
            </thead>
            <tbody>
              {branches.map((b) => (
                <Tr key={b.id}>
                  <Td>
                    <div className="flex items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                        <Building2 className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-gray-900">{b.name}</p>
                        {b.id === branchId ? <p className="text-xs text-brand-600">{t('branch.current')}</p> : null}
                      </div>
                    </div>
                  </Td>
                  <Td className="text-gray-500">
                    {b.address ? <p className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 text-gray-400" />{b.address}</p> : null}
                    {b.phone ? <p className="flex items-center gap-1.5"><Phone className="h-3.5 w-3.5 text-gray-400" />{b.phone}</p> : null}
                    {!b.address && !b.phone ? '—' : null}
                  </Td>
                  <Td className="text-right tabular-nums">{b.studentsCount ?? 0}</Td>
                  <Td className="text-right tabular-nums">{b.groupsCount ?? 0}</Td>
                  <Td className="text-right tabular-nums">{b.leadsCount ?? 0}</Td>
                  <Td>
                    <Badge color={b.isActive ? 'green' : 'gray'}>{b.isActive ? t('branch.active') : t('branch.inactive')}</Badge>
                  </Td>
                  {canManage ? (
                    <Td>
                      <div className="flex justify-end gap-1">
                        <button onClick={() => openEdit(b)} className="rounded-lg p-2 text-gray-400 hover:bg-gray-50 hover:text-gray-700" title={t('common.edit')} aria-label={t('common.edit')}>
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button onClick={() => setToDelete(b)} className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600" title={t('common.delete')} aria-label={t('common.delete')}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </Td>
                  ) : null}
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Dialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? t('branch.dialog.edit') : t('branch.dialog.new')}
        description={t('branch.dialog.desc')}
        footer={
          <>
            <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>{t('common.cancel')}</Button>
            <Button onClick={() => void save()} loading={saving}>{t('common.save')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={t('branch.f.name')} required>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t('branch.f.namePh')} autoFocus />
          </Field>
          <Field label={t('branch.f.address')}>
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </Field>
          <Field label={t('branch.f.phone')}>
            <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+998 90 123 45 67" />
          </Field>
          <label className="flex items-center gap-2.5 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-500"
            />
            {t('branch.active')}
          </label>
        </div>
      </Dialog>

      <ConfirmDialog
        open={Boolean(toDelete)}
        onClose={() => setToDelete(null)}
        onConfirm={() => void remove()}
        loading={deleting}
        title={t('branch.delete.title')}
        message={t('branch.delete.message', { name: toDelete?.name ?? '' })}
      />
    </div>
  );
}
