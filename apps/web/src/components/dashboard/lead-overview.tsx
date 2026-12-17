'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { BookOpen, Building2, ChevronDown, CircleHelp, CircleX, Globe, GraduationCap, Handshake, Heart, Instagram, Phone, PhoneCall, PieChart, Send, Sparkles, Target, Users, Waypoints } from 'lucide-react';
import { formatCurrency } from '@edu-crm/shared';
import { useI18n } from '@/lib/i18n';
import { LEAD_STAGE_HEX } from '@/lib/constants';
import { IconChip, RadialGauge, sectionSurface } from '@/components/dashboard/section-style';

export interface LeadSourceRow {
  source: string;
  leads: number;
  enrolled: number;
  conversion: number;
  paid: number | null;
}

export interface LeadStageRow {
  status: string;
  count: number;
  value: number | null;
  latest: { id: string; fullName: string; phone: string }[];
}

/** Both lead blocks are one section, so they share one colour. */
const HUE = 'brand';
const BLOCK = 'relative overflow-hidden rounded-3xl';

/** A block of the lead section: coloured surface, heading with a raised icon. */
function Block({ className, icon, title, hint, chips, children }: { className: string; icon: ReactNode; title: string; hint?: string; chips: ReactNode; children: ReactNode }) {
  return (
    <div style={sectionSurface(HUE)} className={clsx('border bg-card shadow-card', BLOCK, className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
        <div className="flex items-center gap-3">
          <IconChip hue={HUE}>{icon}</IconChip>
          <div>
            <h2 className="text-[15px] font-semibold text-gray-900">{title}</h2>
            {hint ? <p className="text-[11px] text-gray-500">{hint}</p> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-xs font-semibold">{chips}</div>
      </div>
      {children}
    </div>
  );
}

export const SOURCE_ICON: Record<string, typeof Target> = {
  ADVERTISEMENT: Target,
  INSTAGRAM: Instagram,
  TELEGRAM: Send,
  PHONE: Phone,
  WALK_IN: Building2,
  WEBSITE: Globe,
  REFERRAL: Users,
  OTHER: CircleHelp,
};

/** The channel tiles stacked in one narrow column, each a short row (the Leadlar card's pop-up). */
export function LeadSourceStack({ rows, onPick }: { rows: LeadSourceRow[]; onPick: (source: string) => void }) {
  const { t, tEnum } = useI18n();
  const used = rows.filter((r) => r.leads > 0);

  if (used.length === 0) return <p className="py-6 text-center text-sm text-gray-400">{t('ls.empty')}</p>;

  return (
    <ul className="space-y-1.5">
      {used.map((r) => {
        const Icon = SOURCE_ICON[r.source] ?? CircleHelp;
        return (
          <li key={r.source}>
            <button
              type="button"
              onClick={() => onPick(r.source)}
              title={`${tEnum('leadSource', r.source)}: ${t('ls.conversion', { p: r.conversion })}`}
              className="flex w-full items-center gap-2.5 rounded-2xl border bg-card/70 px-2.5 py-1.5 text-left transition-colors hover:bg-card"
              style={sectionSurface(HUE)}
            >
              <span
                className="icon-chip flex h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-card/70"
                style={{ color: `rgb(var(--c-${HUE}-600))`, borderColor: `rgb(var(--c-${HUE}-500) / 0.35)` }}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold leading-tight text-gray-900">{tEnum('leadSource', r.source)}</span>
                <span className="block truncate text-[11px] leading-tight text-gray-500">
                  {t('ls.enrolled', { n: r.enrolled })}
                  {r.paid !== null ? ` · ${formatCurrency(r.paid)}` : ''}
                </span>
              </span>
              <span className="shrink-0 whitespace-nowrap text-lg font-semibold leading-none tabular-nums text-gray-900">
                {r.leads}
                <span className="ml-1 text-[11px] font-medium text-gray-500">{t('ls.leads')}</span>
              </span>
              <RadialGauge percent={r.conversion} hue={HUE} size="h-9 w-9">
                <span className="text-[10px]">{r.conversion}%</span>
              </RadialGauge>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export const STAGE_ICON: Record<string, typeof Target> = {
  NEW: Sparkles,
  CONTACTED: PhoneCall,
  INTERESTED: Heart,
  TRIAL: BookOpen,
  NEGOTIATION: Handshake,
  ENROLLED: GraduationCap,
  LOST: CircleX,
};

const VIOLET = 'rgb(var(--c-brand-500))';
/** A colour (a hex or a CSS value) at some strength. */
const fade = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;

const STAGE_ROW = 'flex w-full items-center gap-3 rounded-2xl border bg-card/70 py-2 pl-2 pr-3 text-left';

/** The chosen row is edged in its stage's colour (a 6-digit hex); the others stay plain. */
export const stageSurface = (color: string, strong = false) => (strong ? { borderColor: fade(color, 70) } : {});

/** The round icon of the dashboard cards: a soft tint with a hairline ring, in any colour. */
export function StageChip({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span
      className="icon-chip flex h-9 w-9 shrink-0 items-center justify-center rounded-full border bg-card/70"
      style={{ color, borderColor: fade(color, 33) }}
    >
      {children}
    </span>
  );
}

/** Where the leads stand: the stages as a list (a row opens its newest leads), their shares as a ring. */
export function LeadStatusBlock({ rows, onShowAll, className }: { rows: LeadStageRow[]; onShowAll: (status: string) => void; className: string }) {
  const { t, tEnum } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  const total = rows.reduce((s, r) => s + r.count, 0);
  const waiting = rows.find((r) => r.status === 'NEW')?.count ?? 0;
  const share = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const toggle = (status: string) => setOpen((cur) => (cur === status ? null : status));
  const areaRef = useRef<HTMLDivElement>(null);
  // a list opened under the bottom row is brought into view
  const showList = useCallback((el: HTMLDivElement | null) => el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), []);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !areaRef.current?.contains(e.target as Node) && setOpen(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Solid slices with thin seams around a raised centre; each slice is named beside it.
  const CX = 210;
  const CY = 132;
  const R = 84;
  const BAND = 34;
  const LENGTH = 2 * Math.PI * R;
  const used = rows.filter((r) => r.count > 0);
  const trim = used.length > 1 ? 4 : 0;
  let offset = 0;
  const segments = used.map((r) => {
    const length = (r.count / total) * LENGTH;
    const start = offset + trim / 2;
    const middle = ((offset + length / 2) / LENGTH) * 2 * Math.PI - Math.PI / 2;
    offset += length;
    return {
      status: r.status,
      count: r.count,
      dash: `${Math.max(0.1, length - trim)} ${LENGTH}`,
      start,
      right: Math.cos(middle) >= 0,
      x: CX + Math.cos(middle) * (R + BAND / 2 + 2),
      y: CY + Math.sin(middle) * (R + BAND / 2 + 2),
      labelY: CY + Math.sin(middle) * (R + 32),
    };
  });
  // names on one side keep a line's distance from each other and stay inside the drawing
  for (const right of [true, false]) {
    const side = segments.filter((s) => s.right === right).sort((a, b) => a.labelY - b.labelY);
    side.forEach((s, i) => (s.labelY = Math.max(s.labelY, i === 0 ? 20 : side[i - 1]!.labelY + 40)));
    for (let i = side.length - 1; i >= 0; i--) side[i]!.labelY = Math.min(side[i]!.labelY, i === side.length - 1 ? 244 : side[i + 1]!.labelY - 40);
  }
  const cell = clsx(STAGE_ROW, 'h-[62px]');

  return (
    <Block className={clsx(className, '!overflow-visible')} icon={<PieChart className="h-4 w-4" />} title={t('lst.title')} chips={null}>
      {/* Everything fits under the cards on one screen: tiles in three columns, the ring beside them */}
      <div ref={areaRef} className="grid items-center gap-4 px-4 pb-2 pt-3 xl:grid-cols-[minmax(0,1fr)_22rem] 2xl:grid-cols-[minmax(0,1fr)_27rem]">
        <ul className="grid gap-2.5 sm:grid-cols-2 2xl:grid-cols-3">
          <li className={cell} style={stageSurface(VIOLET)}>
            <StageChip color={VIOLET}>
              <Users className="h-4 w-4" />
            </StageChip>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-gray-900">{t('lst.total')}</span>
              {waiting > 0 ? <span className="block truncate text-[11px] font-semibold text-brand-700">{t('lst.newLeft', { n: waiting })}</span> : null}
            </span>
            <span className="shrink-0 text-2xl font-semibold leading-none tracking-tight tabular-nums text-gray-900">{total}</span>
          </li>
          {rows.map((r) => {
            const active = open === r.status;
            const Icon = STAGE_ICON[r.status] ?? CircleHelp;
            const color = LEAD_STAGE_HEX[r.status] ?? VIOLET;
            return (
              <li key={r.status} className="relative">
                <button type="button" aria-expanded={active} onClick={() => toggle(r.status)} className={clsx(cell, 'transition-all hover:-translate-y-0.5 hover:bg-card')} style={stageSurface(color, active)}>
                  <StageChip color={color}>
                    <Icon className="h-4 w-4" />
                  </StageChip>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-gray-900">{tEnum('leadStatus', r.status)}</span>
                    <span className="mt-1.5 flex items-center gap-2">
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100">
                        <span className="block h-full rounded-full" style={{ width: `${share(r.count)}%`, backgroundColor: color }} />
                      </span>
                      <span className="w-7 shrink-0 text-right text-[11px] font-medium tabular-nums text-gray-500">{share(r.count)}%</span>
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-xl font-semibold leading-none tracking-tight tabular-nums text-gray-900">{r.count}</span>
                    {r.value !== null ? <span className="mt-1 block whitespace-nowrap text-[10px] leading-none tabular-nums text-gray-500">{formatCurrency(r.value)}</span> : null}
                  </span>
                </button>
                {active ? (
                  <div ref={showList} className="absolute inset-x-0 top-full z-20 mt-1.5 rounded-2xl border bg-card px-3 py-2 shadow-popover" style={{ borderColor: fade(color, 56) }}>
                    {r.latest.length === 0 ? (
                      <p className="py-2 text-center text-xs text-gray-400">{t('lst.none')}</p>
                    ) : (
                      <>
                        <ul className="divide-y divide-gray-100">
                          {r.latest.map((l) => (
                            <li key={l.id}>
                              <Link href={`/leads/${l.id}`} className="flex items-center justify-between gap-2 py-1.5 text-xs hover:text-brand-600">
                                <span className="truncate font-medium text-gray-800">{l.fullName}</span>
                                <span className="shrink-0 tabular-nums text-gray-500">{l.phone}</span>
                              </Link>
                            </li>
                          ))}
                        </ul>
                        <button type="button" onClick={() => onShowAll(r.status)} className="pt-1.5 text-xs font-semibold text-brand-600 hover:underline">
                          {t('lst.all')}
                        </button>
                      </>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>

        {/* The ring; the chosen stage stands out in it */}
        <div className="flex h-[16.5rem] items-center justify-center self-start xl:-mt-[3.25rem]">
            <svg viewBox="0 0 420 264" className="h-full w-full overflow-visible" role="img" aria-label={`${t('lst.total')}: ${total}`}>
              <circle cx={CX} cy={CY} r={R} fill="none" strokeWidth={BAND} className="stroke-gray-100" />
              {segments.map((s) => (
                <g key={s.status} className="cursor-pointer" onClick={() => toggle(s.status)}>
                  <title>{`${tEnum('leadStatus', s.status)}: ${s.count} (${share(s.count)}%)`}</title>
                  <circle
                    cx={CX}
                    cy={CY}
                    r={R}
                    fill="none"
                    stroke={LEAD_STAGE_HEX[s.status]}
                    strokeWidth={open === s.status ? BAND + 10 : BAND}
                    strokeDasharray={s.dash}
                    strokeDashoffset={-s.start}
                    transform={`rotate(-90 ${CX} ${CY})`}
                    opacity={open && open !== s.status ? 0.35 : 1}
                    className="transition-all"
                  />
                  {/* which stage this arc is */}
                  <polyline points={`${s.x},${s.y} ${CX + (s.right ? 106 : -106)},${s.labelY} ${CX + (s.right ? 114 : -114)},${s.labelY}`} fill="none" stroke={LEAD_STAGE_HEX[s.status]} strokeWidth="1.75" />
                  <text x={CX + (s.right ? 119 : -119)} y={s.labelY - 1} textAnchor={s.right ? 'start' : 'end'} className="fill-gray-900 text-[14px] font-bold">
                    {tEnum('leadStatus', s.status)}
                  </text>
                  <text x={CX + (s.right ? 119 : -119)} y={s.labelY + 16} textAnchor={s.right ? 'start' : 'end'} className="fill-gray-600 text-[13px] font-medium tabular-nums">
                    {t('lst.count', { n: s.count })} · {share(s.count)}%
                  </text>
                </g>
              ))}
              <circle cx={CX} cy={CY} r={R - BAND / 2 - 7} className="fill-white dark:fill-gray-100" />
              <text x={CX} y={CY + 7} textAnchor="middle" className="fill-gray-900 text-[42px] font-bold tabular-nums">
                {total}
              </text>
              <text x={CX} y={CY + 29} textAnchor="middle" className="fill-gray-600 text-[13px] font-medium">
                {t('lst.total')}
              </text>
            </svg>
        </div>
      </div>
    </Block>
  );
}
