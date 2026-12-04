import Decimal from 'decimal.js';
import type { AccountType, MoneyPair, StatementRow, UnmappedAccount } from '@sanhuu/shared';
import { dec, fmt, ZERO } from '../../ledger/domain/money';
import type { LineDef, StatementDefinition } from './definition';
import type { ResolvedMapping } from './mapping';

/**
 * СБТ / ОДТ угсрах цэвэр логик. Багана: 0 = тайлант (current), 1 = харьцуулах (comparative).
 * Бүх тооцоо decimal.js-ээр.
 */
export const COLUMN_COUNT = 2;

export interface StatementAccount {
  id: string;
  code: string;
  name: string;
  type: AccountType;
}

/** Нэг дансны нэг баганын Дт/Кт нийлбэр */
export interface ColumnSums {
  debit: Decimal.Value;
  credit: Decimal.Value;
}
/** accountId → [current, comparative] */
export type AccountColumnSums = Map<string, ColumnSums[]>;

type Amounts = Decimal[];

/** Томьёогоор бодох мөрийн хамгийн бага тодорхойлолт (СБТ/ОДТ-ийн LineDef, МГТ-ийн мөр) */
export type RowDef = Pick<LineDef, 'code' | 'ref' | 'name' | 'kind' | 'level' | 'formula'>;

const zeros = (): Amounts => Array.from({ length: COLUMN_COUNT }, () => ZERO);
const add = (a: Amounts, b: Amounts): Amounts => a.map((v, i) => v.plus(b[i]));
const neg = (a: Amounts): Amounts => a.map((v) => v.neg());
const pair = (a: Amounts): MoneyPair => ({ current: fmt(a[0]), comparative: fmt(a[1]) });

/** Дт − Кт цэвэр дүн багана бүрт */
function netDebit(sums: ColumnSums[]): Amounts {
  return Array.from({ length: COLUMN_COUNT }, (_, i) => {
    const s = sums[i];
    return s ? dec(s.debit).minus(dec(s.credit)) : ZERO;
  });
}

/** Мөрийн nature-ийн дагуу эерэг дүн: debit → Дт−Кт, credit → Кт−Дт (контр данс нь дүнг бууруулна) */
const natureSigned = (line: LineDef, net: Amounts): Amounts => (line.nature === 'debit' ? net : neg(net));

/**
 * Мөрүүдийг тодорхойлолтын дарааллаар бодно: line — данснаас, subtotal/total — томьёогоор (өмнөх мөрүүдийн
 * утгаар), header — дүнгүй.
 */
export function computeRows(
  lines: RowDef[],
  detail: ReadonlyMap<string, Amounts>,
): { rows: StatementRow[]; values: Map<string, Amounts> } {
  const values = new Map<string, Amounts>();
  const rows: StatementRow[] = [];
  for (const l of lines) {
    const base = { code: l.code, ref: l.ref, name: l.name, kind: l.kind, level: l.level };
    if (l.kind === 'header') {
      rows.push({ ...base, current: null, comparative: null });
      continue;
    }
    let v: Amounts;
    if (l.kind === 'line') {
      v = detail.get(l.code) ?? zeros();
    } else {
      v = zeros();
      for (const t of l.formula) {
        const term = values.get(t.code);
        if (!term) throw new Error(`Statement formula ${l.code}: ${t.code} not computed yet`);
        v = add(v, t.sign === 1 ? term : neg(term));
      }
    }
    values.set(l.code, v);
    rows.push({ ...base, ...pair(v) });
  }
  return { rows, values };
}

function unmappedRow(a: StatementAccount, m: ResolvedMapping | undefined, net: Amounts): UnmappedAccount {
  return {
    accountId: a.id,
    code: a.code,
    name: a.name,
    type: a.type,
    lineCode: m?.lineCode ?? null,
    current: fmt(net[0]),
    comparative: fmt(net[1]),
  };
}

const byCode = (x: { code: string }, y: { code: string }) => (x.code < y.code ? -1 : x.code > y.code ? 1 : 0);

/** Дансны холбогдсон "line" мөр (тодорхойлолтод байхгүй, эсвэл line биш код бол undefined) */
function detailLineOf(def: StatementDefinition, m: ResolvedMapping | undefined): LineDef | undefined {
  const line = m?.lineCode ? def.byCode.get(m.lineCode) : undefined;
  return line?.kind === 'line' ? line : undefined;
}

