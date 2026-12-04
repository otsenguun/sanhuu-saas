import { z } from 'zod';
import Decimal from 'decimal.js';
import { isoDate, moneyString, uuid } from './common';
import { AccountType } from './ledger';

/**
 * Санхүүгийн тайлан (СБТ, ОДТ) ба эхний үлдэгдэл — эзэмшигч: statements агент.
 * Бүх endpoint: Authorization: Bearer + X-Company-Id header шаардлагатай. Мөнгөн дүн: string ("1234.50", сөрөг "-50.00").
 *
 * Санхүүгийн тайлан (батлагдсан + буцаагдсан бичилтээр; ноорог орохгүй)
 *   GET  /api/statements/financial-position?date=YYYY-MM-DD   -> FinancialPositionReport   (бүх гишүүн)
 *        СБТ: `date`-ийн эцсийн үлдэгдэл + харьцуулах багана = өмнөх тайлант жилийн эцэс (comparativeDate).
 *        Хуримтлагдсан ашгийн мөрөнд хаагдаагүй орлого/зардлын цэвэр дүн (тайлант үеийн ашиг) багтана.
 *        balanced = Нийт хөрөнгө = Өр төлбөр + Эздийн өмч (хоёр баганад), difference = хөрөнгө − (өр + өмч).
 *   GET  /api/statements/income?from&to                        -> IncomeStatementReport     (бүх гишүүн)
 *        ОДТ: [from, to] хугацааны орлого/зардал + харьцуулах багана = ижил урттай өмнөх хугацаа
 *        (бүтэн сарууд бол ижил тооны өмнөх сарууд, үгүй бол ижил тооны өмнөх өдрүүд).
 *   Аль ч тайланд мөрд холбогдоогүй (unmapped) үлдэгдэлтэй данс тайланд ОРОХГҮЙ, `unmapped` жагсаалтад гарна —
 *   СБТ-д энэ нь `balanced=false` болгоно.
 *
 * Дансны тайлангийн мөрийн холбоос
 *   GET  /api/statements/account-mapping                       -> AccountMappingReport      (бүх гишүүн)
 *   PUT  /api/statements/account-mapping/:accountId  UpdateAccountMappingInput -> AccountMappingRow
 *        (owner, chief_accountant). lineCode=null → стандарт/эцэг дансныхаа мөрийг өвлөнө.
 *        Мөр нь "line" төрлийн, дансны төрөлтэй нийцсэн (хөрөнгө→asset, өр→liability, өмч→equity,
 *        орлого/зардал→income) байх ёстой, эс бөгөөс 400.
 *
 * Эхний үлдэгдэл
 *   GET  /api/statements/opening-balances                      -> OpeningBalances           (бүх гишүүн)
 *   PUT  /api/statements/opening-balances  OpeningBalancesInput -> OpeningBalances          (owner, chief_accountant)
 *        Компанид идэвхтэй ЯГ НЭГ эхний үлдэгдлийн бичилт (журналд source='opening', батлагдсан) байна.
 *        Огноо: өгсөн `date`, эс бөгөөс одоогийн бичилтийн огноо, эс бөгөөс хамгийн эхний нээлттэй үеийн 1-ний өдөр.
 *        Солих = хуучныг сторнодож (огноо нь хуучин бичилтийн огноо) шинийг батлах — нэг transaction-д.
 *        Тэг мөрүүдийг (Дт=Кт=0) хаяна; lines=[] бол эхний үлдэгдлийг цуцална (сторно).
 *        400: Дт≠Кт (зөрүүг харуулна), бүлэг/идэвхгүй/өөр компанийн данс, идэвхгүй харилцагч, үе бүртгэгдээгүй.
 *        409: хуучин бичилтийн эсвэл шинэ огнооны тайлант үе хаагдсан; огнооноос өмнө өөр батлагдсан бичилт байгаа.
 *   Эхний үлдэгдлийн бичилт нь огнооныхоо ӨМНӨХ өдрийн эцсийн үлдэгдлийг илэрхийлнэ: 2026-01-01-ний эхний үлдэгдэл
 *   нь 2025-12-31-ний СБТ (харьцуулах багана) болон 2026-01-01-ээс эхлэх гүйлгээ балансын "эхний үлдэгдэл"
 *   баганад орно. Журналаас (/api/ledger/journal-entries) засах/устгах/батлах/сторнодох → 409.
 */

