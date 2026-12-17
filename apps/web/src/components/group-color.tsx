'use client';

import type { CSSProperties } from 'react';
import clsx from 'clsx';
import { Check, Sparkles } from 'lucide-react';
import { GROUP_COLORS, groupColorOf } from '@edu-crm/shared';
import { useI18n } from '@/lib/i18n';
import { Field } from '@/components/ui';

/** Small round colour mark for a group. */
export function GroupDot({ group, className }: { group: { id?: string | null; color?: string | null }; className?: string }) {
  return <span className={clsx('inline-block shrink-0 rounded-full', className ?? 'h-2.5 w-2.5')} style={{ backgroundColor: groupColorOf(group) }} aria-hidden />;
}

/** Card styles tinted with the group's colour (works in light and dark themes). */
export function groupTint(group: { id?: string | null; color?: string | null }): CSSProperties {
  const c = groupColorOf(group);
  return { backgroundColor: `${c}12` };
}

/**
 * Colour picker for the group form. Empty value = "Automatic": the server picks
 * the next palette colour on create (on edit the current colour is kept).
 */
export function GroupColorField({ value, onChange, allowAuto = true }: { value: string; onChange: (color: string) => void; allowAuto?: boolean }) {
  const { t } = useI18n();
  return (
    <Field label={t('groups.form.color')} hint={t('groups.form.colorHint')}>
      <div className="flex flex-wrap items-center gap-2">
        {allowAuto ? (
          <button
            type="button"
            onClick={() => onChange('')}
            className={clsx(
              'inline-flex h-8 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors',
              value === '' ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-gray-200 text-gray-500 hover:border-gray-300'
            )}
          >
            <Sparkles className="h-3.5 w-3.5" /> {t('groups.form.colorAuto')}
          </button>
        ) : null}
        {GROUP_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            aria-label={c}
            aria-pressed={value.toLowerCase() === c}
            className={clsx(
              'flex h-8 w-8 items-center justify-center rounded-full text-white transition-transform hover:scale-110',
              value.toLowerCase() === c && 'ring-2 ring-offset-2 ring-gray-400'
            )}
            style={{ backgroundColor: c }}
          >
            {value.toLowerCase() === c ? <Check className="h-4 w-4" /> : null}
          </button>
        ))}
      </div>
    </Field>
  );
}
