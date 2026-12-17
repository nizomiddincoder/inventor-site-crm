'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { CheckSquare, Download, FileSpreadsheet, Plus, Table2, Trash2, Trello, UserCheck, X } from 'lucide-react';
import type { LeadStatus } from '@edu-crm/shared';
import { LEAD_PIPELINE, LeadSource as LeadSourceEnum, formatCurrency, formatDate } from '@edu-crm/shared';
import { useApiQuery, useDebounce } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { api, downloadCsv } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { PageTitle } from '@/components/layout/page-header';
import { Badge, Button, Card, EmptyState, ErrorState, Input, Select, TableSkeleton } from '@/components/ui';
import { Pagination, Table, Td, Th, Tr } from '@/components/table';
import { LEAD_STAGE_HEX, STATUS_BADGE_COLORS } from '@/lib/constants';
import { LeadFormDialog, type CourseOption, type LeadFormValues, type ManagerOption } from '@/components/leads/lead-form-dialog';
import { ConvertLeadDialog } from '@/components/leads/convert-lead-dialog';
import { ImportLeadsDialog } from '@/components/leads/import-leads-dialog';
import { TrialDialog } from '@/components/leads/trial-dialog';
import { LeadWindow } from '@/components/leads/lead-window';
import { STAGE_ICON, StageChip, stageSurface } from '@/components/dashboard/lead-overview';
import { FollowUp, LeadCard, leadValue, type Lead } from '@/components/leads/lead-card';
import { BoardScroller } from '@/components/leads/board-scroller';
import { useToast } from '@/components/toast';

interface KanbanColumn {
  status: LeadStatus;
  total: number;
  sum: number;
  leads: Lead[];
}

type Sort = 'new' | 'old' | 'amount';

const OPEN_STAGES: LeadStatus[] = LEAD_PIPELINE.filter((s) => s !== 'ENROLLED' && s !== 'LOST');

function sortLeads(leads: Lead[], sort: Sort): Lead[] {
  return [...leads].sort((a, b) => (sort === 'amount' ? leadValue(b) - leadValue(a) : (sort === 'new' ? -1 : 1) * (Date.parse(a.createdAt) - Date.parse(b.createdAt))));
}

