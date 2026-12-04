import { z } from 'zod';
import Decimal from 'decimal.js';
import { isoDate, moneyString, uuid } from './common';
import { CurrencyCode, currencyAmountString } from './currency';

/**
 * Бүх endpoint: Authorization: Bearer + X-Company-Id header шаардлагатай.
 *
 * Дансны төлөвлөгөө
 *   GET    /api/ledger/accounts                     -> Account[] (code-оор эрэмбэлсэн, мод бүтэц parentId-аар)
 *   POST   /api/ledger/accounts      CreateAccountInput -> Account
 *   PATCH  /api/ledger/accounts/:id  UpdateAccountInput -> Account
 * Тайлант үе
 *   GET    /api/ledger/periods?year=2026            -> FiscalPeriod[]
 *   POST   /api/ledger/periods/:id/close            -> FiscalPeriod   (owner, chief_accountant)
 *   POST   /api/ledger/periods/:id/reopen           -> FiscalPeriod   (owner)
 * Журналын бичилт
 *   GET    /api/ledger/journal-entries?from&to&status&page&pageSize -> Paginated<JournalEntrySummary>
 *   POST   /api/ledger/journal-entries     JournalEntryInput -> JournalEntry (status=draft)
 *   GET    /api/ledger/journal-entries/:id          -> JournalEntry
 *   PUT    /api/ledger/journal-entries/:id JournalEntryInput -> JournalEntry (зөвхөн draft)
 *   DELETE /api/ledger/journal-entries/:id          -> 204 (зөвхөн draft)
 *   POST   /api/ledger/journal-entries/:id/post     -> JournalEntry (Дт=Кт, нээлттэй үе шалгана, дугаар олгоно)
 *   POST   /api/ledger/journal-entries/:id/reverse  ReverseInput -> JournalEntry (шинэ сторно бичилт, posted)
 * Тайлан
 *   GET    /api/ledger/reports/trial-balance?from&to            -> TrialBalance
 *   GET    /api/ledger/reports/general-ledger?accountId&from&to -> GeneralLedger
 *
 * Шат 1-д зөвхөн төгрөг (MNT). Валют 2-р шатанд нэмэгдэнэ.
 */

export const AccountType = z.enum(['asset', 'liability', 'equity', 'revenue', 'expense']);
export type AccountType = z.infer<typeof AccountType>;
export const AccountTypeLabel: Record<AccountType, string> = {
  asset: 'Хөрөнгө',
  liability: 'Өр төлбөр',
  equity: 'Эздийн өмч',
  revenue: 'Орлого',
  expense: 'Зардал',
};
export const NormalBalance = z.enum(['debit', 'credit']);
export type NormalBalance = z.infer<typeof NormalBalance>;

/** Харилцагчаар тооцоо хөтлөх (нээлттэй тооцоо) данс: авлагын эсвэл өглөгийн тал. null = үгүй. */
export const PartnerLedger = z.enum(['receivable', 'payable']);
export type PartnerLedger = z.infer<typeof PartnerLedger>;
export const PartnerLedgerLabel: Record<PartnerLedger, string> = { receivable: 'Авлагын тооцоо', payable: 'Өглөгийн тооцоо' };

export const Account = z.object({
  id: uuid,
  code: z.string(),
  name: z.string(),
  type: AccountType,
  normalBalance: NormalBalance,
  parentId: uuid.nullable(),
  /** Бүлэг данс: гүйлгээ бичихгүй, зөвхөн нэгтгэнэ */
  isGroup: z.boolean(),
  isActive: z.boolean(),
  /** Тооцооны данс (зөвхөн бүлэг биш хөрөнгө/өр төлбөрийн дансанд) */
  partnerLedger: PartnerLedger.nullable(),
  /** Iteration 11: валютын данс (null = төгрөг). Мөр бүр валютын дүнтэй, үеийн эцэст ханшийн тэгшитгэл хийгдэнэ */
  currency: CurrencyCode.nullable().optional(),
});
export type Account = z.infer<typeof Account>;

export const CreateAccountInput = z.object({
  code: z.string().regex(/^\d{3,10}$/, 'Дансны код зөвхөн тоо, 3-10 оронтой'),
  name: z.string().min(2).max(200),
  type: AccountType,
  normalBalance: NormalBalance.optional(),
  parentId: uuid.nullable().optional(),
  isGroup: z.boolean().default(false),
  partnerLedger: PartnerLedger.nullable().default(null),
  /** Зөвхөн бүлэг биш хөрөнгө/өр төлбөрийн дансанд (заагаагүй = төгрөг) */
  currency: CurrencyCode.nullable().optional(),
});
export type CreateAccountInput = z.infer<typeof CreateAccountInput>;

export const UpdateAccountInput = z.object({
  name: z.string().min(2).max(200).optional(),
  isActive: z.boolean().optional(),
  parentId: uuid.nullable().optional(),
  /** Өөрчлөхөд: тулгалттай (arap.settlements) мөртэй данснаас тэмдгийг авах → 409 */
  partnerLedger: PartnerLedger.nullable().optional(),
  /** Гүйлгээтэй дансны валютыг өөрчлөх → 409 */
  currency: CurrencyCode.nullable().optional(),
});
export type UpdateAccountInput = z.infer<typeof UpdateAccountInput>;

