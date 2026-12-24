'use client';

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Button, Card, CardHeader, Select, Textarea } from '@/components/ui';
import { ConfirmDialog } from '@/components/dialog';
import { KnowledgeFiles, type Doc } from './knowledge-files';

export interface BusinessAccountRow {
  id: string;
  name: string;
  username: string | null;
  mode: 'OFF' | 'CENTRE' | 'PERSONAL';
  instructions: string;
  documents: Doc[];
}

/** Telegram accounts that connected the bot, each with its own mode, instructions and files. */
export function BusinessAccounts({ accounts, onChange }: { accounts: BusinessAccountRow[]; onChange: () => void }) {
  const { t } = useI18n();
  return (
    <Card>
      <CardHeader title={t('ai.accounts')} subtitle={t('ai.accountsHint')} />
      <div className="space-y-3 px-5 pb-5">
        {accounts.length === 0 ? <p className="text-sm text-gray-500">{t('ai.noAccounts')}</p> : null}
        {accounts.map((a) => (
          <Account key={a.id} account={a} onChange={onChange} />
        ))}
      </div>
    </Card>
  );
}

function Account({ account, onChange }: { account: BusinessAccountRow; onChange: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [instructions, setInstructions] = useState(account.instructions);
  const [removing, setRemoving] = useState(false);

  const run = async (request: () => Promise<{ message?: string }>) => {
    try {
      const res = await request();
      toast.success(tMsg(res.message ?? null));
      onChange();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    }
  };
  const save = (data: { mode?: BusinessAccountRow['mode']; instructions?: string }) =>
    void run(() => api.patch(`/ai-assistant/accounts/${account.id}`, data));

  return (
    <div className="space-y-3 rounded-xl border border-gray-100 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-gray-900">{account.name}</p>
          {account.username ? <p className="text-xs text-gray-500">{account.username}</p> : null}
        </div>
        <Select value={account.mode} onChange={(e) => save({ mode: e.target.value as BusinessAccountRow['mode'] })}>
          {(['OFF', 'CENTRE', 'PERSONAL'] as const).map((mode) => (
            <option key={mode} value={mode}>
              {t(`ai.mode.${mode}`)}
            </option>
          ))}
        </Select>
        <Button variant="secondary" size="sm" aria-label={t('ai.delete')} onClick={() => setRemoving(true)}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium text-gray-600">{t('ai.accountInstructions')}</p>
        <Textarea rows={4} maxLength={2000} value={instructions} placeholder={t('ai.instructions')} onChange={(e) => setInstructions(e.target.value)} />
        <div className="flex justify-end">
          <Button size="sm" variant="secondary" disabled={instructions.trim() === account.instructions} onClick={() => save({ instructions })}>
            {t('ai.save')}
          </Button>
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium text-gray-600">{t('ai.accountFiles')}</p>
        <KnowledgeFiles documents={account.documents} accountId={account.id} onChange={onChange} />
      </div>

      <ConfirmDialog
        open={removing}
        onClose={() => setRemoving(false)}
        onConfirm={() => {
          setRemoving(false);
          void run(() => api.delete(`/ai-assistant/accounts/${account.id}`));
        }}
        title={t('ai.delete')}
        message={t('ai.accountDelete', { name: account.name })}
        confirmLabel={t('ai.delete')}
      />
    </div>
  );
}
