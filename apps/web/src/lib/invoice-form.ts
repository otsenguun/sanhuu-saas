import Decimal from 'decimal.js';
import { PurchaseInvoiceInput, SalesInvoiceInput, type Account, type Invoice, type InvoiceKind, type VatTreatment } from '@sanhuu/shared';
import type { InvoiceInput } from '@/api/client';
import { computeLines } from './invoice-calc';
import { isPostableAccount } from './account-tree';
import { isValidIsoDate } from './dates';
import { parseMoneyInput } from './money-input';

export type InvoiceDraftLine = {
  key: string;
  description: string;
  accountId: string;
  quantity: string;
  unitPrice: string;
  vatTreatment: VatTreatment;
  /** Бараа материал (хоосон = бараагүй мөр) */
  itemId: string;
};

export type InvoiceDraft = {
  partnerId: string;
  partnerName: string;
  date: string;
  dueDate: string;
  reference: string;
  supplierInvoiceNumber: string;
  description: string;
  /** Бараатай мөр байвал заавал */
  warehouseId: string;
  lines: InvoiceDraftLine[];
};

let keySeq = 0;
export const newInvoiceLineKey = (): string => `il${Date.now().toString(36)}${(keySeq++).toString(36)}`;

export const emptyInvoiceLine = (patch: Partial<InvoiceDraftLine> = {}): InvoiceDraftLine => ({
  key: newInvoiceLineKey(),
  description: '',
  accountId: '',
  quantity: '1',
  unitPrice: '',
  vatTreatment: 'standard',
  itemId: '',
  ...patch,
});

export function draftFromInvoice(inv: Invoice | null, defaults: Partial<InvoiceDraft> = {}): InvoiceDraft {
  if (!inv) {
    return {
      partnerId: '',
      partnerName: '',
      date: '',
      dueDate: '',
      reference: '',
      supplierInvoiceNumber: '',
      description: '',
      warehouseId: '',
      lines: [emptyInvoiceLine()],
      ...defaults,
    };
  }
  return {
    partnerId: inv.partnerId,
    partnerName: inv.partnerName,
    date: inv.date,
    dueDate: inv.dueDate,
    reference: inv.reference ?? '',
    supplierInvoiceNumber: inv.supplierInvoiceNumber ?? '',
    description: inv.description ?? '',
    warehouseId: inv.warehouse?.id ?? '',
    lines: inv.lines.map((l) =>
      emptyInvoiceLine({
        description: l.description,
        accountId: l.accountId,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        vatTreatment: l.vatTreatment,
        itemId: l.item?.id ?? '',
      }),
    ),
  };
}

export const isBlankInvoiceLine = (l: InvoiceDraftLine): boolean =>
  !l.description.trim() && !l.itemId && !l.accountId && !l.unitPrice.trim() && (l.quantity.trim() === '' || l.quantity === '1');

/** Тоо хэмжээ: 15 хүртэл бүхэл, 4 хүртэл аравтын орон. Буруу бол null */
export function sanitizeQuantity(raw: string): string | null {
  const s = raw.replace(/[\s,]/g, '');
  if (s === '') return '';
  return /^\d{0,15}(\.\d{0,4})?$/.test(s) ? s : null;
}

const safeQty = (q: string): string => {
  const s = q.trim();
  return s === '' || s === '.' ? '0' : s.endsWith('.') ? s.slice(0, -1) : s;
};

/** Мөр бүрийн цэвэр/НӨАТ/нийт (шууд харуулахад) — contract-ын тооцоотой ижил */
export function computeDraftTotals(lines: InvoiceDraftLine[], standardRate: string | null) {
  const calc = computeLines(
    lines.map((l) => ({
      quantity: safeQty(l.quantity),
      unitPrice: parseMoneyInput(l.unitPrice).toFixed(2),
      vatTreatment: l.vatTreatment,
    })),
    standardRate,
  );
  return calc;
}

export type InvoiceDraftErrors = {
  partnerId?: string;
  date?: string;
  dueDate?: string;
  warehouseId?: string;
  lines?: string;
  /** key → талбар → алдаа */
  line: Record<string, Partial<Record<'description' | 'accountId' | 'quantity' | 'unitPrice' | 'vatTreatment', string>>>;
};

