'use client';

import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Inbox } from 'lucide-react';
import { useI18n } from '@/lib/i18n';

/* ─────────────────────────────── Button ─────────────────────────────── */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    'bg-primary text-primary-fg hover:bg-primary/90 focus-visible:ring-primary disabled:hover:bg-primary',
  secondary:
    'border border-gray-300/70 bg-card/50 text-gray-800 hover:bg-card focus-visible:ring-gray-400',
  ghost: 'text-gray-600 hover:bg-card/70 hover:text-gray-900',
  danger: 'bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-500',
  outline:
    'border border-gray-300/80 bg-card/40 text-gray-800 hover:bg-card focus-visible:ring-gray-400',
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: 'h-8 gap-1.5 rounded-xl px-3 text-xs',
  md: 'h-10 gap-2 rounded-xl px-4 py-2 text-[13px]',
  lg: 'h-11 gap-2 rounded-xl px-5 text-sm',
  icon: 'h-9 w-9 rounded-full',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'primary', size = 'md', loading, disabled, children, ...props },
  ref
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={clsx(
        'inline-flex select-none items-center justify-center font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-offset-card disabled:cursor-not-allowed disabled:opacity-60',
        buttonVariants[variant],
        buttonSizes[size],
        className
      )}
      {...props}
    >
      {loading ? (
        <span className="mr-1 h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
      ) : null}
      {children}
    </button>
  );
});

export function ButtonLink({
  href,
  children,
  variant = 'secondary',
  size = 'md',
  className,
}: {
  href: string;
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={clsx(
        'inline-flex select-none items-center justify-center font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1',
        buttonVariants[variant],
        buttonSizes[size],
        className
      )}
    >
      {children}
    </Link>
  );
}

/* ─────────────────────────────── Inputs ─────────────────────────────── */

export const inputClass =
  'w-full rounded-xl border border-gray-300/70 bg-card px-3.5 py-2 text-[13px] text-gray-900 placeholder:text-gray-400 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25 disabled:cursor-not-allowed disabled:bg-gray-50 dark:bg-gray-50';

// Selects are sized by the caller (w-40, w-56…), so no default w-full here.
export const selectClass = inputClass.replace('w-full ', '');

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, autoComplete = 'off', ...props }, ref) {
    // Default to autocomplete="off" so the browser's password/contact
    // autofill doesn't dump saved values into dialog form fields.
    return <input ref={ref} autoComplete={autoComplete} className={clsx(inputClass, className)} {...props} />;
  }
);

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, children, autoComplete = 'off', ...props }, ref) {
    return (
      <select ref={ref} autoComplete={autoComplete} className={clsx(selectClass, 'pr-8', className)} {...props}>
        {children}
      </select>
    );
  }
);

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, rows = 3, autoComplete = 'off', ...props }, ref) {
    return <textarea ref={ref} rows={rows} autoComplete={autoComplete} className={clsx(inputClass, 'resize-y', className)} {...props} />;
  }
);

export function Field({
  label,
  htmlFor,
  error,
  required,
  hint,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  error?: string;
  required?: boolean;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx('space-y-1.5', className)}>
      <label htmlFor={htmlFor} className="block text-sm font-medium text-gray-700">
        {label}
        {required ? <span className="ml-0.5 text-red-500">*</span> : null}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-red-600" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-gray-400">{hint}</p>
      ) : null}
    </div>
  );
}

/* ─────────────────────────────── Cards & layout ─────────────────────────────── */

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={clsx('rounded-2xl border border-white/60 bg-card shadow-card dark:border-transparent', className)}>
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-5">
      <div>
        <h3 className="text-[15px] font-semibold text-gray-900">{title}</h3>
        {subtitle ? <p className="mt-0.5 text-xs text-gray-400">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Badge({
  children,
  color = 'gray',
  className,
}: {
  children: ReactNode;
  color?: 'gray' | 'green' | 'red' | 'amber' | 'blue' | 'violet' | 'sky';
  className?: string;
}) {
  const colors: Record<string, string> = {
    gray: 'bg-gray-100 text-gray-700 ring-gray-200/60',
    green: 'bg-emerald-50 text-emerald-700 ring-emerald-200/60',
    red: 'bg-red-50 text-red-700 ring-red-200/60',
    amber: 'bg-amber-50 text-amber-700 ring-amber-200/60',
    blue: 'bg-blue-50 text-blue-700 ring-blue-200/60',
    violet: 'bg-violet-50 text-violet-700 ring-violet-200/60',
    sky: 'bg-sky-50 text-sky-700 ring-sky-200/60',
  };
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-md px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset',
        colors[color],
        className
      )}
    >
      {children}
    </span>
  );
}