// ───────────── Тайлангийн бүтэц ─────────────

export const StatementKind = z.enum(['financial_position', 'income']);
export type StatementKind = z.infer<typeof StatementKind>;
export const StatementKindLabel: Record<StatementKind, string> = {
  financial_position: 'Санхүүгийн байдлын тайлан',
  income: 'Орлогын дэлгэрэнгүй тайлан',
};
export const StatementKindShortLabel: Record<StatementKind, string> = {
  financial_position: 'СБТ',
  income: 'ОДТ',
};

/** header — гарчиг (дүнгүй); line — данснаас бүрдэх мөр; subtotal/total — томьёогоор бодсон дүн */
export const StatementLineKind = z.enum(['header', 'line', 'subtotal', 'total']);
export type StatementLineKind = z.infer<typeof StatementLineKind>;

/** Мөрийн хэсэг — дансны төрөлтэй нийцэх эсэхийг шалгахад */
export const StatementSection = z.enum(['asset', 'liability', 'equity', 'income']);
export type StatementSection = z.infer<typeof StatementSection>;
export const StatementSectionLabel: Record<StatementSection, string> = {
  asset: 'Хөрөнгө',
  liability: 'Өр төлбөр',
  equity: 'Эздийн өмч',
  income: 'Орлого, зардал',
};

export const StatementColumnLabel = {
  financial_position: { current: 'Эцсийн үлдэгдэл', comparative: 'Эхний үлдэгдэл (өмнөх жилийн эцэс)' },
  income: { current: 'Тайлант үе', comparative: 'Өмнөх үе' },
} as const;

/** Тайлангийн нэг мөр. header мөрөнд current/comparative = null */
export const StatementRow = z.object({
  code: z.string(),
  /** Маягтын мөрийн дугаар, жишээ: "1.1.1" */
  ref: z.string(),
  name: z.string(),
  kind: StatementLineKind,
  level: z.number().int(),
  current: moneyString.nullable(),
  comparative: moneyString.nullable(),
});
export type StatementRow = z.infer<typeof StatementRow>;

export const MoneyPair = z.object({ current: moneyString, comparative: moneyString });
export type MoneyPair = z.infer<typeof MoneyPair>;

/** Тайлангийн мөрд холбогдоогүй боловч үлдэгдэл/гүйлгээтэй данс — тайланд ороогүй */
export const UnmappedAccount = z.object({
  accountId: uuid,
  code: z.string(),
  name: z.string(),
  type: AccountType,
  /** Дансанд заасан боловч тодорхойлолтод байхгүй мөрийн код (null бол огт холбоогүй) */
  lineCode: z.string().nullable(),
  /** Дт − Кт цэвэр дүн (СБТ: үлдэгдэл, ОДТ: хугацааны гүйлгээ) */
  current: moneyString,
  comparative: moneyString,
});
export type UnmappedAccount = z.infer<typeof UnmappedAccount>;
export const UnmappedAccountsLabel = 'Тайлангийн мөрд холбогдоогүй данс (тайланд ороогүй)';

// ───────────── СБТ ─────────────

export const FinancialPositionQuery = z.object({ date: isoDate });
export type FinancialPositionQuery = z.infer<typeof FinancialPositionQuery>;

export const FinancialPositionReport = z.object({
  date: isoDate,
  /** Өмнөх тайлант жилийн эцэс (компанийн fiscalYearStartMonth-оор) */
  comparativeDate: isoDate,
  rows: z.array(StatementRow),
  totalAssets: MoneyPair,
  totalLiabilitiesAndEquity: MoneyPair,
  /** Хуримтлагдсан ашгийн мөрөнд нэмсэн хаагдаагүй орлого − зардал (тайлант үеийн ашиг) */
  unclosedProfit: MoneyPair,
  /** Хоёр баганад хөрөнгө = өр төлбөр + эздийн өмч эсэх */
  balanced: z.boolean(),
  /** Хөрөнгө − (өр төлбөр + эздийн өмч) */
  difference: MoneyPair,
  unmapped: z.array(UnmappedAccount),
});
export type FinancialPositionReport = z.infer<typeof FinancialPositionReport>;

