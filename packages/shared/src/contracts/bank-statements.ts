import { z } from 'zod';
import { isoDate, moneyString, uuid } from './common';

/**
 * Банкны хуулга импорт ба тулгалт (Iteration 14) — эзэмшигч: treasury агент. Бүх endpoint: Bearer + X-Company-Id.
 * Бичих: owner, chief_accountant, accountant. Унших: бүх гишүүн.
 *
 * Файлыг (xlsx/csv) ХӨТӨЧ дээр уншиж, хэрэглэгчийн тохируулсан баганын профайлаар (BankStatementImportProfile — харилцах данс
 * бүрт хадгална) мөр болгон хувиргаад серверт илгээнэ. Сервер мөрийг хадгалж, давхардлыг (данс × огноо × дүн × гүйлгээний
 * утга × лавлагаа-ийн hash) алгасна. Одоогоор зөвхөн ТӨГРӨГИЙН харилцах данс (валютын данс → 400).
 *
 *   GET  /api/treasury/accounts/:id/import-profile                 -> BankStatementImportProfile | null
 *   PUT  /api/treasury/accounts/:id/import-profile  BankStatementImportProfile -> BankStatementImportProfile
 *   POST /api/treasury/bank-statements/import  BankStatementImportInput -> BankStatementImportResult (201)
 *   GET  /api/treasury/bank-statements/imports?cashBankAccountId     -> BankStatementImport[] (шинэ нь эхэндээ)
 *   GET  /api/treasury/bank-statements/lines?cashBankAccountId&status&from&to&search&page&pageSize
 *                                                                    -> Paginated<BankStatementLine> (санал/suggestion-той)
 *   POST /api/treasury/bank-statements/lines/:id/post   PostBankStatementLineInput -> BankStatementLine
 *        Мөнгөн баримт (дүн > 0 → receipt, < 0 → payment; дүн = |amount|, огноо = мөрийн огноо) үүсгэж БАТАЛНА;
 *        settleLineId өгсөн бол тухайн нээлттэй мөр (arap)-тэй мөнгөн баримтын харьцсан дансны мөрийг тулгана
 *        (дүн = min(хоёрын үлдэгдэл)). partnerId + counterpartyAccount байвал харилцагчийн bankAccounts-д нэмнэ (сурах).
 *        Төлөв: new|ignored → posted. posted мөрийг дахин → 409.
 *   POST /api/treasury/bank-statements/lines/:id/ignore   -> BankStatementLine (new → ignored)
 *   POST /api/treasury/bank-statements/lines/:id/restore  -> BankStatementLine (ignored → new; posted мөрийн мөнгөн баримт
 *        цуцлагдсан бол posted → new болгож cashDocumentId-г цэвэрлэнэ)
 *   POST /api/treasury/bank-statements/lines/post-suggested  { ids: uuid[] } -> BulkPostResult
 *        Зөвхөн confidence='high' санал бүхий мөрүүдийг санал ёсоор батална; бусдыг алгасаж шалтгааныг буцаана.
 *
 * Дүрэм (BankRule): гүйлгээний утга / харьцсан нэр-д keyword (жижиг том үсэг хамаарахгүй) агуулагдвал загвар эсвэл данс
 *   (+ харилцагч)-ыг санал болгоно. priority бага нь эхэлж шалгагдана.
 *   GET/POST /api/treasury/bank-rules, PUT/DELETE /api/treasury/bank-rules/:id
 *
 * Санал (BankStatementSuggestion), дарааллаар:
 *   1. Харилцагч: counterpartyAccount = partner.bankAccounts-ийн аль нэг (high) → гүйлгээний утга/нэрэнд 7 оронтой
 *      регистр = partner.registrationNumber (high) → нэр таарах (normalize: ХХК/ХК/LLC/«» хасаж, жижиг үсэг; medium).
 *   2. Нээлттэй мөр (arap): харилцагч тодорхой бол, дүн > 0 → авлагын (receivable) бууруулах биш нэмэгдүүлэх мөр; дүн < 0 →
 *      өглөгийн (payable) нэмэгдүүлэх мөр; үлдэгдэл = |amount| бол high, эс бөгөөс хамгийн хуучин нээлттэй мөр (medium).
 *      Харьцсан данс = тухайн мөрийн данс.
 *   3. Дүрэм таарвал түүний загвар/данс (high).
 *   4. Эс бөгөөс харилцагч тодорхой бол: дүн > 0 → авлагын тооцооны данс (1201), < 0 → өглөгийн (3101) (medium).
 *   confidence: high | medium | none.
 */

