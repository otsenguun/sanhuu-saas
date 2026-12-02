import { z } from 'zod';
import Decimal from 'decimal.js';
import { isoDate, moneyString, uuid } from './common';

/**
 * Борлуулалт, худалдан авалт, НӨАТ (Invoicing) — эзэмшигч: invoicing агент. Бүх endpoint: Bearer + X-Company-Id.
 * Бичих эрх: owner, chief_accountant, accountant (тохиргоо: owner, chief_accountant). Унших: бүх гишүүн.
 *
 * Тохиргоо, хувь хэмжээ
 *   GET  /api/invoicing/settings                    -> InvoicingSettings  (байхгүй бол стандарт кодоор үүсгэнэ)
 *   PUT  /api/invoicing/settings  InvoicingSettingsInput -> InvoicingSettings   (owner, chief_accountant)
 *        Компани үүсэхэд (LEDGER_INITIALIZED) стандарт кодоор: авлага 1201, өглөг 3101, НӨАТ-ын өглөг 3301,
 *        НӨАТ-ын авлага 1301, орлого 6101, зардал 7319.
 *   GET  /api/invoicing/tax-rates?code=VAT         -> TaxRate[]  (глобал, хүчин төгөлдөр болох огноотой; кодонд бичихгүй)
 *
 * Нэхэмжлэх — {kind} = sales-invoices (Борлуулалтын, БН) | purchase-invoices (Худалдан авалтын, ХН)
 *   GET    /api/invoicing/{kind}?partnerId&status&paymentStatus&from&to&search&page&pageSize -> Paginated<InvoiceSummary>
 *   POST   /api/invoicing/{kind}   SalesInvoiceInput | PurchaseInvoiceInput -> Invoice (201, draft)
 *   GET    /api/invoicing/{kind}/:id              -> Invoice (allocations-тай)
 *   PUT    /api/invoicing/{kind}/:id   (input)    -> Invoice   (зөвхөн draft)
 *   DELETE /api/invoicing/{kind}/:id              -> 204       (зөвхөн draft)
 *   POST   /api/invoicing/{kind}/:id/post         -> Invoice
 *          Дугаар (БН/ХН-{он}-{000001}, компани × цуврал × он завсаргүй) + source='invoicing' батлагдсан бичилт:
 *          sales:    Дт авлага (харилцагч) нийт дүн; Кт орлого мөр бүрийн цэвэр дүн; Кт НӨАТ-ын өглөг нийт НӨАТ
 *          purchase: Дт данс мөр бүрийн цэвэр дүн; Дт НӨАТ-ын авлага (зөвхөн компани НӨАТ төлөгч, standard);
 *                    Кт өглөг (харилцагч) нийт дүн. НӨАТ төлөгч биш компанид НӨАТ нь мөрийн дансны өртөгт орно.
 *   POST   /api/invoicing/{kind}/:id/cancel  CancelInvoiceInput -> Invoice
 *          Өгсөн огноонд сторно; хүчинтэй төлбөрийн тулгалттай бол 409.
 *
 * Бараа материалтай холбох (Iteration 7b) — мөрөнд itemId байвал (нэхэмжлэхийн warehouseId заавал):
 *   Батлах үед нэг transaction-д бараа материалын баримт үүсгэж батална (inventory.documents.source_invoice_id):
 *   sales:    Зарлагын баримт (issue) — нэхэмжлэхийн огноо, агуулахаас, тоо = мөрийн тоо. Өртгийн бичилт ТУСДАА
 *             (source='inventory'): Дт inventory settings.cogsAccount / Кт барааны бараа материалын данс.
 *             Үлдэгдэл хүрэлцэхгүй / өмнөх огноо → 409 (нэхэмжлэх батлагдахгүй).
 *   purchase: Мөрийн Дт данс = барааны бараа материалын данс (item.inventoryAccount ?? inventory settings) — оролтын
 *             accountId-г үл тооно. Орлогын баримт (receipt) өөрийн журналгүй (нэхэмжлэхийн бичилт хангана);
 *             мөрийн өртгийн дүн = тухайн мөрийн Дт дүн (цэвэр дүн, НӨАТ хасагдахгүй бол + НӨАТ),
 *             нэгж өртөг = дүн / тоо (6 орон) — бараа материалын дүн журналтай яг тэнцүү.
 *   Цуцлах: холбогдсон бараа материалын баримтыг эхэлж цуцална (ижил огноо); дараагийн хөдөлгөөн байвал 409.
 *   Барааны мөрийн тоо хэмжээ 4 хүртэл орон, > 0. Нэг мөр = нэг бараа (ижил бараа олон мөрөнд байж болно).
 *
 * Дүнгийн тооцоо (мөр бүрт): цэвэр = round(тоо × нэгжийн үнэ, 2); НӨАТ = round(цэвэр × хувь / 100, 2) —
 * ROUND_HALF_UP, мөр бүрт тусад нь; толгойн дүн = мөрүүдийн нийлбэр. Нэгжийн үнэ НӨАТ-гүй.
 * Хувь: огноонд хүчинтэй VAT мөр (standard), zero/exempt/none → 0. НӨАТ төлөгч биш компани: зөвхөн none.
 *
 * Төлбөрийн тулгалт (батлагдсан мөнгөн баримт ↔ батлагдсан нэхэмжлэх)
 *   GET    /api/invoicing/allocations?invoiceId|cashDocumentId -> PaymentAllocation[]
 *   POST   /api/invoicing/allocations  AllocationInput -> PaymentAllocation (201)
 *          Баримт батлагдсан (цуцлагдаагүй), ижил харилцагч, receipt↔sales / payment↔purchase,
 *          харьцсан данс = нэхэмжлэхийн авлага/өглөгийн данс; дүн ≤ баримтын тулгагдаагүй үлдэгдэл, ≤ нэхэмжлэхийн үлдэгдэл.
 *   DELETE /api/invoicing/allocations/:id          -> 204
 *   GET    /api/invoicing/unallocated-payments?partnerId&kind -> UnallocatedPayment[]
 *          Цуцлагдсан мөнгөн баримтын тулгалт тооцогдохгүй (paidAmount, outstanding, тайланд).
 *
 * Тайлан
 *   GET /api/invoicing/reports/aging?kind&asOf&partnerId? -> AgingReport   (авлага/өглөгийн насжилт, хугацаа хэтэрсэн хоногоор)
 *   GET /api/invoicing/reports/statement?partnerId&accountId&from&to -> StatementOfAccount (тооцоо нийлсэн акт;
 *       ЕД-ийн харилцагч × дансны мөрүүдээр — /ledger/reports/partner-balances-тэй тэнцэнэ)
 *   GET /api/invoicing/reports/vat-register?year&month -> VatRegister (НӨАТ-ын бүртгэл: төлөх − хасагдах)
 */

