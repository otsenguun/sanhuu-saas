import Decimal from 'decimal.js';
import type {
  Account,
  AccountType,
  FinancialPositionReport,
  IncomeStatementReport,
  MappingOrigin,
  MoneyPair,
  StatementLineDef,
  StatementRow,
  StatementSection,
  UnmappedAccount,
} from '@sanhuu/shared';

/**
 * Mock-ийн санхүүгийн тайлангийн цэвэр логик (backend-ийн statements/domain-ийг хялбаршуулж дуурайна).
 * Мөрийн код backend-ийн тодорхойлолттой ижил, гэхдээ мөрийн тоо цөөн.
 */

export type MockLineDef = StatementLineDef & { formula: { code: string; sign: 1 | -1 }[] };

type Row = [code: string, ref: string, name: string, kind: StatementLineDef['kind'], level: number, extra?: string];

/** extra: kind=line бол "nature:section", subtotal/total бол "A B -C" томьёо */
const FP_ROWS: Row[] = [
  ['BS_H_ASSETS', '1', 'ХӨРӨНГӨ', 'header', 0],
  ['BS_H_CURRENT_ASSETS', '1.1', 'Эргэлтийн хөрөнгө', 'header', 1],
  ['BS_CASH', '1.1.1', 'Мөнгө, түүнтэй адилтгах хөрөнгө', 'line', 2, 'debit:asset'],
  ['BS_TRADE_RECEIVABLES', '1.1.2', 'Дансны авлага', 'line', 2, 'debit:asset'],
  ['BS_TAX_RECEIVABLES', '1.1.3', 'Татвар, НДШ-ийн авлага', 'line', 2, 'debit:asset'],
  ['BS_OTHER_RECEIVABLES', '1.1.4', 'Бусад авлага', 'line', 2, 'debit:asset'],
  ['BS_INVENTORIES', '1.1.6', 'Бараа материал', 'line', 2, 'debit:asset'],
  ['BS_PREPAYMENTS', '1.1.7', 'Урьдчилж төлсөн зардал/тооцоо', 'line', 2, 'debit:asset'],
  ['BS_OTHER_CURRENT_ASSETS', '1.1.8', 'Бусад эргэлтийн хөрөнгө', 'line', 2, 'debit:asset'],
  [
    'BS_TOTAL_CURRENT_ASSETS', '1.1.10', 'Эргэлтийн хөрөнгийн дүн', 'subtotal', 1,
    'BS_CASH BS_TRADE_RECEIVABLES BS_TAX_RECEIVABLES BS_OTHER_RECEIVABLES BS_INVENTORIES BS_PREPAYMENTS BS_OTHER_CURRENT_ASSETS',
  ],
  ['BS_H_NON_CURRENT_ASSETS', '1.2', 'Эргэлтийн бус хөрөнгө', 'header', 1],
  ['BS_PPE', '1.2.1', 'Үндсэн хөрөнгө (хуримтлагдсан элэгдлийг хассан цэвэр дүн)', 'line', 2, 'debit:asset'],
  ['BS_INTANGIBLE_ASSETS', '1.2.2', 'Биет бус хөрөнгө (хуримтлагдсан хорогдлыг хассан)', 'line', 2, 'debit:asset'],
  ['BS_OTHER_NON_CURRENT_ASSETS', '1.2.8', 'Бусад эргэлтийн бус хөрөнгө', 'line', 2, 'debit:asset'],
  ['BS_TOTAL_NON_CURRENT_ASSETS', '1.2.9', 'Эргэлтийн бус хөрөнгийн дүн', 'subtotal', 1, 'BS_PPE BS_INTANGIBLE_ASSETS BS_OTHER_NON_CURRENT_ASSETS'],
  ['BS_TOTAL_ASSETS', '1.3', 'НИЙТ ХӨРӨНГИЙН ДҮН', 'total', 0, 'BS_TOTAL_CURRENT_ASSETS BS_TOTAL_NON_CURRENT_ASSETS'],
  ['BS_H_LIABILITIES_AND_EQUITY', '2', 'ӨР ТӨЛБӨР БА ЭЗДИЙН ӨМЧ', 'header', 0],
  ['BS_H_LIABILITIES', '2.1', 'Өр төлбөр', 'header', 1],
  ['BS_H_CURRENT_LIABILITIES', '2.1.1', 'Богино хугацаат өр төлбөр', 'header', 2],
  ['BS_TRADE_PAYABLES', '2.1.1.1', 'Дансны өглөг', 'line', 3, 'credit:liability'],
  ['BS_WAGES_PAYABLE', '2.1.1.2', 'Цалингийн өглөг', 'line', 3, 'credit:liability'],
  ['BS_TAX_PAYABLE', '2.1.1.3', 'Татварын өр', 'line', 3, 'credit:liability'],
  ['BS_SOCIAL_INSURANCE_PAYABLE', '2.1.1.4', 'НДШ-ийн өглөг', 'line', 3, 'credit:liability'],
  ['BS_SHORT_TERM_BORROWINGS', '2.1.1.5', 'Богино хугацаат зээл', 'line', 3, 'credit:liability'],
  ['BS_OTHER_CURRENT_LIABILITIES', '2.1.1.10', 'Бусад богино хугацаат өр төлбөр', 'line', 3, 'credit:liability'],
  [
    'BS_TOTAL_CURRENT_LIABILITIES', '2.1.1.12', 'Богино хугацаат өр төлбөрийн дүн', 'subtotal', 2,
    'BS_TRADE_PAYABLES BS_WAGES_PAYABLE BS_TAX_PAYABLE BS_SOCIAL_INSURANCE_PAYABLE BS_SHORT_TERM_BORROWINGS BS_OTHER_CURRENT_LIABILITIES',
  ],
  ['BS_H_NON_CURRENT_LIABILITIES', '2.1.2', 'Урт хугацаат өр төлбөр', 'header', 2],
  ['BS_LONG_TERM_BORROWINGS', '2.1.2.1', 'Урт хугацаат зээл', 'line', 3, 'credit:liability'],
  ['BS_OTHER_NON_CURRENT_LIABILITIES', '2.1.2.4', 'Бусад урт хугацаат өр төлбөр', 'line', 3, 'credit:liability'],
  ['BS_TOTAL_NON_CURRENT_LIABILITIES', '2.1.2.5', 'Урт хугацаат өр төлбөрийн дүн', 'subtotal', 2, 'BS_LONG_TERM_BORROWINGS BS_OTHER_NON_CURRENT_LIABILITIES'],
  ['BS_TOTAL_LIABILITIES', '2.1.3', 'Өр төлбөрийн нийт дүн', 'subtotal', 1, 'BS_TOTAL_CURRENT_LIABILITIES BS_TOTAL_NON_CURRENT_LIABILITIES'],
  ['BS_H_EQUITY', '2.2', 'Эздийн өмч', 'header', 1],
  ['BS_SHARE_CAPITAL', '2.2.1', 'Өмч (хувьцаат капитал)', 'line', 2, 'credit:equity'],
  ['BS_OTHER_EQUITY', '2.2.6', 'Эздийн өмчийн бусад хэсэг', 'line', 2, 'credit:equity'],
  ['BS_RETAINED_EARNINGS', '2.2.7', 'Хуримтлагдсан ашиг (тайлант үеийн ашгийг оруулан)', 'line', 2, 'credit:equity'],
  ['BS_TOTAL_EQUITY', '2.2.8', 'Эздийн өмчийн дүн', 'subtotal', 1, 'BS_SHARE_CAPITAL BS_OTHER_EQUITY BS_RETAINED_EARNINGS'],
  ['BS_TOTAL_LIABILITIES_AND_EQUITY', '2.3', 'ӨР ТӨЛБӨР БА ЭЗДИЙН ӨМЧИЙН ДҮН', 'total', 0, 'BS_TOTAL_LIABILITIES BS_TOTAL_EQUITY'],
];