const AVATAR_COLORS = [
  'bg-brand-500',
  'bg-orange-500',
  'bg-pink-500',
  'bg-violet-500',
  'bg-sky-500',
  'bg-amber-500',
  'bg-teal-500',
  'bg-rose-500',
];

/** Stable colour per name (reference design: coloured initials). */
export function avatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export function Avatar({ name, src, className }: { name: string; src?: string | null; className?: string }) {
  const initials = name
    .split(' ')
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
  // Always a circle; aspect-square + object-cover keep any photo from being stretched.
  const shape = 'rounded-full';
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={name} className={clsx('aspect-square h-9 w-9 shrink-0 object-cover object-center', shape, className)} />;
  }
  return (
    <div
      className={clsx(
        'flex h-9 w-9 shrink-0 items-center justify-center text-xs font-bold text-white',
        shape,
        avatarColor(name),
        className
      )}
      aria-hidden
    >
      {initials || '?'}
    </div>
  );
}

/* ─────────────────────────────── States ─────────────────────────────── */

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('animate-pulse rounded-lg bg-gray-200/70', className)} />;
}

export function TableSkeleton({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="divide-y divide-gray-100">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-4 px-5 py-3.5">
          {Array.from({ length: cols }).map((__, c) => (
            <Skeleton key={c} className={clsx('h-4', c === 0 ? 'w-40' : 'w-24')} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gray-100 text-gray-400">
        {icon ?? <Inbox className="h-6 w-6" />}
      </div>
      <div>
        <p className="text-sm font-semibold text-gray-900">{title}</p>
        {description ? <p className="mt-1 text-sm text-gray-500">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-500">
        <AlertIcon />
      </div>
      <p className="text-sm text-gray-700">{message}</p>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry}>
          {t('common.tryAgain')}
        </Button>
      ) : null}
    </div>
  );
}

function AlertIcon() {
  return (
    <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
    </svg>
  );
}

/* ─────────────────────────────── Pagination ─────────────────────────────── */

export function Pagination({
  page,
  totalPages,
  total,
  onChange,
}: {
  page: number;
  totalPages: number;
  total?: number;
  onChange: (page: number) => void;
}) {
  const { t } = useI18n();
  if (totalPages <= 1) {
    return total !== undefined ? (
      <p className="px-5 py-3 text-xs text-gray-500">
        {total} {t('common.total').toLowerCase()}
      </p>
    ) : null;
  }
  const pages: number[] = [];
  const from = Math.max(1, page - 2);
  const to = Math.min(totalPages, from + 4);
  for (let p = from; p <= to; p++) pages.push(p);

  return (
    <div className="flex items-center justify-between border-t border-gray-100 px-5 py-3">
      <p className="text-xs text-gray-500">
        {t('common.page')} <span className="font-medium text-gray-700">{page}</span> {t('common.of')} {totalPages}
        {total !== undefined ? (
          <span className="ml-1">
            · {total} {t('common.total').toLowerCase()}
          </span>
        ) : null}
      </p>
      <div className="flex items-center gap-1">
        <button
          className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-40"
          onClick={() => onChange(page - 1)}
          disabled={page <= 1}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        {pages.map((p) => (
          <button
            key={p}
            onClick={() => onChange(p)}
            aria-current={p === page ? 'page' : undefined}
            className={clsx(
              'min-w-[2rem] rounded-md px-2 py-1 text-xs font-semibold',
              p === page ? 'bg-primary text-primary-fg' : 'text-gray-600 hover:bg-card/70'
            )}
          >
            {p}
          </button>
        ))}
        <button
          className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-40"
          onClick={() => onChange(page + 1)}
          disabled={page >= totalPages}
          aria-label="Next page"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