// ───────────── ОДТ ─────────────

export const IncomeStatementQuery = z.object({ from: isoDate, to: isoDate });
export type IncomeStatementQuery = z.infer<typeof IncomeStatementQuery>;

export const IncomeStatementReport = z.object({
  from: isoDate,
  to: isoDate,
  comparativeFrom: isoDate,
  comparativeTo: isoDate,
  rows: z.array(StatementRow),
  /** Тайлант үеийн цэвэр ашиг (алдагдал) */
  netProfit: MoneyPair,
  unmapped: z.array(UnmappedAccount),
});
export type IncomeStatementReport = z.infer<typeof IncomeStatementReport>;

// ───────────── Дансны мөрийн холбоос ─────────────

export const StatementLineDef = z.object({
  code: z.string(),
  ref: z.string(),
  name: z.string(),
  statement: StatementKind,
  kind: StatementLineKind,
  level: z.number().int(),
  /** Зөвхөн kind=line: аль талын үлдэгдэл эерэг дүн болох (debit: Дт−Кт, credit: Кт−Дт) */
  nature: z.enum(['debit', 'credit']).nullable(),
  section: StatementSection.nullable(),
});
export type StatementLineDef = z.infer<typeof StatementLineDef>;

/** own — дансанд шууд; inherited — эцэг данснаас; standard — стандарт дансны төлөвлөгөөнөөс (кодоор) */
export const MappingOrigin = z.enum(['own', 'inherited', 'standard']);
export type MappingOrigin = z.infer<typeof MappingOrigin>;
export const MappingOriginLabel: Record<MappingOrigin, string> = {
  own: 'Дансанд тохируулсан',
  inherited: 'Эцэг данснаас',
  standard: 'Стандарт',
};

export const AccountMappingRow = z.object({
  accountId: uuid,
  code: z.string(),
  name: z.string(),
  type: AccountType,
  isGroup: z.boolean(),
  /** Дансанд шууд тохируулсан код (null бол өвлөнө) */
  ownLineCode: z.string().nullable(),
  /** Эцсийн (өвлөсөн ч бай) мөр; null бол холбогдоогүй */
  lineCode: z.string().nullable(),
  lineName: z.string().nullable(),
  statement: StatementKind.nullable(),
  origin: MappingOrigin.nullable(),
});
export type AccountMappingRow = z.infer<typeof AccountMappingRow>;

export const AccountMappingReport = z.object({
  lines: z.array(StatementLineDef),
  accounts: z.array(AccountMappingRow),
});
export type AccountMappingReport = z.infer<typeof AccountMappingReport>;

export const UpdateAccountMappingInput = z.object({
  lineCode: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]*$/, 'Мөрийн код буруу')
    .nullable(),
});
export type UpdateAccountMappingInput = z.infer<typeof UpdateAccountMappingInput>;

// ───────────── Эхний үлдэгдэл ─────────────

export const OpeningBalanceLineInput = z
  .object({
    accountId: uuid,
    partnerId: uuid.nullable().optional(),
    debit: moneyString.default('0.00'),
    credit: moneyString.default('0.00'),
  })
  .refine((l) => {
    const d = new Decimal(l.debit);
    const c = new Decimal(l.credit);
    return d.gte(0) && c.gte(0) && (d.isZero() || c.isZero());
  }, 'Мөр бүр зөвхөн дебит эсвэл кредит дүнтэй байна (сөрөг дүнгүй)');
export type OpeningBalanceLineInput = z.infer<typeof OpeningBalanceLineInput>;

export const OpeningBalancesInput = z.object({
  /** Заагаагүй бол одоогийн бичилтийн огноо, эс бөгөөс хамгийн эхний нээлттэй үеийн эхний өдөр */
  date: isoDate.optional(),
  /** Тэг мөрүүдийг хаяна. Хоосон бол эхний үлдэгдлийг цуцална */
  lines: z.array(OpeningBalanceLineInput).max(5000),
});
export type OpeningBalancesInput = z.infer<typeof OpeningBalancesInput>;