export const BankStatementLineStatus = z.enum(['new', 'posted', 'ignored']);
export type BankStatementLineStatus = z.infer<typeof BankStatementLineStatus>;
export const BankStatementLineStatusLabel: Record<BankStatementLineStatus, string> = {
  new: 'Шинэ',
  posted: 'Бүртгэсэн',
  ignored: 'Алгассан',
};

/** Баганын индекс 0-ээс; хөтөч дээр хэрэглэнэ. Серверт хадгалахаас өөр утгагүй. */
export const BankStatementImportProfile = z.object({
  /** Өгөгдөл эхлэх мөр (1-ээс, гарчгийн дараах) */
  firstDataRow: z.number().int().min(1).max(100),
  dateColumn: z.number().int().min(0).max(100),
  /** dd.MM.yyyy | yyyy-MM-dd | MM/dd/yyyy | dd/MM/yyyy | excel (Excel огнооны тоо/Date) */
  dateFormat: z.enum(['dd.MM.yyyy', 'yyyy-MM-dd', 'MM/dd/yyyy', 'dd/MM/yyyy', 'yyyy.MM.dd', 'excel']),
  descriptionColumn: z.number().int().min(0).max(100),
  /** signed: нэг багана (+ орлого / − зарлага); split: орлого ба зарлага тусдаа багана */
  amountMode: z.enum(['signed', 'split']),
  amountColumn: z.number().int().min(0).max(100).nullable(),
  creditColumn: z.number().int().min(0).max(100).nullable(),
  debitColumn: z.number().int().min(0).max(100).nullable(),
  referenceColumn: z.number().int().min(0).max(100).nullable(),
  counterpartyNameColumn: z.number().int().min(0).max(100).nullable(),
  counterpartyAccountColumn: z.number().int().min(0).max(100).nullable(),
  /** Тоон тэмдэгт: '.' эсвэл ',' (аравтын) */
  decimalSeparator: z.enum(['.', ',']).default('.'),
});
export type BankStatementImportProfile = z.infer<typeof BankStatementImportProfile>;

export const BankStatementLineInput = z.object({
  date: isoDate,
  /** + орлого (бэлэн мөнгө орсон), − зарлага */
  amount: moneyString.refine((v) => Number(v) !== 0, 'Дүн 0 байж болохгүй'),
  description: z.string().trim().max(1000).default(''),
  reference: z.string().trim().max(200).nullable().default(null),
  counterpartyName: z.string().trim().max(300).nullable().default(null),
  counterpartyAccount: z.string().trim().max(64).nullable().default(null),
});
export type BankStatementLineInput = z.infer<typeof BankStatementLineInput>;

export const BankStatementImportInput = z.object({
  cashBankAccountId: uuid,
  fileName: z.string().trim().max(300).default(''),
  lines: z.array(BankStatementLineInput).min(1).max(5000),
});
export type BankStatementImportInput = z.infer<typeof BankStatementImportInput>;

export const BankStatementImportResult = z.object({
  importId: uuid,
  created: z.number().int(),
  duplicates: z.number().int(),
});
export type BankStatementImportResult = z.infer<typeof BankStatementImportResult>;

export const BankStatementImport = z.object({
  id: uuid,
  cashBankAccountId: uuid,
  fileName: z.string(),
  lineCount: z.number().int(),
  duplicateCount: z.number().int(),
  createdAt: z.string(),
  createdByName: z.string().nullable(),
});
export type BankStatementImport = z.infer<typeof BankStatementImport>;

