'use client';

import { useState } from 'react';
import clsx from 'clsx';
import { formatCurrency, formatDate } from '@edu-crm/shared';
import { useI18n } from '@/lib/i18n';
import { Card } from '@/components/ui';
import { FitText } from '@/components/fit-text';
import { FALLBACK_COLOR, type ExpenseDynamics, type ExpenseUnit } from './types';

/** A round top for the axis, so that its four steps are readable figures. */
function niceMax(value: number): number {
  const step = Math.max(1, value) / 4;
  const unit = 10 ** Math.floor(Math.log10(step));
  const n = step / unit;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * unit * 4;
}

const MONTHS: Record<'uz' | 'ru' | 'en', string[]> = {
  uz: ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyn', 'Iyl', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'],
  ru: ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};

function compact(value: number, lang: string): string {
  const round = (n: number) => String(Math.round(n * 10) / 10);
  if (value >= 1_000_000) return round(value / 1_000_000) + (lang === 'en' ? 'M' : lang === 'ru' ? ' млн' : ' mln');
  if (value >= 1_000) return round(value / 1_000) + (lang === 'en' ? 'K' : lang === 'ru' ? ' тыс.' : ' ming');
  return String(value);
}

/** "2026-12-08" → day and month number, without time-zone shifts. */
const parts = (key: string) => ({ y: Number(key.slice(0, 4)), m: Number(key.slice(5, 7)), d: Number(key.slice(8, 10)) });

export function bucketTitle(data: ExpenseDynamics, index: number, lang: 'uz' | 'ru' | 'en'): string {
  const b = data.buckets[index];
  const { y, m } = parts(b.key);
  if (data.unit === 'month') return `${MONTHS[lang][m - 1]} ${y}`;
  if (data.unit === 'week') return `${formatDate(b.from)} – ${formatDate(b.to)}`;
  return formatDate(b.from);
}