export default function LeadsPage() {
  const { can } = useAuth();
  const { t, tEnum, tMsg } = useI18n();
  const toast = useToast();
  const [view, setView] = useState<'kanban' | 'list'>('kanban');
  const [q, setQ] = useState('');
  const debouncedQ = useDebounce(q);
  const [statusFilter, setStatusFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [managerFilter, setManagerFilter] = useState('');
  const [page, setPage] = useState(1);
  const [sorts, setSorts] = useState<Partial<Record<LeadStatus, Sort>>>({});
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // Links may open the page already filtered.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const status = params.get('status');
    const source = params.get('source');
    if (status) {
      setStatusFilter(status);
      setView('list');
    }
    if (source) setSourceFilter(source);
  }, []);

  const filters =
    (debouncedQ ? `&q=${encodeURIComponent(debouncedQ)}` : '') +
    (sourceFilter ? `&source=${sourceFilter}` : '') +
    (managerFilter ? `&assignedToId=${managerFilter}` : '');
  const listQuery = `/leads?page=${page}&limit=15` + filters + (statusFilter ? `&status=${statusFilter}` : '');
  const kanbanQuery = `/leads/kanban?limit=50${filters}`;

  const kanban = useApiQuery<KanbanColumn[]>(kanbanQuery, [kanbanQuery]);
  const list = useApiQuery<Lead[]>(listQuery, [listQuery]);
  const courses = useApiQuery<CourseOption[]>('/courses?limit=100');
  const managers = useApiQuery<ManagerOption[]>('/users?limit=100');

  const [formOpen, setFormOpen] = useState(false);
  const [newStatus, setNewStatus] = useState<LeadStatus | undefined>(undefined);
  const [editing, setEditing] = useState<(Partial<LeadFormValues> & { id: string }) | null>(null);
  const [converting, setConverting] = useState<Lead | null>(null);
  const [trial, setTrial] = useState<Lead | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const canWrite = can('leads.write');
  const canDelete = can('leads.delete');

  const refresh = () => {
    void kanban.refetch();
    void list.refetch();
  };

  const openNew = (status?: LeadStatus) => {
    setEditing(null);
    setNewStatus(status);
    setFormOpen(true);
  };

  const openEdit = (lead: Lead) => {
    setEditing({
      id: lead.id,
      fullName: lead.fullName,
      phone: lead.phone,
      telegramUsername: lead.telegramUsername,
      region: lead.region ?? null,
      amount: lead.amount ?? null,
      courseId: lead.courseId,
      source: lead.source,
      assignedToId: lead.assignedTo?.id ?? null,
      notes: lead.notes,
      nextContactAt: lead.nextContactAt ?? null,
      branchId: lead.branchId ?? null,
    });
    setFormOpen(true);
  };

  const toggleSelected = (id: string) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const bulk = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const res = await api.post<{ updated: number }>('/leads/bulk', { ids: selected, ...body });
      toast.success(t('lb.done', { n: res.data.updated }));
      setSelected([]);
      setSelecting(false);
      refresh();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  const onDragStart = (e: React.DragEvent, lead: Lead) => {
    e.dataTransfer.setData('text/lead-id', lead.id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const onDropToColumn = async (e: React.DragEvent, status: LeadStatus) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/lead-id');
    if (!id) return;
    const lead = (kanban.data ?? []).flatMap((c) => c.leads).find((l) => l.id === id);
    if (!lead || lead.status === status) return;
    if (status === 'ENROLLED') {
      setConverting(lead);
      return;
    }
    // coming for a trial: the course's group being collected takes them; the dialog only when there is none
    if (status === 'TRIAL') {
      try {
        const res = await api.post<{ group: { name: string } }>(`/leads/${id}/trial`, {});
        toast.success(t('trial.added', { group: res.data.group.name }));
        refresh();
      } catch {
        setTrial(lead);
      }
      return;
    }
    let lostReason: string | undefined;
    if (status === 'LOST') {
      lostReason = prompt(`${lead.fullName}: ${t('leads.lostReason')}`)?.trim();
      if (!lostReason) return;
    }
    try {
      const res = await api.patch(`/leads/${id}/status`, { status, ...(lostReason ? { lostReason } : {}) });
      toast.success(tMsg(res.message));
      refresh();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  const sold = (kanban.data ?? []).find((c) => c.status === 'ENROLLED');
  const columns = (kanban.data ?? []).filter((c) => !statusFilter || c.status === statusFilter);
  const filtered = Boolean(q || statusFilter || sourceFilter || managerFilter);
  const clearFilters = () => {
    setQ('');
    setStatusFilter('');
    setSourceFilter('');
    setManagerFilter('');
    setPage(1);
  };

  return (
    <div>
      <PageTitle title={t('lb.title')} description={t('leads.subtitle')} />

      {/* View toggle + filters */}
      {/* one row: view, search and filters on the left, the page's actions on the right */}
      <div className="mb-3 mt-3 flex flex-wrap items-center gap-2 md:mt-0">
        <div className="flex h-10 items-stretch rounded-xl border border-gray-200 bg-card p-1">
          {(['kanban', 'list'] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              aria-pressed={view === v}
              className={clsx('inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-semibold', view === v ? 'seg-active bg-primary text-primary-fg' : 'text-gray-600 hover:bg-gray-50')}
            >
              {v === 'kanban' ? <Trello className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />} {v === 'kanban' ? t('leads.kanban') : t('lb.table')}
            </button>
          ))}
        </div>
        <div className="min-w-[7rem] max-w-[14rem] flex-1">
          <Input placeholder={t('leads.search')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
        <Select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className="h-10 w-40 !py-0 !pl-3 !pr-1">
          <option value="">{t('leads.allStatuses')}</option>
          {LEAD_PIPELINE.map((s) => (
            <option key={s} value={s}>{tEnum('leadStatus', s)}</option>
          ))}
        </Select>
        <Select value={managerFilter} onChange={(e) => { setManagerFilter(e.target.value); setPage(1); }} className="h-10 w-44 !py-0 !pl-3 !pr-1">
          <option value="">{t('lb.allManagers')}</option>
          <option value="unassigned">{t('leads.f.unassigned')}</option>
          {(managers.data ?? []).map((m) => (
            <option key={m.id} value={m.id}>{m.fullName}</option>
          ))}
        </Select>
        <Select value={sourceFilter} onChange={(e) => { setSourceFilter(e.target.value); setPage(1); }} className="h-10 w-40 !py-0 !pl-3 !pr-1">
          <option value="">{t('leads.allSources')}</option>
          {Object.values(LeadSourceEnum).map((value) => (
            <option key={value} value={value}>{tEnum('leadSource', value)}</option>
          ))}
        </Select>
        {filtered ? (
          <button type="button" onClick={clearFilters} title={t('lb.clear')} aria-label={t('lb.clear')} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-card text-gray-500 hover:text-gray-900">
            <X className="h-[18px] w-[18px]" />
          </button>
        ) : null}

        <div className="ml-auto flex items-center gap-2">
          {sold ? (
            <span title={t('lb.sold', { n: sold.total, sum: formatCurrency(sold.sum) })} className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-50 px-3 text-sm font-semibold tabular-nums text-brand-700">
              <UserCheck className="h-4 w-4" /> {sold.total} · {formatCurrency(sold.sum)}
            </span>
          ) : null}
          {canWrite ? (
            <Button
              variant="outline"
              onClick={() => {
                setSelecting((s) => !s);
                setSelected([]);
              }}
              aria-pressed={selecting}
              title={t('lb.select')}
              aria-label={t('lb.select')}
              className={clsx('!w-10 shrink-0 !px-0', selecting && 'ring-2 ring-brand-500/40')}
            >
              <CheckSquare className="h-[18px] w-[18px] shrink-0" />
            </Button>
          ) : null}
          {canWrite ? (
            <Button variant="outline" onClick={() => setImportOpen(true)} title={t('lb.import')} aria-label={t('lb.import')} className="!w-10 shrink-0 !px-0">
              <FileSpreadsheet className="h-[18px] w-[18px] shrink-0" />
            </Button>
          ) : null}
          {can('data.export') ? (
            <Button variant="outline" onClick={() => void downloadCsv('/leads/export', 'leads')} title={t('common.exportCsv')} aria-label={t('common.exportCsv')} className="!w-10 shrink-0 !px-0">
              <Download className="h-[18px] w-[18px] shrink-0" />
            </Button>
          ) : null}
          {canWrite ? (
            <Button onClick={() => openNew()} className="whitespace-nowrap">
              <Plus className="h-[18px] w-[18px] shrink-0" /> {t('leads.add')}
            </Button>
          ) : null}
        </div>
      </div>

      {selecting ? (
        <Card className="mb-4 flex flex-wrap items-center gap-2 px-4 py-3">
          <span className="mr-2 text-sm font-semibold text-gray-900">{t('lb.selected', { n: selected.length })}</span>
          <Select
            value=""
            disabled={!selected.length || busy}
            onChange={(e) => {
              const status = e.target.value;
              if (status) void bulk({ action: 'status', status });
            }}
            className="w-52"
            aria-label={t('lb.moveTo')}
          >
            <option value="">{t('lb.moveTo')}</option>
            {LEAD_PIPELINE.filter((s) => s !== 'ENROLLED').map((s) => (
              <option key={s} value={s}>{tEnum('leadStatus', s)}</option>
            ))}
          </Select>
          <Select
            value=""
            disabled={!selected.length || busy}
            onChange={(e) => {
              const id = e.target.value;
              if (id) void bulk({ action: 'assign', assignedToId: id === 'unassigned' ? null : id });
            }}
            className="w-52"
            aria-label={t('lb.assign')}
          >
            <option value="">{t('lb.assign')}</option>
            <option value="unassigned">{t('leads.f.unassigned')}</option>
            {(managers.data ?? []).map((m) => (
              <option key={m.id} value={m.id}>{m.fullName}</option>
            ))}
          </Select>
          {canDelete ? (
            <Button
              variant="danger"
              disabled={!selected.length || busy}
              onClick={() => {
                if (confirm(t('lb.deleteConfirm', { n: selected.length }))) void bulk({ action: 'delete' });
              }}
            >
              <Trash2 className="h-4 w-4" /> {t('lb.delete')}
            </Button>
          ) : null}
        </Card>
      ) : null}

      {view === 'kanban' ? (
        kanban.loading && !kanban.data ? (
          <Card><TableSkeleton rows={4} cols={4} /></Card>
        ) : kanban.error ? (
          <Card><ErrorState message={kanban.error} onRetry={kanban.refetch} /></Card>
        ) : (
          <BoardScroller>
            {columns.map((column) => {
              const sort = sorts[column.status] ?? 'new';
              const StageIcon = STAGE_ICON[column.status]!;
              return (
                <div
                  key={column.status}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => void onDropToColumn(e, column.status)}
                  style={stageSurface(LEAD_STAGE_HEX[column.status]!)}
                  className="flex w-[21.5rem] shrink-0 flex-col rounded-3xl border bg-card shadow-card"
                >
                  {/* the stage's colour lives in the icon only */}
                  <div
                    className="flex items-center gap-2.5 rounded-t-3xl border-b border-gray-200/70 px-3 py-2.5"
                  >
                    <span className="flex shrink-0">
                      <StageChip color={LEAD_STAGE_HEX[column.status]!}>
                        <StageIcon className="h-4 w-4" />
                      </StageChip>
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-bold leading-tight text-gray-900">{tEnum('leadStatus', column.status)}</p>
                      <p className="mt-1 truncate text-xs font-semibold leading-tight text-gray-700">
                        <span className="font-bold text-gray-900">{t('lb.count', { n: column.total })}</span>
                        {column.sum > 0 ? ` · ${formatCurrency(column.sum)}` : ''}
                      </p>
                    </div>
                    <Select
                      value={sort}
                      onChange={(e) => setSorts((cur) => ({ ...cur, [column.status]: e.target.value as Sort }))}
                      className="h-9 w-28 shrink-0 !py-0 !pl-2.5 !pr-1 !text-xs"
                      aria-label={tEnum('leadStatus', column.status)}
                    >
                      <option value="new">{t('lb.sort.new')}</option>
                      <option value="old">{t('lb.sort.old')}</option>
                      <option value="amount">{t('lb.sort.amount')}</option>
                    </Select>
                  </div>
                  <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
                    {column.leads.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-gray-200 px-3 py-6 text-center text-xs text-gray-400">{t('leads.dropHere')}</p>
                    ) : (
                      sortLeads(column.leads, sort).map((lead) => (
                        <LeadCard
                          key={lead.id}
                          lead={lead}
                          canWrite={canWrite}
                          selecting={selecting}
                          selected={selected.includes(lead.id)}
                          onSelect={() => toggleSelected(lead.id)}
                          onOpen={() => setOpenId(lead.id)}
                          onEdit={() => openEdit(lead)}
                          onDragStart={(e) => onDragStart(e, lead)}
                        />
                      ))
                    )}
                  </div>
                  {canWrite && OPEN_STAGES.includes(column.status) ? (
                    <button
                      type="button"
                      onClick={() => openNew(column.status)}
                      className="flex items-center justify-center gap-1.5 rounded-b-3xl border-t border-dashed border-gray-200 py-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 hover:text-brand-600"
                    >
                      <Plus className="h-3.5 w-3.5" /> {t('lb.addCard')}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </BoardScroller>
        )
      ) : (
        <Card>
          {list.loading && !list.data ? (
            <TableSkeleton rows={8} cols={6} />
          ) : list.error ? (
            <ErrorState message={list.error} onRetry={list.refetch} />
          ) : (list.data ?? []).length === 0 ? (
            <EmptyState
              title={t('leads.noLeads')}
              description={t('leads.noLeadsHint')}
              action={canWrite ? <Button onClick={() => openNew()}><Plus className="h-4 w-4" /> {t('leads.add')}</Button> : undefined}
            />
          ) : (
            <>
              <Table>
                <thead>
                  <tr>
                    {selecting ? <Th> </Th> : null}
                    <Th>№</Th>
                    <Th>{t('leads.col.name')}</Th>
                    <Th>{t('leads.col.phone')}</Th>
                    <Th>{t('leads.col.course')}</Th>
                    <Th>{t('leads.col.source')}</Th>
                    <Th>{t('lb.region')}</Th>
                    <Th>{t('lb.amount')}</Th>
                    <Th>{t('leads.col.status')}</Th>
                    <Th>{t('leads.col.manager')}</Th>
                    <Th>{t('leads.nextContact')}</Th>
                    <Th>{t('leads.col.created')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {(list.data ?? []).map((lead) => (
                    <Tr key={lead.id}>
                      {selecting ? (
                        <Td>
                          <input type="checkbox" checked={selected.includes(lead.id)} onChange={() => toggleSelected(lead.id)} aria-label={lead.fullName} className="h-4 w-4" />
                        </Td>
                      ) : null}
                      <Td>{lead.number ?? '—'}</Td>
                      <Td>
                        <button type="button" onClick={() => setOpenId(lead.id)} className="font-medium text-gray-900 hover:text-brand-600">
                          {lead.fullName}
                        </button>
                      </Td>
                      <Td className="whitespace-nowrap tabular-nums">{lead.phone}</Td>
                      <Td>{lead.course?.name ?? '—'}</Td>
                      <Td>{tEnum('leadSource', lead.source)}</Td>
                      <Td>{lead.region ?? '—'}</Td>
                      <Td className="whitespace-nowrap">{leadValue(lead) > 0 ? formatCurrency(leadValue(lead)) : '—'}</Td>
                      <Td>
                        <Badge color={STATUS_BADGE_COLORS[lead.status]}>{tEnum('leadStatus', lead.status)}</Badge>
                      </Td>
                      <Td>{lead.assignedTo?.fullName ?? '—'}</Td>
                      <Td><FollowUp lead={lead} /></Td>
                      <Td className="whitespace-nowrap">{formatDate(lead.createdAt)}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
              {list.meta ? (
                <Pagination page={list.meta.page} totalPages={list.meta.totalPages} total={list.meta.total} onChange={setPage} />
              ) : null}
            </>
          )}
        </Card>
      )}

      {formOpen ? (
        <LeadFormDialog
          open={formOpen}
          onClose={() => setFormOpen(false)}
          onSaved={refresh}
          lead={editing}
          initialStatus={newStatus}
          courses={courses.data ?? []}
          managers={(managers.data ?? []) as ManagerOption[]}
        />
      ) : null}

      {openId ? <LeadWindow key={openId} id={openId} onClose={() => setOpenId(null)} onChanged={refresh} /> : null}

      <ImportLeadsDialog open={importOpen} onClose={() => setImportOpen(false)} onImported={refresh} />

      <TrialDialog
        lead={trial}
        onClose={() => setTrial(null)}
        onDone={() => {
          setTrial(null);
          refresh();
        }}
      />
      <ConvertLeadDialog lead={converting} onClose={() => setConverting(null)} onConverted={refresh} />
    </div>
  );
}