// ───────────── Ангилал ─────────────

export const InvoiceKind = z.enum(['sales', 'purchase']);
export type InvoiceKind = z.infer<typeof InvoiceKind>;
export const InvoiceKindLabel: Record<InvoiceKind, string> = {
  sales: 'Борлуулалтын нэхэмжлэх',
  purchase: 'Худалдан авалтын нэхэмжлэх',
};
/** URL-ийн хэсэг */
export const InvoiceKindPath: Record<InvoiceKind, string> = {
  sales: 'sales-invoices',
  purchase: 'purchase-invoices',
};

export const VatTreatment = z.enum(['standard', 'zero', 'exempt', 'none']);
export type VatTreatment = z.infer<typeof VatTreatment>;
export const VatTreatmentLabel: Record<VatTreatment, string> = {
  standard: 'НӨАТ-тай',
  zero: '0%-ийн НӨАТ',
  exempt: 'НӨАТ-аас чөлөөлөгдөх',
  none: 'НӨАТ-гүй',
};

export const InvoiceStatus = z.enum(['draft', 'posted', 'cancelled']);
export type InvoiceStatus = z.infer<typeof InvoiceStatus>;
export const InvoiceStatusLabel: Record<InvoiceStatus, string> = {
  draft: 'Ноорог',
  posted: 'Батлагдсан',
  cancelled: 'Цуцлагдсан',
};

