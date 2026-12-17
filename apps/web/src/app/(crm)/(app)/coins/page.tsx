'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { Coins, Gift, Medal, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import { formatDate } from '@edu-crm/shared';
import { api, uploadFile } from '@/lib/api';
import { useApiQuery, useDebounce, qs } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, Field, Input, Pagination, Select, TableSkeleton, Textarea } from '@/components/ui';
import { ConfirmDialog, Dialog } from '@/components/dialog';
import { Table, Td, Th, Tr } from '@/components/table';
import { STATUS_BADGE_COLORS } from '@/lib/constants';
import type { CoinCourse, CoinDiscountOption, CoinSettings } from '@/components/portal/types';
import { PageTitle } from '@/components/layout/page-header';
import { FitText } from '@/components/fit-text';
import { CoinCourses } from '@/components/coins/coin-courses';

type Tab = 'rating' | 'shop' | 'orders' | 'settings';

interface LeaderRow {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  earned: number;
  balance: number;
  rank: number;
}
interface Leaderboard {
  rows: LeaderRow[];
  from: string | null;
  totals: { earned: number; spent: number; pending: number };
}
interface Reward {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  price: number;
  stock: number | null;
  isActive: boolean;
  position: number;
  sold: number;
}
interface Order {
  id: string;
  rewardName: string;
  price: number;
  status: 'PENDING' | 'DELIVERED' | 'CANCELLED';
  note: string | null;
  createdAt: string;
  student: { id: string; fullName: string; phone: string | null };
  reward: { imageUrl: string | null };
}

function useErr() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  return (err: unknown) => toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
}

export default function CoinsPage() {
  const { t } = useI18n();
  const { can } = useAuth();
  const canManage = can('coins.manage');
  const [tab, setTab] = useState<Tab>('rating');
  const tabs: Tab[] = canManage ? ['rating', 'shop', 'orders', 'settings'] : ['rating', 'shop', 'orders'];
  const settings = useApiQuery<CoinSettings>('/coins/settings');
  const onErr = useErr();
  const [starting, setStarting] = useState(false);
  const start = async () => {
    if (!settings.data) return;
    setStarting(true);
    try {
      await api.put('/coins/settings', { ...settings.data, enabled: true });
      await settings.refetch();
    } catch (err) {
      onErr(err);
    } finally {
      setStarting(false);
    }
  };
  // nothing of the system shows until the Admin switches it on
  if (settings.data && !settings.data.enabled) {
    return (
      <div className="space-y-5">
        <PageTitle title={t('coins.title')} description={t('coins.subtitle')} />
        <Card className="mx-auto max-w-xl p-8 text-center">
          <Coins className="mx-auto h-14 w-14 text-amber-500" />
          <h2 className="mt-4 text-xl font-bold text-gray-900">{t('coinsys.offTitle')}</h2>
          <p className="mt-2 text-sm text-gray-600">{t(canManage ? 'coinsys.offText' : 'coinsys.offWait')}</p>
          {canManage ? (
            <Button className="mt-5" size="lg" loading={starting} onClick={() => void start()}>
              {t('coinsys.start')}
            </Button>
          ) : null}
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageTitle title={t('coins.title')} description={t('coins.subtitle')} />
      <div className="flex w-fit flex-wrap rounded-xl bg-gray-100 p-1 text-[13px] font-medium">
        {tabs.map((id) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={clsx('rounded-lg px-3.5 py-1.5 transition-colors', tab === id ? 'bg-card text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800')}
          >
            {t(`coins.tab.${id}`)}
          </button>
        ))}
      </div>
      {tab === 'rating' ? <RatingTab canManage={canManage} /> : null}
      {tab === 'shop' ? <ShopTab canManage={canManage} /> : null}
      {tab === 'orders' ? <OrdersTab canManage={canManage} /> : null}
      {tab === 'settings' && canManage ? <SettingsTab /> : null}
    </div>
  );
}

