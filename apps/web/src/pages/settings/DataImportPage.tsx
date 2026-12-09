import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Download, FileUp } from 'lucide-react';
import { DataImportKind, DataImportKindLabel, formatMoney, type DataImportResult } from '@sanhuu/shared';
import { useCurrentCompany, useImportData, useSubscription } from '@/api/hooks';
import { Badge, Button, Card, ErrorAlert, Field, InfoAlert, Input, PageHeader, Select } from '@/components/ui';
import { cn } from '@/lib/cn';
import type { RawRow } from '@/lib/bank-statement-import';
import {
  IMPORT_KIND_LINKS,
  IMPORT_KIND_MODULE,
  autoMapColumns,
  canImportKind,
  convertRows,
  downloadImportTemplate,
  importFields,
  mergeImportErrors,
  missingRequiredFields,
  openingTotals,
  readImportFile,
} from '@/lib/data-import';
import { isModuleAllowed, moduleLabel } from '@/lib/module-access';

const HEADER_ROWS = 1;
const PREVIEW_ROWS = 10;
const MAX_ERRORS_SHOWN = 200;

export function DataImportPage() {
  const { company } = useCurrentCompany();
  const subQ = useSubscription();
  const role = company?.role;
  const modules = subQ.data?.modules;

  const availability = (k: DataImportKind): string | null => {
    if (!canImportKind(role, k)) return 'Эрх хүрэхгүй';
    const m = IMPORT_KIND_MODULE[k];
    if (m && !isModuleAllowed(modules, m)) return `«${moduleLabel(m)}» модуль багцад ороогүй`;
    return null;
  };

  const [kind, setKind] = useState<DataImportKind | null>(null);
  const [fileName, setFileName] = useState('');
  const [raw, setRaw] = useState<RawRow[] | null>(null);
  const [mapping, setMapping] = useState<Record<string, number | null>>({});
  const [date, setDate] = useState('');
  const [readError, setReadError] = useState<string | null>(null);
  const [dry, setDry] = useState<DataImportResult | null>(null);
  const [final, setFinal] = useState<DataImportResult | null>(null);
  const [created, setCreated] = useState<DataImportResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dryMut = useImportData();
  const importMut = useImportData();
  const token = useRef(0);

  const fields = kind ? importFields(kind) : [];
  const headers = raw?.[0] ?? [];
  const missing = kind ? missingRequiredFields(kind, mapping) : [];
  const conv = useMemo(() => (kind && raw && missing.length === 0 ? convertRows(kind, raw, mapping, HEADER_ROWS) : null), [kind, raw, mapping]); // eslint-disable-line react-hooks/exhaustive-deps
  const clientClean = !!conv && conv.errors.length === 0 && conv.rows.length > 0;

  const reset = () => {
    setRaw(null);
    setFileName('');
    setDry(null);
    setFinal(null);
    setReadError(null);
    dryMut.reset();
    importMut.reset();
    if (fileRef.current) fileRef.current.value = '';
  };

  const pickKind = (k: DataImportKind) => {
    if (availability(k)) return;
    setKind(k);
    setCreated(null);
    setMapping({});
    setDate('');
    reset();
  };

  const onFile = async (file: File | undefined) => {
    reset();
    setCreated(null);
    if (!file || !kind) return;
    try {
      const r = await readImportFile(file);
      if (r.length < 2) throw new Error('Файлд толгой мөр болон дор хаяж нэг өгөгдлийн мөр байх ёстой');
      setRaw(r);
      setFileName(file.name);
      setMapping(autoMapColumns(kind, r[0] ?? []));
    } catch (e) {
      setReadError(e instanceof Error ? e.message : 'Файлыг уншиж чадсангүй');
    }
  };

  // Клиент талын шалгалт цэвэр болмогц серверээр dryRun хийнэ
  useEffect(() => {
    setDry(null);
    setFinal(null);
    if (!kind || !conv || !clientClean) return;
    const my = ++token.current;
    const t = setTimeout(() => {
      dryMut.mutate(
        { kind, rows: conv.rows, date: kind === 'opening_balances' && date ? date : undefined, dryRun: true },
        { onSuccess: (r) => token.current === my && setDry(r) },
      );
    }, 300);
    return () => {
      clearTimeout(t);
      token.current++;
    };
  }, [kind, conv, clientClean, date]); // eslint-disable-line react-hooks/exhaustive-deps

  const serverErrors = [...(dry?.errors ?? []), ...(final?.errors ?? [])];
  const errors = useMemo(
    () => (kind && conv ? mergeImportErrors(kind, conv.errors, serverErrors, HEADER_ROWS, conv.sourceRows) : []),
    [kind, conv, dry, final], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const canImport = clientClean && !!dry && dry.errors.length === 0 && !importMut.isPending && !dryMut.isPending;

  const submit = () => {
    if (!kind || !conv || !canImport) return;
    importMut.mutate(
      { kind, rows: conv.rows, date: kind === 'opening_balances' && date ? date : undefined, dryRun: false },
      {
        onSuccess: (r) => {
          if (r.errors.length > 0) {
            setFinal(r);
            return;
          }
          setCreated(r);
          reset();
        },
      },
    );
  };

  const totals = kind === 'opening_balances' && conv ? (dry?.totals ?? openingTotals(conv.rows)) : null;
  const balanced = totals ? totals.debit === totals.credit : true;
  const shownFields = fields.filter((x) => mapping[x.key] !== null && mapping[x.key] !== undefined);
  const genericError = dryMut.error ?? importMut.error;

  return (
    <div className="space-y-4">
      <PageHeader title="Өгөгдөл импорт" subtitle="Excel/CSV файлаас харилцагч, бараа, ажилтан, үндсэн хөрөнгө, эхний үлдэгдлийг оруулна" />

      <Card className="p-4">
        <h2 className="mb-2 text-sm font-semibold text-slate-800">1. Импортын төрөл</h2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {DataImportKind.options.map((k) => {
            const why = availability(k);
            return (
              <button
                key={k}
                type="button"
                disabled={!!why}
                onClick={() => pickKind(k)}
                title={why ?? undefined}
                aria-pressed={kind === k}
                className={cn(
                  'rounded-md border px-3 py-2 text-left text-sm transition-colors',
                  kind === k ? 'border-blue-600 bg-blue-50 text-blue-900' : 'border-slate-200 bg-white hover:bg-slate-50',
                  why && 'cursor-not-allowed opacity-50 hover:bg-white',
                )}
              >
                <div className="font-medium">{DataImportKindLabel[k]}</div>
                {why && <div className="mt-0.5 text-xs text-slate-500">{why}</div>}
              </button>
            );
          })}
        </div>
        {kind && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button icon={<Download className="size-4" />} onClick={() => void downloadImportTemplate(kind)}>
              Excel загвар татах
            </Button>
            <span className="text-xs text-slate-500">Загварт монгол толгой, нэг жишээ мөр байна. Жишээ мөрийг устгаад өөрийн өгөгдлөө бөглөнө үү.</span>
          </div>
        )}
      </Card>

      {created && (
        <InfoAlert>
          <div>
            Импорт амжилттай: «{DataImportKindLabel[created.kind]}» — <b>{created.created}</b> мөр үүслээ.
          </div>
          <div className="mt-1 flex flex-wrap gap-3">
            {IMPORT_KIND_LINKS[created.kind].map((l) => (
              <Link key={l.to} to={l.to} className="font-medium underline">
                {l.label}
              </Link>
            ))}
          </div>
        </InfoAlert>
      )}

      {kind && (
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-800">2. Файл сонгох</h2>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={(e) => void onFile(e.target.files?.[0])}
            className="text-sm file:mr-3 file:rounded-md file:border file:border-slate-300 file:bg-white file:px-3 file:py-1.5 file:text-sm file:font-medium hover:file:bg-slate-50"
            aria-label="Импортын файл"
          />
          {readError && <ErrorAlert className="mt-3" error={new Error(readError)} />}
        </Card>
      )}

      {kind && raw && (
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-800">3. Баганы тохируулга</h2>
          <p className="mb-3 text-xs text-slate-500">
            «{fileName}» — нийт {raw.length - HEADER_ROWS} мөр. Эхний мөрийг толгой гэж үзнэ. Загварын толгойгоор автоматаар тохируулсан; шаардлагатай бол өөрчилнө үү.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {fields.map((fld) => (
              <Field key={fld.key} label={fld.label} required={fld.required} htmlFor={`map-${fld.key}`}>
                <Select
                  id={`map-${fld.key}`}
                  value={mapping[fld.key] ?? ''}
                  invalid={fld.required && (mapping[fld.key] === null || mapping[fld.key] === undefined)}
                  onChange={(e) => setMapping((m) => ({ ...m, [fld.key]: e.target.value === '' ? null : Number(e.target.value) }))}
                >
                  <option value="">— Сонгоогүй —</option>
                  {headers.map((h, i) => (
                    <option key={i} value={i}>
                      {String(h ?? '').trim() || `(Багана ${i + 1})`}
                    </option>
                  ))}
                </Select>
              </Field>
            ))}
          </div>
          {missing.length > 0 && (
            <p className="mt-3 text-sm text-red-600" role="alert">
              Заавал тохируулах талбар: {missing.map((m) => m.label).join(', ')}
            </p>
          )}
        </Card>
      )}

      {kind && raw && conv && (
        <Card className="p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-800">4. Урьдчилан харах, шалгах</h2>
            <div className="flex items-center gap-2 text-xs">
              <Badge tone="gray">{conv.rows.length} мөр</Badge>
              {errors.length > 0 ? <Badge tone="red">{errors.length} алдаа</Badge> : dry ? <Badge tone="green">Алдаагүй</Badge> : null}
              {dryMut.isPending && <span className="text-slate-500">Сервер шалгаж байна…</span>}
            </div>
          </div>

          {kind === 'opening_balances' && (
            <div className="mb-3 flex flex-wrap items-end gap-4">
              <Field label="Эхний үлдэгдлийн огноо" htmlFor="import-date" hint="Хоосон бол одоогийн огноо / эхний нээлттэй үе">
                <Input id="import-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-44" />
              </Field>
              {totals && (
                <div className="text-sm tabular-nums">
                  <span className="text-slate-500">Дт: </span>
                  <b>{formatMoney(totals.debit)}</b>
                  <span className="ml-3 text-slate-500">Кт: </span>
                  <b>{formatMoney(totals.credit)}</b>
                  <Badge tone={balanced ? 'green' : 'red'} className="ml-3">
                    {balanced ? 'Тэнцсэн' : 'Тэнцээгүй'}
                  </Badge>
                </div>
              )}
            </div>
          )}

          <div className="max-h-80 overflow-auto rounded-md border border-slate-200">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50">
                <tr className="text-left text-slate-500">
                  <th className="w-14 px-2 py-1.5">Мөр</th>
                  {shownFields.map((x) => (
                    <th key={x.key} className="px-2 py-1.5 font-medium">
                      {x.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {conv.rows.slice(0, PREVIEW_ROWS).map((r, i) => {
                  const bad = new Set(errors.filter((e) => e.excelRow === conv.sourceRows[i]).map((e) => e.field));
                  return (
                    <tr key={i} className={bad.size ? 'bg-red-50/50' : undefined}>
                      <td className="px-2 py-1 text-slate-400">{conv.sourceRows[i]}</td>
                      {shownFields.map((x) => (
                        <td key={x.key} className={cn('max-w-56 truncate px-2 py-1', bad.has(x.key) && 'text-red-700')} title={String(r[x.key] ?? '')}>
                          {r[x.key] === null || r[x.key] === undefined ? '' : String(r[x.key])}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {conv.rows.length > PREVIEW_ROWS && <p className="mt-1 text-xs text-slate-500">Эхний {PREVIEW_ROWS} мөрийг харуулав.</p>}

          {errors.length > 0 && (
            <div className="mt-3">
              <h3 className="mb-1 text-sm font-semibold text-red-700">Алдааны жагсаалт</h3>
              <ul className="max-h-64 space-y-0.5 overflow-auto rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800">
                {errors.slice(0, MAX_ERRORS_SHOWN).map((e, i) => (
                  <li key={i}>
                    <b>{e.excelRow === null ? 'Нийт' : `${e.excelRow}-р мөр`}</b>
                    {e.fieldLabel ? ` · ${e.fieldLabel}` : ''}: {e.message}
                    {e.source === 'server' && <span className="ml-1 text-red-500">(сервер)</span>}
                  </li>
                ))}
                {errors.length > MAX_ERRORS_SHOWN && <li>… болон өөр {errors.length - MAX_ERRORS_SHOWN} алдаа</li>}
              </ul>
            </div>
          )}

          {genericError && <ErrorAlert className="mt-3" error={genericError} />}
          {conv.rows.length === 0 && <p className="mt-3 text-sm text-slate-500">Өгөгдлийн мөр олдсонгүй.</p>}

          <div className="mt-4 flex items-center gap-3">
            <Button variant="primary" icon={<FileUp className="size-4" />} disabled={!canImport} loading={importMut.isPending} onClick={submit} write>
              Импортлох ({conv.rows.length})
            </Button>
            {!canImport && !importMut.isPending && (
              <span className="text-xs text-slate-500">Алдаагүй, серверийн шалгалт амжилттай болсон үед идэвхжинэ</span>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
