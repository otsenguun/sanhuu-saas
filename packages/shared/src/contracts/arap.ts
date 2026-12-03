import { z } from 'zod';
import { isoDate, moneyString, uuid } from './common';
import { EntrySource, PartnerLedger } from './ledger';

/**
 * Авлага / өглөгийн нээлттэй тооцоо (arap) — эзэмшигч: arap агент. Бүх endpoint: Bearer + X-Company-Id.
 * Унших: бүх гишүүн. Тулгалт хийх/цуцлах: owner, chief_accountant, accountant.
 *
 * Нээлттэй мөр (OpenItem) = ledger.accounts.partnerLedger тэмдэгтэй (авлага/өглөгийн тал) дансны, харилцагчтай,
 *   батлагдсан бичилтийн journal line — эх үүсвэр хамаарахгүй (нэхэмжлэх, мөнгөн баримт, гар бичилт, эхний үлдэгдэл,
 *   бараа материал г.м.). Мөрийн дүн = |debit − credit|; direction = 'debit' | 'credit'.
 *   receivable талд debit = нэмэгдүүлэх (нэхэмжилсэн, авлага үүссэн), credit = бууруулах (төлбөр, буцаалт, урьдчилгаа);
 *   payable талд эсрэгээр (credit = өр үүссэн, debit = төлсөн).
 *   settled = тухайн мөр оролцсон тулгалтын нийлбэр; remaining = amount − settled; status: open (remaining > 0) | settled.
 *   dueDate: нэхэмжлэхийн мөр бол нэхэмжлэхийн төлөх хугацаа, бусад нь бичилтийн огноо.
 *   Харилцагчгүй тооцооны дансны мөр нь нээлттэй мөрөнд орохгүй — summary.unassignedLines-д тоологдоно.
 *
 * Тулгалт (Settlement): ижил харилцагч × ижил данс, нэг Дт мөрийг нэг Кт мөртэй amount-аар хаана
 *   (amount ≤ хоёулангийнх нь үлдэгдэл). Мөрүүдийг `for update` түгжинэ.
 *   kind: manual (гараар), auto (автомат), allocation (нэхэмжлэх ↔ мөнгөн баримт — invoicing-ийн allocations API),
 *   reversal (бичилт сторнодоход эх мөр ↔ сторно мөрийг систем автоматаар хаана; устгах боломжгүй).
 *   Бичилтийг сторнодоход: эх мөрийн бусад тулгалтыг устгаад (тэд дахин нээгдэнэ) эх ↔ сторно мөрийг reversal-аар хаана.
 *
 *   GET    /api/arap/summary?date                    -> ArapSummary (Нэгтгэл)
 *   GET    /api/arap/items?side&partnerId&accountId&status&from&to&overdue&search&page&pageSize
 *                                                    -> OpenItemPage (Paginated + нийлбэр)
 *   GET    /api/arap/items/:lineId                   -> OpenItemDetail (тулгалтуудтай)
 *   GET    /api/arap/items/:lineId/candidates        -> OpenItem[] (ижил харилцагч, данс, эсрэг чиглэлийн нээлттэй мөрүүд, огноогоор)
 *   POST   /api/arap/settlements  CreateSettlementInput -> Settlement (201)
 *   POST   /api/arap/settlements/auto  AutoSettleInput -> AutoSettleResult — хамгийн хуучин Дт ↔ хамгийн хуучин Кт (FIFO)
 *   DELETE /api/arap/settlements/:id                 -> 204 (reversal-ийг устгах → 409)
 *
 * Тооцооны дансны тэмдэг (ledger.accounts.partnerLedger) — Дансны төлөвлөгөөнөөс тохируулна.
 *   Стандарт: авлага 1201, 3503 (худалдан авагчаас авсан урьдчилгаа); өглөг 3101, 1603 (нийлүүлэгчид төлсөн урьдчилгаа).
 */

export const OpenItemStatus = z.enum(['open', 'settled']);
export type OpenItemStatus = z.infer<typeof OpenItemStatus>;

export const SettlementKind = z.enum(['manual', 'auto', 'allocation', 'reversal']);
export type SettlementKind = z.infer<typeof SettlementKind>;
export const SettlementKindLabel: Record<SettlementKind, string> = {
  manual: 'Гараар',
  auto: 'Автомат',
  allocation: 'Төлбөрийн тулгалт',
  reversal: 'Сторно',
};

/** Мөрийн эх баримт (холбоос гаргахад) */
export const OpenItemDocument = z.object({
  type: z.enum(['sales_invoice', 'purchase_invoice', 'cash_receipt', 'cash_payment', 'inventory', 'fixed_asset', 'payroll', 'other']),
  id: uuid.nullable(),
  number: z.string().nullable(),
});
export type OpenItemDocument = z.infer<typeof OpenItemDocument>;