/* ─────────────────────────────── Rating ─────────────────────────────── */

function RatingTab({ canManage }: { canManage: boolean }) {
  const { t } = useI18n();
  const [period, setPeriod] = useState<'month' | 'all'>('month');
  const [groupId, setGroupId] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounce(search);
  const [adjust, setAdjust] = useState<LeaderRow | null>(null);
  const [discountFor, setDiscountFor] = useState<LeaderRow | null>(null);
  const groups = useApiQuery<{ id: string; name: string }[]>('/groups?limit=100&status=ACTIVE');
  const { data, meta, loading, error, refetch } = useApiQuery<Leaderboard>(`/coins/leaderboard${qs({ period, groupId, q, page, limit: 25 })}`);

  useEffect(() => setPage(1), [period, groupId, q]);

  return (
    <>
      {data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <MiniStat label={period === 'month' ? t('coins.stat.earnedMonth') : t('coins.stat.earnedAll')} value={data.totals.earned} tone="text-amber-600" />
          <MiniStat label={period === 'month' ? t('coins.stat.spentMonth') : t('coins.stat.spentAll')} value={data.totals.spent} tone="text-gray-900" />
          <MiniStat label={t('coins.stat.pending')} value={data.totals.pending} tone={data.totals.pending ? 'text-red-600' : 'text-gray-900'} />
        </div>
      ) : null}
      <Card>
        <div className="flex flex-wrap items-center gap-2 p-4">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('coins.searchPh')} className="pl-9" />
          </div>
          <Select value={groupId} onChange={(e) => setGroupId(e.target.value)} className="w-52">
            <option value="">{t('coins.allGroups')}</option>
            {(groups.data ?? []).map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
          <Select value={period} onChange={(e) => setPeriod(e.target.value as 'month' | 'all')} className="w-40">
            <option value="month">{t('coins.period.month')}</option>
            <option value="all">{t('coins.period.all')}</option>
          </Select>
        </div>
        {loading && !data ? (
          <TableSkeleton rows={8} cols={4} />
        ) : error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : !data || data.rows.length === 0 ? (
          <EmptyState title={t('coins.noStudents')} icon={<Coins className="h-6 w-6" />} />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th className="w-16">#</Th>
                  <Th>{t('coins.col.student')}</Th>
                  <Th align="right">{period === 'month' ? t('coins.col.earnedMonth') : t('coins.col.earnedAll')}</Th>
                  <Th align="right">{t('coins.col.balance')}</Th>
                  {canManage ? <Th align="right">{''}</Th> : null}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <Tr key={r.id}>
                    <Td>
                      {r.rank <= 3 && r.earned > 0 ? (
                        <Medal className={clsx('h-5 w-5', r.rank === 1 ? 'text-amber-500' : r.rank === 2 ? 'text-gray-400' : 'text-orange-400')} />
                      ) : (
                        <span className="text-gray-400">{r.rank}</span>
                      )}
                    </Td>
                    <Td>
                      <span className="flex items-center gap-2.5">
                        <Avatar name={r.fullName} src={r.avatarUrl} className="h-8 w-8 text-xs" />
                        <a href={`/students/${r.id}`} className="font-medium text-gray-900 hover:text-brand-600">
                          {r.fullName}
                        </a>
                      </span>
                    </Td>
                    <Td align="right">
                      <b className="text-xl font-extrabold tabular-nums text-amber-600">{r.earned}</b>
                    </Td>
                    <Td align="right" className="text-xl font-extrabold tabular-nums !text-gray-900">{r.balance}</Td>
                    {canManage ? (
                      <Td align="right">
                        <Button size="sm" variant="outline" className="mr-2" onClick={() => setDiscountFor(r)}>
                          {t('coinq.discount')}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setAdjust(r)}>
                          ± {t('coins.adjust')}
                        </Button>
                      </Td>
                    ) : null}
                  </Tr>
                ))}
              </tbody>
            </Table>
            {meta ? <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onChange={setPage} /> : null}
          </>
        )}
      </Card>
      <AdjustDialog student={adjust} onClose={() => setAdjust(null)} onDone={refetch} />
      <DiscountDialog student={discountFor} onClose={() => setDiscountFor(null)} onDone={refetch} />
    </>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <Card className="p-5">
      <p className="text-sm font-semibold text-gray-500">{label}</p>
      <FitText className={clsx('mt-2 text-6xl font-extrabold leading-none tracking-tight tabular-nums', tone)}>{value}</FitText>
    </Card>
  );
}

