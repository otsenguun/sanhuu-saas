import type { CellObject, ColInfo, WorkSheet } from 'xlsx';

export type ExportColType = 'text' | 'money' | 'quantity' | 'date' | 'percent';

export interface ExportColumn {
  header: string;
  key: string;
  type?: ExportColType;
  /** Багануудын өргөн (тэмдэгтээр) */
  width?: number;
}

export interface ExportRow {
  values: Record<string, unknown>;
  /** Модон бүтцийн шатлал (эхний текст баганыг догол оруулна) */
  level?: number;
}

export interface ExportTable {
  title: string;
  companyName?: string;
  /** Хугацаа / огнооны мөр */
  period?: string;
  columns: ExportColumn[];
  rows: ExportRow[];
  /** Нийт дүнгийн мөрүүд */
  totals?: Record<string, unknown>[];
  /** Файлын нэрэнд орох огноо/хугацаа, жишээ нь ['2026-01-01','2026-12-31'] */
  fileSuffix?: string[];
  exportedAt?: Date;
}

export const FORMATS: Record<ExportColType, string | undefined> = {
  text: undefined,
  money: '#,##0.00',
  quantity: '#,##0.####',
  date: 'yyyy-mm-dd',
  percent: '0.00"%"',
};

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})/;

/** Огноог Excel-ийн сериал дугаар болгоно (цагийн бүс огт ордоггүй) */
export function isoToSerial(iso: string): number | null {
  const m = ISO_RE.exec(iso);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Math.round((ms - Date.UTC(1899, 11, 30)) / 86400000);
}

export function toCell(value: unknown, type: ExportColType = 'text'): CellObject | null {
  if (value === null || value === undefined || value === '') return null;
  if (type === 'text') return { t: 's', v: String(value) };
  if (type === 'date') {
    const serial = value instanceof Date ? isoToSerial(value.toISOString()) : isoToSerial(String(value));
    return serial === null ? { t: 's', v: String(value) } : { t: 'n', v: serial, z: FORMATS.date };
  }
  const n = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
  if (!Number.isFinite(n)) return { t: 's', v: String(value) };
  return { t: 'n', v: n, z: FORMATS[type] };
}

function colLetter(i: number): string {
  let s = '';
  for (let n = i; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + (n % 26)) + s;
  return s;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const formatStamp = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

export interface BuiltSheet {
  sheet: WorkSheet;
  /** Хүснэгтийн толгой мөрийн индекс (0-ээс) */
  headerRow: number;
}

/** Тайлбарыг (файл бичихгүйгээр) sheet-ийн нүднүүд болгон хөрвүүлнэ */
export function buildSheet(t: ExportTable): BuiltSheet {
  const ws: WorkSheet = {};
  const put = (r: number, c: number, cell: CellObject | null) => {
    if (cell) ws[`${colLetter(c)}${r + 1}`] = cell;
  };
  let r = 0;
  if (t.companyName) put(r++, 0, { t: 's', v: t.companyName });
  put(r++, 0, { t: 's', v: t.title });
  if (t.period) put(r++, 0, { t: 's', v: t.period });
  put(r++, 0, { t: 's', v: `Экспортолсон: ${formatStamp(t.exportedAt ?? new Date())}` });
  r++;
  const headerRow = r;
  t.columns.forEach((c, i) => put(r, i, { t: 's', v: c.header }));
  r++;
  const firstText = t.columns.findIndex((c) => (c.type ?? 'text') === 'text');
  const writeRow = (values: Record<string, unknown>, level = 0) => {
    t.columns.forEach((c, i) => {
      const cell = toCell(values[c.key], c.type);
      if (cell && i === firstText && level > 0) cell.s = { alignment: { indent: level } };
      put(r, i, cell);
    });
    r++;
  };
  for (const row of t.rows) writeRow(row.values, row.level);
  for (const tot of t.totals ?? []) writeRow(tot);
  ws['!ref'] = `A1:${colLetter(Math.max(t.columns.length - 1, 0))}${r}`;
  ws['!cols'] = t.columns.map<ColInfo>((c) => ({ wch: c.width ?? ((c.type ?? 'text') === 'text' ? 30 : (c.type === 'date' ? 12 : 16)) }));
  return { sheet: ws, headerRow };
}

const safe = (s: string) => s.trim().replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '_');

export function exportFileName(t: Pick<ExportTable, 'title' | 'fileSuffix'>): string {
  return [safe(t.title), ...(t.fileSuffix ?? []).filter(Boolean).map(safe)].join('_') + '.xlsx';
}

/** .xlsx файл үүсгэж хөтчөөр татуулна (SheetJS-г зөвхөн энд ачаална) */
export async function exportToXlsx(t: ExportTable): Promise<void> {
  const XLSX = await import('xlsx');
  const { sheet } = buildSheet(t);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, safe(t.title).slice(0, 31) || 'Sheet1');
  XLSX.writeFile(wb, exportFileName(t), { cellStyles: true });
}