/** A category name in at most two short lines, to fit beside the donut. */
function wrap(name: string, size = 14): string[] {
  const lines: string[] = [];
  for (const word of name.split(' ')) {
    const last = lines[lines.length - 1];
    if (last !== undefined && `${last} ${word}`.length <= size) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  const out = lines.slice(0, 2).map((l) => (l.length > size ? `${l.slice(0, size - 1)}…` : l));
  if (lines.length > 2 && !out[1].endsWith('…')) out[1] = `${out[1].slice(0, size - 1)}…`;
  return out;
}

const CX = 170;
const CY = 115;
const R = 50;
const LINE = 13;

/** Donut with every slice named beside it. */
function Donut({
  slices,
  total,
  selected,
  onSelect,
}: {
  slices: { categoryId: string; name: string; color?: string | null; amount: number }[];
  total: number;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const { lang } = useI18n();
  let offset = 0;
  const arcs = slices.map((c) => {
    const share = (c.amount / total) * 100;
    const start = offset;
    offset += share;
    const angle = ((start + share / 2) / 100) * 2 * Math.PI - Math.PI / 2;
    const lines = wrap(c.name);
    return { ...c, share, start, lines, x: Math.cos(angle), y: Math.sin(angle), at: CY + Math.sin(angle) * 74 };
  });

  // keep the labels of one side from running into each other
  for (const right of [true, false]) {
    const side = arcs.filter((a) => a.x >= 0 === right).sort((a, b) => a.at - b.at);
    const half = (a: (typeof side)[number]) => (a.lines.length * LINE) / 2 + 2;
    let top = 4;
    for (const a of side) {
      a.at = Math.max(a.at, top + half(a));
      top = a.at + half(a);
    }
    let bottom = CY * 2 - 4;
    for (const a of [...side].reverse()) {
      a.at = Math.min(a.at, bottom - half(a));
      bottom = a.at - half(a);
    }
  }

  return (
    <svg viewBox={`0 0 ${CX * 2} ${CY * 2}`} className="mx-auto mt-2 w-full max-w-[26rem]">
      {arcs.map((a) => {
        const right = a.x >= 0;
        const faded = selected !== '' && selected !== a.categoryId;
        const color = a.color ?? FALLBACK_COLOR;
        const end = CX + (right ? 76 : -76);
        return (
          <g key={a.categoryId} className={clsx('cursor-pointer', faded && 'opacity-30')} onClick={() => onSelect(a.categoryId)}>
            <title>{`${a.name}: ${formatCurrency(a.amount)}`}</title>
            <circle
              cx={CX}
              cy={CY}
              r={R}
              fill="none"
              stroke={color}
              strokeWidth="20"
              pathLength={100}
              transform={`rotate(-90 ${CX} ${CY})`}
              strokeDasharray={`${Math.max(0.4, a.share - (arcs.length > 1 ? 0.7 : 0))} 100`}
              strokeDashoffset={-a.start}
            />
            <polyline points={`${CX + a.x * 61},${CY + a.y * 61} ${CX + a.x * 69},${a.at} ${end},${a.at}`} fill="none" stroke={color} strokeWidth="1.5" />
            <text textAnchor={right ? 'start' : 'end'} className="fill-gray-700 text-[12px] font-semibold">
              {a.lines.map((line, n) => (
                <tspan key={n} x={end + (right ? 4 : -4)} y={a.at + 4 + (n - (a.lines.length - 1) / 2) * LINE}>
                  {line}
                </tspan>
              ))}
            </text>
          </g>
        );
      })}
      <text x={CX} y={CY + 5} textAnchor="middle" className="fill-gray-900 text-[15px] font-extrabold tabular-nums">
        {compact(total, lang)}
      </text>
    </svg>
  );
}

/**
 * Spending over time (stacked by category) and by category (donut).
 * A click on a bar narrows the donut and the list to that day / week / month.
 */
export function ExpenseCharts({
  data,
  categoryId,
  onCategory,
  bucket,
  onBucket,
}: {
  data: ExpenseDynamics | null | undefined;
  categoryId: string;
  onCategory: (id: string) => void;
  bucket: number | null;
  onBucket: (index: number | null) => void;
}) {
  const { t, lang } = useI18n();
  const [hover, setHover] = useState<number | null>(null);

  const buckets = data?.buckets ?? [];
  const categories = data?.categories ?? [];
  const shown = categoryId ? categories.filter((c) => c.categoryId === categoryId) : categories;
  const color = (c: { color?: string | null }) => c.color ?? FALLBACK_COLOR;
  const sum = (amounts: Record<string, number>) => shown.reduce((n, c) => n + (amounts[c.categoryId] ?? 0), 0);

  const totals = buckets.map((b) => sum(b.amounts));
  // one line: the picked category, or everything together (a line per category would be unreadable)
  const picked = categoryId ? shown[0] : undefined;
  const lineColor = picked ? color(picked) : 'rgb(var(--primary))';
  const before = buckets.map((b) => sum(b.previous));
  const max = niceMax(Math.max(0, ...totals, ...before));
  const x = (i: number) => ((i + 0.5) / buckets.length) * 100;
  const y = (amount = 0) => 100 - (amount / max) * 100;
  const path = (values: number[]) => values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const period = bucket === null ? buckets : buckets.slice(bucket, bucket + 1);
  const total = period.reduce((n, b) => n + sum(b.amounts), 0);

  // the donut always shows every category; a picked one is highlighted
  const slices = categories
    .map((c) => ({ ...c, amount: period.reduce((n, b) => n + (b.amounts[c.categoryId] ?? 0), 0) }))
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  const all = slices.reduce((n, c) => n + c.amount, 0);

  const step = data?.unit === 'day' ? 5 : 1;
  const tick = (i: number) => {
    const { m, d } = parts(buckets[i].key);
    return data?.unit === 'month' ? MONTHS[lang][m - 1] : `${d} ${MONTHS[lang][m - 1]}`;
  };

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
      <Card className="flex flex-col p-5 xl:col-span-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-500">
              {t('expenses.stat.total')} · {bucket !== null && data ? bucketTitle(data, bucket, lang) : data ? t(`xp.range.${data.unit}`) : ''}
            </p>
            <FitText className="mt-1 text-4xl font-extrabold leading-none tracking-tight tabular-nums text-gray-900">{data ? formatCurrency(total) : '…'}</FitText>
          </div>
          {bucket !== null ? (
            <button type="button" onClick={() => onBucket(null)} className="text-sm font-semibold text-brand-600 hover:underline">
              {t('xp.showAll')}
            </button>
          ) : null}
        </div>

        {/* pick the expense category the chart shows; also the key to its colours */}
        {categories.length ? (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {[{ categoryId: '', name: t('expenses.allCategories'), color: null }, ...categories].map((c) => (
              <button
                key={c.categoryId || 'all'}
                type="button"
                aria-pressed={categoryId === c.categoryId}
                onClick={() => onCategory(c.categoryId)}
                className={clsx(
                  'flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors',
                  categoryId === c.categoryId ? 'border-brand-500 bg-brand-500 text-white' : 'border-gray-200 bg-card text-gray-600 hover:border-brand-300 hover:text-gray-900'
                )}
              >
                {c.categoryId ? <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/70" style={{ backgroundColor: color(c) }} /> : null}
                {c.name}
              </button>
            ))}
          </div>
        ) : null}

        {/* spending over time as a line; a click on a day / week / month narrows the donut and the list */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-gray-500">
          <span className="flex gap-4">
            <span className="flex items-center gap-1.5">
              <span className="h-1 w-5 rounded-full" style={{ backgroundColor: lineColor }} />
              {t('xp.current')}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-1 w-5 rounded-full bg-gray-300" />
              {t('xp.previous')}
            </span>
          </span>
          {buckets.length ? (
            <span className="tabular-nums">
              {formatDate(buckets[0].from)} – {formatDate(buckets[buckets.length - 1].to)}
            </span>
          ) : null}
        </div>

        <div className="relative mt-3 min-h-[14rem] flex-1 pl-14">
          <div className="absolute inset-y-0 left-14 right-0">
            <div className="absolute inset-x-0 bottom-6 top-1.5">
              {[1, 0.75, 0.5, 0.25, 0].map((g) => (
                <div key={g} className="absolute inset-x-0 h-px bg-gray-200/70" style={{ bottom: `${g * 100}%` }}>
                  <span className="absolute -top-2 right-full mr-2 whitespace-nowrap text-[11px] tabular-nums text-gray-400">{g ? compact(Math.round(max * g), lang) : '0'}</span>
                </div>
              ))}
              {bucket !== null ? <div className="absolute inset-y-0 w-px bg-brand-500" style={{ left: `${x(bucket)}%` }} /> : null}
              {hover !== null && hover !== bucket ? <div className="absolute inset-y-0 w-px bg-gray-300" style={{ left: `${x(hover)}%` }} /> : null}
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
                {buckets.length ? (
                  <>
                    <polyline points={path(before)} fill="none" className="stroke-gray-300" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                    <polyline points={path(totals)} fill="none" style={{ stroke: lineColor }} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                  </>
                ) : null}
              </svg>
              {[hover, bucket].map((i, n) =>
                i !== null && buckets[i] ? (
                  <span
                    key={n}
                    className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white"
                    style={{ left: `${x(i)}%`, top: `${y(totals[i])}%`, backgroundColor: lineColor }}
                  />
                ) : null
              )}
            </div>
            <div className="absolute inset-0 flex" onMouseLeave={() => setHover(null)}>
              {buckets.map((b, i) => (
                <button
                  key={b.key}
                  type="button"
                  aria-pressed={bucket === i}
                  aria-label={data ? `${bucketTitle(data, i, lang)}: ${formatCurrency(totals[i])}` : undefined}
                  onClick={() => onBucket(bucket === i ? null : i)}
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  className="relative min-w-0 flex-1"
                >
                  {i % step === (buckets.length - 1) % step ? (
                    <span className="absolute bottom-0 left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] text-gray-400">{tick(i)}</span>
                  ) : null}
                </button>
              ))}
            </div>
            {hover !== null && data && buckets[hover] ? (
              <div
                className="pointer-events-none absolute top-0 z-20 w-56 rounded-xl border border-gray-200 bg-card p-3 text-xs shadow-lg"
                style={hover < buckets.length / 2 ? { left: `${((hover + 1) / buckets.length) * 100}%` } : { right: `${((buckets.length - hover) / buckets.length) * 100}%` }}
              >
                <p className="font-semibold text-gray-500">{bucketTitle(data, hover, lang)}</p>
                <p className="text-base font-extrabold tabular-nums text-gray-900">{formatCurrency(totals[hover])}</p>
                <p className="mb-1.5 tabular-nums text-gray-400">
                  {t('xp.previous')}: {formatCurrency(before[hover])}
                </p>
                {shown
                  .filter((c) => buckets[hover].amounts[c.categoryId])
                  .map((c) => (
                    <p key={c.categoryId} className="flex items-center gap-1.5 py-0.5">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color(c) }} />
                      <span className="min-w-0 flex-1 truncate text-gray-600">{c.name}</span>
                      <span className="shrink-0 font-semibold tabular-nums text-gray-900">{compact(buckets[hover].amounts[c.categoryId], lang)}</span>
                    </p>
                  ))}
              </div>
            ) : null}
          </div>
        </div>
      </Card>

      <Card className="p-5">
        <p className="text-sm font-semibold text-gray-900">{t('expenses.byCategory')}</p>
        {all === 0 ? (
          <p className="py-16 text-center text-xs text-gray-400">{t('expenses.noData')}</p>
        ) : (
          <>
            <Donut slices={slices} total={all} selected={categoryId} onSelect={(id) => onCategory(categoryId === id ? '' : id)} />
            <ul className="mt-4 space-y-1">
              {slices.map((c) => (
                <li key={c.categoryId}>
                  <button
                    type="button"
                    aria-pressed={categoryId === c.categoryId}
                    onClick={() => onCategory(categoryId === c.categoryId ? '' : c.categoryId)}
                    className={clsx('flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-[13px] hover:bg-gray-50', categoryId === c.categoryId && 'bg-gray-100')}
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color(c) }} />
                    <span className="min-w-0 flex-1 truncate text-gray-700">{c.name}</span>
                    <span className="shrink-0 text-xs text-gray-400">{Math.round((c.amount / all) * 100)}%</span>
                    <span className="shrink-0 font-semibold tabular-nums text-gray-900">{compact(c.amount, lang)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}

export const EXPENSE_UNITS: ExpenseUnit[] = ['day', 'week', 'month'];
