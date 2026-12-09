import Decimal from 'decimal.js';
import type { BankStatementImportProfile, BankStatementLineInput } from '@sanhuu/shared';

/** Хөтөч дээр уншсан түүхий нүд (Excel-ээс Date/number, CSV-ээс string) */
export type RawCell = string | number | boolean | Date | null | undefined;
export type RawRow = RawCell[];

/** CSV-ийн тусгаарлагчийг эхний мөрүүдээс тодорхойлно (, ; таб) */
export function detectDelimiter(text: string): ',' | ';' | '\t' {
  const sample = text.split(/\r?\n/).slice(0, 10).join('\n');
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;
  for (const ch of sample) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch in counts) counts[ch as keyof typeof counts]++;
  }
  if (counts['\t'] >= counts[';'] && counts['\t'] >= counts[','] && counts['\t'] > 0) return '\t';
  if (counts[';'] > counts[',']) return ';';
  return ',';
}

/** CSV задлагч: BOM, хашилт (""), мөр доторх шинэ мөр, тусгаарлагч автомат */
export function parseCsv(input: string, delimiter?: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const delim = delimiter ?? detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"' && field === '') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Excel (.xls/.xlsx) агуулгыг эхний хуудсаас мөрүүд болгон уншина. Огноо нь сериал тоо хэвээр (цагийн бүс шилжихгүй) */
export async function parseWorkbookRows(data: ArrayBuffer | Uint8Array): Promise<RawRow[]> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(data, { type: 'array', cellDates: false });
  const name = wb.SheetNames[0];
  const sheet = name ? wb.Sheets[name] : undefined;
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json<RawCell[]>(sheet, { header: 1, raw: true, defval: null, blankrows: false });
}

/** Файлыг мөрүүд болгон уншина (.csv — өөрөө, .xls/.xlsx — SheetJS) */
export async function readStatementFile(file: File): Promise<RawRow[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt') || file.type === 'text/csv') {
    return parseCsv(await file.text());
  }
  if (!name.endsWith('.xlsx') && !name.endsWith('.xls')) throw new Error('Дэмжигдэхгүй файл. .xls, .xlsx эсвэл .csv оруулна уу');
  return parseWorkbookRows(await file.arrayBuffer());
}

export function cellToText(c: RawCell): string {
  if (c === null || c === undefined) return '';
  if (c instanceof Date) return isNaN(c.getTime()) ? '' : toIso(c.getUTCFullYear(), c.getUTCMonth() + 1, c.getUTCDate()) ?? '';
  return String(c).trim();
}

function toIso(y: number, m: number, d: number): string | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Excel-ийн огнооны сериал дугаар (1900 систем) → yyyy-MM-dd */
export function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;
  const ms = Math.round(Math.floor(serial) * 86400000) + Date.UTC(1899, 11, 30);
  const d = new Date(ms);
  return toIso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

const FORMAT_RE: Record<Exclude<BankStatementImportProfile['dateFormat'], 'excel'>, { re: RegExp; order: [number, number, number] }> = {
  // order: [yearIdx, monthIdx, dayIdx] (regex бүлгийн индекс)
  'dd.MM.yyyy': { re: /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/, order: [3, 2, 1] },
  'yyyy-MM-dd': { re: /^(\d{4})-(\d{1,2})-(\d{1,2})$/, order: [1, 2, 3] },
  'MM/dd/yyyy': { re: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, order: [3, 1, 2] },
  'dd/MM/yyyy': { re: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, order: [3, 2, 1] },
  'yyyy.MM.dd': { re: /^(\d{4})\.(\d{1,2})\.(\d{1,2})$/, order: [1, 2, 3] },
};

export function parseDateCell(cell: RawCell, format: BankStatementImportProfile['dateFormat']): string | null {
  if (cell === null || cell === undefined || cell === '') return null;
  if (cell instanceof Date) return isNaN(cell.getTime()) ? null : toIso(cell.getUTCFullYear(), cell.getUTCMonth() + 1, cell.getUTCDate());
  if (typeof cell === 'number') return excelSerialToIso(cell);
  if (typeof cell !== 'string') return null;
  // Цагтай бол (2026-03-05 14:22:10) цагийг хасна
  const text = cell.trim().split(/[ T]/)[0]!;
  if (format === 'excel') {
    if (/^\d+(\.\d+)?$/.test(text)) return excelSerialToIso(Number(text));
    // Excel файлд текст болсон огноо: боломжит форматуудыг турших
    for (const f of Object.keys(FORMAT_RE) as (keyof typeof FORMAT_RE)[]) {
      if (f === 'MM/dd/yyyy') continue;
      const r = parseDateCell(text, f);
      if (r) return r;
    }
    return null;
  }
  const spec = FORMAT_RE[format];
  const m = spec.re.exec(text);
  if (!m) return null;
  return toIso(Number(m[spec.order[0]]), Number(m[spec.order[1]]), Number(m[spec.order[2]]));
}

