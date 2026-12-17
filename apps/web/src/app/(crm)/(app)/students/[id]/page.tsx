'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CreditCard, Plus, Trash2, UserPlus } from 'lucide-react';
import type { PaymentMethod } from '@edu-crm/shared';
import { formatCurrency, formatDate } from '@edu-crm/shared';
import { useApiQuery } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useToast } from '@/components/toast';
import { useI18n } from '@/lib/i18n';
import { TransferDialog, type Transfer } from '@/components/students/transfer-dialog';
import { PageHeader } from '@/components/layout/page-header';
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { TabsList } from '@/components/tabs';
import { ConfirmDialog } from '@/components/dialog';
import { STATUS_BADGE_COLORS } from '@/lib/constants';
import { StudentFormDialog } from '@/components/students/student-form-dialog';
import { EnrollmentDialog } from '@/components/students/enrollment-dialog';
import { PaymentDialog } from '@/components/payments/payment-dialog';
import { PortalAccessCard } from '@/components/students/portal-access-card';
import { TelegramLinkCard } from '@/components/students/telegram-link-card';

interface StudentDetail {
  id: string;
  fullName: string;
  phone: string;
  phone2?: string | null;
  dob?: string | null;
  gender?: string | null;
  address?: string | null;
  telegram?: string | null;
  parentName?: string | null;
  parentPhone?: string | null;
  status: string;
  notes?: string | null;
  branchId?: string | null;
  branch?: { id: string; name: string } | null;
  convertedFromLeadId?: string | null;
  login?: { id: string; status: string; lastLoginAt?: string | null } | null;
  createdAt: string;
  enrollments: {
    id: string;
    course?: { id: string; name: string } | null;
    group?: { id: string; name: string } | null;
    startDate: string;
    endDate?: string | null;
    price: number;
    discount: number;
    finalPrice: number;
    paidAmount: number;
    status: string;
  }[];
  payments: {
    id: string;
    amount: number;
    method: PaymentMethod;
    paidAt: string;
    note?: string | null;
    courseName?: string;
    createdBy?: { fullName: string } | null;
  }[];
  studentNotes: { id: string; content: string; createdAt: string; user?: { fullName: string } | null }[];
  totalFinal: number;
  totalPaid: number;
  totalDebt: number;
  paymentStatus: string;
  attendanceStats: { total: number; present: number; late: number; absent: number; excused: number; percentage: number };
  activity: { id: string; action: string; createdAt: string; user?: { fullName: string } | null }[];
}

type Tab = 'overview' | 'courses' | 'payments' | 'attendance' | 'notes' | 'activity';