export const PaymentStatus = z.enum(['unpaid', 'partial', 'paid']);
export type PaymentStatus = z.infer<typeof PaymentStatus>;
export const PaymentStatusLabel: Record<PaymentStatus, string> = {
  unpaid: 'Төлөгдөөгүй',
  partial: 'Хэсэгчлэн төлөгдсөн',
  paid: 'Төлөгдсөн',
};

// ───────────── Тохиргоо, хувь ─────────────

export const TaxRate = z.object({
  id: uuid,
  /** 'VAT' */
  code: z.string(),
  /** Хувь, жишээ нь "10.00" */
  rate: z.string(),
  effectiveFrom: isoDate,
  note: z.string().nullable(),
});
export type TaxRate = z.infer<typeof TaxRate>;
export const TaxRateQuery = z.object({ code: z.string().max(20).optional() });
export type TaxRateQuery = z.infer<typeof TaxRateQuery>;

export const SettingsAccount = z.object({ id: uuid, code: z.string(), name: z.string() });
export type SettingsAccount = z.infer<typeof SettingsAccount>;

export const InvoicingSettings = z.object({
  /** Авлагын данс (хөрөнгө) */
  arAccount: SettingsAccount.nullable(),
  /** Өглөгийн данс (өр төлбөр) */
  apAccount: SettingsAccount.nullable(),
  /** НӨАТ-ын өглөг — борлуулалт (өр төлбөр) */
  outputVatAccount: SettingsAccount.nullable(),
  /** НӨАТ-ын авлага — худалдан авалт (хөрөнгө) */
  inputVatAccount: SettingsAccount.nullable(),
  /** Борлуулалтын мөрийн анхдагч орлогын данс */
  defaultRevenueAccount: SettingsAccount.nullable(),
  /** Худалдан авалтын мөрийн анхдагч зардал/хөрөнгийн данс */
  defaultExpenseAccount: SettingsAccount.nullable(),
  /** Компани НӨАТ төлөгч эсэх (platform) — false бол зөвхөн 'none' */
  companyIsVatPayer: z.boolean(),
});
export type InvoicingSettings = z.infer<typeof InvoicingSettings>;

export const InvoicingSettingsInput = z.object({
  arAccountId: uuid,
  apAccountId: uuid,
  outputVatAccountId: uuid,
  inputVatAccountId: uuid,
  defaultRevenueAccountId: uuid.nullable(),
  defaultExpenseAccountId: uuid.nullable(),
});
export type InvoicingSettingsInput = z.infer<typeof InvoicingSettingsInput>;

// ───────────── Нэхэмжлэх ─────────────

/** Тоо хэмжээ: numeric(19,4), 0-ээс их */
export const QUANTITY_REGEX = /^\d{1,15}(\.\d{1,4})?$/;
export const quantityString = z
  .string()
  .regex(QUANTITY_REGEX, 'Тоо хэмжээ буруу (4 хүртэл бутархай)')
  .refine((v) => new Decimal(v).gt(0), 'Тоо хэмжээ 0-ээс их байна');
const positiveMoney = moneyString.refine((v) => new Decimal(v).gt(0), 'Дүн 0-ээс их байна');

export const InvoiceLineInput = z.object({
  description: z.string().trim().min(1).max(500),
  /** sales: орлогын (revenue) данс; purchase: зардал эсвэл хөрөнгийн данс. Бүлэг биш, идэвхтэй. */
  accountId: uuid,
  quantity: quantityString,
  /** НӨАТ-гүй нэгжийн үнэ */
  unitPrice: positiveMoney,
  vatTreatment: VatTreatment,
  /** Бараа материал (заавал биш). Байвал нэхэмжлэхийн warehouseId заавал. purchase-д accountId-г үл тооно. */
  itemId: uuid.nullable().default(null),
});
export type InvoiceLineInput = z.infer<typeof InvoiceLineInput>;

const invoiceFields = {
  partnerId: uuid,
  date: isoDate,
  /** Төлөх хугацаа; өгөөгүй бол date. date-ээс өмнө байж болохгүй */
  dueDate: isoDate.nullable().optional(),
  reference: z.string().trim().max(100).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  /** Бараатай мөр байвал заавал (бараа гарах/орох агуулах) */
  warehouseId: uuid.nullable().default(null),
  lines: z.array(InvoiceLineInput).min(1, 'Нэхэмжлэх хамгийн багадаа 1 мөртэй').max(200),
};