export interface FinancialPositionResult {
  rows: StatementRow[];
  totalAssets: MoneyPair;
  totalLiabilitiesAndEquity: MoneyPair;
  unclosedProfit: MoneyPair;
  balanced: boolean;
  difference: MoneyPair;
  unmapped: UnmappedAccount[];
}

/**
 * СБТ. `sums` — багана бүрийн огноо хүртэлх хуримтлагдсан Дт/Кт.
 *  - СБТ-ийн мөрд холбогдсон данс → мөрийн nature-ийн дагуу (хуримтлагдсан элэгдэл зэрэг контр данс хасагдана);
 *  - ОДТ-ийн мөрд холбогдсон данс (хаагдаагүй орлого/зардал) → Кт−Дт нь хуримтлагдсан ашгийн мөрөнд нэмэгдэнэ;
 *  - холбогдоогүй, 0 биш үлдэгдэлтэй данс → `unmapped`, тайланд орохгүй (тиймээс balanced=false болно).
 */
export function buildFinancialPosition(
  def: StatementDefinition,
  accounts: StatementAccount[],
  mapping: ReadonlyMap<string, ResolvedMapping>,
  sums: AccountColumnSums,
): FinancialPositionResult {
  const bs = def.financialPosition;
  const detail = new Map<string, Amounts>();
  let profit = zeros();
  const unmapped: UnmappedAccount[] = [];

  for (const a of accounts) {
    const s = sums.get(a.id);
    if (!s) continue;
    const net = netDebit(s);
    const m = mapping.get(a.id);
    const line = detailLineOf(def, m);
    if (line?.statement === 'financial_position') {
      detail.set(line.code, add(detail.get(line.code) ?? zeros(), natureSigned(line, net)));
    } else if (line?.statement === 'income') {
      profit = add(profit, neg(net));
    } else if (net.some((n) => !n.isZero())) {
      unmapped.push(unmappedRow(a, m, net));
    }
  }
  detail.set(bs.retainedEarningsLine, add(detail.get(bs.retainedEarningsLine) ?? zeros(), profit));

  const { rows, values } = computeRows(bs.lines, detail);
  const assets = values.get(bs.totalAssetsLine)!;
  const le = values.get(bs.totalLiabilitiesAndEquityLine)!;
  const difference = assets.map((v, i) => v.minus(le[i]));
  return {
    rows,
    totalAssets: pair(assets),
    totalLiabilitiesAndEquity: pair(le),
    unclosedProfit: pair(profit),
    balanced: difference.every((d) => d.isZero()),
    difference: pair(difference),
    unmapped: unmapped.sort(byCode),
  };
}

export interface IncomeStatementResult {
  rows: StatementRow[];
  netProfit: MoneyPair;
  unmapped: UnmappedAccount[];
}

/**
 * ОДТ. `sums` — багана бүрийн хугацааны Дт/Кт гүйлгээ. ОДТ-ийн мөрд холбогдсон данс л орно; СБТ-ийн данс
 * үл тооцогдоно; холбогдоогүй орлого/зардлын данс (цэвэр гүйлгээ 0 биш) → `unmapped`.
 */
export function buildIncomeStatement(
  def: StatementDefinition,
  accounts: StatementAccount[],
  mapping: ReadonlyMap<string, ResolvedMapping>,
  sums: AccountColumnSums,
): IncomeStatementResult {
  const is = def.income;
  const detail = new Map<string, Amounts>();
  const unmapped: UnmappedAccount[] = [];

  for (const a of accounts) {
    const s = sums.get(a.id);
    if (!s) continue;
    const net = netDebit(s);
    const m = mapping.get(a.id);
    const line = detailLineOf(def, m);
    if (line?.statement === 'income') {
      detail.set(line.code, add(detail.get(line.code) ?? zeros(), natureSigned(line, net)));
    } else if (!line && (a.type === 'revenue' || a.type === 'expense') && net.some((n) => !n.isZero())) {
      unmapped.push(unmappedRow(a, m, net));
    }
  }

  const { rows, values } = computeRows(is.lines, detail);
  return { rows, netProfit: pair(values.get(is.netProfitLine)!), unmapped: unmapped.sort(byCode) };
}