export default function StudentDetailPage({ params }: { params: { id: string } }) {
  const { id } = params;
  const { can } = useAuth();
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const { data: student, loading, error, refetch } = useApiQuery<StudentDetail>(`/students/${id}`);
  const [move, setMove] = useState<Transfer | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [editOpen, setEditOpen] = useState(false);
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [payFor, setPayFor] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [note, setNote] = useState('');

  const canWrite = can('students.write');
  const canPay = can('payments.write');

  if (loading && !student) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-32" />
        <Skeleton className="h-72" />
      </div>
    );
  }
  if (error || !student) return <ErrorState message={error ?? t('common.none')} onRetry={refetch} />;

  const remove = async () => {
    try {
      await api.delete(`/students/${id}`);
      toast.success(tMsg('Student deleted'));
      window.location.href = '/students';
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  const addNote = async () => {
    if (!note.trim()) return;
    try {
      await api.post(`/students/${id}/notes`, { content: note.trim() });
      setNote('');
      toast.success(t('leads.noteAdded'));
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  const cancelEnrollment = async (enrollmentId: string) => {
    try {
      const res = await api.patch(`/enrollments/${enrollmentId}`, { status: 'CANCELLED' });
      toast.success(tMsg(res.message));
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  return (
    <div>
      <Link href="/students" className="mb-4 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800">
        <ArrowLeft className="h-4 w-4" /> {t('students.back')}
      </Link>

      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <Avatar name={student.fullName} className="h-14 w-14 text-lg" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold text-gray-900">{student.fullName}</h1>
                <Badge color={STATUS_BADGE_COLORS[student.status]}>{tEnum('studentStatus', student.status)}</Badge>
                <Badge color={STATUS_BADGE_COLORS[student.paymentStatus]}>{tEnum('paymentStatus', student.paymentStatus)}</Badge>
              </div>
              <p className="mt-0.5 text-sm text-gray-500">{student.phone}{student.telegram ? ` · @${student.telegram.replace(/^@/, '')}` : ''}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {canPay ? (
              <Button onClick={() => setPayFor(student.enrollments[0]?.id ?? null)}>
                <CreditCard className="h-4 w-4" /> {t('students.addPayment')}
              </Button>
            ) : null}
            {canWrite ? (
              <>
                <Button variant="outline" onClick={() => setEnrollOpen(true)}>
                  <UserPlus className="h-4 w-4" /> {t('students.enroll')}
                </Button>
                <Button variant="outline" onClick={() => setEditOpen(true)}>{t('common.edit')}</Button>
                {can('students.delete') ? (
                  <Button variant="ghost" size="icon" onClick={() => setDeleteOpen(true)} aria-label={t('common.delete')}>
                    <Trash2 className="h-4 w-4 text-red-500" />
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-gray-100 pt-4 md:grid-cols-5">
          <Stat label={t('students.stat.totalPrice')} value={formatCurrency(student.totalFinal)} />
          <Stat label={t('students.stat.paid')} value={formatCurrency(student.totalPaid)} tone="text-brand-600" />
          <Stat label={t('students.stat.debt')} value={formatCurrency(student.totalDebt)} tone={student.totalDebt > 0 ? 'text-red-600' : 'text-gray-500'} />
          <Stat label={t('students.stat.attendance')} value={`${student.attendanceStats.percentage}%`} />
          <Stat label={t('students.stat.registered')} value={formatDate(student.createdAt)} />
        </div>
      </Card>

      {/* Tabs */}
      <TabsList
        className="mt-5"
        tabs={[
          { key: 'overview', label: t('students.tabs.overview') },
          { key: 'courses', label: `${t('students.tabs.courses')} (${student.enrollments.length})` },
          { key: 'payments', label: t('students.tabs.payments') },
          { key: 'attendance', label: t('students.tabs.attendance') },
          { key: 'notes', label: t('students.tabs.notes') },
          { key: 'activity', label: t('students.tabs.activity') },
        ]}
        active={tab}
        onChange={(key) => setTab(key as Tab)}
      />

      <div className="mt-4">
        {tab === 'overview' ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Card>
              <CardHeader title={t('settings.org.profile')} />
              <dl className="grid grid-cols-2 gap-4 px-5 py-4 text-sm">
                <Info label={t('students.info.phone')} value={student.phone} />
                <Info label={t('students.info.phone2')} value={student.phone2} />
                <Info label={t('students.info.dob')} value={student.dob ? formatDate(student.dob) : null} />
                <Info label={t('students.info.gender')} value={student.gender === 'MALE' ? t('students.info.male') : student.gender === 'FEMALE' ? t('students.info.female') : null} />
                <Info label={t('students.info.telegram')} value={student.telegram} />
                <Info label={t('students.info.address')} value={student.address} />
                {student.branch ? <Info label={t('branch.field')} value={student.branch.name} /> : null}
                <Info label={t('students.info.parent')} value={student.parentName} />
                <Info label={t('students.info.parentPhone')} value={student.parentPhone} />
              </dl>
            </Card>
            <Card>
              <CardHeader title={t('leads.notes')} />
              <div className="px-5 py-4 text-sm text-gray-700">{student.notes || <span className="text-gray-400">{t('students.info.noNotes')}</span>}</div>
            </Card>
            {canWrite ? <TelegramLinkCard studentId={student.id} /> : null}
            {canWrite ? (
              <PortalAccessCard
                studentId={student.id}
                studentName={student.fullName}
                login={student.login ?? null}
                onChanged={refetch}
              />
            ) : null}
          </div>
        ) : null}

        {tab === 'courses' ? (
          <Card>
            <CardHeader
              title={t('students.enrollments')}
              action={canWrite ? <Button size="sm" variant="outline" onClick={() => setEnrollOpen(true)}><Plus className="h-3.5 w-3.5" /> {t('students.enroll')}</Button> : undefined}
            />
            {student.enrollments.length === 0 ? (
              <EmptyState title={t('students.enrollEmpty')} description={t('students.enrollEmptyHint')} />
            ) : (
              <ul className="divide-y divide-gray-100">
                {student.enrollments.map((e) => {
                  const debt = Math.max(0, e.finalPrice - e.paidAmount);
                  return (
                    <li key={e.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                      <div className="min-w-[180px] flex-1">
                        <p className="text-sm font-medium text-gray-900">{e.course?.name}</p>
                        <p className="text-xs text-gray-500">
                          {e.group?.name ?? t('students.noGroup')} · {t('students.from')} {formatDate(e.startDate)}
                          {e.endDate ? ` ${t('students.to')} ${formatDate(e.endDate)}` : ''}
                        </p>
                      </div>
                      <div className="text-right text-xs text-gray-500">
                        <p>{formatCurrency(e.finalPrice)}</p>
                        <p className="text-brand-600">{formatCurrency(e.paidAmount)} {t('students.paidTotal')}</p>
                      </div>
                      <div className="w-28 text-right text-sm font-semibold">
                        {debt > 0 ? <span className="text-red-600">{formatCurrency(debt)}</span> : <span className="text-brand-600">{tEnum('paymentStatus', 'PAID')}</span>}
                      </div>
                      <Badge color={STATUS_BADGE_COLORS[e.status]}>{tEnum('enrollmentStatus', e.status)}</Badge>
                      {canPay && e.status === 'ACTIVE' ? (
                        <Button size="sm" onClick={() => setPayFor(e.id)}>{t('payments.dialog.title')}</Button>
                      ) : null}
                      {canWrite && e.status === 'ACTIVE' ? (
                        <Button size="sm" variant="outline" onClick={() => setMove({ studentId: student.id, studentName: student.fullName, enrollmentId: e.id, groupId: e.group?.id ?? null })}>
                          {t('move.action')}
                        </Button>
                      ) : null}
                      {canWrite && e.status === 'ACTIVE' && debt === 0 ? (
                        <Button size="sm" variant="ghost" onClick={() => void cancelEnrollment(e.id)}>{t('students.cancelEnroll')}</Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        ) : null}

        {tab === 'payments' ? (
          <Card>
            <CardHeader title={t('students.paymentHistory')} />
            {student.payments.length === 0 ? (
              <EmptyState title={t('students.noPayments')} icon={<CreditCard className="h-6 w-6" />} />
            ) : (
              <ul className="divide-y divide-gray-100">
                {student.payments.map((p) => (
                  <li key={p.id} className="flex items-center gap-4 px-5 py-3.5">
                    <div className="flex-1">
                      <p className="text-sm font-medium text-gray-900">{formatCurrency(p.amount)}</p>
                      <p className="text-xs text-gray-500">
                        {[p.courseName, tEnum('paymentMethod', p.method), formatDate(p.paidAt), p.createdBy?.fullName].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : null}

        {tab === 'attendance' ? (
          <Card>
            <CardHeader title={t('nav.attendance')} subtitle={t('students.attendanceSummary', { p: student.attendanceStats.percentage })} />
            <div className="grid grid-cols-2 gap-4 px-5 py-4 sm:grid-cols-5">
              <Stat label={t('students.stat.totalLessons')} value={String(student.attendanceStats.total)} />
              <Stat label={t('students.stat.present')} value={String(student.attendanceStats.present)} tone="text-brand-600" />
              <Stat label={t('students.stat.late')} value={String(student.attendanceStats.late)} tone="text-amber-600" />
              <Stat label={t('students.stat.absent')} value={String(student.attendanceStats.absent)} tone="text-red-600" />
              <Stat label={t('students.stat.excused')} value={String(student.attendanceStats.excused)} tone="text-sky-600" />
            </div>
          </Card>
        ) : null}

        {tab === 'notes' ? (
          <Card>
            <CardHeader title={t('leads.notes')} />
            <div className="px-5 py-4">
              {can('students.notes') ? (
                <div className="mb-4 flex gap-2">
                  <input
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                    placeholder={t('students.notes.addPh')}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void addNote()}
                  />
                  <Button onClick={() => void addNote()} disabled={!note.trim()}>{t('common.add')}</Button>
                </div>
              ) : null}
              {student.studentNotes.length === 0 ? (
                <EmptyState title={t('students.notes.empty')} />
              ) : (
                <ul className="space-y-3">
                  {student.studentNotes.map((n) => (
                    <li key={n.id} className="rounded-lg bg-gray-50 px-4 py-3">
                      <p className="text-sm text-gray-800">{n.content}</p>
                      <p className="mt-1 text-xs text-gray-400">{n.user?.fullName ?? '—'} · {formatDate(n.createdAt)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        ) : null}

        {tab === 'activity' ? (
          <Card>
            <CardHeader title={t('students.activity.title')} subtitle={t('students.activity.subtitle')} />
            {student.activity.length === 0 ? (
              <EmptyState title={t('students.activity.empty')} />
            ) : (
              <ul className="divide-y divide-gray-100">
                {student.activity.map((a) => (
                  <li key={a.id} className="flex items-center justify-between px-5 py-3 text-sm">
                    <span className="text-gray-700">{a.action.replace(/[._]/g, ' ')}</span>
                    <span className="text-xs text-gray-400">{a.user?.fullName ?? ''} · {formatDate(a.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : null}
      </div>

      <StudentFormDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onSaved={refetch}
        student={{
          id: student.id,
          fullName: student.fullName,
          phone: student.phone,
          phone2: student.phone2,
          dob: student.dob,
          gender: student.gender,
          address: student.address,
          telegram: student.telegram,
          parentName: student.parentName,
          parentPhone: student.parentPhone,
          notes: student.notes,
          branchId: student.branchId ?? null,
          status: student.status as never,
        }}
      />
      <TransferDialog
        move={move}
        onClose={() => setMove(null)}
        onDone={() => {
          setMove(null);
          void refetch();
        }}
      />
      <EnrollmentDialog
        open={enrollOpen}
        onClose={() => setEnrollOpen(false)}
        onSaved={refetch}
        studentId={id}
      />
      <PaymentDialog
        open={Boolean(payFor)}
        onClose={() => setPayFor(null)}
        onSaved={refetch}
        studentId={id}
        enrollmentId={payFor}
        studentName={student.fullName}
      />
      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={remove}
        title={t('students.deleteTitle')}
        message={t('students.deleteMsg', { name: student.fullName })}
      />
    </div>
  );
}

function Stat({ label, value, tone = 'text-gray-900' }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <p className="text-xs text-gray-400">{label}</p>
      <p className={`mt-0.5 font-semibold ${tone}`}>{value}</p>
    </div>
  );
}

function Info({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <dt className="text-xs text-gray-400">{label}</dt>
      <dd className="mt-0.5 text-gray-800">{value || '—'}</dd>
    </div>
  );
}
