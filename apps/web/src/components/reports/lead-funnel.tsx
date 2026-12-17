'use client';

import { formatCurrency } from '@edu-crm/shared';
import { useI18n } from '@/lib/i18n';
import { Card, CardHeader } from '@/components/ui';

/** Fill and text of each stage, top to bottom; fixed hex so they read the same in dark mode. */
const STAGES = [
  { fill: '#3b6ef0', text: '#ffffff' },
  { fill: '#bfd9fb', text: '#14233d' },
  { fill: '#c3ead0', text: '#12331f' },
  { fill: '#fbe2a0', text: '#3d2e05' },
  { fill: '#d6c2f6', text: '#2a1650' },
];
/** How much narrower each edge gets; the shape is a picture, the numbers carry the size. */
const INSET = 6;

/**
 * The period's leads as a funnel: how many there were, and how many of them got
 * to a trial, came to it, paid and finished the course.
 */
export function LeadFunnel({ steps, lost, revenue }: { steps: { key: string; count: number }[]; lost: number; revenue: number | null }) {
  const { t } = useI18n();
  const all = steps[0]?.count ?? 0;

  return (
    <Card className="flex flex-col">
      <CardHeader title={t('journey.title')} />
      <ol className="space-y-1 px-5">
        {steps.map((step, i) => {
          const stage = STAGES[i % STAGES.length]!;
          const share = all ? Math.round((step.count / all) * 100) : 0;
          const before = i ? steps[i - 1]!.count : 0;
          return (
            <li key={step.key} className="flex items-center gap-4">
              <div
                className="flex h-14 min-w-0 flex-1 items-center justify-center text-center"
                style={{
                  backgroundColor: stage.fill,
                  color: stage.text,
                  clipPath: `polygon(${i * INSET}% 0, ${100 - i * INSET}% 0, ${100 - (i + 1) * INSET}% 100%, ${(i + 1) * INSET}% 100%)`,
                }}
              >
                <span className="truncate px-2 text-sm font-bold">
                  {t(`journey.${step.key}`)} ({step.count})
                </span>
              </div>
              <div className="w-20 shrink-0 text-right">
                <p className="text-xl font-extrabold leading-none tabular-nums text-gray-900">{share}%</p>
                {/* a step can exceed the one above it (paid before the first lesson): no "of previous" then */}
                {i && before && step.count <= before ? <p className="mt-1 text-[10px] font-medium text-gray-500">{t('journey.ofPrev', { p: Math.round((step.count / before) * 100) })}</p> : null}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-5 py-4">
        <p className="text-sm font-semibold text-gray-600">
          {t('funnel.lost')}: <span className="font-extrabold text-red-600">{lost}</span>
        </p>
        {revenue !== null ? (
          <p className="text-sm font-semibold text-gray-600">
            {t('funnel.revenue')}: <span className="ml-1 text-2xl font-extrabold tabular-nums text-gray-900">{formatCurrency(revenue)}</span>
          </p>
        ) : null}
      </div>
    </Card>
  );
}