/** Дүнг задлана. Хоосон → null; буруу → NaN-тэй Error (undefined) */
export function parseAmountCell(cell: RawCell, decimalSeparator: '.' | ','): Decimal | null | undefined {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === 'number') return Number.isFinite(cell) ? new Decimal(cell) : undefined;
  if (typeof cell !== 'string') return undefined;
  let s = cell.replace(/[\s  ']/g, '');
  if (s === '' || s === '-') return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  if (s.endsWith('-')) {
    neg = true;
    s = s.slice(0, -1);
  }
  s = s.replace(/[₮$€]|MNT|USD|EUR/gi, '');
  if (decimalSeparator === ',') s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  if (!/^[+-]?\d*\.?\d+$|^[+-]?\d+\.$/.test(s)) return undefined;
  const d = new Decimal(s);
  return neg ? d.neg() : d;
}

export type NormalizedRow = { row: number; line: BankStatementLineInput };
export type RowError = { row: number; message: string };
export type NormalizeResult = { lines: NormalizedRow[]; errors: RowError[]; blank: number };

const text = (r: RawRow, col: number | null): string => (col === null ? '' : cellToText(r[col]));

/** Профайлаар түүхий мөрүүдийг хуулгын мөр болгоно. Буруу мөрийг алгасаж, алдааг жагсаана. */
export function normalizeRows(rows: RawRow[], profile: BankStatementImportProfile): NormalizeResult {
  const lines: NormalizedRow[] = [];
  const errors: RowError[] = [];
  let blank = 0;
  for (let i = profile.firstDataRow - 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const rowNo = i + 1;
    if (r.every((c) => cellToText(c) === '')) {
      blank++;
      continue;
    }
    const date = parseDateCell(r[profile.dateColumn], profile.dateFormat);
    if (!date) {
      errors.push({ row: rowNo, message: `Огноо буруу: «${cellToText(r[profile.dateColumn])}»` });
      continue;
    }
    let amount: Decimal;
    if (profile.amountMode === 'signed') {
      const a = profile.amountColumn === null ? null : parseAmountCell(r[profile.amountColumn], profile.decimalSeparator);
      if (a === undefined) {
        errors.push({ row: rowNo, message: `Дүн буруу: «${text(r, profile.amountColumn)}»` });
        continue;
      }
      amount = a ?? new Decimal(0);
    } else {
      const cr = profile.creditColumn === null ? null : parseAmountCell(r[profile.creditColumn], profile.decimalSeparator);
      const db = profile.debitColumn === null ? null : parseAmountCell(r[profile.debitColumn], profile.decimalSeparator);
      if (cr === undefined || db === undefined) {
        errors.push({ row: rowNo, message: 'Орлого/зарлагын дүн буруу' });
        continue;
      }
      amount = (cr ?? new Decimal(0)).abs().minus((db ?? new Decimal(0)).abs());
    }
    if (amount.isZero()) {
      errors.push({ row: rowNo, message: 'Дүн 0 эсвэл хоосон' });
      continue;
    }
    lines.push({
      row: rowNo,
      line: {
        date,
        amount: amount.toFixed(2),
        description: text(r, profile.descriptionColumn).slice(0, 1000),
        reference: text(r, profile.referenceColumn).slice(0, 200) || null,
        counterpartyName: text(r, profile.counterpartyNameColumn).slice(0, 300) || null,
        counterpartyAccount: text(r, profile.counterpartyAccountColumn).slice(0, 64) || null,
      },
    });
  }
  return { lines, errors, blank };
}

export const DEFAULT_IMPORT_PROFILE: BankStatementImportProfile = {
  firstDataRow: 2,
  dateColumn: 0,
  dateFormat: 'yyyy-MM-dd',
  descriptionColumn: 1,
  amountMode: 'signed',
  amountColumn: 2,
  creditColumn: null,
  debitColumn: null,
  referenceColumn: null,
  counterpartyNameColumn: null,
  counterpartyAccountColumn: null,
  decimalSeparator: '.',
};

/** Баганын нэр: A, B, … */
export function columnLabel(i: number): string {
  let s = '';
  let n = i;
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}
