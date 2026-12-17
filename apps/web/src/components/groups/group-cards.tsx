'use client';

import type { ReactNode } from 'react';
import { BookOpen, Clock, UserRound } from 'lucide-react';
import { groupColorOf } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { STATUS_BADGE_COLORS } from '@/lib/constants';
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui';
import { FitText } from '@/components/fit-text';

export interface CardGroup {
  id: string;
  name: string;
  color?: string | null;
  status: string;
  days: number[];
  startTime: string;
  endTime: string;
  course?: { name: string } | null;
  teacher?: { fullName: string } | null;
  room?: { name: string } | null;
  studentsCount: number;
}

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/** Every running and collecting group as a card; a page adds its own figure to each. */
export function GroupCards({ figure, onPick }: { figure: (group: CardGroup) => { value: ReactNode; label: string }; onPick: (group: CardGroup) => void }) {
  const { t, tEnum } = useI18n();
  const groups = useApiQuery<CardGroup[]>('/groups?limit=100');
  const list = (groups.data ?? []).filter((g) => g.status === 'ACTIVE' || g.status === 'RECRUITING');

  if (groups.loading && !groups.data) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-44 rounded-3xl" />
        ))}
      </div>
    );
  }
  if (!list.length) {
    return (
      <Card>
        <EmptyState title={t('gc.empty')} />
      </Card>
    );
  }
  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {list.map((g) => {
        const color = groupColorOf(g);
        const extra = figure(g);
        return (
          <li key={g.id}>
            <button
              type="button"
              onClick={() => onPick(g)}
              className="row-card flex h-full w-full flex-col gap-2 rounded-3xl border bg-card p-4 text-left shadow-card"
              style={{ ['--stage' as string]: color }}
            >
              <span className="flex w-full items-center gap-2">
                <span aria-hidden className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-gray-900">{g.name}</span>
                <Badge color={STATUS_BADGE_COLORS[g.status]}>{tEnum('groupStatus', g.status)}</Badge>
              </span>
              <span className="space-y-1 text-xs text-gray-500">
                <span className="flex items-center gap-1.5">
                  <BookOpen className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{[g.course?.name, g.room?.name].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <UserRound className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{g.teacher?.fullName ?? '—'}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {g.days.map((d) => t(`schedule.days.${DAY_KEYS[d]}`)).join(', ')} · {g.startTime}–{g.endTime}
                  </span>
                </span>
              </span>
              <span className="mt-auto flex w-full items-end justify-between gap-3 pt-1">
                <span className="min-w-0">
                  <FitText className="text-3xl font-extrabold leading-none tabular-nums text-gray-900">{g.studentsCount}</FitText>
                  <span className="block truncate text-[11px] font-medium text-gray-500">{t('gc.students')}</span>
                </span>
                <span className="min-w-0 text-right">
                  <FitText className="text-3xl font-extrabold leading-none tabular-nums text-brand-600">{extra.value}</FitText>
                  <span className="block truncate text-[11px] font-medium text-gray-500">{extra.label}</span>
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
