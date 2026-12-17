'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { Check, Copy, Lock, Plus, Search } from 'lucide-react';
import { formatCurrency, formatDate } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useApiQuery, useDebounce, qs } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Pagination, TableSkeleton } from '@/components/ui';
import { Dialog } from '@/components/dialog';
import { Table, Td, Th, Tr } from '@/components/table';
import { PageTitle } from '@/components/layout/page-header';
import { FitText } from '@/components/fit-text';

interface ChannelRow {
  id: string;
  title: string;
  active: boolean;
  inviteLink: string | null;
  inChannel: number;
  paid: number;
  expiring: number;
  expired: number;
  unpaidInChannel: number;
  needPayment: number;
}

type State = 'ACTIVE' | 'EXPIRING' | 'EXPIRED' | 'NO_SUB';

interface Person {
  key: string;
  subscriptionId: string | null;
  name: string;
  username: string | null;
  phone: string | null;
  telegramLinked: boolean;
  inChannel: boolean;
  joinedAt: string | null;
  expiresAt: string | null;
  state: State;
  needsPayment: boolean;
  lastPayment: { amount: number | null; at: string } | null;
}

const FILTERS = ['need_pay', 'all', 'active', 'expired', 'in_channel'] as const;
type Filter = (typeof FILTERS)[number];
const STATE_COLOR: Record<State, 'green' | 'amber' | 'red' | 'gray'> = { ACTIVE: 'green', EXPIRING: 'amber', EXPIRED: 'red', NO_SUB: 'red' };

