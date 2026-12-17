'use client';

import { useState } from 'react';
import { Archive, ArchiveRestore, Check, Pencil, Trash2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Dialog } from '@/components/dialog';
import { Badge, Button, Input } from '@/components/ui';
import { FALLBACK_COLOR, type ExpenseCategory } from './types';

const PALETTE = ['#6366f1', '#00b96b', '#0ea5e9', '#ec4899', '#f59e0b', '#8b5cf6', '#14b8a6', '#ef4444', '#94a3b8'];

/** Super admin: add, rename, recolor, archive or delete expense categories. */
export function CategoryDialog({ open, onClose, onChanged }: { open: boolean; onClose: () => void; onChanged: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data, refetch } = useApiQuery<ExpenseCategory[]>(open ? '/expense-categories?all=1' : null, [open]);
  const [name, setName] = useState('');
  const [color, setColor] = useState(PALETTE[0]);
  const [isSalary, setIsSalary] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const run = async (fn: () => Promise<{ message?: string }>) => {
    try {
      const res = await fn();
      toast.success(tMsg(res.message));
      void refetch();
      onChanged();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };

  const add = () => {
    if (name.trim().length < 2) return;
    void run(() => api.post('/expense-categories', { name: name.trim(), color, isSalary })).then(() => {
      setName('');
      setIsSalary(false);
    });
  };

  return (
    <Dialog open={open} onClose={onClose} title={t('expenses.cat.title')} description={t('expenses.cat.desc')} width="max-w-xl">
      <div className="space-y-4">
        <div className="rounded-xl border border-gray-100 p-3">
          <div className="flex gap-2">
            <Input value={name} placeholder={t('expenses.cat.namePh')} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
            <Button onClick={add}>{t('common.add')}</Button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <div className="flex gap-1.5">
              {PALETTE.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className="h-6 w-6 rounded-full ring-offset-2 ring-offset-card"
                  style={{ backgroundColor: c, boxShadow: color === c ? `0 0 0 2px ${c}` : undefined }}
                  aria-label={c}
                />
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs text-gray-600">
              <input type="checkbox" checked={isSalary} onChange={(e) => setIsSalary(e.target.checked)} />
              {t('expenses.cat.isSalary')}
            </label>
          </div>
        </div>

        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-100">
          {(data ?? []).map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-3 py-2.5">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: c.color ?? FALLBACK_COLOR }} />
              {editId === c.id ? (
                <>
                  <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="!py-1.5" />
                  <button
                    onClick={() => void run(() => api.patch(`/expense-categories/${c.id}`, { name: editName.trim() })).then(() => setEditId(null))}
                    className="rounded p-1 text-brand-600 hover:bg-brand-50"
                    aria-label={t('common.save')}
                  >
                    <Check className="h-4 w-4" />
                  </button>
                  <button onClick={() => setEditId(null)} className="rounded p-1 text-gray-400 hover:bg-gray-50" aria-label={t('common.cancel')}>
                    <X className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <>
                  <span className={c.isActive ? 'flex-1 text-sm text-gray-800' : 'flex-1 text-sm text-gray-400 line-through'}>{c.name}</span>
                  {c.isSalary ? <Badge color="violet">{t('expenses.cat.salaryBadge')}</Badge> : null}
                  <button
                    onClick={() => { setEditId(c.id); setEditName(c.name); }}
                    className="rounded p-1 text-gray-400 hover:bg-gray-50 hover:text-gray-700"
                    aria-label={t('common.edit')}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => void run(() => api.patch(`/expense-categories/${c.id}`, { isActive: !c.isActive }))}
                    className="rounded p-1 text-gray-400 hover:bg-gray-50 hover:text-gray-700"
                    title={c.isActive ? t('expenses.cat.archive') : t('expenses.cat.restore')}
                  >
                    {c.isActive ? <Archive className="h-3.5 w-3.5" /> : <ArchiveRestore className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    onClick={() => confirm(t('expenses.cat.deleteConfirm', { name: c.name })) && void run(() => api.delete(`/expense-categories/${c.id}`))}
                    className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-500"
                    aria-label={t('common.delete')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}
