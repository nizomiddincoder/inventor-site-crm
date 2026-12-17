'use client';

import { useState } from 'react';
import clsx from 'clsx';
import { Coins, Gift, Medal, Trophy } from 'lucide-react';
import { formatDate } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { Dialog } from '@/components/dialog';
import { GroupDot } from '@/components/group-color';
import { CoinCourses } from '@/components/coins/coin-courses';
import { STATUS_BADGE_COLORS } from '@/lib/constants';
import type { CoinReward, PortalCoins } from '@/components/portal/types';

export default function StudentCoinsPage() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data, loading, error, refetch } = useApiQuery<PortalCoins>('/portal/coins');
  const [buying, setBuying] = useState<CoinReward | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }
  if (error || !data) return <ErrorState message={error ?? t('common.none')} onRetry={refetch} />;

  const buy = async () => {
    if (!buying) return;
    setBusy(true);
    try {
      const res = await api.post(`/portal/coins/redeem`, { rewardId: buying.id });
      toast.success(tMsg(res.message), t('coins.me.orderHint'));
      setBuying(null);
      refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  const r = data.rules;

  const useDiscount = async (enrollmentId: string) => {
    try {
      const res = await api.post(`/portal/coins/discount`, { enrollmentId });
      toast.success(tMsg(res.message));
      refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  return (
    <div className="space-y-5">
      <div className="relative overflow-hidden rounded-2xl bg-amber-500 px-6 py-6 text-white sm:px-8">
        <div className="pointer-events-none absolute -right-8 -top-12 h-44 w-44 rounded-full bg-white/10" />
        <p className="relative text-sm text-white/85">{t('coins.me.balance')}</p>
        <p className="relative mt-1 flex items-center gap-2 text-4xl font-bold">
          <Coins className="h-9 w-9" /> {data.balance}
        </p>
        <p className="relative mt-2 text-[13px] text-white/90">{t('coins.me.thisMonth', { n: data.earnedThisMonth })}</p>
        {!data.enabled ? <p className="relative mt-2 text-xs font-semibold text-white">{t('coins.me.disabled')}</p> : null}
        {data.enabled && data.expiring ? (
          <p className="relative mt-2 text-sm font-bold text-white">
            🔥 {t('coinq.expiring', { n: data.expiring.amount, date: formatDate(data.expiring.at) })}
          </p>
        ) : null}
      </div>

      {data.enabled ? <CoinCourses courses={data.courses} discounts={data.discounts} onUse={useDiscount} /> : null}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title={t('coins.me.shop')} subtitle={t('coins.me.shopHint')} />
          {data.rewards.length === 0 ? (
            <EmptyState icon={<Gift className="h-6 w-6" />} title={t('coins.me.noRewards')} />
          ) : (
            <div className="grid grid-cols-1 gap-3 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-3">
              {data.rewards.map((g) => {
                const out = g.stock !== null && g.stock <= 0;
                const enough = data.balance >= g.price;
                return (
                  <div key={g.id} className="flex flex-col overflow-hidden rounded-2xl border border-gray-100">
                    <div className="flex h-32 items-center justify-center bg-gray-50">
                      {g.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={g.imageUrl} alt={g.name} className="h-full w-full object-cover" />
                      ) : (
                        <Gift className="h-10 w-10 text-gray-300" />
                      )}
                    </div>
                    <div className="flex flex-1 flex-col p-3">
                      <p className="font-semibold text-gray-900">{g.name}</p>
                      {g.description ? <p className="mt-0.5 line-clamp-2 text-xs text-gray-500">{g.description}</p> : null}
                      <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                        <span className="inline-flex items-center gap-1 text-sm font-bold text-amber-600">
                          <Coins className="h-4 w-4" /> {g.price}
                        </span>
                        <Button size="sm" disabled={!data.enabled || out || !enough} onClick={() => setBuying(g)}>
                          {out ? t('coins.me.outOfStock') : enough ? t('coins.me.buy') : t('coins.me.notEnough')}
                        </Button>
                      </div>
                      {g.stock !== null && !out ? <p className="mt-1 text-[11px] text-gray-400">{t('coins.me.left', { n: g.stock })}</p> : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader title={t('coins.me.howTitle')} />
          <ul className="space-y-2 px-5 pb-5 text-sm text-gray-700">
            {[
              [t('coins.rule.present'), r.present],
              [t('coins.rule.late'), r.late],
              [t('coins.rule.excused'), r.excused],
              [t('coins.rule.quizPassed'), r.quizPassed],
              [t('coins.rule.quizPerfect'), r.quizPerfect],
            ]
              .filter(([, v]) => Number(v) > 0)
              .map(([label, v]) => (
                <li key={String(label)} className="flex items-center justify-between rounded-xl bg-gray-50 px-3 py-2">
                  <span>{label}</span>
                  <b className="text-amber-600">+{v}</b>
                </li>
              ))}
          </ul>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {data.leaderboards.map((b) => (
          <Card key={b.group.id}>
            <CardHeader
              title={
                <span className="inline-flex items-center gap-2">
                  <Trophy className="h-4 w-4 text-amber-500" />
                  <GroupDot group={b.group} /> {b.group.name}
                </span>
              }
              subtitle={b.myRank ? t('coins.me.myRank', { r: b.myRank, n: b.size }) : t('coins.me.monthRating')}
            />
            <ol className="space-y-1.5 px-5 pb-5">
              {b.top.map((row) => (
                <li
                  key={row.rank}
                  className={clsx('flex items-center gap-3 rounded-xl px-3 py-2 text-sm', row.me ? 'bg-amber-50 font-semibold' : 'bg-gray-50')}
                >
                  <span className="w-6 text-center">
                    {row.rank <= 3 ? (
                      <Medal className={clsx('mx-auto h-4 w-4', row.rank === 1 ? 'text-amber-500' : row.rank === 2 ? 'text-gray-400' : 'text-orange-400')} />
                    ) : (
                      <span className="text-xs text-gray-400">{row.rank}</span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-gray-800">{row.name}</span>
                  <span className="text-amber-600">{row.earned}</span>
                </li>
              ))}
            </ol>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title={t('coins.me.orders')} />
          {data.redemptions.length === 0 ? (
            <EmptyState title={t('coins.me.noOrders')} icon={<Gift className="h-6 w-6" />} />
          ) : (
            <ul className="divide-y divide-gray-100 px-5 pb-3">
              {data.redemptions.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-gray-800">{o.rewardName}</p>
                    <p className="truncate text-xs text-gray-400">
                      {formatDate(o.createdAt)} · {o.price} coin{o.note ? ` · ${o.note}` : ''}
                    </p>
                  </div>
                  <Badge color={STATUS_BADGE_COLORS[o.status]}>{t(`coins.status.${o.status}`)}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title={t('coins.me.history')} />
          {data.history.length === 0 ? (
            <EmptyState title={t('coins.me.noHistory')} icon={<Coins className="h-6 w-6" />} />
          ) : (
            <ul className="divide-y divide-gray-100 px-5 pb-3">
              {data.history.map((h) => (
                <li key={h.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-gray-800">{t(`coins.kind.${h.kind}`)}</p>
                    <p className="truncate text-xs text-gray-400">
                      {formatDate(h.createdAt)}
                      {h.note ? ` · ${h.note}` : ''}
                    </p>
                  </div>
                  <span className={clsx('shrink-0 font-semibold', h.amount > 0 ? 'text-emerald-600' : 'text-red-600')}>
                    {h.amount > 0 ? `+${h.amount}` : h.amount}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Dialog
        open={!!buying}
        onClose={() => setBuying(null)}
        title={t('coins.me.confirmTitle')}
        width="max-w-sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setBuying(null)} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button onClick={buy} loading={busy}>
              {t('coins.me.buy')}
            </Button>
          </>
        }
      >
        {buying ? (
          <p className="text-sm text-gray-700">
            {t('coins.me.confirmText', { name: buying.name, price: buying.price, left: data.balance - buying.price })}
          </p>
        ) : null}
      </Dialog>
    </div>
  );
}