const IS_ROWS: Row[] = [
  ['IS_REVENUE', '1', 'Борлуулалтын орлого (цэвэр)', 'line', 0, 'credit:income'],
  ['IS_COST_OF_SALES', '2', 'Борлуулсан бүтээгдэхүүний өртөг', 'line', 0, 'debit:income'],
  ['IS_GROSS_PROFIT', '3', 'Нийт ашиг (алдагдал)', 'subtotal', 0, 'IS_REVENUE -IS_COST_OF_SALES'],
  ['IS_OTHER_INCOME', '8', 'Бусад орлого', 'line', 0, 'credit:income'],
  ['IS_SELLING_EXPENSES', '9', 'Борлуулалт, маркетингийн зардал', 'line', 0, 'debit:income'],
  ['IS_ADMIN_EXPENSES', '10', 'Ерөнхий ба удирдлагын зардал', 'line', 0, 'debit:income'],
  ['IS_FINANCE_COSTS', '11', 'Санхүүгийн зардал', 'line', 0, 'debit:income'],
  ['IS_OTHER_EXPENSES', '12', 'Бусад зардал', 'line', 0, 'debit:income'],
  [
    'IS_PROFIT_BEFORE_TAX', '18', 'Татвар төлөхийн өмнөх ашиг (алдагдал)', 'subtotal', 0,
    'IS_GROSS_PROFIT IS_OTHER_INCOME -IS_SELLING_EXPENSES -IS_ADMIN_EXPENSES -IS_FINANCE_COSTS -IS_OTHER_EXPENSES',
  ],
  ['IS_INCOME_TAX', '19', 'Орлогын албан татварын зардал (ААНОАТ)', 'line', 0, 'debit:income'],
  ['IS_PROFIT_AFTER_TAX', '20', 'Татварын дараах ашиг (алдагдал)', 'subtotal', 0, 'IS_PROFIT_BEFORE_TAX -IS_INCOME_TAX'],
  ['IS_NET_PROFIT', '22', 'Тайлант үеийн цэвэр ашиг (алдагдал)', 'total', 0, 'IS_PROFIT_AFTER_TAX'],
];

