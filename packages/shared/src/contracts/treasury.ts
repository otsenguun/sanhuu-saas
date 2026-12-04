import { z } from 'zod';
import Decimal from 'decimal.js';
import { isoDate, moneyString, uuid } from './common';
import { CurrencyCode, currencyAmountString, rateString } from './currency';

/**
 * Мөнгөн хөрөнгө: касс, харилцах (банк) — Iteration 2. Бүх endpoint: Bearer + X-Company-Id. Зөвхөн MNT.
 *
 * Касс/харилцах данс (ЕД-ийн нэг бүлэг биш, идэвхтэй хөрөнгийн дансанд холбогдоно; нэг ЕД данс = нэг касс/харилцах)
 *   GET   /api/treasury/accounts              -> CashBankAccount[]   (balance = ЕД-ийн өнөөдрийн үлдэгдэл)
 *   POST  /api/treasury/accounts   CreateCashBankAccountInput -> CashBankAccount
 *   PATCH /api/treasury/accounts/:id UpdateCashBankAccountInput -> CashBankAccount
 *   GET   /api/treasury/accounts/:id/book?from&to -> CashBook   (кассын/харилцахын дэвтэр)
 * Гүйлгээний загвар (компани үүсэхэд стандарт загварууд автоматаар үүснэ)
 *   GET   /api/treasury/templates             -> TransactionTemplate[]
 *   POST  /api/treasury/templates  CreateTransactionTemplateInput -> TransactionTemplate
 *   PATCH /api/treasury/templates/:id UpdateTransactionTemplateInput -> TransactionTemplate
 * Мөнгөн баримт (кассын орлого/зарлагын ордер, банкны орлого/зарлага)
 *   GET    /api/treasury/documents?cashBankAccountId&type&status&from&to&page&pageSize -> Paginated<CashDocument>
 *   POST   /api/treasury/documents   CashDocumentInput -> CashDocument (draft)
 *   GET    /api/treasury/documents/:id         -> CashDocument
 *   PUT    /api/treasury/documents/:id  CashDocumentInput -> CashDocument (зөвхөн draft)
 *   DELETE /api/treasury/documents/:id         -> 204 (зөвхөн draft)
 *   POST   /api/treasury/documents/:id/post    -> CashDocument
 *          Нэг transaction-д: дугаар олгоно (КО/КЗ/БО/БЗ-{он}-{000001}) + батлагдсан журналын бичилт үүсгэнэ:
 *          receipt: Дт касс/харилцах, Кт харьцсан данс;  payment: Дт харьцсан данс, Кт касс/харилцах.
 *          Харилцагчийг харьцсан дансны мөрөнд partnerId-аар бичнэ. Кассын үлдэгдэл хасах болохоор бол 400.
 *   POST   /api/treasury/documents/:id/cancel  CancelCashDocumentInput -> CashDocument
 *          Журналын бичилтийг сторно хийнэ, status=cancelled.
 * Дотоод шилжүүлэг (касс → банк гэх мэт)
 *   POST   /api/treasury/transfers   TransferInput -> JournalEntry (ledger contract)
 *   POST   /api/treasury/transfers/:entryId/reverse   ReverseTransferInput -> JournalEntry (сторно бичилт)
 *          Зөвхөн мөнгөн баримтад холбогдоогүй source=treasury бичилт (шилжүүлэг). Баримтынх бол 409.
 *          Хүлээн авсан данс нь касс бол үлдэгдэл хасах болохгүй (400).
 *          Кассын дэвтэрт documentId=null мөр нь шилжүүлэг (эсвэл гар бичилт) — source-оор ялгана.
 *
 * Бичих эрх: owner, chief_accountant, accountant, cashier. Унших: бүх гишүүн.
 */

export const CashBankKind = z.enum(['cash', 'bank']);
export type CashBankKind = z.infer<typeof CashBankKind>;
export const CashBankKindLabel: Record<CashBankKind, string> = { cash: 'Касс', bank: 'Харилцах' };

export const CashBankAccount = z.object({
  id: uuid,
  kind: CashBankKind,
  name: z.string(),
  accountId: uuid,
  accountCode: z.string(),
  accountName: z.string(),
  bankName: z.string().nullable(),
  bankAccountNumber: z.string().nullable(),
  isActive: z.boolean(),
  balance: moneyString,
  /** Iteration 11: ЕД-ийн дансны валют (null = төгрөг) ба валютын үлдэгдэл */
  currency: CurrencyCode.nullable().optional(),
  balanceCurrency: z.string().nullable().optional(),
});
export type CashBankAccount = z.infer<typeof CashBankAccount>;

export const CreateCashBankAccountInput = z.object({
  kind: CashBankKind,
  name: z.string().trim().min(2).max(200),
  /** ЕД-ийн идэвхтэй, бүлэг биш, asset төрлийн данс */
  accountId: uuid,
  bankName: z.string().max(100).nullable().optional(),
  bankAccountNumber: z.string().max(50).nullable().optional(),
});
export type CreateCashBankAccountInput = z.infer<typeof CreateCashBankAccountInput>;

export const UpdateCashBankAccountInput = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  bankName: z.string().max(100).nullable().optional(),
  bankAccountNumber: z.string().max(50).nullable().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateCashBankAccountInput = z.infer<typeof UpdateCashBankAccountInput>;

export const CashDocType = z.enum(['receipt', 'payment']);
export type CashDocType = z.infer<typeof CashDocType>;
export const CashDocTypeLabel: Record<CashDocType, string> = { receipt: 'Орлого', payment: 'Зарлага' };