export default function ChannelsPage() {
  const { t } = useI18n();
  const { can } = useAuth();
  const canManage = can('channels.manage');
  const channels = useApiQuery<ChannelRow[]>('/channels');
  const [channelId, setChannelId] = useState('');
  const [filter, setFilter] = useState<Filter>('need_pay');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounce(search);
  const [extend, setExtend] = useState<Person | null>(null);
  const [connecting, setConnecting] = useState(false);

  const list = channels.data ?? [];
  useEffect(() => {
    if (!channelId && list.length) setChannelId(list[0]!.id);
  }, [channelId, list]);
  useEffect(() => setPage(1), [channelId, filter, q]);

  const channel = list.find((c) => c.id === channelId);
  const people = useApiQuery<Person[]>(channelId ? `/channels/${channelId}/people${qs({ filter, q, page, limit: 25 })}` : null, [channelId, filter, q, page]);

  if (channels.loading && !channels.data) return <TableSkeleton rows={6} cols={5} />;
  if (channels.error) return <ErrorState message={channels.error} onRetry={channels.refetch} />;

  const tiles = channel
    ? [
        { label: t('chn.inChannel'), value: channel.inChannel, tone: 'text-gray-900' },
        { label: t('chn.paid'), value: channel.paid, tone: 'text-emerald-600' },
        { label: t('chn.needPay'), value: channel.needPayment, tone: channel.needPayment ? 'text-red-600' : 'text-gray-900' },
        { label: t('chn.expired'), value: channel.expired, tone: channel.expired ? 'text-red-600' : 'text-gray-900' },
      ]
    : [];

  return (
    <div className="space-y-5">
      <PageTitle title={t('chn.title')} description={t('chn.subtitle')} />
      {canManage ? (
        <div className="flex justify-end">
          <Button onClick={() => setConnecting(true)}>
            <Plus className="h-4 w-4" /> {t('chn.connect')}
          </Button>
        </div>
      ) : null}

      {list.length === 0 ? (
        <Card>
          <EmptyState icon={<Lock className="h-6 w-6" />} title={t('chn.none')} description={t('chn.noneHint')} />
        </Card>
      ) : (
        <>
          {list.length > 1 ? (
            <div className="flex flex-wrap gap-2">
              {list.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={c.id === channelId}
                  onClick={() => setChannelId(c.id)}
                  className={clsx(
                    'flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors',
                    c.id === channelId ? 'border-brand-500 bg-brand-500 text-white' : 'border-gray-200 bg-card text-gray-700 hover:border-brand-300'
                  )}
                >
                  <Lock className="h-4 w-4" /> {c.title}
                  {c.needPayment ? <span className="rounded-full bg-red-500 px-1.5 text-[11px] text-white">{c.needPayment}</span> : null}
                </button>
              ))}
            </div>
          ) : null}

          {channel?.inviteLink ? <InviteLink url={channel.inviteLink} /> : null}

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {tiles.map((s) => (
              <Card key={s.label} className="p-5">
                <p className="text-sm font-semibold text-gray-500">{s.label}</p>
                <FitText className={clsx('mt-2 text-5xl font-extrabold leading-none tracking-tight tabular-nums', s.tone)}>{s.value}</FitText>
              </Card>
            ))}
          </div>

          <Card>
            <div className="flex flex-wrap items-center gap-2 p-4">
              <div className="inline-flex flex-wrap rounded-xl bg-gray-100 p-1 text-[13px] font-medium">
                {FILTERS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={filter === f}
                    onClick={() => setFilter(f)}
                    className={clsx('rounded-lg px-3 py-1.5 transition-colors', filter === f ? 'bg-card text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800')}
                  >
                    {t(`chn.filter.${f}`)}
                  </button>
                ))}
              </div>
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('chn.search')} className="pl-9" />
              </div>
            </div>

            {people.loading && !people.data ? (
              <TableSkeleton rows={8} cols={5} />
            ) : people.error ? (
              <ErrorState message={people.error} onRetry={people.refetch} />
            ) : (people.data ?? []).length === 0 ? (
              <EmptyState icon={<Lock className="h-6 w-6" />} title={t('chn.empty')} />
            ) : (
              <>
                <Table>
                  <thead>
                    <tr>
                      <Th>{t('chn.col.person')}</Th>
                      <Th>{t('chn.col.channel')}</Th>
                      <Th>{t('chn.col.sub')}</Th>
                      <Th>{t('chn.col.last')}</Th>
                      {canManage ? <Th align="right">{''}</Th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {(people.data ?? []).map((p) => (
                      <Tr key={p.key}>
                        <Td>
                          <p className="font-semibold text-gray-900">{p.name}</p>
                          <p className="text-xs text-gray-500">{[p.username ? `@${p.username}` : null, p.phone].filter(Boolean).join(' · ') || '—'}</p>
                        </Td>
                        <Td>
                          {p.inChannel ? (
                            <Badge color="green">{t('chn.joined')}{p.joinedAt ? ` · ${formatDate(p.joinedAt)}` : ''}</Badge>
                          ) : (
                            <Badge color="gray">{p.telegramLinked ? t('chn.notIn') : t('chn.notLinked')}</Badge>
                          )}
                        </Td>
                        <Td>
                          <Badge color={STATE_COLOR[p.state]}>{t(`chn.state.${p.state}`)}</Badge>
                          {p.expiresAt ? <p className="mt-1 text-xs text-gray-500">{formatDate(p.expiresAt)}</p> : null}
                        </Td>
                        <Td className="text-xs text-gray-500">
                          {p.lastPayment ? (
                            <>
                              {formatDate(p.lastPayment.at)}
                              {p.lastPayment.amount ? <span className="block font-semibold text-gray-700">{formatCurrency(p.lastPayment.amount)}</span> : null}
                            </>
                          ) : (
                            '—'
                          )}
                        </Td>
                        {canManage ? (
                          <Td align="right">
                            {p.subscriptionId ? (
                              <Button size="sm" variant={p.needsPayment ? 'primary' : 'outline'} onClick={() => setExtend(p)}>
                                {t('chn.extend')}
                              </Button>
                            ) : null}
                          </Td>
                        ) : null}
                      </Tr>
                    ))}
                  </tbody>
                </Table>
                {people.meta ? <Pagination page={people.meta.page} totalPages={people.meta.totalPages} total={people.meta.total} onChange={setPage} /> : null}
              </>
            )}
          </Card>
        </>
      )}

      <ConnectDialog
        open={connecting}
        onClose={() => setConnecting(false)}
        onDone={(id) => {
          setChannelId(id);
          void channels.refetch();
        }}
      />
      <ExtendDialog
        channelId={channelId}
        person={extend}
        onClose={() => setExtend(null)}
        onDone={() => {
          void people.refetch();
          void channels.refetch();
        }}
      />
    </div>
  );
}

