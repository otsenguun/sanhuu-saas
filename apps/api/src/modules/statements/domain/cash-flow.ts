import Decimal from 'decimal.js';
import type { MoneyPair, StatementRow } from '@sanhuu/shared';
import { dec, fmt, ZERO } from '../../ledger/domain/money';
import { COLUMN_COUNT, computeRows, type RowDef } from './compute';

/**
 * Iteration 12: Мөнгөн гүйлгээний тайлан (МГТ), шууд арга.
 *
 * ЗАГВАР: мөрийн нэр, дугаар нь Сангийн яамны санхүүгийн тайлангийн маягтын МГТ-ийн бүтцийг дагасан — одоо мөрдөж
 * буй албан ёсны маягт (e-balance)-тай мэргэшсэн нягтлан бодогчоор тулгаж баталгаажуулна.
 *
 * Арга: мөнгөн хөрөнгийн (СБТ-ийн BS_CASH мөрийн) дансанд хүрсэн бичилт бүрийн мөнгөн бус мөр нэг бүр нь
 * −(Дт−Кт) хэмжээний мөнгөн гүйлгээ (бичилт тэнцүү тул нийлбэр нь мөнгөний өөрчлөлттэй яг тэнцэнэ; касс ↔ харилцах
 * шилжүүлэг гүйлгээ үүсгэхгүй). Гүйлгээг харьцсан дансны СБТ/ОДТ мөр ба чиглэлээр (орлого/зарлага) ангилна.
 * Ханшийн тэгшитгэлийн бичилт → «Валютын ханшийн зөрүү»; эхний үлдэгдлийн бичилт → эхний үлдэгдэлд.
 */
const H = (code: string, ref: string, name: string, level: number): RowDef => ({ code, ref, name, kind: 'header', level, formula: [] });
const L = (code: string, ref: string, name: string, level = 2): RowDef => ({ code, ref, name, kind: 'line', level, formula: [] });
const S = (code: string, ref: string, name: string, level: number, terms: string[], kind: 'subtotal' | 'total' = 'subtotal'): RowDef => ({
  code,
  ref,
  name,
  kind,
  level,
  formula: terms.map((t) => (t.startsWith('-') ? { code: t.slice(1), sign: -1 as const } : { code: t, sign: 1 as const })),
});

const OP_IN = ['CF_OP_IN_SALES', 'CF_OP_IN_ROYALTY', 'CF_OP_IN_INSURANCE', 'CF_OP_IN_TAX_REFUND', 'CF_OP_IN_GRANTS', 'CF_OP_IN_OTHER'];
const OP_OUT = [
  'CF_OP_OUT_EMPLOYEES',
  'CF_OP_OUT_SOCIAL',
  'CF_OP_OUT_INVENTORY',
  'CF_OP_OUT_OPERATING',
  'CF_OP_OUT_FUEL',
  'CF_OP_OUT_INTEREST',
  'CF_OP_OUT_TAX',
  'CF_OP_OUT_INSURANCE',
  'CF_OP_OUT_OTHER',
];
const INV_IN = ['CF_INV_IN_PPE', 'CF_INV_IN_INTANGIBLE', 'CF_INV_IN_INVESTMENTS', 'CF_INV_IN_OTHER_LT', 'CF_INV_IN_LOANS', 'CF_INV_IN_INTEREST', 'CF_INV_IN_DIVIDENDS'];
const INV_OUT = ['CF_INV_OUT_PPE', 'CF_INV_OUT_INTANGIBLE', 'CF_INV_OUT_INVESTMENTS', 'CF_INV_OUT_OTHER_LT', 'CF_INV_OUT_LOANS'];
const FIN_IN = ['CF_FIN_IN_BORROWINGS', 'CF_FIN_IN_SHARES', 'CF_FIN_IN_DONATIONS'];
const FIN_OUT = ['CF_FIN_OUT_BORROWINGS', 'CF_FIN_OUT_LEASE', 'CF_FIN_OUT_TREASURY', 'CF_FIN_OUT_DIVIDENDS'];

