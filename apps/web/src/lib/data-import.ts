import Decimal from 'decimal.js';
import type { z } from 'zod';
import {
  DataImportKind,
  DataImportResult,
  DepreciationMethodLabel,
  EmployeeImportRow,
  FixedAssetImportRow,
  ItemImportRow,
  ItemTypeLabel,
  OpeningBalanceImportRow,
  PartnerImportRow,
  PartnerTypeLabel,
  ResidencyLabel,
  type BillingModuleCode,
  type CompanyRole,
  type DataImportError,
} from '@sanhuu/shared';
import { ApiRequestError } from '@/api/errors';
import { parseCsv, type RawCell, type RawRow } from '@/lib/bank-statement-import';

/** Excel-ээс өгөгдөл импорт: загвар, багана тааруулах, мөр хөрвүүлэх (хөтөч дээр, цэвэр функцүүд) */

export type ImportFieldType = 'text' | 'money' | 'date' | 'int' | 'bool' | 'enum' | 'yearMonth';

export interface ImportField {
  key: string;
  /** Загварын толгойн нэр (баганыг автоматаар таарахад ашиглана) */
  label: string;
  type: ImportFieldType;
  /** Загварын жишээ мөрийн утга */
  example: string | number;
  /** type=enum: код → монгол нэр */
  options?: Record<string, string>;
  /** Заавал бөглөх эсэх — мөрийн schema-аас тодорхойлно */
  required: boolean;
}

type FieldDef = Omit<ImportField, 'required'>;

const f = (key: string, label: string, type: ImportFieldType, example: string | number, options?: Record<string, string>): FieldDef => ({
  key,
  label,
  type,
  example,
  options,
});

const DEFS: Record<DataImportKind, FieldDef[]> = {
  partners: [
    f('type', 'Төрөл', 'enum', 'Байгууллага', PartnerTypeLabel),
    f('name', 'Нэр', 'text', 'Монгол Трейд ХХК'),
    f('registrationNumber', 'Регистр', 'text', '5123456'),
    f('isVatPayer', 'НӨАТ төлөгч', 'bool', 'Тийм'),
    f('isCustomer', 'Худалдан авагч', 'bool', 'Тийм'),
    f('isSupplier', 'Нийлүүлэгч', 'bool', 'Үгүй'),
    f('phone', 'Утас', 'text', '99112233'),
    f('email', 'Имэйл', 'text', 'info@example.mn'),
    f('address', 'Хаяг', 'text', 'Улаанбаатар, СБД'),
    f('bankAccount', 'Банкны данс', 'text', '5012345678'),
  ],
  items: [
    f('code', 'Код', 'text', 'B-001'),
    f('name', 'Нэр', 'text', 'Цемент 50кг'),
    f('type', 'Төрөл', 'enum', 'Худалдааны бараа', ItemTypeLabel),
    f('unit', 'Хэмжих нэгж', 'text', 'ш'),
    f('barcode', 'Баркод', 'text', '4901234567894'),
    f('salesPrice', 'Борлуулах үнэ', 'money', 12500),
    f('inventoryAccountCode', 'Бараа материалын дансны код', 'text', '1504'),
  ],
  employees: [
    f('code', 'Код', 'text', 'A-001'),
    f('lastName', 'Овог', 'text', 'Бат'),
    f('firstName', 'Нэр', 'text', 'Болд'),
    f('registrationNumber', 'Регистр', 'text', 'УБ90010112'),
    f('position', 'Албан тушаал', 'text', 'Нягтлан бодогч'),
    f('branchName', 'Салбар', 'text', 'Төв салбар'),
    f('departmentName', 'Хэлтэс', 'text', 'Санхүү'),
    f('hireDate', 'Ажилд орсон огноо', 'date', '2024-01-15'),
    f('baseSalary', 'Үндсэн цалин', 'money', 1500000),
    f('insuredTypeCode', 'НДШ-ийн ангиллын код', 'text', '01001'),
    f('residency', 'Оршин суух статус', 'enum', 'Байнга оршин суугч', ResidencyLabel),
    f('taxpayerNumber', 'ТТД', 'text', ''),
    f('bankName', 'Банк', 'text', 'Хаан банк'),
    f('bankAccount', 'Банкны данс', 'text', '5012345678'),
    f('phone', 'Утас', 'text', '99112233'),
  ],
  fixed_assets: [
    f('code', 'Код', 'text', 'ҮХ-001'),
    f('name', 'Нэр', 'text', 'Оффисын компьютер'),
    f('categoryCode', 'Ангиллын код', 'text', 'COMP'),
    f('acquisitionDate', 'Олсон огноо', 'date', '2024-01-10'),
    f('inServiceDate', 'Ашиглалтад орсон огноо', 'date', '2024-01-15'),
    f('cost', 'Анхны өртөг', 'money', 2400000),
    f('salvageValue', 'Үлдэгдэл өртөг', 'money', 0),
    f('method', 'Элэгдлийн арга', 'enum', 'Шулуун шугамын арга', DepreciationMethodLabel),
    f('usefulLifeMonths', 'Ашиглах хугацаа (сар)', 'int', 36),
    f('taxUsefulLifeMonths', 'Татварын ашиглах хугацаа (сар)', 'int', 36),
    f('openingAccumulatedDepreciation', 'Эхний хуримтлагдсан элэгдэл', 'money', 0),
    f('openingTaxAccumulatedDepreciation', 'Татварын эхний хуримтлагдсан элэгдэл', 'money', 0),
    f('openingPeriod', 'Эхний үе (YYYY-MM)', 'yearMonth', '2026-01'),
    f('location', 'Байршил', 'text', 'Оффис'),
    f('responsiblePerson', 'Хариуцагч', 'text', 'Болд'),
  ],
  opening_balances: [
    f('accountCode', 'Дансны код', 'text', '1101'),
    f('partner', 'Харилцагч (регистр/код)', 'text', ''),
    f('debit', 'Дебит', 'money', 1000000),
    f('credit', 'Кредит', 'money', 0),
  ],
};