export const invoiceAccountOptions = (accounts: Account[], kind: InvoiceKind): Account[] =>
  accounts.filter((a) => isPostableAccount(a) && (kind === 'sales' ? a.type === 'revenue' : a.type === 'expense' || a.type === 'asset'));

export function validateInvoiceDraft(draft: InvoiceDraft, kind: InvoiceKind, accounts: Account[], isVatPayer: boolean): InvoiceDraftErrors {
  const errors: InvoiceDraftErrors = { line: {} };
  if (!draft.partnerId) errors.partnerId = kind === 'sales' ? 'Худалдан авагч сонгоно уу' : 'Нийлүүлэгч сонгоно уу';
  if (!isValidIsoDate(draft.date)) errors.date = 'Огноо буруу байна';
  if (draft.dueDate && !isValidIsoDate(draft.dueDate)) errors.dueDate = 'Огноо буруу байна';
  else if (draft.dueDate && isValidIsoDate(draft.date) && draft.dueDate < draft.date) errors.dueDate = 'Төлөх хугацаа огнооноос өмнө байж болохгүй';
  if (!draft.warehouseId && draft.lines.some((l) => l.itemId && !isBlankInvoiceLine(l))) errors.warehouseId = 'Бараатай мөр байгаа тул агуулах сонгоно уу';
  const options = new Set(invoiceAccountOptions(accounts, kind).map((a) => a.id));
  const lines = draft.lines.filter((l) => !isBlankInvoiceLine(l));
  if (lines.length === 0) errors.lines = 'Хамгийн багадаа 1 мөр бөглөнө үү';
  for (const l of lines) {
    const e: InvoiceDraftErrors['line'][string] = {};
    if (!l.description.trim()) e.description = 'Тайлбар оруулна уу';
    // Худалдан авалтын бараатай мөрийн дансыг сервер барааны данснаас авна
    if (kind === 'purchase' && l.itemId) {
      /* данс шаардахгүй */
    } else if (!l.accountId) e.accountId = 'Данс сонгоно';
    else if (!options.has(l.accountId)) e.accountId = kind === 'sales' ? 'Орлогын данс сонгоно' : 'Зардал/хөрөнгийн данс сонгоно';
    const q = safeQty(l.quantity);
    if (!/^\d{1,15}(\.\d{1,4})?$/.test(q) || new Decimal(q).lte(0)) e.quantity = 'Тоо > 0';
    if (parseMoneyInput(l.unitPrice).lte(0)) e.unitPrice = 'Үнэ > 0';
    if (!isVatPayer && l.vatTreatment !== 'none') e.vatTreatment = 'Зөвхөн НӨАТ-гүй';
    if (Object.keys(e).length) errors.line[l.key] = e;
  }
  return errors;
}

export const hasInvoiceErrors = (e: InvoiceDraftErrors): boolean =>
  !!(e.partnerId || e.date || e.dueDate || e.warehouseId || e.lines || Object.keys(e.line).length);

/** fallbackAccountId — худалдан авалтын бараатай мөрийн данс хоосон үед илгээх (сервер үл тооно) */
export function toInvoiceInput(kind: InvoiceKind, draft: InvoiceDraft, fallbackAccountId = ''): InvoiceInput {
  const hasItem = draft.lines.some((l) => l.itemId && !isBlankInvoiceLine(l));
  const base = {
    partnerId: draft.partnerId,
    date: draft.date,
    dueDate: draft.dueDate || null,
    reference: draft.reference.trim() || null,
    description: draft.description.trim() || null,
    warehouseId: hasItem ? draft.warehouseId || null : null,
    lines: draft.lines
      .filter((l) => !isBlankInvoiceLine(l))
      .map((l) => ({
        description: l.description.trim(),
        accountId: l.accountId || (kind === 'purchase' && l.itemId ? fallbackAccountId : ''),
        quantity: safeQty(l.quantity),
        unitPrice: parseMoneyInput(l.unitPrice).toFixed(2),
        vatTreatment: l.vatTreatment,
        itemId: l.itemId || null,
      })),
  };
  return kind === 'sales'
    ? SalesInvoiceInput.parse(base)
    : PurchaseInvoiceInput.parse({ ...base, supplierInvoiceNumber: draft.supplierInvoiceNumber.trim() || null });
}
