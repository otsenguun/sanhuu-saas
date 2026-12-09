import { useMemo, useRef, useState } from 'react';
import { FileUp, Upload } from 'lucide-react';
import { formatMoney, type BankStatementImportProfile, type BankStatementImportResult, type CashBankAccount } from '@sanhuu/shared';
import { useImportBankStatement, useImportProfile } from '@/api/hooks';
import { Badge, Button, Card, ErrorAlert, Field, InfoAlert, Input, PageLoader, Select } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/dates';
import {
  DEFAULT_IMPORT_PROFILE,
  cellToText,
  columnLabel,
  normalizeRows,
  readStatementFile,
  type RawRow,
} from '@/lib/bank-statement-import';

const DATE_FORMATS: BankStatementImportProfile['dateFormat'][] = ['yyyy-MM-dd', 'dd.MM.yyyy', 'dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy.MM.dd', 'excel'];
const DATE_FORMAT_LABEL: Record<BankStatementImportProfile['dateFormat'], string> = {
  'yyyy-MM-dd': 'yyyy-MM-dd (2026-03-05)',
  'dd.MM.yyyy': 'dd.MM.yyyy (05.03.2026)',
  'dd/MM/yyyy': 'dd/MM/yyyy (05/03/2026)',
  'MM/dd/yyyy': 'MM/dd/yyyy (03/05/2026)',
  'yyyy.MM.dd': 'yyyy.MM.dd (2026.03.05)',
  excel: 'Excel огноо (тоо / Date)',
};
const PREVIEW_ROWS = 15;

export function BankImportWizard({ account }: { account: CashBankAccount }) {
  const [open, setOpen] = useState(false);
  return (
    <Card className="mb-4">
      <div className="flex flex-wrap items-center justify-between gap-3 p-3">
        <div>
          <div className="text-sm font-medium text-slate-900">Банкны хуулга импортлох</div>
          <div className="text-xs text-slate-500">.xls, .xlsx, .csv файлыг хөтөч дээр уншиж, баганаа тохируулаад оруулна</div>
        </div>
        <Button variant={open ? 'secondary' : 'primary'} icon={<FileUp className="size-4" />} onClick={() => setOpen((v) => !v)}>
          {open ? 'Хаах' : 'Хуулга оруулах'}
        </Button>
      </div>
      {open && <WizardLoader key={account.id} account={account} />}
    </Card>
  );
}

function WizardLoader({ account }: { account: CashBankAccount }) {
  const profileQ = useImportProfile(account.id);
  if (profileQ.isLoading) return <PageLoader />;
  return <WizardBody account={account} saved={profileQ.data ?? null} />;
}

