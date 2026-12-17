'use client';

import { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { ALL_PLAN_FEATURES, PLAN_FEATURE_LABELS } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Dialog } from '@/components/dialog';
import { Badge, Button, ErrorState, Field, Input, Skeleton, Textarea } from '@/components/ui';
import { PlanCard, type Tariff } from '@/components/billing/plan-card';

type AdminTariff = Tariff & { organizationsCount: number };

/** Tariff catalog editor (platform owner): prices, limits, features, on/off sale. */
export function TariffsPanel() {
  const { t } = useI18n();
  const { data, loading, error, refetch } = useApiQuery<AdminTariff[]>('/platform/tariffs');
  const [editing, setEditing] = useState<AdminTariff | 'new' | null>(null);

  if (error) return <ErrorState message={error} onRetry={refetch} />;
  if (loading && !data) return <Skeleton className="h-96" />;

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => setEditing('new')}>
          <Plus className="h-4 w-4" /> {t('padm.tariff.new')}
        </Button>
      </div>
      <div className="grid gap-5 pt-3 md:grid-cols-2 xl:grid-cols-3">
        {(data ?? []).map((tr) => (
          <div key={tr.id} className={tr.isActive ? '' : 'opacity-60'}>
            <PlanCard
              tariff={tr}
              compact
              action={
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    <Badge color="gray">{tr.code}</Badge>
                    <Badge color="blue">{t('padm.tariff.centres', { n: tr.organizationsCount })}</Badge>
                    {!tr.isActive ? <Badge color="red">{t('padm.tariff.inactive')}</Badge> : null}
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => setEditing(tr)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                </div>
              }
            />
          </div>
        ))}
      </div>
      {editing ? (
        <TariffDialog
          tariff={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await refetch();
          }}
        />
      ) : null}
    </div>
  );
}

const num = (v: string) => (v.trim() === '' ? null : Number(v));

function TariffDialog({ tariff, onClose, onSaved }: { tariff: Tariff | null; onClose: () => void; onSaved: () => void }) {
  const { t, tMsg, lang } = useI18n();
  const toast = useToast();
  const s = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
  const [f, setF] = useState({
    code: tariff?.code ?? '',
    name: tariff?.name ?? '',
    description: tariff?.description ?? '',
    priceMonthly: s(tariff?.priceMonthly),
    yearlyPaidMonths: s(tariff?.yearlyPaidMonths ?? 10),
    priceLifetime: s(tariff?.priceLifetime),
    maxStudents: s(tariff?.maxStudents),
    maxBranches: s(tariff?.maxBranches),
    maxUsers: s(tariff?.maxUsers),
    position: s(tariff?.position ?? 0),
    highlighted: tariff?.highlighted ?? false,
    isActive: tariff?.isActive ?? true,
    features: tariff?.features ?? [],
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  const save = async () => {
    setBusy(true);
    const body = {
      code: f.code.trim().toUpperCase(),
      name: f.name.trim(),
      description: f.description.trim() || null,
      priceMonthly: Number(f.priceMonthly || 0),
      yearlyPaidMonths: Number(f.yearlyPaidMonths || 12),
      priceLifetime: num(f.priceLifetime),
      maxStudents: num(f.maxStudents),
      maxBranches: num(f.maxBranches),
      maxUsers: num(f.maxUsers),
      position: Number(f.position || 0),
      highlighted: f.highlighted,
      isActive: f.isActive,
      features: f.features,
    };
    try {
      if (tariff) await api.patch(`/platform/tariffs/${tariff.id}`, body);
      else await api.post('/platform/tariffs', body);
      toast.success(t('padm.saved'));
      onSaved();
    } catch (err) {
      toast.error(tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      width="max-w-2xl"
      title={tariff ? t('padm.tariff.edit') : t('padm.tariff.new')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={save} loading={busy}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('padm.tariff.code')}>
          <Input value={f.code} onChange={set('code')} maxLength={30} />
        </Field>
        <Field label={t('padm.tariff.name')}>
          <Input value={f.name} onChange={set('name')} maxLength={60} />
        </Field>
        <Field label={t('padm.tariff.description')} className="sm:col-span-2">
          <Textarea rows={2} value={f.description} onChange={set('description')} maxLength={500} />
        </Field>
        <Field label={t('padm.tariff.priceMonthly')}>
          <Input type="number" min={0} value={f.priceMonthly} onChange={set('priceMonthly')} />
        </Field>
        <Field label={t('padm.tariff.yearlyPaidMonths')}>
          <Input type="number" min={1} max={12} value={f.yearlyPaidMonths} onChange={set('yearlyPaidMonths')} />
        </Field>
        <Field label={t('padm.tariff.priceLifetime')}>
          <Input type="number" min={0} value={f.priceLifetime} onChange={set('priceLifetime')} />
        </Field>
        <Field label={t('padm.tariff.position')}>
          <Input type="number" min={0} value={f.position} onChange={set('position')} />
        </Field>
        <Field label={t('padm.tariff.maxStudents')}>
          <Input type="number" min={1} value={f.maxStudents} onChange={set('maxStudents')} />
        </Field>
        <Field label={t('padm.tariff.maxBranches')}>
          <Input type="number" min={1} value={f.maxBranches} onChange={set('maxBranches')} />
        </Field>
        <Field label={t('padm.tariff.maxUsers')}>
          <Input type="number" min={1} value={f.maxUsers} onChange={set('maxUsers')} />
        </Field>
      </div>
      <p className="mb-2 mt-5 text-sm font-medium text-gray-700">{t('padm.tariff.features')}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {ALL_PLAN_FEATURES.map((feat) => (
          <label key={feat} className="flex items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-gray-300 text-brand-600"
              checked={f.features.includes(feat)}
              onChange={(e) =>
                setF((x) => ({ ...x, features: e.target.checked ? [...x.features, feat] : x.features.filter((y) => y !== feat) }))
              }
            />
            {PLAN_FEATURE_LABELS[feat][lang]}
          </label>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap gap-6 text-sm text-gray-700">
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4" checked={f.highlighted} onChange={(e) => setF((x) => ({ ...x, highlighted: e.target.checked }))} />
          {t('padm.tariff.highlighted')}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4" checked={f.isActive} onChange={(e) => setF((x) => ({ ...x, isActive: e.target.checked }))} />
          {t('padm.tariff.active')}
        </label>
      </div>
    </Dialog>
  );
}
