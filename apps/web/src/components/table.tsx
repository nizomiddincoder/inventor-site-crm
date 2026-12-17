'use client';

import type { ReactNode } from 'react';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, ChevronUpDown } from '@/components/icons';

export { Pagination } from './ui';

/** Standard SaaS table shell. */
/** compact: no 640px minimum width — for narrow 2–3 column tables inside half-width cards. */
export function Table({ children, className, compact }: { children: ReactNode; className?: string; compact?: boolean }) {
  return (
    <div className={clsx('overflow-x-auto', className)}>
      <table className={clsx('w-full border-separate border-spacing-0 text-sm', !compact && 'min-w-[640px]')}>{children}</table>
    </div>
  );
}

export function Th({
  children,
  sortable,
  active,
  direction,
  onSort,
  className,
  align = 'left',
}: {
  children: ReactNode;
  sortable?: boolean;
  active?: boolean;
  direction?: 'asc' | 'desc';
  onSort?: () => void;
  className?: string;
  align?: 'left' | 'right' | 'center';
}) {
  return (
    <th
      scope="col"
      className={clsx(
        'whitespace-nowrap border-b border-gray-200 px-5 py-3 text-xs font-medium text-gray-500',
        align === 'right' && 'text-right',
        align === 'center' && 'text-center',
        className
      )}
    >
      {sortable ? (
        <button
          onClick={onSort}
          className={clsx(
            'inline-flex items-center gap-1 transition-colors hover:text-gray-800',
            active && 'text-brand-600'
          )}
        >
          {children}
          {active ? (
            direction === 'asc' ? (
              <ArrowUp className="h-3 w-3" />
            ) : (
              <ArrowDown className="h-3 w-3" />
            )
          ) : (
            <ChevronUpDown className="h-3 w-3 text-gray-300" />
          )}
        </button>
      ) : (
        children
      )}
    </th>
  );
}

export function Td({
  children,
  className,
  align = 'left',
}: {
  children: ReactNode;
  className?: string;
  align?: 'left' | 'right' | 'center';
}) {
  return (
    <td
      className={clsx(
        'border-b border-gray-100 px-5 py-3.5 text-[13px] text-gray-700',
        align === 'right' && 'text-right',
        align === 'center' && 'text-center',
        className
      )}
    >
      {children}
    </td>
  );
}

export function Tr({
  children,
  onClick,
  className,
}: {
  children: ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <tr
      onClick={onClick}
      className={clsx(
        'transition-colors',
        onClick && 'cursor-pointer hover:bg-gray-50/70',
        className
      )}
    >
      {children}
    </tr>
  );
}

export function Checkbox({
  checked,
  indeterminate,
  onChange,
  label,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2">
      <input
        type="checkbox"
        checked={checked}
        ref={(el) => {
          if (el) el.indeterminate = Boolean(indeterminate) && !checked;
        }}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 rounded border-gray-300 accent-brand-500 focus:ring-brand-500"
      />
      {label ? <span className="text-sm text-gray-700">{label}</span> : null}
    </label>
  );
}
