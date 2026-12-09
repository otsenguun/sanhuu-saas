import Decimal from 'decimal.js';
import { computeLineAmount } from './inventory';

/** Excel-ээс буулгасан мөрийн задлалт (код, тоо, нэгж өртөг) */

export type PasteItem = { id: string; code: string };
export type PasteRow = { line: number; code: string; itemId: string; quantity: string; unitCost: string };
export type PasteError = { line: number; code: string; message: string };
export type PasteResult = { rows: PasteRow[]; errors: PasteError[] };

/**
 * Тоог цэвэрлэнэ: хоосон зай/nbsp хасна. Таслал ба цэг хоёулаа байвал сүүлийнх нь аравтын, нөгөө нь мянгатын.
 * Зөвхөн таслал: олон таслал эсвэл яг 3 цифрийн бүлэг (1,500 / 1,234,567) → мянгатын; бусад нь аравтын таслал (1,5).
 */
export function normalizeNumber(raw: string): string | null {
  let s = raw.replace(/[\s\u00a0']/g, '');
  if (s === '') return null;
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? '.' : ',';
    const grp = dec === '.' ? ',' : '.';
    s = s.split(grp).join('').replace(dec, '.');
  } else if (lastComma >= 0) {
    const thousands = /^\d{1,3}(,\d{3})+$/.test(s);
    s = thousands ? s.replace(/,/g, '') : s.replace(',', '.');
  }
  return /^\d+(\.\d+)?$/.test(s) ? s : null;
}

function splitLine(line: string): string[] {
  if (line.includes('\t')) return line.split('\t');
  if (line.includes(';')) return line.split(';');
  if (line.includes(',')) {
    const parts = line.split(',');
    // "КОД,1,5,100" шиг тодорхойгүй бол 3 хэсэгт л зөвшөөрнө
    return parts;
  }
  return line.trim().split(/\s{2,}|\s/);
}

const decimals = (s: string): number => (s.split('.')[1] ?? '').length;

export function parseOpeningPaste(text: string, items: PasteItem[]): PasteResult {
  const byCode = new Map(items.map((i) => [i.code.trim().toLowerCase(), i.id]));
  const rows: PasteRow[] = [];
  const errors: PasteError[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);
  let first = true;
  lines.forEach((raw, idx) => {
    if (raw.trim() === '') return;
    const line = idx + 1;
    const cells = splitLine(raw).map((c) => c.trim());
    const code = cells[0] ?? '';
    const isFirst = first;
    first = false;
    const qty = cells.length >= 2 ? normalizeNumber(cells[1]) : null;
    // Толгой мөр: эхний мөрийн тоо багана тоо биш бол алгасна
    if (isFirst && qty === null) return;
    if (cells.length < 3) {
      errors.push({ line, code, message: 'Гурван багана (код, тоо, нэгж өртөг) байх ёстой' });
      return;
    }
    const cost = normalizeNumber(cells[2]);
    const itemId = byCode.get(code.toLowerCase());
    if (!code || !itemId) {
      errors.push({ line, code, message: `«${code}» кодтой бараа олдсонгүй` });
      return;
    }
    if (qty === null || new Decimal(qty).lte(0) || decimals(qty) > 4) {
      errors.push({ line, code, message: 'Тоо хэмжээ буруу (0-ээс их, 4 хүртэл орон)' });
      return;
    }
    if (cost === null || decimals(cost) > 6) {
      errors.push({ line, code, message: 'Нэгж өртөг буруу (0 буюу түүнээс их, 6 хүртэл орон)' });
      return;
    }
    if (seen.has(itemId)) {
      errors.push({ line, code, message: `«${code}» код давхардсан байна` });
      return;
    }
    seen.add(itemId);
    rows.push({ line, code, itemId, quantity: qty, unitCost: cost });
  });
  return { rows, errors };
}

export type OpeningLineDraft = { key: string; itemId: string; quantity: string; unitCost: string };

/** Буулгасан мөрүүдийг хүснэгтэд нэгтгэнэ: ижил бараа байвал дарна, хоосон мөрүүдийг хасна. */
export function mergeOpeningRows(lines: OpeningLineDraft[], rows: PasteRow[], newKey: () => string): OpeningLineDraft[] {
  const out = lines.filter((l) => l.itemId !== '' || l.quantity !== '' || l.unitCost !== '').map((l) => ({ ...l }));
  for (const r of rows) {
    const ex = out.find((l) => l.itemId === r.itemId);
    if (ex) {
      ex.quantity = r.quantity;
      ex.unitCost = r.unitCost;
    } else out.push({ key: newKey(), itemId: r.itemId, quantity: r.quantity, unitCost: r.unitCost });
  }
  return out;
}

export const openingLineAmount = (l: Pick<OpeningLineDraft, 'quantity' | 'unitCost'>): string | null => computeLineAmount(l.quantity, l.unitCost);

export function openingTotal(lines: Pick<OpeningLineDraft, 'quantity' | 'unitCost'>[]): string {
  return lines.reduce((a, l) => a.plus(openingLineAmount(l) ?? 0), new Decimal(0)).toFixed(2);
}

/** Анхдагч огноо: санхүүгийн эхний үлдэгдлийн огноо, байхгүй бол өмнөх оны 12-р сарын 31 */
/**
 * Санхүүгийн эхний үлдэгдлийн огноо (ихэвчлэн тайлант жилийн 1-ний өдөр — өмнөх оны эцсийн үлдэгдлийг илэрхийлнэ).
 * Байхгүй бол тухайн оны 1-р сарын 1 (шинэ компанид өмнөх оны тайлант үе байдаггүй).
 */
export function defaultOpeningDate(ledgerOpeningDate: string | null, todayIso: string): string {
  return ledgerOpeningDate ?? `${todayIso.slice(0, 4)}-01-01`;
}
