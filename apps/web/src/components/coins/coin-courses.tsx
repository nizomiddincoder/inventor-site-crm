'use client';

import { useState } from 'react';
import clsx from 'clsx';
import { formatCurrency, formatDate } from '@edu-crm/shared';
import { useI18n } from '@/lib/i18n';
import { Button, Card } from '@/components/ui';
import { Dialog } from '@/components/dialog';
import type { CoinCourse, CoinDiscountOption } from '@/components/portal/types';

/**
 * A student's courses: the four quarters, how close the running one is to its
 * bonus, the level, and the button that turns coins into a course discount.
 */
export function CoinCourses({
  courses,
  discounts,
  onUse,
}: {
  courses: CoinCourse[];
  discounts: CoinDiscountOption[];
  onUse: (enrollmentId: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const [asking, setAsking] = useState<CoinDiscountOption | null>(null);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (!asking) return;
    setBusy(true);
    try {
      await onUse(asking.enrollmentId);
      setAsking(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {courses.map((c) => {
          const now = c.current;
          const percent = now && now.target ? Math.min(100, Math.round((now.base / now.target) * 100)) : 0;
          const offer = discounts.find((d) => d.enrollmentId === c.enrollmentId);
          return (
            <Card key={c.enrollmentId} className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-base font-bold text-gray-900">{c.course}</p>
                  {c.group ? <p className="truncate text-xs text-gray-500">{c.group}</p> : null}
                </div>
                <span className="shrink-0 rounded-lg bg-amber-100 px-2.5 py-1 text-sm font-extrabold text-amber-800">
                  {t('coinq.level', { n: c.level })} · ×{c.multiplier.toFixed(1)}
                </span>
              </div>

              <div className="mt-4 grid grid-cols-4 gap-1.5">
                {[0, 1, 2, 3].map((i) => {
                  const q = c.quarters[i];
                  const running = now?.index === i;
                  return (
                    <div
                      key={i}
                      className={clsx(
                        'rounded-lg px-2 py-2 text-center text-xs font-semibold',
                        !q ? 'bg-gray-100 text-gray-400' : running ? 'bg-amber-100 text-amber-800' : q.reached ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-200 text-gray-600'
                      )}
                    >
                      <p>{t('coinq.quarter', { n: i + 1 })}</p>
                      <p className="mt-0.5 text-base font-extrabold tabular-nums">{q ? q.earned : '—'}</p>
                      {q?.bonus ? <p className="tabular-nums">+{q.bonus}</p> : null}
                    </div>
                  );
                })}
              </div>

              {now ? (
                <div className="mt-4">
                  <div className="flex items-end justify-between gap-2 text-xs font-semibold text-gray-600">
                    <span>{now.target ? t(now.base >= now.target ? 'coinq.onTrack' : 'coinq.goal', { have: now.base, need: now.target }) : t('coinq.noGoal')}</span>
                    <span className="shrink-0 text-gray-500">{t('coinq.burns', { date: formatDate(now.to) })}</span>
                  </div>
                  <span className="mt-1.5 block h-2.5 overflow-hidden rounded-full bg-gray-100">
                    <span className={clsx('block h-full rounded-full', percent >= 100 ? 'bg-emerald-500' : 'bg-amber-500')} style={{ width: `${percent}%` }} />
                  </span>
                </div>
              ) : null}

              {offer && offer.cap > 0 ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3">
                  <p className="text-xs font-semibold text-gray-500">
                    {t('coinq.used', { used: formatCurrency(offer.used), cap: formatCurrency(offer.cap) })}
                  </p>
                  <Button size="sm" disabled={offer.coins <= 0} onClick={() => setAsking(offer)}>
                    {offer.coins > 0 ? t('coinq.use', { sum: formatCurrency(offer.value) }) : t(offer.debt <= 0 ? 'coinq.noDebt' : offer.used >= offer.cap ? 'coinq.capReached' : 'coinq.nothing')}
                  </Button>
                </div>
              ) : null}
            </Card>
          );
        })}
      </div>

      <Dialog
        open={!!asking}
        onClose={() => setAsking(null)}
        title={t('coinq.confirmTitle')}
        width="max-w-sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setAsking(null)} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button onClick={confirm} loading={busy}>
              {t('coinq.confirm')}
            </Button>
          </>
        }
      >
        {asking ? (
          <p className="text-sm text-gray-700">{t('coinq.confirmText', { coins: asking.coins, sum: formatCurrency(asking.value), course: asking.course })}</p>
        ) : null}
      </Dialog>
    </>
  );
}