/** A student's quarters, and turning their coins into a course discount at the desk. */
function DiscountDialog({ student, onClose, onDone }: { student: LeaderRow | null; onClose: () => void; onDone: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const onErr = useErr();
  const { data, loading, refetch } = useApiQuery<{ balance: number; courses: (CoinCourse & { course?: string })[]; discounts: CoinDiscountOption[] }>(
    student ? `/coins/students/${student.id}` : null,
    [student?.id]
  );

  const use = async (enrollmentId: string) => {
    try {
      const res = await api.post(`/coins/students/${student!.id}/discount`, { enrollmentId });
      toast.success(tMsg(res.message));
      refetch();
      onDone();
    } catch (err) {
      onErr(err);
    }
  };

  // only running courses take a discount
  const courses = (data?.discounts ?? []).flatMap((d) => {
    const course = data?.courses.find((c) => c.enrollmentId === d.enrollmentId);
    return course ? [{ ...course, course: d.course, group: d.group ?? null }] : [];
  });

  return (
    <Dialog open={!!student} onClose={onClose} title={student ? `${student.fullName} · ${data?.balance ?? '…'} coin` : ''} width="max-w-3xl">
      {loading && !data ? (
        <TableSkeleton rows={3} cols={3} />
      ) : courses.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-500">{t('coinq.noCourses')}</p>
      ) : (
        <CoinCourses courses={courses} discounts={data!.discounts} onUse={use} />
      )}
    </Dialog>
  );
}

function AdjustDialog({ student, onClose, onDone }: { student: LeaderRow | null; onClose: () => void; onDone: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const onErr = useErr();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setAmount('');
    setNote('');
  }, [student]);

  const save = async () => {
    if (!student) return;
    setBusy(true);
    try {
      const res = await api.post('/coins/adjust', { studentId: student.id, amount: Number(amount), note });
      toast.success(tMsg(res.message));
      onClose();
      onDone();
    } catch (err) {
      onErr(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={!!student}
      onClose={onClose}
      title={t('coins.adjustTitle')}
      description={student?.fullName}
      width="max-w-md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button onClick={save} loading={busy} disabled={!Number(amount) || !note.trim()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t('coins.amount')} hint={t('coins.amountHint')} required>
          <Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="+20 / -10" />
        </Field>
        <Field label={t('coins.reason')} required>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('coins.reasonPh')} maxLength={200} />
        </Field>
      </div>
    </Dialog>
  );
}

/* ─────────────────────────────── Shop ─────────────────────────────── */

