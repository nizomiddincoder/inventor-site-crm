'use client';

import type { ReactNode } from 'react';

/** A main action of a dashboard: a solid button with white icon and text, cornered like the rest of the app, so it reads as a button. */
export function ActionButton({
  color,
  icon,
  label,
  count,
  countTitle,
  title,
  onClick,
}: {
  /** Its own colour (money in / out); without one it is the primary button. */
  color?: string;
  icon: ReactNode;
  label: string;
  /** A figure shown large, apart from the button's name. */
  count?: number;
  countTitle?: string;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`${color ? 'text-white' : 'bg-primary text-primary-fg'} flex h-12 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 xl:gap-2.5 xl:px-4 transition-all hover:-translate-y-0.5 hover:brightness-110 focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-400/50 active:translate-y-0 active:brightness-95 xl:min-w-[8.5rem] [&>svg]:h-5 [&>svg]:w-5 [&>svg]:shrink-0 xl:[&>svg]:h-6 xl:[&>svg]:w-6`}
      style={{ backgroundColor: color, boxShadow: `inset 0 1px 0 rgb(255 255 255 / 0.18), 0 10px 22px -12px ${color ?? 'rgb(var(--primary))'}` }}
    >
      {icon}
      <span className="text-sm font-bold leading-tight xl:text-base">{label}</span>
      {count !== undefined ? (
        <span title={countTitle} className={`flex h-8 min-w-[2rem] shrink-0 items-center justify-center rounded-lg ${color ? 'bg-white' : 'bg-primary-fg text-primary'} px-1.5 text-xl xl:ml-1 xl:h-9 xl:min-w-[2.25rem] xl:px-2 xl:text-2xl font-bold tabular-nums`} style={color ? { color } : undefined}>
          {count}
        </span>
      ) : null}
    </button>
  );
}