const requireWarehouseForItems = (d: { warehouseId: string | null; lines: { itemId: string | null }[] }, ctx: z.RefinementCtx) => {
  if (!d.warehouseId && d.lines.some((l) => l.itemId)) {
    ctx.addIssue({ code: 'custom', path: ['warehouseId'], message: 'Бараатай мөр байгаа тул агуулах сонгоно уу' });
  }
};

export const SalesInvoiceInput = z.object(invoiceFields).superRefine(requireWarehouseForItems);
export type SalesInvoiceInput = z.infer<typeof SalesInvoiceInput>;

export const PurchaseInvoiceInput = z
  .object({
    ...invoiceFields,
    /** Нийлүүлэгчийн нэхэмжлэхийн дугаар */
    supplierInvoiceNumber: z.string().trim().max(100).nullable().optional(),
  })
  .superRefine(requireWarehouseForItems);
export type PurchaseInvoiceInput = z.infer<typeof PurchaseInvoiceInput>;

export const InvoiceLine = z.object({
  id: uuid,
  lineNo: z.number().int(),
  description: z.string(),
  accountId: uuid,
  accountCode: z.string(),
  accountName: z.string(),
  quantity: z.string(),
  unitPrice: moneyString,
  vatTreatment: VatTreatment,
  /** Хэрэглэсэн хувь, жишээ нь "10.00" (zero/exempt/none → "0.00") */
  vatRate: z.string(),
  netAmount: moneyString,
  vatAmount: moneyString,
  totalAmount: moneyString,
  /** Бараа материалтай мөр бол */
  item: z.object({ id: uuid, code: z.string(), name: z.string(), unit: z.string() }).nullable(),
});
export type InvoiceLine = z.infer<typeof InvoiceLine>;

export const InvoiceSummary = z.object({
  id: uuid,
  kind: InvoiceKind,
  /** "БН-2026-000001" / "ХН-2026-000001". Ноорогт null */
  number: z.string().nullable(),
  status: InvoiceStatus,
  partnerId: uuid,
  partnerName: z.string(),
  partnerRegistrationNumber: z.string().nullable(),
  date: isoDate,
  dueDate: isoDate,
  reference: z.string().nullable(),
  supplierInvoiceNumber: z.string().nullable(),
  netAmount: moneyString,
  vatAmount: moneyString,
  totalAmount: moneyString,
  /** Хүчинтэй (цуцлагдаагүй мөнгөн баримтын) тулгалтын нийлбэр */
  paidAmount: moneyString,
  /** Батлагдсан: total − paid; ноорог/цуцлагдсан: "0.00" */
  outstanding: moneyString,
  paymentStatus: PaymentStatus,
  journalEntryId: uuid.nullable(),
  journalEntryNumber: z.string().nullable(),
  createdAt: z.string(),
});
export type InvoiceSummary = z.infer<typeof InvoiceSummary>;

export const CashDocTypeRef = z.enum(['receipt', 'payment']);

export const PaymentAllocation = z.object({
  id: uuid,
  cashDocumentId: uuid,
  cashDocumentNumber: z.string().nullable(),
  cashDocumentDate: isoDate,
  cashDocumentType: CashDocTypeRef,
  cashDocumentStatus: z.enum(['draft', 'posted', 'cancelled']),
  invoiceId: uuid,
  invoiceKind: InvoiceKind,
  invoiceNumber: z.string().nullable(),
  invoiceDate: isoDate,
  partnerId: uuid,
  amount: moneyString,
  /** false — мөнгөн баримт цуцлагдсан тул тооцогдохгүй */
  isActive: z.boolean(),
  createdAt: z.string(),
});
export type PaymentAllocation = z.infer<typeof PaymentAllocation>;

