'use client';

import { useBranch } from '@/lib/branch';
import { useI18n } from '@/lib/i18n';
import { Field, Select } from '@/components/ui';

/**
 * Branch picker for create/edit forms. Renders nothing while the organization
 * has no branches. Value '' = no branch (shared). For new records pass
 * `useBranch().branchId ?? ''` as the initial value.
 */
export function BranchSelectField({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  const { branches } = useBranch();
  const { t } = useI18n();
  if (!branches.length) return null;
  return (
    <div className={className}>
      <Field label={t('branch.field')}>
        <Select value={value} onChange={(e) => onChange(e.target.value)} className="w-full">
          <option value="">{t('branch.none')}</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}