export const PeriodStatus = z.enum(['open', 'closed']);
export const FiscalPeriod = z.object({
  id: uuid,
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
  startDate: isoDate,
  endDate: isoDate,
  status: PeriodStatus,
});
export type FiscalPeriod = z.infer<typeof FiscalPeriod>;

export const JournalLineInput = z
  .object({
    accountId: uuid,
    debit: moneyString.default('0.00'),
    credit: moneyString.default('0.00'),
    description: z.string().max(500).optional(),
    /** Iteration 2: авлага/өглөгийн мөрөнд харилцагч */
    partnerId: uuid.nullable().optional(),
    /** Iteration 11: валютын дансны мөрөнд заавал (дансны валюттай ижил), бусад мөрөнд хоосон */
    currency: CurrencyCode.nullable().optional(),
    amountCurrency: currencyAmountString.nullable().optional(),
  })
  .refine((l) => {
    const d = new Decimal(l.debit);
    const c = new Decimal(l.credit);
    return d.gte(0) && c.gte(0) && d.isZero() !== c.isZero();
  }, 'Мөр бүр зөвхөн дебит эсвэл кредит дүнтэй байна')
  .refine((l) => !l.currency === !l.amountCurrency, 'Валют ба валютын дүнг хамт бөглөнө');
export type JournalLineInput = z.infer<typeof JournalLineInput>;

export const JournalEntryInput = z
  .object({
    date: isoDate,
    description: z.string().min(1).max(500),
    reference: z.string().max(100).optional(),
    lines: z.array(JournalLineInput).min(2, 'Хамгийн багадаа 2 мөр'),
  })
  .refine(
    (e) => {
      const d = e.lines.reduce((a, l) => a.plus(l.debit), new Decimal(0));
      const c = e.lines.reduce((a, l) => a.plus(l.credit), new Decimal(0));
      return d.eq(c) && d.gt(0);
    },
    { message: 'Дебит, кредитийн нийлбэр тэнцүү байх ёстой', path: ['lines'] },
  );
export type JournalEntryInput = z.infer<typeof JournalEntryInput>;

export const EntryStatus = z.enum(['draft', 'posted', 'reversed']);
export type EntryStatus = z.infer<typeof EntryStatus>;
export const EntryStatusLabel: Record<EntryStatus, string> = {
  draft: 'Ноорог',
  posted: 'Батлагдсан',
  reversed: 'Буцаагдсан',
};

export const JournalLine = z.object({
  id: uuid,
  lineNo: z.number().int(),
  accountId: uuid,
  accountCode: z.string(),
  accountName: z.string(),
  debit: moneyString,
  credit: moneyString,
  description: z.string().nullable(),
  /** Iteration 2 (сервер үргэлж илгээнэ; optional нь хуучин mock-ийг эвдэхгүйн тулд) */
  partnerId: uuid.nullable().optional(),
  partnerName: z.string().nullable().optional(),
  /** Iteration 11: валютын мөр */
  currency: CurrencyCode.nullable().optional(),
  amountCurrency: z.string().nullable().optional(),
});
export type JournalLine = z.infer<typeof JournalLine>;

/** Бичилтийн эх үүсвэр: manual = журналаас гараар; treasury = мөнгөн баримт/шилжүүлгээс (журналаас засахгүй) */
export const EntrySource = z.enum([
  'manual',
  'treasury',
  'opening',
  'invoicing',
  'inventory',
  'fixed_assets',
  'payroll',
  'fx_revaluation',
  'closing',
]);
export type EntrySource = z.infer<typeof EntrySource>;
export const EntrySourceLabel: Record<EntrySource, string> = {
  manual: 'Гар бичилт',
  treasury: 'Касс, харилцах',
  /** Эхний үлдэгдэл (statements): журналаас засахгүй — /api/statements/opening-balances-ээр */
  opening: 'Эхний үлдэгдэл',
  /** Борлуулалт/худалдан авалтын нэхэмжлэх (invoicing): журналаас засахгүй — нэхэмжлэхээр цуцална */
  invoicing: 'Нэхэмжлэх',
  /** Бараа материалын баримт (inventory): журналаас засахгүй — баримтаар цуцална */
  inventory: 'Бараа материал',
  /** Үндсэн хөрөнгө (элэгдэл, олж авалт, данснаас хасалт): журналаас засахгүй — үндсэн хөрөнгийн хэсгээс */
  fixed_assets: 'Үндсэн хөрөнгө',
  /** Цалингийн тооцоо: журналаас засахгүй — цалингийн хэсгээс цуцална */
  payroll: 'Цалин',
  /** Iteration 11: ханшийн тэгшитгэл — журналаас засахгүй, «Ханшийн тэгшитгэл» хэсгээс цуцална */
  fx_revaluation: 'Ханшийн тэгшитгэл',
  /** Iteration 11: жилийн хаалт (орлого/зардлын хаалт) — «Хаалт» хэсгээс */
  closing: 'Хаалт',
};