/** A payment taken at the desk: the subscription gets more days. */
function ExtendDialog({ channelId, person, onClose, onDone }: { channelId: string; person: Person | null; onClose: () => void; onDone: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [days, setDays] = useState('30');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (person) {
      setDays('30');
      setAmount('');
    }
  }, [person]);

  const save = async () => {
    if (!person?.subscriptionId) return;
    setBusy(true);
    try {
      const res = await api.post(`/channels/${channelId}/subscriptions/${person.subscriptionId}/extend`, { days: Number(days), ...(amount ? { amount: Number(amount) } : {}) });
      toast.success(tMsg(res.message));
      onClose();
      onDone();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={!!person}
      onClose={onClose}
      title={person ? `${t('chn.extend')} · ${person.name}` : ''}
      width="max-w-sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button onClick={save} loading={busy} disabled={!Number(days)}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex gap-2">
          {[30, 90, 180, 365].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(String(d))}
              className={clsx('flex-1 rounded-lg border py-1.5 text-sm font-semibold', Number(days) === d ? 'border-brand-500 bg-brand-500 text-white' : 'border-gray-200 text-gray-700')}
            >
              {d}
            </button>
          ))}
        </div>
        <Field label={t('chn.days')}>
          <Input type="number" min={1} max={3660} value={days} onChange={(e) => setDays(e.target.value)} />
        </Field>
        <Field label={t('chn.amount')}>
          <Input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}

/** The link the subscribers use: they ask to join and the bot lets in those who paid. */
function InviteLink({ url }: { url: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <Card className="flex flex-wrap items-center gap-3 px-5 py-3">
      <Lock className="h-4 w-4 shrink-0 text-gray-400" />
      <span className="text-sm font-semibold text-gray-500">{t('chn.link')}</span>
      <code className="min-w-0 flex-1 truncate text-sm text-gray-900">{url}</code>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          void navigator.clipboard?.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {t('chn.copy')}
      </Button>
    </Card>
  );
}

/**
 * Connect a channel or group with no Telegram menus: add the centre's bot to it as an
 * administrator, paste its ID or link here, and the panel checks it with Telegram.
 */
function ConnectDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (id: string) => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const bot = useApiQuery<{ connected: boolean; username: string | null }>(open ? '/channels/bot' : null, [open]);
  const [chat, setChat] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState<{ title: string; isPublic: boolean } | null>(null);

  useEffect(() => {
    if (open) {
      setChat('');
      setProblem('');
      setDone(null);
    }
  }, [open]);

  const connect = async () => {
    setBusy(true);
    setProblem('');
    try {
      const res = await api.post<{ id: string; title: string; isPublic: boolean }>('/channels/connect', { chat });
      setDone({ title: res.data.title, isPublic: res.data.isPublic });
      onDone(res.data.id);
    } catch (err) {
      setProblem(tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('chn.connect')}
      width="max-w-lg"
      footer={
        done ? (
          <Button onClick={onClose}>{t('common.close')}</Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button onClick={connect} loading={busy} disabled={!chat.trim() || bot.data?.connected === false}>
              {t('chn.check')}
            </Button>
          </>
        )
      }
    >
      {done ? (
        <div className="space-y-2 text-sm text-gray-700">
          <p className="flex items-center gap-2 font-semibold text-emerald-700">
            <Check className="h-4 w-4" /> {t('chn.connected', { name: done.title })}
          </p>
          {done.isPublic ? <p className="rounded-xl bg-amber-50 px-3 py-2 text-amber-800">{t('chn.publicWarn')}</p> : null}
          <p>{t('chn.afterConnect')}</p>
        </div>
      ) : bot.data && !bot.data.connected ? (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">{t('chn.noBot')}</p>
      ) : (
        <div className="space-y-4">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-gray-700">
            <li>{t('chn.step1', { bot: bot.data?.username ? `@${bot.data.username}` : '…' })}</li>
            <li>{t('chn.step2')}</li>
            <li>{t('chn.step3')}</li>
          </ol>
          <Field label={t('chn.chatField')} hint={t('chn.chatHint')}>
            <Input value={chat} onChange={(e) => setChat(e.target.value)} placeholder="-1001234567890  /  @kanal  /  t.me/kanal" />
          </Field>
          {problem ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{problem}</p> : null}
        </div>
      )}
    </Dialog>
  );
}
