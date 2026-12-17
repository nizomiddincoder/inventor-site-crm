'use client';

import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { formatDate } from '@edu-crm/shared';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { TabsList } from '@/components/tabs';
import { Dialog } from '@/components/dialog';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Skeleton, Textarea } from '@/components/ui';

interface Topic {
  title: string;
  details?: string | null;
}

interface Revision {
  id: string;
  entityType: 'MENTOR_PROFILE' | 'COURSE_CURRICULUM';
  entityId: string;
  payload: Record<string, unknown>;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  submittedBy: string | null;
  reviewNote: string | null;
  createdAt: string;
  title: string;
  current: Record<string, unknown> | null;
}

const MENTOR_FIELDS = ['photoUrl', 'title', 'experienceYears', 'bio'] as const;
const COLOR = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'gray' } as const;

function show(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

export default function SiteApprovalsPage() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [status, setStatus] = useState('PENDING');
  const { data, loading, error, refetch } = useApiQuery<Revision[]>(`/site/revisions?status=${status}`);
  const [reject, setReject] = useState<Revision | null>(null);
  const [note, setNote] = useState('');

  const approve = async (r: Revision) => {
    try {
      const res = await api.post(`/site/revisions/${r.id}/approve`);
      toast.success(tMsg(res.message));
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };
  const doReject = async () => {
    if (!reject) return;
    try {
      const res = await api.post(`/site/revisions/${reject.id}/reject`, { note });
      toast.success(tMsg(res.message));
      setReject(null);
      setNote('');
      void refetch();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  return (
    <div>
      <PageHeader title={t('site.approvals.title')} description={t('site.approvals.hint')} />
      <TabsList
        className="mb-4"
        active={status}
        onChange={setStatus}
        tabs={[
          { key: 'PENDING', label: t('site.review.PENDING') },
          { key: 'APPROVED', label: t('site.review.APPROVED') },
          { key: 'REJECTED', label: t('site.review.REJECTED') },
        ]}
      />
      {error ? <ErrorState message={error} onRetry={refetch} /> : null}
      {loading && !data ? (
        <Skeleton className="h-48" />
      ) : !data?.length ? (
        <Card>
          <EmptyState title={t('site.approvals.empty')} />
        </Card>
      ) : (
        <div className="space-y-4">
          {data.map((r) => (
            <Card key={r.id} className="p-5">
              <div className="mb-4 flex flex-wrap items-center gap-3">
                <Badge color="blue">{t(`site.approvals.type.${r.entityType}`)}</Badge>
                <p className="font-semibold text-gray-900">{r.title}</p>
                <span className="text-xs text-gray-400">
                  {r.submittedBy ?? '—'} · {formatDate(r.createdAt)}
                </span>
                <Badge color={COLOR[r.status]} className="ml-auto">
                  {t(`site.review.${r.status}`)}
                </Badge>
              </div>

              {r.entityType === 'MENTOR_PROFILE' ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase text-gray-400">
                        <th className="w-40 py-1.5" />
                        <th className="py-1.5">{t('site.approvals.current')}</th>
                        <th className="py-1.5">{t('site.approvals.proposed')}</th>
                      </tr>
                    </thead>
                    <tbody className="align-top">
                      {MENTOR_FIELDS.map((f) => {
                        const before = r.current?.[f];
                        const after = r.payload[f];
                        const changed = show(before) !== show(after);
                        return (
                          <tr key={f} className="border-t border-gray-100">
                            <td className="py-2 pr-3 text-gray-500">{t(`site.approvals.f.${f}`)}</td>
                            <td className="py-2 pr-3 text-gray-500">
                              {f === 'photoUrl' && before ? <img src={String(before)} alt="" className="h-16 w-16 rounded-lg object-cover" /> : <span className="whitespace-pre-line">{show(before)}</span>}
                            </td>
                            <td className={`py-2 ${changed ? 'bg-emerald-50 font-medium text-emerald-900' : 'text-gray-500'}`}>
                              {f === 'photoUrl' && after ? <img src={String(after)} alt="" className="h-16 w-16 rounded-lg object-cover" /> : <span className="whitespace-pre-line">{show(after)}</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase text-gray-400">{t('site.approvals.current')}</p>
                    <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-500">
                      {((r.current?.topics as Topic[] | undefined) ?? []).map((tp, i) => (
                        <li key={i}>{tp.title}</li>
                      ))}
                    </ol>
                  </div>
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase text-gray-400">{t('site.approvals.proposed')}</p>
                    <ol className="list-decimal space-y-1 rounded-lg bg-emerald-50 py-2 pl-7 pr-2 text-sm text-emerald-900">
                      {((r.payload.topics as Topic[] | undefined) ?? []).map((tp, i) => (
                        <li key={i}>{tp.title}</li>
                      ))}
                    </ol>
                  </div>
                </div>
              )}

              {r.reviewNote ? <p className="mt-3 text-sm text-gray-500">💬 {r.reviewNote}</p> : null}
              {r.status === 'PENDING' ? (
                <div className="mt-4 flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setReject(r)}>
                    <X className="h-4 w-4" /> {t('site.reject')}
                  </Button>
                  <Button onClick={() => approve(r)}>
                    <Check className="h-4 w-4" /> {t('site.approvals.approve')}
                  </Button>
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      )}
      <Dialog
        open={Boolean(reject)}
        onClose={() => setReject(null)}
        title={t('site.approvals.rejectTitle')}
        footer={
          <>
            <Button variant="outline" onClick={() => setReject(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={doReject}>
              {t('site.reject')}
            </Button>
          </>
        }
      >
        <Field label={t('site.approvals.note')} hint={t('site.approvals.noteHint')}>
          <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </Dialog>
    </div>
  );
}
