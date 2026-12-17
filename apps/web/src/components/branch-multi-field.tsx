'use client';

import clsx from 'clsx';
import { Check, MapPin } from 'lucide-react';
import { useBranch } from '@/lib/branch';
import { useI18n } from '@/lib/i18n';
import { Field } from '@/components/ui';

/**
 * Pick several branches (e.g. where a teacher works). Renders nothing while the
 * organization has no branches. Empty selection = not tied to a branch.
 */
export function BranchMultiField({
  value,
  onChange,
  label,
  hint,
  className,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  label?: string;
  hint?: string;
  className?: string;
}) {
  const { branches } = useBranch();
  const { t } = useI18n();
  if (!branches.length) return null;
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <div className={className}>
      <Field label={label ?? t('branch.fieldMany')} hint={hint}>
        <div className="flex flex-wrap gap-2">
          {branches.map((b) => {
            const on = value.includes(b.id);
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => toggle(b.id)}
                aria-pressed={on}
                className={clsx(
                  'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm transition-colors',
                  on ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                )}
              >
                {on ? <Check className="h-3.5 w-3.5" /> : <MapPin className="h-3.5 w-3.5 text-gray-400" />}
                {b.name}
              </button>
            );
          })}
        </div>
      </Field>
    </div>
  );
}