const SCHEMAS = {
  partners: PartnerImportRow,
  items: ItemImportRow,
  employees: EmployeeImportRow,
  fixed_assets: FixedAssetImportRow,
  opening_balances: OpeningBalanceImportRow,
} as const satisfies Record<DataImportKind, z.ZodObject>;

/** Талбар заавал эсэх: schema илгээгээгүй (undefined) утгыг хүлээж авахгүй бол заавал */
function buildFields(kind: DataImportKind): ImportField[] {
  const shape = SCHEMAS[kind].shape as Record<string, z.ZodType>;
  return DEFS[kind].map((d) => ({ ...d, required: !shape[d.key]?.safeParse(undefined).success }));
}

const FIELDS = Object.fromEntries(DataImportKind.options.map((k) => [k, buildFields(k)])) as Record<DataImportKind, ImportField[]>;

export const importFields = (kind: DataImportKind): ImportField[] => FIELDS[kind];

/** Kind → хамаарах багцын модуль (байхгүй бол бүх багцад орсон) */
export const IMPORT_KIND_MODULE: Partial<Record<DataImportKind, BillingModuleCode>> = {
  items: 'inventory',
  employees: 'payroll',
  fixed_assets: 'fixed_assets',
};

/** opening_balances: owner/chief_accountant; бусад: owner/chief_accountant/accountant */
export function canImportKind(role: CompanyRole | undefined, kind: DataImportKind): boolean {
  if (role === 'owner' || role === 'chief_accountant') return true;
  return role === 'accountant' && kind !== 'opening_balances';
}

/** Импорт хийсний дараах жагсаалтын хуудсууд */
export const IMPORT_KIND_LINKS: Record<DataImportKind, { to: string; label: string }[]> = {
  partners: [{ to: '/partners', label: 'Харилцагчийн жагсаалт' }],
  items: [{ to: '/inventory/items', label: 'Барааны жагсаалт' }],
  employees: [{ to: '/payroll/employees', label: 'Ажилтны жагсаалт' }],
  fixed_assets: [{ to: '/fixed-assets/assets', label: 'Хөрөнгийн жагсаалт' }],
  opening_balances: [
    { to: '/settings/opening-balances', label: 'Эхний үлдэгдэл' },
    { to: '/reports/trial-balance', label: 'Гүйлгээ баланс' },
  ],
};