export const TransactionTemplate = z.object({
  id: uuid,
  code: z.string(),
  name: z.string(),
  /** receipt: мөнгө орох, payment: мөнгө гарах */
  direction: CashDocType,
  counterAccountId: uuid,
  counterAccountCode: z.string(),
  counterAccountName: z.string(),
  /** Энэ загварыг ашиглахад харилцагч заавал эсэх (жишээ: авлага төлөгдсөн) */
  requiresPartner: z.boolean(),
  isActive: z.boolean(),
});
export type TransactionTemplate = z.infer<typeof TransactionTemplate>;

export const CreateTransactionTemplateInput = z.object({
  code: z.string().trim().min(1).max(20),
  name: z.string().trim().min(2).max(200),
  direction: CashDocType,
  counterAccountId: uuid,
  requiresPartner: z.boolean().default(false),
});
export type CreateTransactionTemplateInput = z.infer<typeof CreateTransactionTemplateInput>;

export const UpdateTransactionTemplateInput = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  counterAccountId: uuid.optional(),
  requiresPartner: z.boolean().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateTransactionTemplateInput = z.infer<typeof UpdateTransactionTemplateInput>;

const positiveMoney = moneyString.refine((v) => new Decimal(v).gt(0), 'Дүн 0-ээс их байна');

export const CashDocumentInput = z.object({
  type: CashDocType,
  cashBankAccountId: uuid,
  date: isoDate,
  /** Загвар сонговол counterAccountId-г UI урьдчилан бөглөнө; сервер загварын direction-ийг type-тай тулгана */
  templateId: uuid.nullable().optional(),
  counterAccountId: uuid,
  partnerId: uuid.nullable().optional(),
  amount: positiveMoney,
  description: z.string().trim().min(1).max(500),
  /** Хүлээн авсан / олгосон хүний нэр (кассын ордерт хэвлэгдэнэ) */
  personName: z.string().max(200).nullable().optional(),
  /**
   * Iteration 11: валютын касс/харилцахад заавал — валютын дүн ба ханш. Сервер `amount`-ийг
   * round(amountCurrency × rate, 2)-оор дахин тооцно. Төгрөгийн дансанд хоосон.
   */
  amountCurrency: currencyAmountString.nullable().optional(),
  rate: rateString.nullable().optional(),
});
export type CashDocumentInput = z.infer<typeof CashDocumentInput>;

export const CashDocStatus = z.enum(['draft', 'posted', 'cancelled']);
export type CashDocStatus = z.infer<typeof CashDocStatus>;
export const CashDocStatusLabel: Record<CashDocStatus, string> = {
  draft: 'Ноорог',
  posted: 'Батлагдсан',
  cancelled: 'Цуцлагдсан',
};

export const CashDocument = z.object({
  id: uuid,
  /** "КО-2026-000001" (касс орлого), "КЗ-", "БО-" (банк орлого), "БЗ-". Ноорогт null */
  number: z.string().nullable(),
  type: CashDocType,
  kind: CashBankKind,
  cashBankAccountId: uuid,
  cashBankAccountName: z.string(),
  date: isoDate,
  templateId: uuid.nullable(),
  counterAccountId: uuid,
  counterAccountCode: z.string(),
  counterAccountName: z.string(),
  partnerId: uuid.nullable(),
  partnerName: z.string().nullable(),
  amount: moneyString,
  description: z.string(),
  personName: z.string().nullable(),
  /** Iteration 11: валютын баримт */
  currency: CurrencyCode.nullable().optional(),
  amountCurrency: z.string().nullable().optional(),
  rate: z.string().nullable().optional(),
  status: CashDocStatus,
  journalEntryId: uuid.nullable(),
  journalEntryNumber: z.string().nullable(),
  createdAt: z.string(),
});
export type CashDocument = z.infer<typeof CashDocument>;

export const CashDocumentQuery = z.object({
  cashBankAccountId: uuid.optional(),
  type: CashDocType.optional(),
  status: CashDocStatus.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type CashDocumentQuery = z.infer<typeof CashDocumentQuery>;

export const CancelCashDocumentInput = z.object({ date: isoDate, reason: z.string().max(500).optional() });
export type CancelCashDocumentInput = z.infer<typeof CancelCashDocumentInput>;

export const TransferInput = z
  .object({
    fromCashBankAccountId: uuid,
    toCashBankAccountId: uuid,
    date: isoDate,
    amount: positiveMoney,
    description: z.string().trim().min(1).max(500),
  })
  .refine((t) => t.fromCashBankAccountId !== t.toCashBankAccountId, {
    message: 'Ижил данс руу шилжүүлэх боломжгүй',
    path: ['toCashBankAccountId'],
  });
export type TransferInput = z.infer<typeof TransferInput>;

export const ReverseTransferInput = z.object({ date: isoDate, description: z.string().max(500).optional() });
export type ReverseTransferInput = z.infer<typeof ReverseTransferInput>;

export const CashBookLine = z.object({
  date: isoDate,
  entryId: uuid,
  entryNumber: z.string(),
  /** Мөнгөн баримтаас үүссэн бол баримтын дугаар */
  documentId: uuid.nullable(),
  documentNumber: z.string().nullable(),
  description: z.string(),
  partnerName: z.string().nullable(),
  receipt: moneyString,
  payment: moneyString,
  balance: moneyString,
});
export type CashBookLine = z.infer<typeof CashBookLine>;
export const CashBook = z.object({
  account: CashBankAccount,
  from: isoDate,
  to: isoDate,
  openingBalance: moneyString,
  lines: z.array(CashBookLine),
  totalReceipt: moneyString,
  totalPayment: moneyString,
  closingBalance: moneyString,
});
export type CashBook = z.infer<typeof CashBook>;
