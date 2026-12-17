'use client';

import { useRef, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui';
import { Dialog } from '@/components/dialog';

type Field = 'fullName' | 'phone' | 'source' | 'course' | 'region' | 'amount' | 'notes';

/** Column names accepted in the first row (uz / ru / en, and our own CSV export). */
const HEADERS: Record<Field, string[]> = {
  fullName: ['ism', 'f.i.sh', 'fio', 'ism familiya', 'name', 'full name', 'имя', 'фио'],
  phone: ['telefon', 'tel', 'phone', 'телефон'],
  source: ['manba', 'source', 'источник'],
  course: ['kurs', 'course', 'курс'],
  region: ['hudud', 'region', 'регион'],
  amount: ['summa', 'amount', 'сумма'],
  notes: ['izoh', 'notes', 'заметка'],
};

const SOURCES: Record<string, string> = {
  instagram: 'INSTAGRAM',
  telegram: 'TELEGRAM',
  target: 'ADVERTISEMENT',
  meta: 'ADVERTISEMENT',
  reklama: 'ADVERTISEMENT',
  sayt: 'WEBSITE',
  website: 'WEBSITE',
  tavsiya: 'REFERRAL',
  referral: 'REFERRAL',
  ofis: 'WALK_IN',
  office: 'WALK_IN',
  telefon: 'PHONE',
  phone: 'PHONE',
};

/** Small CSV reader: quoted cells, and whichever of ; , or tab the header row uses. */
function parseCsv(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, '');
  const head = body.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = [';', ',', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0]!;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && body[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.some((c) => c.trim()));
}

function toLeadRows(table: string[][]): Partial<Record<Field, string>>[] | null {
  const [head, ...body] = table;
  if (!head) return null;
  const names = head.map((h) => h.trim().toLowerCase());
  const columns = (Object.keys(HEADERS) as Field[]).map((field) => [field, names.findIndex((n) => HEADERS[field].includes(n))] as const).filter(([, i]) => i >= 0);
  const has = (f: Field) => columns.some(([field]) => field === f);
  if (!has('fullName') || !has('phone')) return null;
  return body.map((cells) => {
    const row: Partial<Record<Field, string>> = {};
    for (const [field, i] of columns) row[field] = (cells[i] ?? '').trim();
    if (row.source) row.source = SOURCES[row.source.toLowerCase()] ?? row.source;
    return row;
  });
}

export function ImportLeadsDialog({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: () => void }) {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Partial<Record<Field, string>>[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setRows(null);
    setFileName('');
    setBad(false);
    onClose();
  };

  const pick = async (file: File | undefined) => {
    if (!file) return;
    const parsed = toLeadRows(parseCsv(await file.text()));
    setFileName(file.name);
    setRows(parsed && parsed.length ? parsed.slice(0, 1000) : null);
    setBad(!parsed || parsed.length === 0);
  };

  const run = async () => {
    if (!rows) return;
    setBusy(true);
    try {
      const res = await api.post<{ imported: number; duplicates: number; invalid: number }>('/leads/import', { rows });
      toast.success(t('lb.importResult', { a: res.data.imported, d: res.data.duplicates, i: res.data.invalid }));
      onImported();
      close();
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title={t('lb.importTitle')}
      footer={
        <>
          <Button variant="outline" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void run()} disabled={!rows || busy}>
            {t('lb.importRun')}
          </Button>
        </>
      }
    >
      <p className="text-sm text-gray-600">{t('lb.importHint')}</p>
      <input
        ref={input}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-brand-400 px-4 py-6 text-sm font-semibold text-brand-600 hover:bg-brand-50"
      >
        <FileSpreadsheet className="h-5 w-5" /> {fileName || t('lb.importPick')}
      </button>
      {rows ? <p className="mt-2 text-sm font-medium text-gray-800">{t('lb.importReady', { n: rows.length })}</p> : null}
      {bad ? <p className="mt-2 text-sm font-medium text-red-600">{t('lb.importBad')}</p> : null}
    </Dialog>
  );
}