export const Invoice = InvoiceSummary.extend({
  description: z.string().nullable(),
  lines: z.array(InvoiceLine),
  /** Батлахад хэрэглэсэн авлага/өглөгийн данс (ноорогт null) */
  partyAccountId: uuid.nullable(),
  /** purchase: НӨАТ-ын авлагад бичигдсэн (хасагдах) эсэх; sales: үргэлж true */
  vatDeductible: z.boolean(),
  reversalEntryId: uuid.nullable(),
  cancelDate: isoDate.nullable(),
  cancelReason: z.string().nullable(),
  postedAt: z.string().nullable(),
  allocations: z.array(PaymentAllocation),
  warehouse: z.object({ id: uuid, code: z.string(), name: z.string() }).nullable(),
  /** Батлахад үүссэн бараа материалын баримт (бараатай мөр байвал) */
  inventoryDocument: z.object({ id: uuid, number: z.string().nullable(), status: z.enum(['draft', 'posted', 'cancelled']) }).nullable(),
});
export type Invoice = z.infer<typeof Invoice>;

export const InvoiceQuery = z.object({
  partnerId: uuid.optional(),
  status: InvoiceStatus.optional(),
  paymentStatus: PaymentStatus.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  /** Дугаар, лавлагаа, харилцагчийн нэр дээр ILIKE */
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type InvoiceQuery = z.infer<typeof InvoiceQuery>;

export const CancelInvoiceInput = z.object({ date: isoDate, reason: z.string().max(500).optional() });
export type CancelInvoiceInput = z.infer<typeof CancelInvoiceInput>;

// ───────────── Төлбөрийн тулгалт ─────────────

export const AllocationInput = z.object({ cashDocumentId: uuid, invoiceId: uuid, amount: positiveMoney });
export type AllocationInput = z.infer<typeof AllocationInput>;

export const AllocationQuery = z
  .object({ invoiceId: uuid.optional(), cashDocumentId: uuid.optional() })
  .refine((q) => !!q.invoiceId || !!q.cashDocumentId, { message: 'invoiceId эсвэл cashDocumentId заавал' });
export type AllocationQuery = z.infer<typeof AllocationQuery>;

export const UnallocatedPaymentsQuery = z.object({ partnerId: uuid, kind: InvoiceKind });
export type UnallocatedPaymentsQuery = z.infer<typeof UnallocatedPaymentsQuery>;

export const UnallocatedPayment = z.object({
  cashDocumentId: uuid,
  number: z.string(),
  date: isoDate,
  type: CashDocTypeRef,
  cashBankAccountName: z.string(),
  counterAccountId: uuid,
  description: z.string(),
  amount: moneyString,
  allocatedAmount: moneyString,
  unallocatedAmount: moneyString,
});
export type UnallocatedPayment = z.infer<typeof UnallocatedPayment>;

// ───────────── Тайлан ─────────────

export const AgingBucket = z.enum(['current', 'days1to30', 'days31to60', 'days61to90', 'over90']);
export type AgingBucket = z.infer<typeof AgingBucket>;
export const AgingBucketLabel: Record<AgingBucket, string> = {
  current: 'Хугацаа болоогүй',
  days1to30: '1–30 хоног',
  days31to60: '31–60 хоног',
  days61to90: '61–90 хоног',
  over90: '90-ээс дээш хоног',
};

const bucketCols = {
  current: moneyString,
  days1to30: moneyString,
  days31to60: moneyString,
  days61to90: moneyString,
  over90: moneyString,
  total: moneyString,
};

export const AgingQuery = z.object({ kind: InvoiceKind, asOf: isoDate, partnerId: uuid.optional() });
export type AgingQuery = z.infer<typeof AgingQuery>;

export const AgingInvoice = z.object({
  invoiceId: uuid,
  number: z.string(),
  date: isoDate,
  dueDate: isoDate,
  /** asOf − dueDate (≤ 0 бол хугацаа болоогүй) */
  daysPastDue: z.number().int(),
  bucket: AgingBucket,
  totalAmount: moneyString,
  outstanding: moneyString,
});
export type AgingInvoice = z.infer<typeof AgingInvoice>;

export const AgingRow = z.object({
  partnerId: uuid,
  partnerName: z.string(),
  registrationNumber: z.string().nullable(),
  ...bucketCols,
  invoices: z.array(AgingInvoice),
});
export type AgingRow = z.infer<typeof AgingRow>;

export const AgingReport = z.object({
  kind: InvoiceKind,
  asOf: isoDate,
  rows: z.array(AgingRow),
  totals: z.object(bucketCols),
});
export type AgingReport = z.infer<typeof AgingReport>;

export const StatementQuery = z.object({ partnerId: uuid, accountId: uuid, from: isoDate, to: isoDate });
export type StatementQuery = z.infer<typeof StatementQuery>;

export const AccountStatementLineKind = z.enum(['invoice', 'invoice_cancel', 'payment', 'payment_cancel', 'opening', 'journal']);
export type AccountStatementLineKind = z.infer<typeof AccountStatementLineKind>;
export const AccountStatementLineKindLabel: Record<AccountStatementLineKind, string> = {
  invoice: 'Нэхэмжлэх',
  invoice_cancel: 'Нэхэмжлэх цуцалсан',
  payment: 'Төлбөр',
  payment_cancel: 'Төлбөр цуцалсан',
  opening: 'Эхний үлдэгдэл',
  journal: 'Журналын бичилт',
};

export const StatementLine = z.object({
  date: isoDate,
  entryId: uuid,
  entryNumber: z.string(),
  kind: AccountStatementLineKind,
  /** Нэхэмжлэх эсвэл мөнгөн баримтын id/дугаар (журналын бичилтэд null) */
  documentId: uuid.nullable(),
  documentNumber: z.string().nullable(),
  description: z.string(),
  debit: moneyString,
  credit: moneyString,
  /** Гүйлгээний дараах үлдэгдэл (Дт − Кт) */
  balance: moneyString,
  /** Төлбөрийн мөрөнд: тулгагдсан нэхэмжлэхийн дугаарууд */
  allocatedInvoices: z.array(z.string()),
});
export type StatementLine = z.infer<typeof StatementLine>;

export const StatementOfAccount = z.object({
  partner: z.object({ id: uuid, name: z.string(), registrationNumber: z.string().nullable() }),
  account: SettingsAccount,
  from: isoDate,
  to: isoDate,
  openingDebit: moneyString,
  openingCredit: moneyString,
  lines: z.array(StatementLine),
  totalDebit: moneyString,
  totalCredit: moneyString,
  closingDebit: moneyString,
  closingCredit: moneyString,
});
export type StatementOfAccount = z.infer<typeof StatementOfAccount>;

export const VatRegisterQuery = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  month: z.coerce.number().int().min(1).max(12),
});
export type VatRegisterQuery = z.infer<typeof VatRegisterQuery>;

