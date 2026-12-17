'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Button, Field, Select } from '@/components/ui';
import { Dialog } from '@/components/dialog';

export interface Transfer {
  studentId: string;
  studentName: string;
  enrollmentId: string;
  groupId: string | null;
}

interface GroupOption {
  id: string;
  name: string;
  status: string;
  course?: { name: string } | null;
}

/** Moves a student's place to another group; they and the teachers are told by the bot. */
export function TransferDialog({ move, onClose, onDone }: { move: Transfer | null; onClose: () => void; onDone: () => void }) {
  const { t, tMsg, tEnum } = useI18n();
  const toast = useToast();
  const groups = useApiQuery<GroupOption[]>(move ? '/groups?limit=100' : null);
  const [groupId, setGroupId] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => setGroupId(''), [move?.enrollmentId]);
  const open = (groups.data ?? []).filter((g) => g.id !== move?.groupId && (g.status === 'RECRUITING' || g.status === 'ACTIVE'));

  const save = async () => {
    if (!move || !groupId || saving) return;
    setSaving(true);
    try {
      const res = await api.post(`/students/${move.studentId}/enrollments/${move.enrollmentId}/transfer`, { groupId });
      toast.success(tMsg(res.message));
      onDone();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={Boolean(move)}
      onClose={onClose}
      title={t('move.title')}
      description={move?.studentName}
      width="max-w-md"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void save()} loading={saving} disabled={!groupId}>
            {t('move.action')}
          </Button>
        </>
      }
    >
      <Field label={t('nav.groups')} required hint={t('move.hint')}>
        <Select className="w-full" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
          <option value="">{open.length || groups.loading ? t('schedule.dialog.selectGroup') : t('move.none')}</option>
          {open.map((g) => (
            <option key={g.id} value={g.id}>
              {[g.name, g.course?.name, tEnum('groupStatus', g.status)].filter(Boolean).join(' · ')}
            </option>
          ))}
        </Select>
      </Field>
    </Dialog>
  );
}
