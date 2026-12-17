'use client';

import { useState } from 'react';
import { DoorOpen, Pencil, Trash2, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBranch } from '@/lib/branch';
import { useI18n } from '@/lib/i18n';
import { useApiQuery } from '@/lib/hooks';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { SettingsTabs } from '@/components/settings-tabs';
import { BranchSelectField } from '@/components/branch-select';
import { Button, Card, EmptyState, Field, Input, Skeleton } from '@/components/ui';
import { ConfirmDialog, Dialog } from '@/components/dialog';
import { Table, Td, Th, Tr } from '@/components/table';

interface Room {
  id: string;
  name: string;
  capacity: number | null;
  branchId: string | null;
  branch?: { id: string; name: string } | null;
  groupsCount?: number;
}

const EMPTY = { name: '', capacity: '', branchId: '' };

export default function RoomsSettingsPage() {
  const { can } = useAuth();
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { branches, branchId: currentBranch } = useBranch();
  const canManage = can('settings.manage');
  const rooms = useApiQuery<Room[]>('/rooms');

  const [editing, setEditing] = useState<Room | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<Room | null>(null);
  const [deleting, setDeleting] = useState(false);

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY, branchId: currentBranch ?? '' });
    setFormOpen(true);
  };
  const openEdit = (r: Room) => {
    setEditing(r);
    setForm({ name: r.name, capacity: r.capacity ? String(r.capacity) : '', branchId: r.branchId ?? '' });
    setFormOpen(true);
  };

  const save = async () => {
    if (!form.name.trim()) {
      toast.error(t('common.required'), t('room.f.nameHint'));
      return;
    }
    const capacity = form.capacity.trim() ? Number(form.capacity) : null;
    if (capacity !== null && (!Number.isInteger(capacity) || capacity <= 0)) {
      toast.error(t('common.required'), t('room.f.capacityHint'));
      return;
    }
    setSaving(true);
    try {
      const body = { name: form.name.trim(), capacity, branchId: form.branchId || null };
      const res = editing ? await api.patch(`/rooms/${editing.id}`, body) : await api.post('/rooms', body);
      toast.success(tMsg(res.message));
      setFormOpen(false);
      await rooms.refetch();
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
      const res = await api.delete(`/rooms/${toDelete.id}`);
      toast.success(tMsg(res.message));
      setToDelete(null);
      await rooms.refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
      setToDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const list = rooms.data ?? [];

  return (
    <div>
      <PageHeader title={t('nav.settings')} description={t('settings.subtitle')} />
      <SettingsTabs active="rooms" />

      <Card>
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-3.5">
          <div>
            <p className="text-sm font-semibold text-gray-900">{t('room.title')}</p>
            <p className="text-xs text-gray-500">{t('room.subtitle')}</p>
          </div>
          {canManage ? <Button size="sm" onClick={openCreate}>+ {t('room.add')}</Button> : null}
        </div>

        {rooms.loading && !rooms.data ? (
          <div className="space-y-3 px-5 py-4">
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12" />)}
          </div>
        ) : list.length === 0 ? (
          <EmptyState
            icon={<DoorOpen className="h-6 w-6" />}
            title={t('room.empty.title')}
            description={t('room.empty.desc')}
            action={canManage ? <Button size="sm" onClick={openCreate}>+ {t('room.add')}</Button> : undefined}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t('room.col.name')}</Th>
                <Th className="text-right">{t('room.col.capacity')}</Th>
                {branches.length ? <Th>{t('branch.field')}</Th> : null}
                <Th className="text-right">{t('room.col.groups')}</Th>
                {canManage ? <Th className="w-24">{''}</Th> : null}
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <Tr key={r.id}>
                  <Td>
                    <div className="flex items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                        <DoorOpen className="h-4 w-4" />
                      </span>
                      <p className="truncate font-medium text-gray-900">{r.name}</p>
                    </div>
                  </Td>
                  <Td className="text-right tabular-nums text-gray-600">
                    {r.capacity ? (
                      <span className="inline-flex items-center gap-1.5"><Users className="h-3.5 w-3.5 text-gray-400" />{r.capacity}</span>
                    ) : '—'}
                  </Td>
                  {branches.length ? <Td className="text-gray-500">{r.branch?.name ?? t('branch.none')}</Td> : null}
                  <Td className="text-right tabular-nums">{r.groupsCount ?? 0}</Td>
                  {canManage ? (
                    <Td>
                      <div className="flex justify-end gap-1">
                        <button onClick={() => openEdit(r)} className="rounded-lg p-2 text-gray-400 hover:bg-gray-50 hover:text-gray-700" title={t('common.edit')} aria-label={t('common.edit')}>
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button onClick={() => setToDelete(r)} className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600" title={t('common.delete')} aria-label={t('common.delete')}>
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
        title={editing ? t('room.dialog.edit') : t('room.dialog.new')}
        description={t('room.dialog.desc')}
        footer={
          <>
            <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>{t('common.cancel')}</Button>
            <Button onClick={() => void save()} loading={saving}>{t('common.save')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={t('room.f.name')} required>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t('room.f.namePh')} autoFocus />
          </Field>
          <Field label={t('room.f.capacity')}>
            <Input type="number" min={1} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} placeholder="16" />
          </Field>
          <BranchSelectField value={form.branchId} onChange={(id) => setForm({ ...form, branchId: id })} />
        </div>
      </Dialog>

      <ConfirmDialog
        open={Boolean(toDelete)}
        onClose={() => setToDelete(null)}
        onConfirm={() => void remove()}
        loading={deleting}
        title={t('room.delete.title')}
        message={t('room.delete.message', { name: toDelete?.name ?? '' })}
      />
    </div>
  );
}