const vatCols = { taxableNet: moneyString, zeroRatedNet: moneyString, exemptNet: moneyString, vat: moneyString };

export const VatRegisterRow = z.object({
  invoiceId: uuid,
  kind: InvoiceKind,
  number: z.string(),
  /** Нэхэмжлэхийн огноо; цуцлалтын мөрөнд цуцалсан огноо */
  date: isoDate,
  partnerName: z.string(),
  partnerRegistrationNumber: z.string().nullable(),
  supplierInvoiceNumber: z.string().nullable(),
  /** true — өмнө бүртгэгдсэн нэхэмжлэхийг энэ сард цуцалсан (дүн сөрөг) */
  isCancellation: z.boolean(),
  ...vatCols,
});
export type VatRegisterRow = z.infer<typeof VatRegisterRow>;

export const VatRegisterSection = z.object({ rows: z.array(VatRegisterRow), totals: z.object(vatCols) });
export type VatRegisterSection = z.infer<typeof VatRegisterSection>;

export const VatResult = z.enum(['payable', 'refundable', 'zero']);
export type VatResult = z.infer<typeof VatResult>;
export const VatResultLabel: Record<VatResult, string> = {
  payable: 'Төлөх НӨАТ',
  refundable: 'Илүү төлөлт (дараа сард шилжих)',
  zero: 'Тэг',
};

export const VatRegister = z.object({
  year: z.number().int(),
  month: z.number().int(),
  from: isoDate,
  to: isoDate,
  /** Борлуулалт — НӨАТ-ын өглөг */
  output: VatRegisterSection,
  /** Худалдан авалт — хасагдах НӨАТ */
  input: VatRegisterSection,
  outputVat: moneyString,
  inputVat: moneyString,
  /** output − input (эерэг бол төлөх, сөрөг бол илүү төлөлт) */
  difference: moneyString,
  result: VatResult,
});
export type VatRegister = z.infer<typeof VatRegister>;