export const OpenItem = z.object({
  lineId: uuid,
  entryId: uuid,
  entryNumber: z.string().nullable(),
  source: EntrySource,
  document: OpenItemDocument.nullable(),
  date: isoDate,
  dueDate: isoDate,
  /** Зөвхөн НЭМЭГДҮҮЛЭХ мөр (receivable: debit, payable: credit): remaining > 0 ба dueDate < өнөөдөр (эсвэл summary-ийн date).
   *  Бууруулах мөр (төлбөр, урьдчилгаа) хэзээ ч overdue биш (daysOverdue = 0). */
  overdue: z.boolean(),
  daysOverdue: z.number().int(),
  partnerId: uuid,
  partnerName: z.string(),
  accountId: uuid,
  accountCode: z.string(),
  side: PartnerLedger,
  direction: z.enum(['debit', 'credit']),
  description: z.string().nullable(),
  amount: moneyString,
  settled: moneyString,
  remaining: moneyString,
  status: OpenItemStatus,
});
export type OpenItem = z.infer<typeof OpenItem>;

export const OpenItemQuery = z.object({
  side: PartnerLedger,
  partnerId: uuid.optional(),
  accountId: uuid.optional(),
  /** Анхдагч: open */
  status: z.enum(['open', 'settled', 'all']).default('open'),
  /** Зөвхөн нэмэгдүүлэх (receivable: debit, payable: credit) эсвэл бууруулах мөрүүд */
  direction: z.enum(['increase', 'decrease', 'all']).default('all'),
  from: isoDate.optional(),
  to: isoDate.optional(),
  overdue: z.enum(['true', 'false']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type OpenItemQuery = z.infer<typeof OpenItemQuery>;

export const OpenItemPage = z.object({
  items: z.array(OpenItem),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  /**
   * Шүүлтэд тохирсон БҮХ мөрийн нийлбэр (хуудаснаас үл хамаарна). Нэмэгдүүлэх (▲) ба бууруулах (▼) мөрийг ТУСАД нь;
   * outstanding = increaseRemaining − decreaseRemaining (цэвэр үлдэгдэл, Нэгтгэлийн outstanding-тай нийцнэ).
   */
  totals: z.object({
    increase: moneyString,
    increaseRemaining: moneyString,
    decrease: moneyString,
    decreaseRemaining: moneyString,
    outstanding: moneyString,
    overdue: moneyString,
  }),
});
export type OpenItemPage = z.infer<typeof OpenItemPage>;

export const Settlement = z.object({
  id: uuid,
  debitLineId: uuid,
  creditLineId: uuid,
  partnerId: uuid,
  accountId: uuid,
  amount: moneyString,
  date: isoDate,
  kind: SettlementKind,
  createdAt: z.string(),
  createdByName: z.string().nullable(),
});
export type Settlement = z.infer<typeof Settlement>;

export const OpenItemDetail = OpenItem.extend({
  /** Тулгалт бүрийн эсрэг талын мөр */
  settlements: z.array(Settlement.extend({ counterpart: OpenItem })),
});
export type OpenItemDetail = z.infer<typeof OpenItemDetail>;

export const CreateSettlementInput = z.object({
  debitLineId: uuid,
  creditLineId: uuid,
  amount: moneyString.refine((v) => Number(v) > 0, 'Дүн 0-ээс их байна'),
});
export type CreateSettlementInput = z.infer<typeof CreateSettlementInput>;

export const AutoSettleInput = z.object({
  partnerId: uuid,
  /** Өгөөгүй бол тухайн талын (side) бүх тооцооны данс */
  accountId: uuid.optional(),
  side: PartnerLedger,
});
export type AutoSettleInput = z.infer<typeof AutoSettleInput>;

export const AutoSettleResult = z.object({ created: z.number().int(), amount: moneyString });
export type AutoSettleResult = z.infer<typeof AutoSettleResult>;

export const AgingBucketTotals = z.object({
  current: moneyString,
  d1_30: moneyString,
  d31_60: moneyString,
  d61_90: moneyString,
  over90: moneyString,
});
export type AgingBucketTotals = z.infer<typeof AgingBucketTotals>;

const SideSummary = z.object({
  /** Нэмэгдүүлэх мөрийн үлдэгдэл − бууруулах мөрийн үлдэгдэл (цэвэр) */
  outstanding: moneyString,
  /** Хугацаа хэтэрсэн (нэмэгдүүлэх мөрүүдийн) үлдэгдэл */
  overdue: moneyString,
  /** Тулгагдаагүй бууруулах мөрүүд (урьдчилгаа, тулгаагүй төлбөр) */
  unappliedCredits: moneyString,
  openItemCount: z.number().int(),
  partnerCount: z.number().int(),
  aging: AgingBucketTotals,
  topPartners: z.array(z.object({ partnerId: uuid, partnerName: z.string(), outstanding: moneyString, overdue: moneyString })),
});

export const ArapSummary = z.object({
  date: isoDate,
  receivable: SideSummary,
  payable: SideSummary,
  /** Тооцооны дансны харилцагчгүй мөрийн тоо (өгөгдлийн чанарын анхааруулга) */
  unassignedLines: z.number().int(),
});
export type ArapSummary = z.infer<typeof ArapSummary>;