export const SuggestionConfidence = z.enum(['high', 'medium', 'none']);
export type SuggestionConfidence = z.infer<typeof SuggestionConfidence>;

export const BankStatementSuggestion = z.object({
  confidence: SuggestionConfidence,
  partner: z.object({ id: uuid, name: z.string(), matchedBy: z.enum(['bank_account', 'registration_number', 'name']) }).nullable(),
  templateId: uuid.nullable(),
  counterAccount: z.object({ id: uuid, code: z.string(), name: z.string() }).nullable(),
  /** Тулгах нээлттэй мөр (arap) */
  openItem: z
    .object({ lineId: uuid, entryNumber: z.string().nullable(), documentNumber: z.string().nullable(), date: isoDate, remaining: moneyString })
    .nullable(),
  ruleId: uuid.nullable(),
  /** Хэрэглэгчид харуулах тайлбар */
  reason: z.string(),
});
export type BankStatementSuggestion = z.infer<typeof BankStatementSuggestion>;

export const BankStatementLine = z.object({
  id: uuid,
  importId: uuid,
  cashBankAccountId: uuid,
  date: isoDate,
  amount: moneyString,
  description: z.string(),
  reference: z.string().nullable(),
  counterpartyName: z.string().nullable(),
  counterpartyAccount: z.string().nullable(),
  status: BankStatementLineStatus,
  cashDocument: z.object({ id: uuid, number: z.string().nullable(), status: z.enum(['draft', 'posted', 'cancelled']) }).nullable(),
  /** status='new' үед л */
  suggestion: BankStatementSuggestion.nullable(),
});
export type BankStatementLine = z.infer<typeof BankStatementLine>;

export const BankStatementLineQuery = z.object({
  cashBankAccountId: uuid,
  status: BankStatementLineStatus.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type BankStatementLineQuery = z.infer<typeof BankStatementLineQuery>;

export const PostBankStatementLineInput = z
  .object({
    templateId: uuid.nullable().default(null),
    counterAccountId: uuid,
    partnerId: uuid.nullable().default(null),
    description: z.string().trim().min(1).max(500),
    /** Тулгах arap нээлттэй мөр (харьцсан данс ба харилцагч таарах ёстой) */
    settleLineId: uuid.nullable().default(null),
  })
  .refine((v) => !v.settleLineId || !!v.partnerId, { path: ['partnerId'], message: 'Тулгахад харилцагч заавал' });
export type PostBankStatementLineInput = z.infer<typeof PostBankStatementLineInput>;

export const BulkPostResult = z.object({
  posted: z.number().int(),
  skipped: z.array(z.object({ id: uuid, reason: z.string() })),
});
export type BulkPostResult = z.infer<typeof BulkPostResult>;

export const BankRule = z.object({
  id: uuid,
  keyword: z.string(),
  direction: z.enum(['in', 'out', 'any']),
  templateId: uuid.nullable(),
  counterAccount: z.object({ id: uuid, code: z.string(), name: z.string() }).nullable(),
  partner: z.object({ id: uuid, name: z.string() }).nullable(),
  priority: z.number().int(),
  isActive: z.boolean(),
});
export type BankRule = z.infer<typeof BankRule>;

export const BankRuleInput = z
  .object({
    keyword: z.string().trim().min(2).max(100),
    direction: z.enum(['in', 'out', 'any']).default('any'),
    templateId: uuid.nullable().default(null),
    counterAccountId: uuid.nullable().default(null),
    partnerId: uuid.nullable().default(null),
    priority: z.number().int().min(0).max(1000).default(100),
    isActive: z.boolean().default(true),
  })
  .refine((r) => !!r.templateId || !!r.counterAccountId, { path: ['counterAccountId'], message: 'Загвар эсвэл данс сонгоно уу' });
export type BankRuleInput = z.infer<typeof BankRuleInput>;
