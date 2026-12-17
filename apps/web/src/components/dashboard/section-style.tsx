'use client';

import { type CSSProperties, type ReactNode } from 'react';
import clsx from 'clsx';

/** The dashboard's shared look: one colour per section, round icons and flat gauges. */
export const tint = (hue: string, step: number, alpha = 1) => `rgb(var(--c-${hue}-${step}) / ${alpha})`;

/** Surfaces stay plain; only a chosen one is edged in its section's colour. */
export function sectionSurface(hue: string, strong = false): CSSProperties {
  return strong ? { borderColor: tint(hue, 500, 0.7) } : {};
}

export function IconChip({ hue, children }: { hue: string; children: ReactNode }) {
  return (
    <span
      className="icon-chip flex h-10 w-10 shrink-0 items-center justify-center rounded-full border bg-card/70"
      style={{ color: tint(hue, 600), borderColor: tint(hue, 500, 0.35) }}
    >
      {children}
    </span>
  );
}

/** A flat round gauge. */
export function RadialGauge({
  percent,
  hue,
  size = 'h-24 w-24 xl:h-28 xl:w-28',
  children,
}: {
  percent: number;
  hue: string;
  size?: string;
  /** What sits in the middle; the percentage when omitted. */
  children?: ReactNode;
}) {
  const R = 40;
  const length = 2 * Math.PI * R;
  const shown = Math.max(0, Math.min(100, percent));
  const dash = `${shown > 0 ? Math.max(1, (shown / 100) * length) : 0} ${length}`;
  const color = (step: number) => `rgb(var(--c-${hue}-${step}))`;
  return (
    <span className={clsx('relative block shrink-0', size)} role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <svg viewBox="0 0 100 100" className="h-full w-full overflow-visible" aria-hidden>
        <circle cx="50" cy="50" r={R} fill="none" strokeWidth="12" className="stroke-gray-200" />
        <circle
          cx="50"
          cy="50"
          r={R}
          fill="none"
          strokeWidth="12"
          strokeLinecap={shown > 0 ? 'round' : 'butt'}
          stroke={color(500)}
          strokeDasharray={dash}
          transform="rotate(-90 50 50)"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-lg font-bold tabular-nums text-gray-900">{children === undefined ? `${percent}%` : children}</span>
    </span>
  );
}
