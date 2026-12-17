'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { formatDate } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Button, Skeleton } from '@/components/ui';
import { Dialog } from '@/components/dialog';

interface TrialGroup {
  id: string;
  name: string;
  startDate: string;
  days: number[];
  startTime: string;
  endTime: string;
  maxStudents: number | null;
  students: number;
  held: number;
  trialLessons: number;
  course: { name: string };
  teacher: { fullName: string } | null;
}

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/** A lead comes for the trial lessons: pick the group (still being collected) they will try. */
export function TrialDialog({ lead, onClose, onDone }: { lead: { id: string; fullName: string } | null; onClose: () => void; onDone: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const groups = useApiQuery<TrialGroup[]>(lead ? `/leads/${lead.id}/trial-groups` : null);
  const [picked, setPicked] = useState('');
  const [saving, setSaving] = useState(false);
  // a new lead starts with nothing chosen; with only one group it is chosen already
  useEffect(() => setPicked(''), [lead?.id]);
  const list = groups.data ?? [];
  const chosen = picked || (list.length === 1 ? list[0]!.id : '');

  const save = async () => {
    if (!lead || !chosen || saving) return;
    setSaving(true);
    try {
      const res = await api.post(`/leads/${lead.id}/trial`, { groupId: chosen });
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
      open={Boolean(lead)}
      onClose={onClose}
      title={t('trial.title')}
      description={lead ? `${lead.fullName} · ${t('trial.desc')}` : undefined}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void save()} loading={saving} disabled={!chosen}>
            {t('trial.add')}
          </Button>
        </>
      }
    >
      {groups.loading && !groups.data ? (
        <Skeleton className="h-28" />
      ) : list.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-500">{t('trial.none')}</p>
      ) : (
        <ul className="space-y-2" role="radiogroup">
          {list.map((g) => {
            const full = g.maxStudents !== null && g.students >= g.maxStudents;
            return (
              <li key={g.id}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={chosen === g.id}
                  disabled={full}
                  onClick={() => setPicked(g.id)}
                  className={clsx(
                    'flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors disabled:opacity-50',
                    chosen === g.id ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-500/30' : 'border-gray-200 hover:bg-gray-50'
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-gray-900">{g.name}</span>
                    <span className="block truncate text-xs text-gray-500">
                      {[g.days.map((d) => t(`schedule.days.${DAY_KEYS[d]}`)).join(', '), `${g.startTime}–${g.endTime}`, g.teacher?.fullName, formatDate(g.startDate)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-bold tabular-nums text-gray-900">
                      {g.students}
                      {g.maxStudents ? ` / ${g.maxStudents}` : ''}
                    </span>
                    <span className="block text-[11px] font-semibold text-brand-700">{t('trial.held', { held: Math.min(g.held, g.trialLessons), n: g.trialLessons })}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}