function ShopTab({ canManage }: { canManage: boolean }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const onErr = useErr();
  const { data, loading, error, refetch } = useApiQuery<Reward[]>('/coins/rewards');
  const [editing, setEditing] = useState<Reward | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Reward | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      const res = await api.delete(`/coins/rewards/${deleting.id}`);
      toast.success(tMsg(res.message));
      setDeleting(null);
      refetch();
    } catch (err) {
      onErr(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <div className="flex items-center justify-between gap-3 p-4">
        <p className="text-sm text-gray-500">{t('coins.shopHint')}</p>
        {canManage ? (
          <Button onClick={() => setEditing('new')}>
            <Plus className="h-4 w-4" /> {t('coins.addReward')}
          </Button>
        ) : null}
      </div>
      {loading && !data ? (
        <TableSkeleton rows={4} cols={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : !data || data.length === 0 ? (
        <EmptyState title={t('coins.noRewards')} icon={<Gift className="h-6 w-6" />} />
      ) : (
        <div className="grid grid-cols-1 gap-3 px-4 pb-4 sm:grid-cols-2 lg:grid-cols-4">
          {data.map((g) => (
            <div key={g.id} className={clsx('flex flex-col overflow-hidden rounded-2xl border border-gray-100', !g.isActive && 'opacity-60')}>
              <div className="flex h-32 items-center justify-center bg-gray-50">
                {g.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={g.imageUrl} alt={g.name} className="h-full w-full object-cover" />
                ) : (
                  <Gift className="h-10 w-10 text-gray-300" />
                )}
              </div>
              <div className="flex flex-1 flex-col p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-gray-900">{g.name}</p>
                  {!g.isActive ? <Badge>{t('coins.hidden')}</Badge> : null}
                </div>
                {g.description ? <p className="mt-0.5 line-clamp-2 text-xs text-gray-500">{g.description}</p> : null}
                <p className="mt-2 inline-flex items-center gap-1 text-sm font-bold text-amber-600">
                  <Coins className="h-4 w-4" /> {g.price}
                </p>
                <p className="mt-1 text-[11px] text-gray-400">
                  {g.stock === null ? t('coins.unlimited') : t('coins.stockLeft', { n: g.stock })} · {t('coins.sold', { n: g.sold })}
                </p>
                {canManage ? (
                  <div className="mt-auto flex gap-1.5 pt-3">
                    <Button size="sm" variant="outline" onClick={() => setEditing(g)}>
                      <Pencil className="h-3.5 w-3.5" /> {t('common.edit')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setDeleting(g)} aria-label={t('common.delete')}>
                      <Trash2 className="h-3.5 w-3.5 text-red-500" />
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}
      <RewardDialog value={editing} onClose={() => setEditing(null)} onDone={refetch} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={busy}
        title={t('coins.deleteReward')}
        message={t('coins.deleteRewardText', { name: deleting?.name ?? '' })}
      />
    </Card>
  );
}

function RewardDialog({ value, onClose, onDone }: { value: Reward | 'new' | null; onClose: () => void; onDone: () => void }) {
  const { t, tMsg } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const onErr = useErr();
  const [form, setForm] = useState({ name: '', description: '', imageUrl: '', price: '', stock: '', isActive: true });
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (value === 'new') setForm({ name: '', description: '', imageUrl: '', price: '', stock: '', isActive: true });
    else if (value)
      setForm({
        name: value.name,
        description: value.description ?? '',
        imageUrl: value.imageUrl ?? '',
        price: String(value.price),
        stock: value.stock === null ? '' : String(value.stock),
        isActive: value.isActive,
      });
  }, [value]);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const res = await uploadFile(file);
      setForm((f) => ({ ...f, imageUrl: res.data.url }));
    } catch (err) {
      onErr(err);
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    setBusy(true);
    const body = {
      name: form.name,
      description: form.description || null,
      imageUrl: form.imageUrl || null,
      price: Number(form.price),
      stock: form.stock === '' ? null : Number(form.stock),
      isActive: form.isActive,
    };
    try {
      const res = value === 'new' ? await api.post('/coins/rewards', body) : await api.patch(`/coins/rewards/${(value as Reward).id}`, body);
      toast.success(tMsg(res.message));
      onClose();
      onDone();
    } catch (err) {
      onErr(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={!!value}
      onClose={onClose}
      title={value === 'new' ? t('coins.addReward') : t('coins.editReward')}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button onClick={save} loading={busy} disabled={!form.name.trim() || !(Number(form.price) > 0)}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t('coins.rewardName')} required>
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t('coins.rewardNamePh')} maxLength={120} />
        </Field>
        <Field label={t('coins.rewardDesc')}>
          <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} maxLength={500} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('coins.price')} required>
            <Input type="number" min={1} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
          </Field>
          <Field label={t('coins.stock')} hint={t('coins.stockHint')}>
            <Input type="number" min={0} value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
          </Field>
        </div>
        <Field label={t('coins.image')}>
          <div className="flex items-center gap-3">
            {form.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={form.imageUrl} alt="" className="h-14 w-14 rounded-xl object-cover" />
            ) : (
              <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-gray-100 text-gray-300">
                <Gift className="h-6 w-6" />
              </span>
            )}
            {can('settings.manage') ? (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-gray-100 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-200">
                <Upload className="h-3.5 w-3.5" /> {uploading ? '…' : t('coins.upload')}
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
              </label>
            ) : null}
            <Input value={form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} placeholder="https://…" className="flex-1" />
          </div>
        </Field>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} className="h-4 w-4 accent-brand-500" />
          {t('coins.visible')}
        </label>
      </div>
    </Dialog>
  );
}