/** Зарлагын мөрүүд эерэг дүнтэй (маягтад "(−)"), цэвэр гүйлгээ = орлого − зарлага */
export const CASH_FLOW_LINES: RowDef[] = [
  H('CF_OP', '1', 'Үндсэн үйл ажиллагааны мөнгөн гүйлгээ', 0),
  L('CF_OP_IN_SALES', '1.1.1', 'Бараа борлуулсан, үйлчилгээ үзүүлсний орлого'),
  L('CF_OP_IN_ROYALTY', '1.1.2', 'Эрхийн шимтгэл, хураамж, төлбөрийн орлого'),
  L('CF_OP_IN_INSURANCE', '1.1.3', 'Даатгалын нөхвөрөөс хүлээн авсан мөнгө'),
  L('CF_OP_IN_TAX_REFUND', '1.1.4', 'Буцаан авсан албан татвар'),
  L('CF_OP_IN_GRANTS', '1.1.5', 'Татаас, санхүүжилтийн орлого'),
  L('CF_OP_IN_OTHER', '1.1.6', 'Бусад мөнгөн орлого'),
  S('CF_OP_IN', '1.1', 'Мөнгөн орлогын дүн (+)', 1, OP_IN),
  L('CF_OP_OUT_EMPLOYEES', '1.2.1', 'Ажиллагчдад төлсөн'),
  L('CF_OP_OUT_SOCIAL', '1.2.2', 'Нийгмийн даатгалын байгууллагад төлсөн'),
  L('CF_OP_OUT_INVENTORY', '1.2.3', 'Бараа материал худалдан авахад төлсөн'),
  L('CF_OP_OUT_OPERATING', '1.2.4', 'Ашиглалтын зардалд төлсөн'),
  L('CF_OP_OUT_FUEL', '1.2.5', 'Түлш, шатахуун, тээврийн хөлс, сэлбэг хэрэгсэлд төлсөн'),
  L('CF_OP_OUT_INTEREST', '1.2.6', 'Хүүний төлбөрт төлсөн'),
  L('CF_OP_OUT_TAX', '1.2.7', 'Татварын байгууллагад төлсөн'),
  L('CF_OP_OUT_INSURANCE', '1.2.8', 'Даатгалын төлбөрт төлсөн'),
  L('CF_OP_OUT_OTHER', '1.2.9', 'Бусад мөнгөн зарлага'),
  S('CF_OP_OUT', '1.2', 'Мөнгөн зарлагын дүн (−)', 1, OP_OUT),
  S('CF_OP_NET', '1.3', 'Үндсэн үйл ажиллагааны цэвэр мөнгөн гүйлгээний дүн', 1, ['CF_OP_IN', '-CF_OP_OUT']),
  H('CF_INV', '2', 'Хөрөнгө оруулалтын үйл ажиллагааны мөнгөн гүйлгээ', 0),
  L('CF_INV_IN_PPE', '2.1.1', 'Үндсэн хөрөнгө борлуулсны орлого'),
  L('CF_INV_IN_INTANGIBLE', '2.1.2', 'Биет бус хөрөнгө борлуулсны орлого'),
  L('CF_INV_IN_INVESTMENTS', '2.1.3', 'Хөрөнгө оруулалт борлуулсны орлого'),
  L('CF_INV_IN_OTHER_LT', '2.1.4', 'Бусад урт хугацаат хөрөнгө борлуулсны орлого'),
  L('CF_INV_IN_LOANS', '2.1.5', 'Бусдад олгосон зээл, мөнгөн урьдчилгааны буцаалт'),
  L('CF_INV_IN_INTEREST', '2.1.6', 'Хүлээн авсан хүүний орлого'),
  L('CF_INV_IN_DIVIDENDS', '2.1.7', 'Хүлээн авсан ногдол ашиг'),
  S('CF_INV_IN', '2.1', 'Мөнгөн орлогын дүн (+)', 1, INV_IN),
  L('CF_INV_OUT_PPE', '2.2.1', 'Үндсэн хөрөнгө олж эзэмшихэд төлсөн'),
  L('CF_INV_OUT_INTANGIBLE', '2.2.2', 'Биет бус хөрөнгө олж эзэмшихэд төлсөн'),
  L('CF_INV_OUT_INVESTMENTS', '2.2.3', 'Хөрөнгө оруулалт олж эзэмшихэд төлсөн'),
  L('CF_INV_OUT_OTHER_LT', '2.2.4', 'Бусад урт хугацаат хөрөнгө олж эзэмшихэд төлсөн'),
  L('CF_INV_OUT_LOANS', '2.2.5', 'Бусдад олгосон зээл болон мөнгөн урьдчилгаа'),
  S('CF_INV_OUT', '2.2', 'Мөнгөн зарлагын дүн (−)', 1, INV_OUT),
  S('CF_INV_NET', '2.3', 'Хөрөнгө оруулалтын үйл ажиллагааны цэвэр мөнгөн гүйлгээний дүн', 1, ['CF_INV_IN', '-CF_INV_OUT']),
  H('CF_FIN', '3', 'Санхүүгийн үйл ажиллагааны мөнгөн гүйлгээ', 0),
  L('CF_FIN_IN_BORROWINGS', '3.1.1', 'Зээл авсан, өрийн үнэт цаас гаргаснаас хүлээн авсан мөнгө'),
  L('CF_FIN_IN_SHARES', '3.1.2', 'Хувьцаа болон өмчийн бусад үнэт цаас гаргаснаас хүлээн авсан мөнгө'),
  L('CF_FIN_IN_DONATIONS', '3.1.3', 'Төрөл бүрийн хандив'),
  S('CF_FIN_IN', '3.1', 'Мөнгөн орлогын дүн (+)', 1, FIN_IN),
  L('CF_FIN_OUT_BORROWINGS', '3.2.1', 'Зээл, өрийн үнэт цаасны төлбөрт төлсөн'),
  L('CF_FIN_OUT_LEASE', '3.2.2', 'Санхүүгийн түрээсийн өглөгт төлсөн'),
  L('CF_FIN_OUT_TREASURY', '3.2.3', 'Хувьцаа буцаан худалдан авахад төлсөн'),
  L('CF_FIN_OUT_DIVIDENDS', '3.2.4', 'Төлсөн ногдол ашиг'),
  S('CF_FIN_OUT', '3.2', 'Мөнгөн зарлагын дүн (−)', 1, FIN_OUT),
  S('CF_FIN_NET', '3.3', 'Санхүүгийн үйл ажиллагааны цэвэр мөнгөн гүйлгээний дүн', 1, ['CF_FIN_IN', '-CF_FIN_OUT']),
  L('CF_FX', '4', 'Валютын ханшийн зөрүү', 0),
  S('CF_NET', '5', 'Бүх цэвэр мөнгөн гүйлгээ', 0, ['CF_OP_NET', 'CF_INV_NET', 'CF_FIN_NET', 'CF_FX'], 'total'),
  L('CF_OPENING', '6', 'Мөнгө, түүнтэй адилтгах хөрөнгийн эхний үлдэгдэл', 0),
  S('CF_CLOSING', '7', 'Мөнгө, түүнтэй адилтгах хөрөнгийн эцсийн үлдэгдэл', 0, ['CF_OPENING', 'CF_NET'], 'total'),
];

