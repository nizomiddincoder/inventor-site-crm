/** Group colours: picked in the group form, or assigned automatically in this order. */
export const GROUP_COLORS = [
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#f97316',
  '#6366f1',
  '#84cc16',
  '#06b6d4',
  '#d946ef',
] as const;

export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** Stable fallback colour for a group without a saved one (derived from its id). */
export function groupColorOf(group: { id?: string | null; color?: string | null } | null | undefined): string {
  if (group?.color && HEX_COLOR_RE.test(group.color)) return group.color;
  const id = group?.id ?? '';
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return GROUP_COLORS[h % GROUP_COLORS.length];
}

/** Other-income reasons (Income.source). */
export const INCOME_SOURCES = ['BOOKS', 'RENT', 'SPONSOR', 'EXAM', 'SERVICE', 'OTHER'] as const;
export type IncomeSource = (typeof INCOME_SOURCES)[number];