/* ─────────────────────────────── Orders ─────────────────────────────── */

function OrdersTab({ canManage }: { canManage: boolean }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const onErr = useErr();
  const [status, setStatus] = useState<'PENDING' | 'DELIVERED' | 'CANCELLED' | ''>('PENDING');
  const [page, setPage] = useState(1);
  const [cancel, setCancel] = useState<Order | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const { data, meta, loading, error, refetch } = useApiQuery<Order[]>(`/coins/redemptions${qs({ status, page, limit: 25 })}`);
  useEffect(() => setPage(1), [status]);

  const deliver = async (o: Order) => {
    setBusy(o.id);
    try {
      const res = await api.post(`/coins/redemptions/${o.id}/deliver`);
      toast.success(tMsg(res.message));
      refetch();
    } catch (err) {
      onErr(err);
    } finally {
      setBusy(null);
    }
  };
  const doCancel = async () => {
    if (!cancel) return;
    setBusy(cancel.id);
    try {
      const res = await api.post(`/coins/redemptions/${cancel.id}/cancel`, { note: note || undefined });
      toast.success(tMsg(res.message));
      setCancel(null);
      setNote('');
      refetch();
    } catch (err) {
      onErr(err);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap gap-1.5 p-4">
        {(['PENDING', 'DELIVERED', 'CANCELLED', ''] as const).map((s) => (
          <button
            key={s || 'all'}
            onClick={() => setStatus(s)}
            className={clsx(
              'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
              status === s ? 'bg-primary text-primary-fg' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            )}
          >
            {s ? t(`coins.status.${s}`) : t('coins.allOrders')}
          </button>
        ))}
      </div>
      {loading && !data ? (
        <TableSkeleton rows={5} cols={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : !data || data.length === 0 ? (
        <EmptyState title={t('coins.noOrders')} icon={<Gift className="h-6 w-6" />} />
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                <Th>{t('coins.col.date')}</Th>
                <Th>{t('coins.col.student')}</Th>
                <Th>{t('coins.col.reward')}</Th>
                <Th align="right">{t('coins.price')}</Th>
                <Th>{t('coins.col.status')}</Th>
                {canManage ? <Th align="right">{''}</Th> : null}
              </tr>
            </thead>
            <tbody>
              {data.map((o) => (
                <Tr key={o.id}>
                  <Td>{formatDate(o.createdAt)}</Td>
                  <Td>
                    <a href={`/students/${o.student.id}`} className="font-medium text-gray-900 hover:text-brand-600">
                      {o.student.fullName}
                    </a>
                    {o.student.phone ? <p className="text-xs text-gray-400">{o.student.phone}</p> : null}
                  </Td>
                  <Td>{o.rewardName}</Td>
                  <Td align="right">
                    <b className="text-amber-600">{o.price}</b>
                  </Td>
                  <Td>
                    <Badge color={STATUS_BADGE_COLORS[o.status]}>{t(`coins.status.${o.status}`)}</Badge>
                    {o.note ? <p className="mt-0.5 text-xs text-gray-400">{o.note}</p> : null}
                  </Td>
                  {canManage ? (
                    <Td align="right">
                      {o.status === 'PENDING' ? (
                        <span className="inline-flex gap-1.5">
                          <Button size="sm" onClick={() => deliver(o)} loading={busy === o.id}>
                            {t('coins.deliver')}
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => setCancel(o)} disabled={busy === o.id}>
                            {t('coins.cancelOrder')}
                          </Button>
                        </span>
                      ) : null}
                    </Td>
                  ) : null}
                </Tr>
              ))}
            </tbody>
          </Table>
          {meta ? <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onChange={setPage} /> : null}
        </>
      )}
      <Dialog
        open={!!cancel}
        onClose={() => setCancel(null)}
        title={t('coins.cancelOrder')}
        description={cancel ? `${cancel.student.fullName} · ${cancel.rewardName}` : undefined}
        width="max-w-md"
        footer={
          <>
            <Button variant="outline" onClick={() => setCancel(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={doCancel} loading={!!cancel && busy === cancel.id}>
              {t('coins.cancelOrder')}
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-gray-600">{t('coins.cancelText', { n: cancel?.price ?? 0 })}</p>
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('coins.reasonPh')} maxLength={200} />
      </Dialog>
    </Card>
  );
}

/* ─────────────────────────────── Settings ─────────────────────────────── */

function SettingsTab() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const onErr = useErr();
  const { data, loading, error, refetch } = useApiQuery<CoinSettings>('/coins/settings');
  const [form, setForm] = useState<CoinSettings | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data) setForm(data);
  }, [data]);

  if (loading && !form) return <TableSkeleton rows={4} cols={2} />;
  if (error || !form) return <ErrorState message={error ?? t('common.none')} onRetry={refetch} />;

  const num = (key: keyof CoinSettings) => (
    <Field label={t(`coins.rule.${key}`)}>
      <Input type="number" min={0} max={1000} value={String(form[key] ?? 0)} onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })} />
    </Field>
  );

  const cfg = (key: keyof CoinSettings, max: number) => (
    <Field label={t(`coinq.set.${key}`)}>
      <Input type="number" min={0} max={max} value={String(form[key] ?? 0)} onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })} />
    </Field>
  );

  const save = async () => {
    setBusy(true);
    try {
      const res = await api.put<CoinSettings>('/coins/settings', form);
      toast.success(tMsg(res.message));
      setForm(res.data);
    } catch (err) {
      onErr(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="max-w-2xl p-5">
      <div className="space-y-5">
        <label className="flex items-center gap-2 text-sm font-medium text-gray-800">
          <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} className="h-4 w-4 accent-brand-500" />
          {t('coins.settings.enabled')}
        </label>
        <div>
          <p className="mb-2 text-sm font-semibold text-gray-900">{t('coins.settings.attendance')}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {num('present')}
            {num('late')}
            {num('excused')}
          </div>
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold text-gray-900">{t('coins.settings.quiz')}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {num('quizPassed')}
            {num('quizPerfect')}
          </div>
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold text-gray-900">{t('coinq.settings.quarter')}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {cfg('targetPercent', 100)}
            {cfg('bonusPercent', 100)}
            {cfg('stepPercent', 100)}
            {cfg('maxLevel', 10)}
            {cfg('graceDays', 365)}
          </div>
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold text-gray-900">{t('coinq.settings.discount')}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {cfg('coinValue', 100000)}
            {cfg('maxDiscountPercent', 100)}
          </div>
        </div>
        <Field label={t('coins.settings.startDate')} hint={t('coins.settings.startDateHint')}>
          <Input type="date" value={form.startDate ?? ''} onChange={(e) => setForm({ ...form, startDate: e.target.value || null })} className="w-52" />
        </Field>
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-800">{t('coins.settings.note')}</p>
        <div className="flex justify-end">
          <Button onClick={save} loading={busy}>
            {t('common.save')}
          </Button>
        </div>
      </div>
    </Card>
  );
}
