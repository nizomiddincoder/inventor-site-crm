'use client';

import { useEffect, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  Building,
  GraduationCap,
  Handshake,
  MoreHorizontal,
  ScrollText,
  Wrench,
} from 'lucide-react';
import { INCOME_SOURCES, PaymentMethod, formatCurrency, type IncomeSource } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { ActionButton } from '@/components/dashboard/action-tile';
import { useAuth } from '@/lib/auth';
import { useBranch } from '@/lib/branch';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Dialog } from '@/components/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui';
import { PaymentDialog } from '@/components/payments/payment-dialog';
import { ExpenseDialog } from '@/components/expenses/expense-dialog';
import type { ExpenseCategory } from '@/components/expenses/types';

/** Fired after money was recorded from the top bar, so open pages (dashboard…) can refresh. */
export const FINANCE_CHANGED_EVENT = 'app:finance-changed';
const announce = () => window.dispatchEvent(new Event(FINANCE_CHANGED_EVENT));

type Reason = 'STUDENT' | IncomeSource;

const REASON_ICONS: Record<Reason, ReactNode> = {
  STUDENT: <GraduationCap className="h-5 w-5" />,
  BOOKS: <BookOpen className="h-5 w-5" />,
  RENT: <Building className="h-5 w-5" />,
  SPONSOR: <Handshake className="h-5 w-5" />,
  EXAM: <ScrollText className="h-5 w-5" />,
  SERVICE: <Wrench className="h-5 w-5" />,
  OTHER: <MoreHorizontal className="h-5 w-5" />,
};

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * "Kirim" (income) dialog: first the reason — a student payment opens the regular
 * payment form; any other reason is recorded as other income (/incomes).
 */
