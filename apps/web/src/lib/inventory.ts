import Decimal from 'decimal.js';
import {
  InventoryDocumentInput,
  SIGNED_QUANTITY_REGEX as QUANTITY_REGEX,
  formatMoney,
  type InventoryDocument,
  type InventoryDocumentType,
} from '@sanhuu/shared';

const UNIT_COST_REGEX = /^\d{1,15}(\.\d{1,6})?$/;

/** Тоо хэмжээг 4 хүртэл оронтой, төгсгөлийн 0-гүй, мянгатын таслалтай харуулна: "1,234.5" */
export function formatQty(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  let d: Decimal;
  try {
    d = new Decimal(value);
  } catch {
    return value;
  }
  const fixed = d.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed();
  const [int, frac] = fixed.split('.');
  const withCommas = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return frac ? `${withCommas}.${frac}` : withCommas;
}

/** Нэгж өртөг (6 хүртэл орон): "12.5", "0.333333" */
export function formatUnitCost(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const d = new Decimal(value);
  const fixed = d.toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed();
  const [int, frac] = fixed.split('.');
  const withCommas = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const f = frac ? frac.padEnd(2, '0') : '00';
  return `${withCommas}.${f}`;
}

/** Хэрэглэгчийн бичиж буй тоо хэмжээг цэвэрлэнэ (4 хүртэл орон). Буруу бол null. */
export function sanitizeQtyInput(raw: string): string | null {
  const s = raw.replace(/[\s,]/g, '');
  return /^\d{0,15}(\.\d{0,4})?$/.test(s) ? s : null;
}

/** Нэгж өртөг (6 хүртэл орон) */
export function sanitizeUnitCostInput(raw: string): string | null {
  const s = raw.replace(/[\s,]/g, '');
  return /^\d{0,15}(\.\d{0,6})?$/.test(s) ? s : null;
}

const toDecimal = (raw: string): Decimal | null => {
  const s = raw.trim();
  if (s === '' || s === '.') return null;
  try {
    const d = new Decimal(s);
    return d.isFinite() ? d : null;
  } catch {
    return null;
  }
};