/* ---------------- Загвар, баганы тохируулга ---------------- */

export const normalizeHeader = (s: unknown): string =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[\s\u00a0*]+/g, '');

/** Загварын толгой + нэг жишээ мөр */
export function templateRows(kind: DataImportKind): (string | number)[][] {
  const fields = importFields(kind);
  return [fields.map((x) => x.label), fields.map((x) => x.example)];
}

export const templateFileName = (kind: DataImportKind): string => `import_${kind}_template.xlsx`;

/** Загварын толгойн нэрээр (том/жижиг, хоосон зайнаас үл хамааран) автоматаар таарна */
export function autoMapColumns(kind: DataImportKind, headers: readonly RawCell[]): Record<string, number | null> {
  const norm = headers.map(normalizeHeader);
  const used = new Set<number>();
  const out: Record<string, number | null> = {};
  for (const fld of importFields(kind)) {
    const targets = [normalizeHeader(fld.label), normalizeHeader(fld.key)];
    const idx = norm.findIndex((h, i) => h !== '' && !used.has(i) && targets.includes(h));
    out[fld.key] = idx >= 0 ? idx : null;
    if (idx >= 0) used.add(idx);
  }
  return out;
}

export const missingRequiredFields = (kind: DataImportKind, mapping: Record<string, number | null>): ImportField[] =>
  importFields(kind).filter((x) => x.required && (mapping[x.key] === null || mapping[x.key] === undefined));

/* ---------------- Нүд хөрвүүлэлт ---------------- */

const isEmpty = (c: RawCell): boolean => c === null || c === undefined || (typeof c === 'string' && c.trim() === '');

const pad2 = (n: number) => String(n).padStart(2, '0');
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);

/** Excel сериал дугаар → YYYY-MM-DD (цагийн бүс огт ордоггүй) */
export function serialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;
  return new Date(EXCEL_EPOCH + Math.floor(serial) * 86400000).toISOString().slice(0, 10);
}

export function toIsoDateCell(c: RawCell): { value?: string; error?: string } {
  if (c instanceof Date) {
    if (Number.isNaN(c.getTime())) return { error: 'Огноо буруу байна' };
    return { value: `${c.getFullYear()}-${pad2(c.getMonth() + 1)}-${pad2(c.getDate())}` };
  }
  if (typeof c === 'number') {
    const iso = serialToIso(c);
    return iso ? { value: iso } : { error: 'Огноо буруу байна' };
  }
  const s = String(c).trim();
  const m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[ T].*)?$/.exec(s);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d) return { value: `${y}-${pad2(mo)}-${pad2(d)}` };
    return { error: 'Огноо буруу байна' };
  }
  if (/^\d+(\.\d+)?$/.test(s)) {
    const iso = serialToIso(Number(s));
    if (iso) return { value: iso };
  }
  return { error: 'Огноо YYYY-MM-DD форматтай байна' };
}