function WizardBody({ account, saved }: { account: CashBankAccount; saved: BankStatementImportProfile | null }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<RawRow[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [readError, setReadError] = useState<string | null>(null);
  const [profile, setProfile] = useState<BankStatementImportProfile>(saved ?? DEFAULT_IMPORT_PROFILE);
  const [result, setResult] = useState<BankStatementImportResult | null>(null);
  const importMut = useImportBankStatement();

  const patch = (p: Partial<BankStatementImportProfile>) => setProfile((v) => ({ ...v, ...p }));

  const onFile = async (file: File | undefined) => {
    setReadError(null);
    setResult(null);
    importMut.reset();
    if (!file) return;
    try {
      const r = await readStatementFile(file);
      if (r.length === 0) throw new Error('Файл хоосон байна');
      setRows(r);
      setFileName(file.name);
    } catch (e) {
      setRows(null);
      setReadError(e instanceof Error ? e.message : 'Файлыг уншиж чадсангүй');
    }
  };

  const colCount = useMemo(() => Math.min(30, Math.max(1, ...(rows ?? []).slice(0, 50).map((r) => r.length))), [rows]);
  const normalized = useMemo(() => (rows ? normalizeRows(rows, profile) : null), [rows, profile]);

  const profileOk =
    profile.amountMode === 'signed' ? profile.amountColumn !== null : profile.creditColumn !== null || profile.debitColumn !== null;

  const submit = async () => {
    if (!normalized || normalized.lines.length === 0) return;
    try {
      const r = await importMut.mutateAsync({
        profile,
        input: { cashBankAccountId: account.id, fileName, lines: normalized.lines.slice(0, 5000).map((l) => l.line) },
      });
      setResult(r);
      setRows(null);
      if (fileRef.current) fileRef.current.value = '';
    } catch {
      /* importMut.error */
    }
  };

  return (
    <div className="space-y-4 border-t border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={(e) => void onFile(e.target.files?.[0])}
          className="text-sm file:mr-3 file:rounded-md file:border file:border-slate-300 file:bg-white file:px-3 file:py-1.5 file:text-sm file:font-medium hover:file:bg-slate-50"
          aria-label="Банкны хуулгын файл"
        />
        <span className="text-xs text-slate-500">«{account.name}» данс</span>
      </div>
      {readError && <ErrorAlert error={new Error(readError)} />}
      {result && (
        <InfoAlert>
          Импорт амжилттай: <b>{result.created}</b> мөр нэмэгдэв, <b>{result.duplicates}</b> давхардсан тул алгасав.
        </InfoAlert>
      )}

      {rows && normalized && (
        <>
          <section>
            <h3 className="mb-1.5 text-sm font-semibold text-slate-800">1. Файлын эхний мөрүүд</h3>
            <div className="max-h-72 overflow-auto rounded-md border border-slate-200">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-slate-50">
                  <tr className="text-left text-slate-500">
                    <th className="w-10 px-2 py-1.5">#</th>
                    {Array.from({ length: colCount }, (_, i) => (
                      <th key={i} className="px-2 py-1.5 font-medium">
                        {columnLabel(i)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.slice(0, PREVIEW_ROWS).map((r, i) => (
                    <tr key={i} className={cn(i + 1 < profile.firstDataRow && 'bg-slate-50 text-slate-400', i + 1 === profile.firstDataRow && 'bg-blue-50')}>
                      <td className="px-2 py-1 text-slate-400">{i + 1}</td>
                      {Array.from({ length: colCount }, (_, c) => (
                        <td key={c} className="max-w-56 truncate px-2 py-1" title={cellToText(r[c])}>
                          {cellToText(r[c])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-1 text-xs text-slate-500">Нийт {rows.length} мөр. Цэнхэр мөр — өгөгдөл эхэлж буй мөр.</p>
          </section>

          <section>
            <h3 className="mb-1.5 text-sm font-semibold text-slate-800">2. Баганын тохиргоо</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Өгөгдөл эхлэх мөр" htmlFor="bs-first">
                <Input
                  id="bs-first"
                  type="number"
                  min={1}
                  max={100}
                  value={profile.firstDataRow}
                  onChange={(e) => patch({ firstDataRow: Math.min(100, Math.max(1, Number(e.target.value) || 1)) })}
                />
              </Field>
              <Field label="Огнооны багана" htmlFor="bs-date">
                <ColSelect id="bs-date" value={profile.dateColumn} onChange={(v) => patch({ dateColumn: v ?? 0 })} count={colCount} rows={rows} headerRow={profile.firstDataRow - 2} />
              </Field>
              <Field label="Огнооны формат" htmlFor="bs-datefmt">
                <Select id="bs-datefmt" value={profile.dateFormat} onChange={(e) => patch({ dateFormat: e.target.value as BankStatementImportProfile['dateFormat'] })}>
                  {DATE_FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {DATE_FORMAT_LABEL[f]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Гүйлгээний утга" htmlFor="bs-desc">
                <ColSelect id="bs-desc" value={profile.descriptionColumn} onChange={(v) => patch({ descriptionColumn: v ?? 0 })} count={colCount} rows={rows} headerRow={profile.firstDataRow - 2} />
              </Field>
              <Field label="Дүнгийн хэлбэр" htmlFor="bs-mode">
                <Select id="bs-mode" value={profile.amountMode} onChange={(e) => patch({ amountMode: e.target.value as 'signed' | 'split' })}>
                  <option value="signed">Нэг багана (+ орлого / − зарлага)</option>
                  <option value="split">Орлого, зарлага тусдаа багана</option>
                </Select>
              </Field>
              {profile.amountMode === 'signed' ? (
                <Field label="Дүнгийн багана" htmlFor="bs-amt">
                  <ColSelect id="bs-amt" value={profile.amountColumn} onChange={(v) => patch({ amountColumn: v })} count={colCount} rows={rows} headerRow={profile.firstDataRow - 2} nullable />
                </Field>
              ) : (
                <>
                  <Field label="Орлого (кредит) багана" htmlFor="bs-cr">
                    <ColSelect id="bs-cr" value={profile.creditColumn} onChange={(v) => patch({ creditColumn: v })} count={colCount} rows={rows} headerRow={profile.firstDataRow - 2} nullable />
                  </Field>
                  <Field label="Зарлага (дебит) багана" htmlFor="bs-db">
                    <ColSelect id="bs-db" value={profile.debitColumn} onChange={(v) => patch({ debitColumn: v })} count={colCount} rows={rows} headerRow={profile.firstDataRow - 2} nullable />
                  </Field>
                </>
              )}
              <Field label="Аравтын таслал" htmlFor="bs-dec">
                <Select id="bs-dec" value={profile.decimalSeparator} onChange={(e) => patch({ decimalSeparator: e.target.value as '.' | ',' })}>
                  <option value=".">Цэг (1,234.56)</option>
                  <option value=",">Таслал (1.234,56)</option>
                </Select>
              </Field>
              <Field label="Лавлагаа" htmlFor="bs-ref">
                <ColSelect id="bs-ref" value={profile.referenceColumn} onChange={(v) => patch({ referenceColumn: v })} count={colCount} rows={rows} headerRow={profile.firstDataRow - 2} nullable />
              </Field>
              <Field label="Харьцсан нэр" htmlFor="bs-cpn">
                <ColSelect id="bs-cpn" value={profile.counterpartyNameColumn} onChange={(v) => patch({ counterpartyNameColumn: v })} count={colCount} rows={rows} headerRow={profile.firstDataRow - 2} nullable />
              </Field>
              <Field label="Харьцсан данс" htmlFor="bs-cpa">
                <ColSelect id="bs-cpa" value={profile.counterpartyAccountColumn} onChange={(v) => patch({ counterpartyAccountColumn: v })} count={colCount} rows={rows} headerRow={profile.firstDataRow - 2} nullable />
              </Field>
            </div>
          </section>

          <section>
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-800">3. Урьдчилан харах</h3>
              <Badge tone="green">{normalized.lines.length} зөв мөр</Badge>
              {normalized.errors.length > 0 && <Badge tone="red">{normalized.errors.length} алдаатай (алгасна)</Badge>}
            </div>
            {!profileOk && <InfoAlert tone="amber">Дүнгийн багана сонгоно уу</InfoAlert>}
            {normalized.lines.length > 0 && (
              <div className="max-h-64 overflow-auto rounded-md border border-slate-200">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                    <tr>
                      <th className="px-2 py-1.5">Мөр</th>
                      <th className="px-2 py-1.5">Огноо</th>
                      <th className="px-2 py-1.5 text-right">Дүн</th>
                      <th className="px-2 py-1.5">Гүйлгээний утга</th>
                      <th className="px-2 py-1.5">Харьцсан</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {normalized.lines.slice(0, 10).map(({ row, line }) => (
                      <tr key={row}>
                        <td className="px-2 py-1 text-slate-400">{row}</td>
                        <td className="px-2 py-1 whitespace-nowrap">{formatDate(line.date)}</td>
                        <td className={cn('px-2 py-1 text-right tabular-nums whitespace-nowrap', Number(line.amount) < 0 ? 'text-red-600' : 'text-green-700')}>
                          {Number(line.amount) > 0 ? '+' : ''}
                          {formatMoney(line.amount)}
                        </td>
                        <td className="max-w-80 truncate px-2 py-1" title={line.description}>
                          {line.description}
                        </td>
                        <td className="max-w-48 truncate px-2 py-1 text-slate-600">{line.counterpartyName ?? line.counterpartyAccount ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {normalized.errors.length > 0 && (
              <ul className="mt-2 space-y-0.5 text-xs text-red-700">
                {normalized.errors.slice(0, 5).map((e) => (
                  <li key={e.row}>
                    Мөр {e.row}: {e.message}
                  </li>
                ))}
                {normalized.errors.length > 5 && <li>… өөр {normalized.errors.length - 5} алдаа</li>}
              </ul>
            )}
          </section>

          <ErrorAlert error={importMut.error} />
          <div className="flex justify-end">
            <Button
              variant="primary"
              icon={<Upload className="size-4" />}
              loading={importMut.isPending}
              disabled={!profileOk || normalized.lines.length === 0}
              onClick={() => void submit()}
            >
              {normalized.lines.length} мөр оруулах
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function ColSelect({
  id,
  value,
  onChange,
  count,
  rows,
  headerRow,
  nullable,
}: {
  id: string;
  value: number | null;
  onChange: (v: number | null) => void;
  count: number;
  rows: RawRow[];
  headerRow: number;
  nullable?: boolean;
}) {
  const header = headerRow >= 0 ? rows[headerRow] : undefined;
  const total = Math.max(count, (value ?? 0) + 1);
  return (
    <Select id={id} value={value === null ? '' : String(value)} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}>
      {nullable && <option value="">— байхгүй —</option>}
      {Array.from({ length: total }, (_, i) => {
        const h = header ? cellToText(header[i]) : '';
        return (
          <option key={i} value={i}>
            {columnLabel(i)}
            {h ? ` — ${h.slice(0, 24)}` : ''}
          </option>
        );
      })}
    </Select>
  );
}