/** round2(тоо × нэгж өртөг), half-up. Оролт дутуу/буруу бол null. */
export function computeLineAmount(quantity: string, unitCost: string): string | null {
  const q = toDecimal(quantity);
  const c = toDecimal(unitCost);
  if (!q || !c) return null;
  return q.times(c).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

/** Орлогын мөрүүдийн нийт дүн */
export function sumLineAmounts(lines: Pick<InvLineDraft, 'quantity' | 'unitCost'>[]): string {
  return lines
    .reduce((acc, l) => acc.plus(computeLineAmount(l.quantity, l.unitCost) ?? 0), new Decimal(0))
    .toFixed(2);
}

export const DOC_TYPES_WITH_COUNTER: InventoryDocumentType[] = ['receipt', 'issue'];

/* ---------------- Баримтын маягт ---------------- */

export type InvLineDraft = {
  key: string;
  itemId: string;
  quantity: string;
  unitCost: string;
  countedQuantity: string;
  description: string;
};

export type InvDocDraft = {
  type: InventoryDocumentType;
  date: string;
  warehouseId: string;
  toWarehouseId: string;
  partnerId: string;
  partnerLabel: string;
  counterAccountId: string;
  description: string;
  lines: InvLineDraft[];
};

let lineSeq = 0;
export const newLineKey = (): string => `l${++lineSeq}`;
export const emptyLine = (): InvLineDraft => ({ key: newLineKey(), itemId: '', quantity: '', unitCost: '', countedQuantity: '', description: '' });

export function draftFromDocument(
  doc: InventoryDocument | null,
  defaults: { type: InventoryDocumentType; date: string; warehouseId: string; counterAccountId?: string },
): InvDocDraft {
  if (!doc) {
    return {
      type: defaults.type,
      date: defaults.date,
      warehouseId: defaults.warehouseId,
      toWarehouseId: '',
      partnerId: '',
      partnerLabel: '',
      counterAccountId: defaults.counterAccountId ?? '',
      description: '',
      lines: [emptyLine()],
    };
  }
  return {
    type: doc.type,
    date: doc.date,
    warehouseId: doc.warehouse.id,
    toWarehouseId: doc.toWarehouse?.id ?? '',
    partnerId: doc.partner?.id ?? '',
    partnerLabel: doc.partner?.name ?? '',
    counterAccountId: doc.counterAccount?.id ?? '',
    description: doc.description,
    lines: doc.lines.map((l) => ({
      key: newLineKey(),
      itemId: l.itemId,
      quantity: doc.type === 'adjustment' ? '' : l.quantity,
      unitCost: doc.type === 'receipt' || (doc.type === 'adjustment' && l.unitCost) ? (l.unitCost ?? '') : '',
      countedQuantity: l.countedQuantity ?? '',
      description: l.description ?? '',
    })),
  };
}

/** Маягтын төрөл солигдоход тухайн төрөлд хамааралгүй талбарыг цэвэрлэнэ */
export function changeDocType(draft: InvDocDraft, type: InventoryDocumentType, counterDefault?: string): InvDocDraft {
  return {
    ...draft,
    type,
    toWarehouseId: type === 'transfer' ? draft.toWarehouseId : '',
    partnerId: type === 'receipt' ? draft.partnerId : '',
    partnerLabel: type === 'receipt' ? draft.partnerLabel : '',
    counterAccountId: DOC_TYPES_WITH_COUNTER.includes(type) ? (draft.type === type ? draft.counterAccountId : (counterDefault ?? '')) : '',
    lines: draft.lines.map((l) => ({ ...l, quantity: type === 'adjustment' ? '' : l.quantity })),
  };
}

/** Маягт → API оролт (zod-оор шалгахаас өмнөх хэлбэр). Төрөл бүрт хамааралгүй талбарыг null/'0' болгоно. */
export function toInventoryDocumentInput(d: InvDocDraft): Record<string, unknown> {
  const type = d.type;
  return {
    type,
    date: d.date,
    warehouseId: d.warehouseId,
    toWarehouseId: type === 'transfer' ? d.toWarehouseId || null : null,
    partnerId: type === 'receipt' ? d.partnerId || null : null,
    counterAccountId: DOC_TYPES_WITH_COUNTER.includes(type) ? d.counterAccountId || null : null,
    description: d.description.trim(),
    lines: d.lines.map((l) => ({
      itemId: l.itemId,
      quantity: type === 'adjustment' ? '0' : l.quantity,
      unitCost: type === 'receipt' || type === 'adjustment' ? l.unitCost.trim() || null : null,
      countedQuantity: type === 'adjustment' ? l.countedQuantity || null : null,
      description: l.description.trim() || null,
    })),
  };
}

export type InvDraftErrors = {
  header: Partial<Record<'date' | 'warehouseId' | 'toWarehouseId' | 'counterAccountId' | 'lines', string>>;
  lines: Record<number, Partial<Record<'itemId' | 'quantity' | 'unitCost' | 'countedQuantity', string>>>;
};

/** Маягтын шалгалт (Монгол мессеж). Алдаагүй бол header, lines хоосон. */
export function validateInventoryDraft(d: InvDocDraft): InvDraftErrors {
  const header: InvDraftErrors['header'] = {};
  const lines: InvDraftErrors['lines'] = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) header.date = 'Огноо буруу байна';
  if (!d.warehouseId) header.warehouseId = 'Агуулах сонгоно уу';
  if (d.type === 'transfer') {
    if (!d.toWarehouseId) header.toWarehouseId = 'Хүлээн авах агуулах сонгоно уу';
    else if (d.toWarehouseId === d.warehouseId) header.toWarehouseId = 'Хүлээн авах өөр агуулах сонгоно уу';
  }
  if (DOC_TYPES_WITH_COUNTER.includes(d.type) && !d.counterAccountId) header.counterAccountId = 'Харьцсан данс сонгоно уу';
  if (d.lines.length === 0) header.lines = 'Хамгийн багадаа нэг мөр оруулна уу';
  d.lines.forEach((l, i) => {
    const e: InvDraftErrors['lines'][number] = {};
    if (!l.itemId) e.itemId = 'Бараа сонгоно уу';
    if (d.type === 'adjustment') {
      if (!QUANTITY_REGEX.test(l.countedQuantity) || Number(l.countedQuantity) < 0) e.countedQuantity = 'Тоолсон тоо оруулна уу';
      if (l.unitCost.trim() && !UNIT_COST_REGEX.test(l.unitCost.trim())) e.unitCost = 'Нэгж өртөг буруу';
    } else {
      if (!QUANTITY_REGEX.test(l.quantity) || !(Number(l.quantity) > 0)) e.quantity = 'Тоо хэмжээ 0-ээс их байна';
      if (d.type === 'receipt' && !UNIT_COST_REGEX.test(l.unitCost.trim())) e.unitCost = 'Нэгж өртөг оруулна уу';
    }
    if (Object.keys(e).length) lines[i] = e;
  });
  return { header, lines };
}

export const isDraftValid = (e: InvDraftErrors): boolean => Object.keys(e.header).length === 0 && Object.keys(e.lines).length === 0;

/** Zod-оор баталгаажуулж, алдааны мессежүүдийг буцаана */
export function parseInventoryInput(d: InvDocDraft): { ok: true; data: InventoryDocumentInput } | { ok: false; message: string } {
  const r = InventoryDocumentInput.safeParse(toInventoryDocumentInput(d));
  if (r.success) return { ok: true, data: r.data };
  return { ok: false, message: [...new Set(r.error.issues.map((i) => i.message))].join('\n') };
}

export const money = (v: string | null | undefined): string => (v === null || v === undefined ? '' : formatMoney(v));