/** Мөнгөн дүн → "1234.50" (float биш, Decimal-аар). Хөрвүүлэх боломжгүй бол түүхий утгыг үлдээж schema унагана */
export function toMoneyCell(c: RawCell): string {
  if (typeof c === 'number') return Number.isFinite(c) ? new Decimal(c).toFixed(2) : String(c);
  const s = String(c).replace(/[\s\u00a0,]/g, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? new Decimal(s).toFixed(2) : String(c).trim();
}

const TRUE_WORDS = new Set(['тийм', '1', 'true', 'yes', 'y', 'за']);
const FALSE_WORDS = new Set(['үгүй', '0', 'false', 'no', 'n']);

export function toBoolCell(c: RawCell): boolean | null {
  if (typeof c === 'boolean') return c;
  const s = normalizeHeader(c);
  if (TRUE_WORDS.has(s)) return true;
  if (FALSE_WORDS.has(s)) return false;
  return null;
}

export function toEnumCell(c: RawCell, options: Record<string, string>): string | null {
  const s = normalizeHeader(c);
  for (const [code, label] of Object.entries(options)) {
    if (s === normalizeHeader(code) || s === normalizeHeader(label)) return code;
  }
  return null;
}

const textOf = (c: RawCell): string => {
  if (c instanceof Date) return toIsoDateCell(c).value ?? '';
  if (typeof c === 'number') return Number.isInteger(c) ? String(c) : new Decimal(c).toString();
  return String(c).trim();
};

type Converted = { value: unknown } | { error: string };

function convertCell(fld: ImportField, c: RawCell): Converted {
  switch (fld.type) {
    case 'text':
      return { value: textOf(c) };
    case 'money':
      return { value: toMoneyCell(c) };
    case 'date': {
      const r = toIsoDateCell(c);
      return r.value !== undefined ? { value: r.value } : { error: r.error ?? 'Огноо буруу байна' };
    }
    case 'yearMonth': {
      if (typeof c === 'string' && /^\d{4}[-./]\d{1,2}$/.test(c.trim())) {
        const [y, m] = c.trim().split(/[-./]/);
        return { value: `${y}-${pad2(Number(m))}` };
      }
      const r = toIsoDateCell(c);
      return r.value !== undefined ? { value: r.value.slice(0, 7) } : { error: 'Үе YYYY-MM форматтай байна' };
    }
    case 'int': {
      const n = typeof c === 'number' ? c : Number(String(c).replace(/[\s\u00a0,]/g, ''));
      return Number.isFinite(n) ? { value: n } : { error: 'Бүхэл тоо оруулна уу' };
    }
    case 'bool': {
      const b = toBoolCell(c);
      return b === null ? { error: 'Тийм эсвэл Үгүй гэж оруулна уу' } : { value: b };
    }
    case 'enum': {
      const code = toEnumCell(c, fld.options ?? {});
      return code === null ? { error: `Зөвшөөрөгдөх утга: ${Object.values(fld.options ?? {}).join(', ')}` } : { value: code };
    }
  }
}

export interface ConvertResult {
  /** API руу илгээх мөрүүд (schema-аар цэвэрлэсэн; алдаатай мөр нь хөрвүүлсэн хэвээр) */
  rows: Record<string, unknown>[];
  /** rows[i]-ийн Excel/файл дахь мөрийн дугаар (1-ээс) */
  sourceRows: number[];
  /** `row` = rows-ийн индекс + 1 (гэрээтэй ижил) */
  errors: DataImportError[];
}

/**
 * raw[0..headerRows-1] толгой мөр(үүд). mapping: талбар → баганын индекс (null = тохируулаагүй).
 * Бүрэн хоосон мөрийг алгасна (Excel-ийн мөрийн дугаар хадгалагдана).
 */
export function convertRows(kind: DataImportKind, raw: readonly RawRow[], mapping: Record<string, number | null>, headerRows = 1): ConvertResult {
  const fields = importFields(kind);
  const schema = SCHEMAS[kind] as z.ZodType;
  const rows: Record<string, unknown>[] = [];
  const sourceRows: number[] = [];
  const errors: DataImportError[] = [];

  for (let r = headerRows; r < raw.length; r++) {
    const cells = raw[r] ?? [];
    const mapped = fields.map((fld) => {
      const col = mapping[fld.key];
      return col === null || col === undefined ? undefined : cells[col];
    });
    if (mapped.every((c) => c === undefined || isEmpty(c))) continue;

    const rowNo = rows.length + 1;
    const input: Record<string, unknown> = {};
    const bad = new Set<string>();
    const push = (field: string, message: string) => {
      bad.add(field);
      errors.push({ row: rowNo, field, message });
    };
    fields.forEach((fld, i) => {
      const cell = mapped[i];
      if (cell === undefined || isEmpty(cell)) {
        if (fld.required) push(fld.key, 'Заавал бөглөнө');
        return;
      }
      const c = convertCell(fld, cell);
      if ('error' in c) push(fld.key, c.error);
      else input[fld.key] = c.value;
    });

    const parsed = schema.safeParse(input);
    if (parsed.success) {
      rows.push(parsed.data as Record<string, unknown>);
    } else {
      for (const issue of parsed.error.issues) {
        const field = typeof issue.path[0] === 'string' ? issue.path[0] : null;
        if (field && bad.has(field)) continue;
        errors.push({ row: rowNo, field, message: issue.message });
        if (field) bad.add(field);
      }
      rows.push(input);
    }
    sourceRows.push(r + 1);
  }
  return { rows, sourceRows, errors };
}

/* ---------------- Алдаа нэгтгэх, харуулах ---------------- */

export interface DisplayImportError {
  /** Файл дахь (Excel) мөрийн дугаар; null = нийт/мөрөөс үл хамаарах */
  excelRow: number | null;
  field: string | null;
  fieldLabel: string | null;
  message: string;
  source: 'client' | 'server';
}

/** Excel мөр = илгээсэн массивын индекс + толгой мөрийн offset (sourceRows байвал түүгээр) */
export function excelRowNumber(row: number, headerRows: number, sourceRows?: readonly number[]): number | null {
  if (row < 1) return null;
  return sourceRows?.[row - 1] ?? row + headerRows;
}

export function mergeImportErrors(
  kind: DataImportKind,
  client: readonly DataImportError[],
  server: readonly DataImportError[],
  headerRows = 1,
  sourceRows?: readonly number[],
): DisplayImportError[] {
  const labels = new Map(importFields(kind).map((x) => [x.key, x.label]));
  const seen = new Set<string>();
  const out: DisplayImportError[] = [];
  const add = (list: readonly DataImportError[], source: 'client' | 'server') => {
    for (const e of list) {
      const key = `${e.row}|${e.field ?? ''}|${e.message}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        excelRow: excelRowNumber(e.row, headerRows, sourceRows),
        field: e.field,
        fieldLabel: e.field ? (labels.get(e.field) ?? e.field) : null,
        message: e.message,
        source,
      });
    }
  };
  add(client, 'client');
  add(server, 'server');
  return out.sort((a, b) => (a.excelRow ?? 0) - (b.excelRow ?? 0));
}

/** 400 хариуны body нь DataImportResult (kind + errors) бол түүнийг буцаана, эс бөгөөс null (ерөнхий алдаа) */
export function importResultFromError(err: unknown): DataImportResult | null {
  if (!(err instanceof ApiRequestError) || err.status !== 400) return null;
  const body = err.body as { kind?: unknown; errors?: unknown } | undefined;
  if (!body || typeof body !== 'object' || typeof body.kind !== 'string' || !Array.isArray(body.errors)) return null;
  const r = DataImportResult.safeParse(body);
  return r.success ? r.data : null;
}

/** opening_balances: Дт/Кт нийлбэр (клиент талд) */
export function openingTotals(rows: readonly Record<string, unknown>[]): { debit: string; credit: string } {
  let debit = new Decimal(0);
  let credit = new Decimal(0);
  for (const r of rows) {
    if (typeof r.debit === 'string' && /^-?\d+(\.\d+)?$/.test(r.debit)) debit = debit.plus(r.debit);
    if (typeof r.credit === 'string' && /^-?\d+(\.\d+)?$/.test(r.credit)) credit = credit.plus(r.credit);
  }
  return { debit: debit.toFixed(2), credit: credit.toFixed(2) };
}

/* ---------------- Файл унших, загвар татах (SheetJS lazy) ---------------- */

/** Файлыг мөрүүд болгон уншина. Хоосон мөрийг хадгална (Excel-ийн мөрийн дугаар таарахын тулд) */
export async function readImportFile(file: File): Promise<RawRow[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv')) return parseCsv(await file.text());
  if (!name.endsWith('.xlsx') && !name.endsWith('.xls')) throw new Error('Дэмжигдэхгүй файл. .xlsx, .xls эсвэл .csv оруулна уу');
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
  const sheetName = wb.SheetNames[0];
  const sheet = sheetName ? wb.Sheets[sheetName] : undefined;
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json<RawCell[]>(sheet, { header: 1, raw: true, defval: null, blankrows: true, range: 0 });
}

export async function downloadImportTemplate(kind: DataImportKind): Promise<void> {
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.aoa_to_sheet(templateRows(kind));
  ws['!cols'] = importFields(kind).map((x) => ({ wch: Math.max(14, x.label.length + 2) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Импорт');
  XLSX.writeFile(wb, templateFileName(kind));
}