export const OpeningBalanceLine = z.object({
  accountId: uuid,
  accountCode: z.string(),
  accountName: z.string(),
  partnerId: uuid.nullable(),
  partnerName: z.string().nullable(),
  debit: moneyString,
  credit: moneyString,
});
export type OpeningBalanceLine = z.infer<typeof OpeningBalanceLine>;

export const OpeningBalances = z.object({
  /** Идэвхтэй эхний үлдэгдлийн журналын бичилт (байхгүй бол null) */
  entry: z
    .object({ id: uuid, number: z.string(), date: isoDate, postedAt: z.string().nullable() })
    .nullable(),
  /** Шинээр оруулахад санал болгох огноо: хамгийн эхний нээлттэй үеийн эхний өдөр (нээлттэй үе байхгүй бол null) */
  defaultDate: isoDate.nullable(),
  /** Одоо засах боломжтой эсэх (бичилтийн үе нээлттэй, эсвэл бичилтгүй бөгөөд нээлттэй үе байгаа) */
  editable: z.boolean(),
  lines: z.array(OpeningBalanceLine),
  totalDebit: moneyString,
  totalCredit: moneyString,
});
export type OpeningBalances = z.infer<typeof OpeningBalances>;

/** Формд: эхний үлдэгдлийн Дт/Кт нийлбэр ба зөрүү (Дт − Кт). Тэнцсэн бол difference = "0.00" */
export function openingBalanceTotals(lines: { debit?: string; credit?: string }[]): {
  totalDebit: string;
  totalCredit: string;
  difference: string;
} {
  let d = new Decimal(0);
  let c = new Decimal(0);
  for (const l of lines) {
    d = d.plus(l.debit || 0);
    c = c.plus(l.credit || 0);
  }
  return { totalDebit: d.toFixed(2), totalCredit: c.toFixed(2), difference: d.minus(c).toFixed(2) };
}

/**
 * Iteration 12: Мөнгөн гүйлгээний тайлан (шууд арга). Мөр нь СБТ/ОДТ-тай ижил StatementRow; зарлагын мөрүүд эерэг.
 * balanced — эхний үлдэгдэл + цэвэр гүйлгээ = бодит эцсийн үлдэгдэл.
 */
export const CASH_FLOW_TITLE = 'Мөнгөн гүйлгээний тайлан';
export const CashFlowReport = z.object({
  from: isoDate,
  to: isoDate,
  comparativeFrom: isoDate,
  comparativeTo: isoDate,
  rows: z.array(StatementRow),
  netChange: MoneyPair,
  openingCash: MoneyPair,
  closingCash: MoneyPair,
  balanced: z.boolean(),
  difference: MoneyPair,
});
export type CashFlowReport = z.infer<typeof CashFlowReport>;

/**
 * Iteration 12: Өмчийн өөрчлөлтийн тайлан (ӨӨТ). Багана = СБТ-ийн өмчийн мөрүүд (+ нийт); мөр = эхний үлдэгдэл,
 * тайлант үеийн цэвэр ашиг, бусад өөрчлөлт, эцсийн үлдэгдэл. Хасах утгатай (халаасны хувьцаа г.м.) баганыг сөрөгөөр.
 */
export const EQUITY_CHANGES_TITLE = 'Өмчийн өөрчлөлтийн тайлан';
export const EquityChangesRowKey = z.enum(['opening', 'profit', 'other', 'closing']);
export type EquityChangesRowKey = z.infer<typeof EquityChangesRowKey>;
export const EquityChangesReport = z.object({
  from: isoDate,
  to: isoDate,
  columns: z.array(z.object({ code: z.string(), name: z.string() })),
  rows: z.array(
    z.object({
      key: EquityChangesRowKey,
      label: z.string(),
      /** columns-ийн дарааллаар */
      amounts: z.array(moneyString),
      total: moneyString,
    }),
  ),
});
export type EquityChangesReport = z.infer<typeof EquityChangesReport>;
