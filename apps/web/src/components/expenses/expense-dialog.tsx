'use client';

import { useEffect, useState } from 'react';
import { PaymentMethod } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBranch } from '@/lib/branch';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Dialog } from '@/components/dialog';
import clsx from 'clsx';
import { Field, Input, Select } from '@/components/ui';
import { PAYEE_TYPES, SALARY_PAYEES, type ExpenseCategory, type ExpenseRow, type PayeeType } from './types';

interface FormState {
  amount: string;
  paidAt: string;
  categoryId: string;
  description: string;
  payeeType: PayeeType;
  payeeName: string;
  teacherId: string;
  payeeUserId: string;
  branchId: string;
  method: PaymentMethod;
  note: string;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Local calendar day → ISO at local noon (avoids the date shifting across time zones). */
const dayToIso = (day: string) => new Date(`${day}T12:00:00`).toISOString();
const isoToDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function ExpenseDialog({
  open,
  expense,
  categories,
  onClose,
  onSaved,
}: {
  open: boolean;
  expense: ExpenseRow | null;
  categories: ExpenseCategory[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { can, user } = useAuth();
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const { branches, branchId: pickedBranch } = useBranch();
  const canSalary = can('teachers.salary');
  const restricted = !!user?.branchIds?.length;

  const teachers = useApiQuery<{ id: string; fullName: string }[]>(open && canSalary ? '/teachers?limit=100' : null, [open, canSalary]);
  const staff = useApiQuery<{ id: string; fullName: string; role: string }[]>(open && can('users.manage') ? '/users?limit=100' : null, [open]);

  const blank = (): FormState => ({
    amount: '',
    paidAt: today(),
    categoryId: categories.find((c) => !c.isSalary)?.id ?? categories[0]?.id ?? '',
    description: '',
    payeeType: 'VENDOR',
    payeeName: '',
    teacherId: '',
    payeeUserId: '',
    branchId: pickedBranch ?? (restricted && branches.length === 1 ? branches[0].id : ''),
    method: PaymentMethod.CASH,
    note: '',
  });
  const [form, setForm] = useState<FormState>(blank);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (expense) {
      setForm({
        amount: String(expense.amount),
        paidAt: isoToDay(expense.paidAt),
        categoryId: expense.category.id,
        description: expense.description,
        payeeType: expense.payeeType,
        payeeName: expense.payeeName,
        teacherId: expense.teacherId ?? '',
        payeeUserId: expense.payeeUserId ?? '',
        branchId: expense.branchId ?? '',
        method: expense.method,
        note: expense.note ?? '',
      });
    } else {
      setForm(blank());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, expense]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));
  const category = categories.find((c) => c.id === form.categoryId);
  const payeeTypes = PAYEE_TYPES.filter((p) => canSalary || !SALARY_PAYEES.includes(p));

  const pickCategory = (id: string) => {
    const c = categories.find((x) => x.id === id);
    setForm((f) => ({ ...f, categoryId: id, payeeType: c?.isSalary && !SALARY_PAYEES.includes(f.payeeType) ? 'TEACHER' : f.payeeType }));
  };

  const save = async () => {
    const amount = Number(form.amount.replace(/\s/g, '').replace(',', '.'));
    if (!form.categoryId || !form.description.trim() || !(amount > 0)) {
      toast.error(t('common.required'), t('expenses.form.requiredHint'));
      return;
    }
    const body = {
      amount,
      paidAt: dayToIso(form.paidAt),
      categoryId: form.categoryId,
      description: form.description.trim(),
      payeeType: form.payeeType,
      payeeName: form.payeeName.trim() || null,
      teacherId: form.payeeType === 'TEACHER' ? form.teacherId || null : null,
      payeeUserId: form.payeeType === 'STAFF' ? form.payeeUserId || null : null,
      branchId: form.branchId || null,
      method: form.method,
      note: form.note.trim() || null,
    };
    setSaving(true);
    try {
      const res = expense ? await api.patch(`/expenses/${expense.id}`, body) : await api.post('/expenses', body);
      const no = (res.data as { receiptNo?: string | null } | undefined)?.receiptNo;
      toast.success(tMsg(res.message), no ? t('expenses.form.receiptOf', { no }) : undefined);
      onSaved();
      onClose();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={expense ? t('expenses.form.edit') : t('expenses.form.new')}
      description={expense?.receiptNo ? t('expenses.form.receiptOf', { no: expense.receiptNo }) : t('expenses.form.desc')}
      width="max-w-2xl"
      footer={
        <>
          {!expense ? <p className="mr-auto text-[11px] text-gray-400">{t('expenses.form.receiptAuto')}</p> : null}
          <button onClick={onClose} className="rounded-lg border border-gray-300 bg-card px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            {t('common.cancel')}
          </button>
          <button onClick={save} disabled={saving} className="rounded-xl bg-primary px-3.5 py-2 text-sm font-medium text-primary-fg hover:bg-primary/90 disabled:opacity-60">
            {saving ? t('common.saving') : t('common.save')}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {/* Qancha, qachon, qanday */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label={t('expenses.form.amount')} required>
            <Input inputMode="decimal" value={form.amount} placeholder="0" onChange={(e) => set('amount', e.target.value)} />
          </Field>
          <Field label={t('expenses.form.date')} required>
            <Input type="date" value={form.paidAt} onChange={(e) => set('paidAt', e.target.value)} />
          </Field>
          <Field label={t('expenses.form.method')}>
            <Select className="w-full" value={form.method} onChange={(e) => set('method', e.target.value as PaymentMethod)}>
              {Object.values(PaymentMethod).map((m) => (
                <option key={m} value={m}>{tEnum('paymentMethod', m)}</option>
              ))}
            </Select>
          </Field>
        </div>

        {/* Nimaga */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_2fr]">
          <Field label={t('expenses.form.category')} required>
            <Select className="w-full" value={form.categoryId} onChange={(e) => pickCategory(e.target.value)}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </Field>
          <Field label={t('expenses.form.description')} required>
            <Input value={form.description} placeholder={t('expenses.form.descriptionPh')} onChange={(e) => set('description', e.target.value)} />
          </Field>
        </div>

        {/* Kimga */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_2fr]">
          <Field label={t('expenses.form.payeeType')}>
            <Select className="w-full" value={form.payeeType} onChange={(e) => set('payeeType', e.target.value as PayeeType)}>
              {payeeTypes.map((p) => (
                <option key={p} value={p}>{t(`expenses.payee.${p}`)}</option>
              ))}
            </Select>
          </Field>
          {form.payeeType === 'TEACHER' ? (
            <Field label={t('expenses.form.teacher')} required>
              <Select className="w-full" value={form.teacherId} onChange={(e) => set('teacherId', e.target.value)}>
                <option value="">—</option>
                {(teachers.data ?? []).map((x) => (
                  <option key={x.id} value={x.id}>{x.fullName}</option>
                ))}
              </Select>
            </Field>
          ) : form.payeeType === 'STAFF' ? (
            <Field label={t('expenses.form.staff')} required>
              <Select className="w-full" value={form.payeeUserId} onChange={(e) => set('payeeUserId', e.target.value)}>
                <option value="">—</option>
                {(staff.data ?? []).map((x) => (
                  <option key={x.id} value={x.id}>{x.fullName} · {tEnum('role', x.role)}</option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field label={t('expenses.form.payeeName')} required>
              <Input value={form.payeeName} placeholder={t('expenses.form.payeeNamePh')} onChange={(e) => set('payeeName', e.target.value)} />
            </Field>
          )}
        </div>
        {category?.isSalary && !SALARY_PAYEES.includes(form.payeeType) ? (
          <p className="-mt-1 text-xs text-amber-600">{t('expenses.form.salaryHint')}</p>
        ) : null}

        {/* Qayerga + izoh */}
        <div className={clsx('grid grid-cols-1 gap-3', branches.length > 0 && 'sm:grid-cols-[1fr_2fr]')}>
          {branches.length > 0 ? (
            <Field label={t('expenses.form.branch')}>
              <Select className="w-full" value={form.branchId} onChange={(e) => set('branchId', e.target.value)}>
                {!restricted ? <option value="">{t('expenses.generalCenter')}</option> : null}
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label={t('expenses.form.note')}>
            <Input value={form.note} placeholder={t('expenses.form.notePh')} onChange={(e) => set('note', e.target.value)} />
          </Field>
        </div>
      </div>
    </Dialog>
  );
}