function IncomeDialog({ open, onClose, onStudentPayment }: { open: boolean; onClose: () => void; onStudentPayment: () => void }) {
  const { user } = useAuth();
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const { branches, branchId: pickedBranch } = useBranch();
  const restricted = !!user?.branchIds?.length;

  const [reason, setReason] = useState<IncomeSource | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>(PaymentMethod.CASH);
  const [day, setDay] = useState(today);
  const [description, setDescription] = useState('');
  const [payerName, setPayerName] = useState('');
  const [branchId, setBranchId] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setReason(null);
    setAmount('');
    setMethod(PaymentMethod.CASH);
    setDay(today());
    setDescription('');
    setPayerName('');
    setNote('');
    setBranchId(pickedBranch ?? (restricted && branches.length === 1 ? branches[0].id : ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pick = (r: Reason) => {
    if (r === 'STUDENT') {
      onStudentPayment();
      return;
    }
    setReason(r);
    if (!description) setDescription(t(`income.source.${r}`));
  };

  const save = async () => {
    const value = Number(amount.replace(/\s/g, '').replace(',', '.'));
    if (!reason || !(value > 0) || description.trim().length < 2) {
      toast.error(t('common.required'), t('income.requiredHint'));
      return;
    }
    setSaving(true);
    try {
      const res = await api.post('/incomes', {
        source: reason,
        amount: value,
        method,
        paidAt: new Date(`${day}T12:00:00`).toISOString(),
        description: description.trim(),
        payerName: payerName.trim() || null,
        branchId: branchId || null,
        note: note.trim() || null,
      });
      toast.success(tMsg(res.message), formatCurrency(value));
      announce();
      onClose();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  const reasons: Reason[] = ['STUDENT', ...INCOME_SOURCES];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('income.title')}
      description={reason ? t(`income.source.${reason}`) : t('income.pickReason')}
      footer={
        reason ? (
          <>
            <button onClick={() => setReason(null)} className="mr-auto rounded-lg px-3 py-2 text-sm font-medium text-gray-500 hover:bg-gray-50">
              {t('income.back')}
            </button>
            <button onClick={onClose} className="rounded-lg border border-gray-300 bg-card px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
              {t('common.cancel')}
            </button>
            <button onClick={save} disabled={saving} className="rounded-xl bg-primary px-3.5 py-2 text-sm font-medium text-primary-fg hover:bg-primary/90 disabled:opacity-60">
              {saving ? t('common.saving') : t('common.save')}
            </button>
          </>
        ) : undefined
      }
    >
      {!reason ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {reasons.map((r) => (
            <button
              key={r}
              onClick={() => pick(r)}
              className={clsx(
                'flex items-center gap-3 rounded-xl border p-2.5 text-left transition-all hover:-translate-y-0.5 hover:shadow-card',
                r === 'STUDENT' ? 'col-span-full border-brand-200 bg-brand-50 hover:border-brand-400' : 'border-gray-100 bg-card hover:border-brand-300'
              )}
            >
              <span className={clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', r === 'STUDENT' ? 'bg-primary text-primary-fg' : 'bg-brand-50 text-brand-600')}>
                {REASON_ICONS[r]}
              </span>
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold leading-tight text-gray-900">{t(`income.source.${r}`)}</span>
                <span className="block text-[11px] leading-snug text-gray-400">{t(`income.hint.${r}`)}</span>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label={t('income.amount')} required>
              <Input inputMode="decimal" autoFocus value={amount} placeholder="0" onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field label={t('income.date')} required>
              <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
            </Field>
            <Field label={t('income.method')}>
              <Select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                {Object.values(PaymentMethod).map((m) => (
                  <option key={m} value={m}>{tEnum('paymentMethod', m)}</option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label={t('income.description')} required>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('income.descriptionPh')} />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t('income.payer')}>
              <Input value={payerName} onChange={(e) => setPayerName(e.target.value)} placeholder={t('income.payerPh')} />
            </Field>
            {branches.length > 0 ? (
              <Field label={t('expenses.form.branch')}>
                <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                  {!restricted ? <option value="">{t('expenses.generalCenter')}</option> : null}
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </Select>
              </Field>
            ) : null}
          </div>
          <Field label={t('income.note')}>
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      )}
    </Dialog>
  );
}

/** "Kirim" / "Chiqim" buttons (green / red) with their dialogs. `large` fills a whole action row. */
export function QuickMoneyButtons({ large = false }: { large?: boolean } = {}) {
  const { can } = useAuth();
  const { t } = useI18n();
  const canIncome = can('payments.write');
  const canExpense = can('expenses.write');
  const [incomeOpen, setIncomeOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);

  useEffect(() => {
    if (!expenseOpen) return;
    void api.get<ExpenseCategory[]>('/expense-categories').then((r) => setCategories(r.data.filter((c) => c.isActive !== false)));
  }, [expenseOpen]);

  if (!canIncome && !canExpense) return null;

  const btn =
    'inline-flex h-10 items-center gap-1.5 rounded-xl px-3.5 text-[13px] font-semibold shadow-card transition-all hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2';

  return (
    <>
      {large ? (
        <>
          {canIncome ? <ActionButton color="#4a9d7f" icon={<ArrowDownLeft />} label={t('income.button')} title={t('income.buttonHint')} onClick={() => setIncomeOpen(true)} /> : null}
          {canExpense ? <ActionButton color="#d4686a" icon={<ArrowUpRight />} label={t('expense.button')} title={t('expense.buttonHint')} onClick={() => setExpenseOpen(true)} /> : null}
        </>
      ) : (
        <div className="flex items-center gap-2">
          {canIncome ? (
            <button
              onClick={() => setIncomeOpen(true)}
              className={clsx(btn, 'bg-emerald-500 text-white hover:bg-emerald-600 focus-visible:ring-emerald-300')}
              title={t('income.buttonHint')}
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/25">
                <ArrowDownLeft className="h-3.5 w-3.5" />
              </span>
              <span>{t('income.button')}</span>
            </button>
          ) : null}
          {canExpense ? (
            <button
              onClick={() => setExpenseOpen(true)}
              className={clsx(btn, 'bg-red-500 text-white hover:bg-red-600 focus-visible:ring-red-300')}
              title={t('expense.buttonHint')}
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/25">
                <ArrowUpRight className="h-3.5 w-3.5" />
              </span>
              <span>{t('expense.button')}</span>
            </button>
          ) : null}
        </div>
      )}

      {canIncome ? (
        <>
          <IncomeDialog
            open={incomeOpen}
            onClose={() => setIncomeOpen(false)}
            onStudentPayment={() => {
              setIncomeOpen(false);
              setPaymentOpen(true);
            }}
          />
          <PaymentDialog open={paymentOpen} onClose={() => setPaymentOpen(false)} onSaved={announce} />
        </>
      ) : null}
      {canExpense ? (
        <ExpenseDialog open={expenseOpen} expense={null} categories={categories} onClose={() => setExpenseOpen(false)} onSaved={announce} />
      ) : null}
    </>
  );
}