/** СБТ-ийн мөнгөн хөрөнгийн мөр — энэ мөрд холбогдсон данснууд "мөнгө" */
export const CASH_STATEMENT_LINE = 'BS_CASH';

const IN_RULES: Record<string, string> = {
  IS_REVENUE: 'CF_OP_IN_SALES',
  BS_TRADE_RECEIVABLES: 'CF_OP_IN_SALES',
  BS_DEFERRED_REVENUE: 'CF_OP_IN_SALES',
  IS_ROYALTY_INCOME: 'CF_OP_IN_ROYALTY',
  IS_RENTAL_INCOME: 'CF_OP_IN_ROYALTY',
  BS_TAX_RECEIVABLES: 'CF_OP_IN_TAX_REFUND',
  BS_TAX_PAYABLE: 'CF_OP_IN_TAX_REFUND',
  BS_PPE: 'CF_INV_IN_PPE',
  IS_PPE_DISPOSAL_GAINS_LOSSES: 'CF_INV_IN_PPE',
  BS_INTANGIBLE_ASSETS: 'CF_INV_IN_INTANGIBLE',
  IS_INTANGIBLE_DISPOSAL_GAINS_LOSSES: 'CF_INV_IN_INTANGIBLE',
  BS_LONG_TERM_INVESTMENTS: 'CF_INV_IN_INVESTMENTS',
  BS_OTHER_FINANCIAL_ASSETS: 'CF_INV_IN_INVESTMENTS',
  IS_INVESTMENT_DISPOSAL_GAINS_LOSSES: 'CF_INV_IN_INVESTMENTS',
  BS_INVESTMENT_PROPERTY: 'CF_INV_IN_OTHER_LT',
  BS_BIOLOGICAL_ASSETS: 'CF_INV_IN_OTHER_LT',
  BS_EXPLORATION_ASSETS: 'CF_INV_IN_OTHER_LT',
  BS_OTHER_NON_CURRENT_ASSETS: 'CF_INV_IN_OTHER_LT',
  IS_INTEREST_INCOME: 'CF_INV_IN_INTEREST',
  IS_DIVIDEND_INCOME: 'CF_INV_IN_DIVIDENDS',
  BS_SHORT_TERM_BORROWINGS: 'CF_FIN_IN_BORROWINGS',
  BS_LONG_TERM_BORROWINGS: 'CF_FIN_IN_BORROWINGS',
  BS_SHARE_CAPITAL: 'CF_FIN_IN_SHARES',
  BS_SHARE_PREMIUM: 'CF_FIN_IN_SHARES',
  BS_TREASURY_SHARES: 'CF_FIN_IN_SHARES',
};