function toDefs(rows: Row[], statement: StatementLineDef['statement']): MockLineDef[] {
  return rows.map(([code, ref, name, kind, level, extra]) => {
    const isLine = kind === 'line';
    const [nature, section] = isLine && extra ? extra.split(':') : [null, null];
    const formula =
      !isLine && extra
        ? extra.split(' ').map((t) => (t.startsWith('-') ? { code: t.slice(1), sign: -1 as const } : { code: t, sign: 1 as const }))
        : [];
    return {
      code,
      ref,
      name,
      statement,
      kind,
      level,
      nature: (nature as StatementLineDef['nature']) ?? null,
      section: (section as StatementSection | null) ?? null,
      formula,
    };
  });
}

export const FP_LINES = toDefs(FP_ROWS, 'financial_position');
export const IS_LINES = toDefs(IS_ROWS, 'income');
export const ALL_LINES: MockLineDef[] = [...FP_LINES, ...IS_LINES];
export const LINE_BY_CODE = new Map(ALL_LINES.map((l) => [l.code, l]));

export const RETAINED_EARNINGS_LINE = 'BS_RETAINED_EARNINGS';
export const TOTAL_ASSETS_LINE = 'BS_TOTAL_ASSETS';
export const TOTAL_LE_LINE = 'BS_TOTAL_LIABILITIES_AND_EQUITY';
export const NET_PROFIT_LINE = 'IS_NET_PROFIT';

/** Стандарт дансны төлөвлөгөөний (mock seed) КОДоор заасан мөр. Дэд данс эцгийнхээ кодоор өвлөнө. */
export const STANDARD_LINE_BY_CODE: ReadonlyMap<string, string> = new Map([
  ['110', 'BS_CASH'],
  ['1201', 'BS_TRADE_RECEIVABLES'],
  ['1202', 'BS_OTHER_RECEIVABLES'],
  ['1203', 'BS_TAX_RECEIVABLES'],
  ['130', 'BS_INVENTORIES'],
  ['1401', 'BS_PREPAYMENTS'],
  ['210', 'BS_PPE'],
  ['3101', 'BS_TRADE_PAYABLES'],
  ['3102', 'BS_WAGES_PAYABLE'],
  ['3111', 'BS_TAX_PAYABLE'],
  ['3112', 'BS_TAX_PAYABLE'],
  ['3113', 'BS_SOCIAL_INSURANCE_PAYABLE'],
  ['3114', 'BS_TAX_PAYABLE'],
  ['3201', 'BS_SHORT_TERM_BORROWINGS'],
  ['4101', 'BS_LONG_TERM_BORROWINGS'],
  ['5101', 'BS_SHARE_CAPITAL'],
  ['5201', 'BS_RETAINED_EARNINGS'],
  ['6101', 'IS_REVENUE'],
  ['6102', 'IS_REVENUE'],
  ['6201', 'IS_OTHER_INCOME'],
  ['7001', 'IS_COST_OF_SALES'],
  ['710', 'IS_ADMIN_EXPENSES'],
  ['7201', 'IS_FINANCE_COSTS'],
]);

/** Дансны төрөл ↔ мөрийн хэсэг нийцэх эсэх */
export function sectionAccepts(section: StatementSection | null, type: AccountType): boolean {
  if (section === 'asset') return type === 'asset';
  if (section === 'liability') return type === 'liability';
  if (section === 'equity') return type === 'equity';
  if (section === 'income') return type === 'revenue' || type === 'expense';
  return false;
}

export type ResolvedMapping = { lineCode: string | null; origin: MappingOrigin | null };

