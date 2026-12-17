'use client';

import clsx from 'clsx';
import { Clock, Pencil, Phone, PhoneCall } from 'lucide-react';
import { formatCurrency, formatDate, type LeadSource, type LeadStatus } from '@edu-crm/shared';
import { useI18n } from '@/lib/i18n';
import { LEAD_STAGE_HEX } from '@/lib/constants';

export interface Lead {
  id: string;
  /** Place in the order the centre's leads arrived. */
  number?: number;
  branchId?: string | null;
  fullName: string;
  phone: string;
  telegramUsername?: string | null;
  region?: string | null;
  amount?: string | number | null;
  courseId?: string | null;
  course?: { id: string; name: string; price?: string | number | null } | null;
  source: LeadSource;
  status: LeadStatus;
  assignedTo?: { id: string; fullName: string } | null;
  notes?: string | null;
  convertedStudentId?: string | null;
  lastContactAt?: string | null;
  nextContactAt?: string | null;
  createdAt: string;
}

/** The deal is worth the agreed amount, else the course price. */
export const leadValue = (lead: Lead): number => Number(lead.amount ?? lead.course?.price ?? 0);

const clock = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

const isOpen = (status: LeadStatus) => status !== 'ENROLLED' && status !== 'LOST';

/** How long the lead has been waiting since the last contact. */
export function LeadAge({ lead }: { lead: Lead }) {
  const { t } = useI18n();
  if (!isOpen(lead.status)) return null;
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(lead.lastContactAt ?? lead.createdAt).getTime()) / 60_000));
  const label = minutes < 60 ? t('lb.age.min', { n: minutes }) : minutes < 1440 ? t('lb.age.hour', { n: Math.floor(minutes / 60) }) : t('lb.age.day', { n: Math.floor(minutes / 1440) });
  return (
    <span
      className={clsx(
        'inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold',
        minutes < 1440 ? 'bg-brand-50 text-brand-700' : minutes < 4320 ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-700'
      )}
    >
      <Clock className="h-3 w-3" /> {label}
    </span>
  );
}

export function FollowUp({ lead }: { lead: Lead }) {
  const { t } = useI18n();
  if (!lead.nextContactAt || !isOpen(lead.status)) return null;
  const at = new Date(lead.nextContactAt);
  const days = Math.round((dayStart(at) - dayStart(new Date())) / 86_400_000);
  const text =
    days < 0 ? t('lb.next.late', { date: formatDate(at) }) : days === 0 ? t('lb.next.today', { time: clock(at) }) : days === 1 ? t('lb.next.tomorrow', { time: clock(at) }) : t('lb.next.on', { date: formatDate(at) });
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold', days < 0 ? 'bg-red-50 text-red-700' : days === 0 ? 'bg-amber-50 text-amber-700' : 'bg-brand-50 text-brand-700')}>
      <PhoneCall className="h-3 w-3" /> {text}
    </span>
  );
}

export function LeadCard({
  lead,
  canWrite,
  selecting,
  selected,
  onSelect,
  onOpen,
  onEdit,
  onDragStart,
}: {
  lead: Lead;
  canWrite: boolean;
  selecting: boolean;
  selected: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onEdit: () => void;
  onDragStart: (e: React.DragEvent) => void;
}) {
  const { t, tEnum } = useI18n();
  const value = leadValue(lead);
  return (
    <div
      draggable={canWrite && !selecting}
      onDragStart={onDragStart}
      onClick={(e) => {
        if (selecting) return onSelect();
        // the phone number and the buttons keep their own job
        if (!(e.target as HTMLElement).closest('a, button, input')) onOpen();
      }}
      style={{ ['--stage' as string]: LEAD_STAGE_HEX[lead.status] }}
      className={clsx(
        'lead-card rounded-xl border bg-card p-3 shadow-sm transition-shadow hover:shadow-md',
        selected ? 'border-brand-500 ring-2 ring-brand-500/30' : 'border-gray-200',
        'cursor-pointer'
      )}
    >
      <div className="flex items-center gap-2">
        {selecting ? <input type="checkbox" readOnly checked={selected} aria-label={lead.fullName} className="h-4 w-4 shrink-0 accent-[rgb(var(--c-brand-500))]" /> : null}
        <p className="min-w-0 flex-1 truncate text-sm font-bold text-gray-900">{lead.course?.name ?? tEnum('leadSource', lead.source)}</p>
        <LeadAge lead={lead} />
        {canWrite && !selecting ? (
          <button type="button" onClick={onEdit} title={t('common.edit')} aria-label={t('common.edit')} className="shrink-0 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
            <Pencil className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      <div className="mt-2 flex items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums text-white" style={{ backgroundColor: LEAD_STAGE_HEX[lead.status] }}>
          {/* the lead's number in the centre */}
          {lead.number ? `#${lead.number}` : null}
        </span>
        <div className="min-w-0">
          <button type="button" onClick={selecting ? undefined : onOpen} className="block max-w-full truncate text-left text-sm font-semibold text-gray-900 hover:text-brand-600">
            {lead.fullName}
          </button>
          <a href={`tel:${lead.phone.replace(/[^+\d]/g, '')}`} className="flex items-center gap-1 text-xs font-medium text-sky-600 hover:underline">
            <Phone className="h-3 w-3" /> {lead.phone}
          </a>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-gray-100 pt-2">
        <span className="text-xs font-medium text-gray-600">{formatDate(lead.createdAt)}</span>
        <FollowUp lead={lead} />
        {value > 0 ? <span className="ml-auto text-sm font-extrabold tabular-nums text-gray-900">{formatCurrency(value)}</span> : null}
      </div>
    </div>
  );
}