const OUT_RULES: Record<string, string> = {
  BS_WAGES_PAYABLE: 'CF_OP_OUT_EMPLOYEES',
  BS_SOCIAL_INSURANCE_PAYABLE: 'CF_OP_OUT_SOCIAL',
  BS_TRADE_PAYABLES: 'CF_OP_OUT_INVENTORY',
  BS_INVENTORIES: 'CF_OP_OUT_INVENTORY',
  IS_COST_OF_SALES: 'CF_OP_OUT_INVENTORY',
  IS_SELLING_EXPENSES: 'CF_OP_OUT_OPERATING',
  IS_ADMIN_EXPENSES: 'CF_OP_OUT_OPERATING',
  BS_PREPAYMENTS: 'CF_OP_OUT_OPERATING',
  IS_FINANCE_COSTS: 'CF_OP_OUT_INTEREST',
  BS_INTEREST_PAYABLE: 'CF_OP_OUT_INTEREST',
  BS_TAX_PAYABLE: 'CF_OP_OUT_TAX',
  BS_TAX_RECEIVABLES: 'CF_OP_OUT_TAX',
  IS_INCOME_TAX: 'CF_OP_OUT_TAX',
  BS_PPE: 'CF_INV_OUT_PPE',
  BS_INTANGIBLE_ASSETS: 'CF_INV_OUT_INTANGIBLE',
  BS_LONG_TERM_INVESTMENTS: 'CF_INV_OUT_INVESTMENTS',
  BS_OTHER_FINANCIAL_ASSETS: 'CF_INV_OUT_INVESTMENTS',
  BS_INVESTMENT_PROPERTY: 'CF_INV_OUT_OTHER_LT',
  BS_BIOLOGICAL_ASSETS: 'CF_INV_OUT_OTHER_LT',
  BS_EXPLORATION_ASSETS: 'CF_INV_OUT_OTHER_LT',
  BS_OTHER_NON_CURRENT_ASSETS: 'CF_INV_OUT_OTHER_LT',
  BS_SHORT_TERM_BORROWINGS: 'CF_FIN_OUT_BORROWINGS',
  BS_LONG_TERM_BORROWINGS: 'CF_FIN_OUT_BORROWINGS',
  BS_TREASURY_SHARES: 'CF_FIN_OUT_TREASURY',
  BS_DIVIDENDS_PAYABLE: 'CF_FIN_OUT_DIVIDENDS',
  BS_RETAINED_EARNINGS: 'CF_FIN_OUT_DIVIDENDS',
};