/**
 * Данснаас эхлэн эцэг рүү өгсөж: (1) дансанд тохируулсан мөр (own/inherited), (2) стандарт кодын мөр (standard).
 */
export function resolveMapping(accounts: Account[], own: Record<string, string>): Map<string, ResolvedMapping> {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const out = new Map<string, ResolvedMapping>();
  for (const a of accounts) {
    let result: ResolvedMapping = { lineCode: null, origin: null };
    let cursor: Account | undefined = a;
    for (let depth = 0; cursor && depth <= accounts.length; depth++) {
      const set = own[cursor.id];
      if (set) {
        result = { lineCode: set, origin: depth === 0 ? 'own' : 'inherited' };
        break;
      }
      const std = STANDARD_LINE_BY_CODE.get(cursor.code);
      if (std) {
        result = { lineCode: std, origin: 'standard' };
        break;
      }
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    out.set(a.id, result);
  }
  return out;
}

/* ---------------- Тооцоолол ---------------- */

export type BalanceLine = { accountId: string; date: string; debit: string; credit: string };

type Pair = [Decimal, Decimal];
const zeros = (): Pair => [new Decimal(0), new Decimal(0)];
const add = (a: Pair, b: Pair): Pair => [a[0].plus(b[0]), a[1].plus(b[1])];
const neg = (a: Pair): Pair => [a[0].neg(), a[1].neg()];
const pair = (a: Pair): MoneyPair => ({ current: a[0].toFixed(2), comparative: a[1].toFixed(2) });
const isZeroPair = (a: Pair) => a[0].isZero() && a[1].isZero();
const byCode = (a: { code: string }, b: { code: string }) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);

/** Данс бүрийн Дт−Кт цэвэр дүн хоёр баганаар (inCurrent/inComparative шүүлтээр) */
function netByAccount(
  lines: BalanceLine[],
  inCurrent: (date: string) => boolean,
  inComparative: (date: string) => boolean,
): Map<string, Pair> {
  const out = new Map<string, Pair>();
  for (const l of lines) {
    const c = inCurrent(l.date);
    const p = inComparative(l.date);
    if (!c && !p) continue;
    const net = new Decimal(l.debit).minus(l.credit);
    const cur = out.get(l.accountId) ?? zeros();
    out.set(l.accountId, [c ? cur[0].plus(net) : cur[0], p ? cur[1].plus(net) : cur[1]]);
  }
  return out;
}

const natureSigned = (line: MockLineDef, net: Pair): Pair => (line.nature === 'credit' ? neg(net) : net);

function computeRows(defs: MockLineDef[], detail: Map<string, Pair>): { rows: StatementRow[]; values: Map<string, Pair> } {
  const values = new Map<string, Pair>();
  const rows: StatementRow[] = [];
  for (const d of defs) {
    let v: Pair | null = null;
    if (d.kind === 'line') v = detail.get(d.code) ?? zeros();
    else if (d.kind === 'subtotal' || d.kind === 'total') {
      v = zeros();
      for (const t of d.formula) {
        const x = values.get(t.code) ?? zeros();
        v = add(v, t.sign === 1 ? x : neg(x));
      }
    }
    if (v) values.set(d.code, v);
    rows.push({
      code: d.code,
      ref: d.ref,
      name: d.name,
      kind: d.kind,
      level: d.level,
      current: v ? v[0].toFixed(2) : null,
      comparative: v ? v[1].toFixed(2) : null,
    });
  }
  return { rows, values };
}

function unmappedRow(a: Account, m: ResolvedMapping | undefined, net: Pair): UnmappedAccount {
  return {
    accountId: a.id,
    code: a.code,
    name: a.name,
    type: a.type,
    lineCode: m?.lineCode ?? null,
    current: net[0].toFixed(2),
    comparative: net[1].toFixed(2),
  };
}

/** Мөрийн тодорхойлолтод байгаа "line" мөр (байхгүй бол null — холбогдоогүйд тооцно) */
const detailLineOf = (m: ResolvedMapping | undefined): MockLineDef | null => {
  const l = m?.lineCode ? LINE_BY_CODE.get(m.lineCode) : undefined;
  return l && l.kind === 'line' ? l : null;
};