export const JournalEntrySummary = z.object({
  id: uuid,
  /** Батлах үед олгоно, жишээ: "ЖБ-2026-000123". Ноорогт null */
  number: z.string().nullable(),
  date: isoDate,
  description: z.string(),
  reference: z.string().nullable(),
  status: EntryStatus,
  totalDebit: moneyString,
  totalCredit: moneyString,
  createdAt: z.string(),
  /** Сервер үргэлж илгээнэ */
  source: EntrySource.optional(),
});
export type JournalEntrySummary = z.infer<typeof JournalEntrySummary>;

export const JournalEntry = JournalEntrySummary.extend({
  lines: z.array(JournalLine),
  reversalOfId: uuid.nullable(),
  reversedById: uuid.nullable(),
  postedAt: z.string().nullable(),
});
export type JournalEntry = z.infer<typeof JournalEntry>;

export const ReverseInput = z.object({ date: isoDate, description: z.string().max(500).optional() });
export type ReverseInput = z.infer<typeof ReverseInput>;

export const JournalEntryQuery = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  status: EntryStatus.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type JournalEntryQuery = z.infer<typeof JournalEntryQuery>;

export type Paginated<T> = { items: T[]; total: number; page: number; pageSize: number };

export const DateRangeQuery = z.object({ from: isoDate, to: isoDate });
export const GeneralLedgerQuery = DateRangeQuery.extend({ accountId: uuid });

const balanceCols = {
  openingDebit: moneyString,
  openingCredit: moneyString,
  periodDebit: moneyString,
  periodCredit: moneyString,
  closingDebit: moneyString,
  closingCredit: moneyString,
};

/** Гүйлгээ баланс: зөвхөн posted бичилтээр. Бүлэг данс нэгтгэсэн дүнтэй, level-ээр догол мөр. */
export const TrialBalanceRow = z.object({
  accountId: uuid,
  code: z.string(),
  name: z.string(),
  isGroup: z.boolean(),
  level: z.number().int(),
  ...balanceCols,
});
export type TrialBalanceRow = z.infer<typeof TrialBalanceRow>;
export const TrialBalance = z.object({
  from: isoDate,
  to: isoDate,
  rows: z.array(TrialBalanceRow),
  /** Зөвхөн бүлэг биш дансны нийлбэр */
  totals: z.object(balanceCols),
});
export type TrialBalance = z.infer<typeof TrialBalance>;

export const GeneralLedgerLine = z.object({
  entryId: uuid,
  entryNumber: z.string(),
  date: isoDate,
  description: z.string(),
  debit: moneyString,
  credit: moneyString,
  /** Дансны хэвийн үлдэгдлийн чиглэлээр тооцсон гүйлгээний дараах үлдэгдэл */
  balance: moneyString,
});
export type GeneralLedgerLine = z.infer<typeof GeneralLedgerLine>;
export const GeneralLedger = z.object({
  account: Account,
  from: isoDate,
  to: isoDate,
  openingBalance: moneyString,
  lines: z.array(GeneralLedgerLine),
  closingBalance: moneyString,
});
export type GeneralLedger = z.infer<typeof GeneralLedger>;

// ───────────── Iteration 2 нэмэлт ─────────────

/**
 * POST /api/ledger/periods/years  CreateFiscalYearInput -> FiscalPeriod[]  (owner, chief_accountant)
 *   Компанийн fiscalYearStartMonth-оос эхлэх 12 үе үүсгэнэ. Аль нэг нь байвал 409.
 */
export const CreateFiscalYearInput = z.object({ year: z.number().int().min(2000).max(2100) });
export type CreateFiscalYearInput = z.infer<typeof CreateFiscalYearInput>;

/**
 * GET /api/ledger/reports/partner-balances?from&to&accountId?&partnerId? -> PartnerBalanceReport
 *   Авлага/өглөгийн товчоо: partnerId-тай posted/reversed мөрүүдээр, данс × харилцагчаар.
 *   Үлдэгдэл тэг бөгөөд гүйлгээгүй мөрийг гаргахгүй. Код, харилцагчийн нэрээр эрэмбэлнэ.
 */
export const PartnerBalanceQuery = DateRangeQuery.extend({
  accountId: uuid.optional(),
  partnerId: uuid.optional(),
});
export type PartnerBalanceQuery = z.infer<typeof PartnerBalanceQuery>;

export const PartnerBalanceRow = z.object({
  partnerId: uuid,
  partnerName: z.string(),
  registrationNumber: z.string().nullable(),
  accountId: uuid,
  accountCode: z.string(),
  accountName: z.string(),
  ...balanceCols,
});
export type PartnerBalanceRow = z.infer<typeof PartnerBalanceRow>;
export const PartnerBalanceReport = z.object({
  from: isoDate,
  to: isoDate,
  rows: z.array(PartnerBalanceRow),
  totals: z.object(balanceCols),
});
export type PartnerBalanceReport = z.infer<typeof PartnerBalanceReport>;