/** Мөнгөн гүйлгээний мөр: харьцсан дансны тайлангийн мөр ба чиглэлээр; тохирохгүй бол «бусад» */
export function classifyCashFlow(statementLine: string | null | undefined, inflow: boolean): string {
  const rules = inflow ? IN_RULES : OUT_RULES;
  return (statementLine && rules[statementLine]) || (inflow ? 'CF_OP_IN_OTHER' : 'CF_OP_OUT_OTHER');
}

/** Мөнгөн дансанд хүрсэн бичилтийн мөнгөн бус мөр (нэг баганад): net = Σ(Дт−Кт) */
export interface CounterFlow {
  column: number;
  source: string;
  accountId: string;
  net: Decimal.Value;
}

export interface CashFlowResult {
  rows: StatementRow[];
  netChange: MoneyPair;
  openingCash: MoneyPair;
  closingCash: MoneyPair;
  /** Эхний үлдэгдэл + цэвэр гүйлгээ = бодит эцсийн үлдэгдэл эсэх */
  balanced: boolean;
  difference: MoneyPair;
}

/**
 * `opening` — багана бүрийн эхний үлдэгдэл (эхний үлдэгдлийн бичилтийг оруулан); `actualClosing` — бодит эцсийн үлдэгдэл.
 * Ханшийн тэгшитгэлийн бичилт → CF_FX; бусад нь харьцсан дансны мөрөөр.
 */
export function buildCashFlow(
  flows: CounterFlow[],
  lineOf: (accountId: string) => string | null | undefined,
  opening: Decimal.Value[],
  actualClosing: Decimal.Value[],
): CashFlowResult {
  const detail = new Map<string, Decimal[]>();
  const addTo = (code: string, col: number, v: Decimal) => {
    const cur = detail.get(code) ?? Array.from({ length: COLUMN_COUNT }, () => ZERO);
    cur[col] = cur[col].plus(v);
    detail.set(code, cur);
  };
  for (const f of flows) {
    const flow = dec(f.net).neg();
    if (flow.isZero()) continue;
    if (f.source === 'fx_revaluation') addTo('CF_FX', f.column, flow);
    else addTo(classifyCashFlow(lineOf(f.accountId), flow.gt(0)), f.column, flow.abs());
  }
  for (let c = 0; c < COLUMN_COUNT; c++) addTo('CF_OPENING', c, dec(opening[c]));
  const { rows, values } = computeRows(CASH_FLOW_LINES, detail);
  const pair = (a: Decimal[]): MoneyPair => ({ current: fmt(a[0]), comparative: fmt(a[1]) });
  const closing = values.get('CF_CLOSING')!;
  const difference = closing.map((v, i) => dec(actualClosing[i]).minus(v));
  return {
    rows,
    netChange: pair(values.get('CF_NET')!),
    openingCash: pair(values.get('CF_OPENING')!),
    closingCash: pair(closing),
    balanced: difference.every((d) => d.isZero()),
    difference: pair(difference),
  };
}