/** СБТ: `date` ба `comparativeDate` хүртэлх хуримтлагдсан үлдэгдэл */
export function computeFinancialPosition(args: {
  accounts: Account[];
  lines: BalanceLine[];
  mapping: ReadonlyMap<string, ResolvedMapping>;
  date: string;
  comparativeDate: string;
}): FinancialPositionReport {
  const { accounts, lines, mapping, date, comparativeDate } = args;
  const sums = netByAccount(
    lines,
    (d) => d <= date,
    (d) => d <= comparativeDate,
  );
  const detail = new Map<string, Pair>();
  let profit = zeros();
  const unmapped: UnmappedAccount[] = [];
  for (const a of accounts) {
    const net = sums.get(a.id);
    if (!net) continue;
    const m = mapping.get(a.id);
    const line = detailLineOf(m);
    if (line?.statement === 'financial_position') {
      detail.set(line.code, add(detail.get(line.code) ?? zeros(), natureSigned(line, net)));
    } else if (line?.statement === 'income') {
      profit = add(profit, neg(net));
    } else if (!isZeroPair(net)) {
      unmapped.push(unmappedRow(a, m, net));
    }
  }
  detail.set(RETAINED_EARNINGS_LINE, add(detail.get(RETAINED_EARNINGS_LINE) ?? zeros(), profit));
  const { rows, values } = computeRows(FP_LINES, detail);
  const assets = values.get(TOTAL_ASSETS_LINE)!;
  const le = values.get(TOTAL_LE_LINE)!;
  const difference: Pair = [assets[0].minus(le[0]), assets[1].minus(le[1])];
  return {
    date,
    comparativeDate,
    rows,
    totalAssets: pair(assets),
    totalLiabilitiesAndEquity: pair(le),
    unclosedProfit: pair(profit),
    balanced: isZeroPair(difference),
    difference: pair(difference),
    unmapped: unmapped.sort(byCode),
  };
}

/** ОДТ: [from, to] ба харьцуулах хугацааны гүйлгээ */
export function computeIncomeStatement(args: {
  accounts: Account[];
  lines: BalanceLine[];
  mapping: ReadonlyMap<string, ResolvedMapping>;
  from: string;
  to: string;
  comparativeFrom: string;
  comparativeTo: string;
}): IncomeStatementReport {
  const { accounts, lines, mapping, from, to, comparativeFrom, comparativeTo } = args;
  const sums = netByAccount(
    lines,
    (d) => from <= d && d <= to,
    (d) => comparativeFrom <= d && d <= comparativeTo,
  );
  const detail = new Map<string, Pair>();
  const unmapped: UnmappedAccount[] = [];
  for (const a of accounts) {
    const net = sums.get(a.id);
    if (!net) continue;
    const m = mapping.get(a.id);
    const line = detailLineOf(m);
    if (line?.statement === 'income') {
      detail.set(line.code, add(detail.get(line.code) ?? zeros(), natureSigned(line, net)));
    } else if (!line && (a.type === 'revenue' || a.type === 'expense') && !isZeroPair(net)) {
      unmapped.push(unmappedRow(a, m, net));
    }
  }
  const { rows, values } = computeRows(IS_LINES, detail);
  return {
    from,
    to,
    comparativeFrom,
    comparativeTo,
    rows,
    netProfit: pair(values.get(NET_PROFIT_LINE)!),
    unmapped: unmapped.sort(byCode),
  };
}

/* ---------------- Огноо ---------------- */

const pad = (n: number) => String(n).padStart(2, '0');
const isoUtc = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parseUtc = (iso: string) => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))));

export function addDaysIso(iso: string, days: number): string {
  const d = parseUtc(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return isoUtc(d);
}

const lastDayOfMonth = (iso: string) => {
  const d = parseUtc(iso);
  return isoUtc(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
};

/** Өмнөх тайлант жилийн эцэс (fiscalYearStartMonth-оор) */
export function previousFiscalYearEnd(date: string, startMonth: number): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const fyStartYear = m >= startMonth ? y : y - 1;
  return addDaysIso(`${fyStartYear}-${pad(startMonth)}-01`, -1);
}

/** ОДТ-ийн харьцуулах хугацаа: бүтэн сарууд бол ижил тооны өмнөх сарууд, үгүй бол ижил тооны өмнөх өдрүүд */
export function comparativeRange(from: string, to: string): { from: string; to: string } {
  const compTo = addDaysIso(from, -1);
  if (from.endsWith('-01') && to === lastDayOfMonth(to)) {
    const months = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + (Number(to.slice(5, 7)) - Number(from.slice(5, 7))) + 1;
    const f = parseUtc(from);
    const start = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() - months, 1));
    return { from: isoUtc(start), to: compTo };
  }
  const days = Math.round((parseUtc(to).getTime() - parseUtc(from).getTime()) / 86_400_000) + 1;
  return { from: addDaysIso(compTo, -(days - 1)), to: compTo };
}
