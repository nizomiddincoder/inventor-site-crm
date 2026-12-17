'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Dialog } from '@/components/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { PaymentMethod, formatCurrency, formatDate } from '@edu-crm/shared';

export function PaymentDialog({
  open,
  onClose,
  onSaved,
  studentId,
  enrollmentId,
  studentName,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  studentId?: string;
  enrollmentId?: string | null;
  studentName?: string;
}) {
  const toast = useToast();
  const { t, tEnum, tMsg } = useI18n();
  const [students, setStudents] = useState<{ id: string; fullName: string }[]>([]);
  const [enrollments, setEnrollments] = useState<{ id: string; finalPrice: number; paidAmount: number; course?: { name: string } | null }[]>([]);
  const [selectedStudent, setSelectedStudent] = useState(studentId ?? '');
  const [selectedEnrollment, setSelectedEnrollment] = useState(enrollmentId ?? '');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>(PaymentMethod.CASH);
  const [transactionId, setTransactionId] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [loadingEnrollments, setLoadingEnrollments] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (studentId) {
      setSelectedStudent(studentId);
    } else {
      void api.get<{ id: string; fullName: string }[]>('/students?limit=100&status=ACTIVE').then((r) =>
        setStudents(r.data)
      );
    }
  }, [open, studentId]);

  useEffect(() => {
    if (!open || !selectedStudent) return;
    setLoadingEnrollments(true);
    void api
      .get<{ enrollments: { id: string; finalPrice: number; paidAmount: number; course?: { name: string } | null; status: string }[] }>(
        `/students/${selectedStudent}`
      )
      .then((r) => {
        const active = r.data.enrollments.filter((e) => e.status === 'ACTIVE');
        setEnrollments(active);
        setSelectedEnrollment(enrollmentId ?? active[0]?.id ?? '');
        const target = enrollmentId ? active.find((e) => e.id === enrollmentId) : active[0];
        if (target) setAmount(String(Math.max(0, target.finalPrice - target.paidAmount) || ''));
      })
      .finally(() => setLoadingEnrollments(false));
  }, [open, selectedStudent, enrollmentId]);

  const submit = async () => {
    if (!selectedStudent || !selectedEnrollment || !Number(amount)) {
      toast.error(t('payments.dialog.missing'), t('payments.dialog.missingHint'));
      return;
    }
    setSaving(true);
    try {
      const res = await api.post('/payments', {
        studentId: selectedStudent,
        enrollmentId: selectedEnrollment,
        amount: Number(amount),
        method,
        transactionId: transactionId || undefined,
        note: note || undefined,
      });
      toast.success(tMsg(res.message), formatCurrency(Number(amount)));
      onSaved();
      onClose();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  const selected = enrollments.find((e) => e.id === selectedEnrollment);
  const debt = selected ? Math.max(0, selected.finalPrice - selected.paidAmount) : 0;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('payments.dialog.title')}
      description={studentName ? t('payments.dialog.desc', { name: studentName }) : undefined}
      footer={
        <>
          <button onClick={onClose} className="rounded-lg border border-gray-300 bg-card px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            {t('common.cancel')}
          </button>
          <button
            onClick={submit}
            disabled={saving}
            className="rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-fg hover:bg-primary/90 disabled:opacity-60"
          >
            {saving
              ? t('common.saving')
              : `${t('common.save')}${amount ? ` · ${formatCurrency(Number(amount))}` : ''}`}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {!studentId ? (
          <Field label={t('payments.dialog.student')} required>
            <Select
              value={selectedStudent}
              onChange={(e) => {
                setSelectedStudent(e.target.value);
                setSelectedEnrollment('');
                setAmount('');
              }}
            >
              <option value="">{t('payments.dialog.selectStudent')}</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>{s.fullName}</option>
              ))}
            </Select>
          </Field>
        ) : null}

        <Field label={t('payments.dialog.enrollment')} required hint={loadingEnrollments ? t('payments.dialog.loading') : undefined}>
          <Select value={selectedEnrollment} onChange={(e) => {
            setSelectedEnrollment(e.target.value);
            const target = enrollments.find((x) => x.id === e.target.value);
            if (target) setAmount(String(Math.max(0, target.finalPrice - target.paidAmount) || ''));
          }}>
            <option value="">{t('payments.dialog.selectEnroll')}</option>
            {enrollments.map((e) => (
              <option key={e.id} value={e.id}>
                {e.course?.name ?? '—'} — {t('payments.dialog.debt').toLowerCase()}: {Math.max(0, e.finalPrice - e.paidAmount).toLocaleString('ru-RU').replace(/\u00a0/g, ' ')}
              </option>
            ))}
          </Select>
        </Field>

        {selected ? (
          <div className="rounded-lg bg-gray-50 px-4 py-3 text-xs text-gray-600">
            {t('payments.dialog.total')} {formatCurrency(selected.finalPrice)} · {t('payments.dialog.paid')} {formatCurrency(selected.paidAmount)} ·{' '}
            <span className={debt > 0 ? 'font-semibold text-red-600' : 'font-semibold text-brand-600'}>
              {t('payments.dialog.debt')} {formatCurrency(debt)}
            </span>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-4">
          <Field label={t('payments.dialog.amount')} required>
            <Input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label={t('payments.dialog.method')}>
            <Select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {Object.values(PaymentMethod).map((v) => (
                <option key={v} value={v}>{tEnum('paymentMethod', v)}</option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t('payments.dialog.transaction')}>
          <Input value={transactionId} onChange={(e) => setTransactionId(e.target.value)} placeholder={t('payments.dialog.transactionPh')} />
        </Field>
        <Field label={t('payments.dialog.note')}>
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <p className="text-xs text-gray-400">{t('payments.dialog.today', { date: formatDate(new Date()) })}</p>
      </div>
    </Dialog>
  );
}
