import type { ReactNode } from 'react';
import { StageChip } from '@/components/dashboard/lead-overview';

/**
 * The head of a dashboard block, the same as a column head of the leads board:
 * plain, with a round icon, the name and a line of figures.
 */
export function PanelHead({ color, icon, title, info, aside }: { color: string; icon: ReactNode; title: string; info?: ReactNode; aside?: ReactNode }) {
  return (
    <div
      className="flex h-[3.75rem] shrink-0 items-center gap-2.5 rounded-t-3xl border-b border-gray-200/70 px-3 backdrop-blur-xl"
    >
      <span className="flex shrink-0">
        <StageChip color={color}>{icon}</StageChip>
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-[15px] font-bold leading-tight text-gray-900">{title}</h3>
        {info ? <p className="mt-1 truncate text-xs font-semibold leading-tight text-gray-700">{info}</p> : null}
      </div>
      {aside}
    </div>
  );
}
