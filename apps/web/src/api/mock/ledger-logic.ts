import Decimal from 'decimal.js';
import type {
  Account,
  AccountType,
  GeneralLedger,
  GeneralLedgerLine,
  NormalBalance,
  Partner,
  PartnerBalanceQuery,
  PartnerBalanceReport,
  PartnerBalanceRow,
  TrialBalance,
  TrialBalanceRow,
} from '@sanhuu/shared';
import { compareCode, descendantIds } from '@/lib/account-tree';

/**
 * Mock backend-ийн цэвэр (pure) тооцооллын логик. Тестлэгдсэн.
 * Бүх мөнгөн тооцоо decimal.js-ээр.
 */

/** Батлагдсан (posted эсвэл reversed) бичилтийн нэг мөр */
export type LedgerLine = {
  entryId: string;
  entryNumber: string;
  date: string;
  /** Ижил огноонд батлагдсан дарааллаар эрэмбэлэхэд */
  postSeq: number;
  lineNo: number;
  accountId: string;
  debit: string;
  credit: string;
  description: string;
  /** Iteration 2: авлага/өглөгийн мөрийн харилцагч */
  partnerId?: string | null;
};

export function defaultNormalBalance(type: AccountType): NormalBalance {
  return type === 'asset' || type === 'expense' ? 'debit' : 'credit';
}

export function formatEntryNumber(year: number | string, seq: number): string {
  return `ЖБ-${year}-${String(seq).padStart(6, '0')}`;
}

type Cols = {
  openingDebit: Decimal;
  openingCredit: Decimal;
  periodDebit: Decimal;
  periodCredit: Decimal;
  closingDebit: Decimal;
  closingCredit: Decimal;
};

const zeroCols = (): Cols => ({
  openingDebit: new Decimal(0),
  openingCredit: new Decimal(0),
  periodDebit: new Decimal(0),
  periodCredit: new Decimal(0),
  closingDebit: new Decimal(0),
  closingCredit: new Decimal(0),
});

const addCols = (a: Cols, b: Cols): Cols => ({
  openingDebit: a.openingDebit.plus(b.openingDebit),
  openingCredit: a.openingCredit.plus(b.openingCredit),
  periodDebit: a.periodDebit.plus(b.periodDebit),
  periodCredit: a.periodCredit.plus(b.periodCredit),
  closingDebit: a.closingDebit.plus(b.closingDebit),
  closingCredit: a.closingCredit.plus(b.closingCredit),
});

const colsToStrings = (c: Cols) => ({
  openingDebit: c.openingDebit.toFixed(2),
  openingCredit: c.openingCredit.toFixed(2),
  periodDebit: c.periodDebit.toFixed(2),
  periodCredit: c.periodCredit.toFixed(2),
  closingDebit: c.closingDebit.toFixed(2),
  closingCredit: c.closingCredit.toFixed(2),
});

/** Цэвэр үлдэгдлийг (Дт - Кт) Дт эсвэл Кт баганад хуваана */
const splitNet = (net: Decimal): [Decimal, Decimal] =>
  net.gt(0) ? [net, new Decimal(0)] : [new Decimal(0), net.neg()];

/**
 * Гүйлгээ баланс.
 * - Бүлэг биш данс: эхний үлдэгдэл (from-оос өмнөх), гүйлгээ (from..to), эцсийн үлдэгдэл;
 *   цэвэр үлдэгдэл эерэг бол Дт, сөрөг бол Кт баганад.
 * - Бүлэг данс: хүүхдүүдийн багана бүрийн нийлбэр (rollup).
 * - Мөрүүд модны дарааллаар (code-оор), `level` = гүн.
 * - totals: зөвхөн бүлэг биш дансны нийлбэр.
 */
export function computeTrialBalance(accounts: Account[], lines: LedgerLine[], from: string, to: string): TrialBalance {
  const leafCols = new Map<string, { opening: Decimal; pd: Decimal; pc: Decimal }>();
  for (const l of lines) {
    if (l.date > to) continue;
    const cur = leafCols.get(l.accountId) ?? { opening: new Decimal(0), pd: new Decimal(0), pc: new Decimal(0) };
    if (l.date < from) cur.opening = cur.opening.plus(l.debit).minus(l.credit);
    else {
      cur.pd = cur.pd.plus(l.debit);
      cur.pc = cur.pc.plus(l.credit);
    }
    leafCols.set(l.accountId, cur);
  }

  const ids = new Set(accounts.map((a) => a.id));
  const children = new Map<string | null, Account[]>();
  for (const a of accounts) {
    const key = a.parentId && ids.has(a.parentId) ? a.parentId : null;
    const list = children.get(key) ?? [];
    list.push(a);
    children.set(key, list);
  }
  for (const list of children.values()) list.sort(compareCode);

  const rows: TrialBalanceRow[] = [];
  let totals = zeroCols();
  const visiting = new Set<string>();

  const visit = (a: Account, level: number): Cols => {
    const rowIndex = rows.length;
    rows.push(null as unknown as TrialBalanceRow); // байрыг урьдчилан эзэлнэ (эцэг нь хүүхдээсээ өмнө)
    visiting.add(a.id);
    let cols: Cols;
    const kids = children.get(a.id) ?? [];
    if (a.isGroup) {
      cols = zeroCols();
      for (const k of kids) if (!visiting.has(k.id)) cols = addCols(cols, visit(k, level + 1));
    } else {
      const v = leafCols.get(a.id) ?? { opening: new Decimal(0), pd: new Decimal(0), pc: new Decimal(0) };
      const closing = v.opening.plus(v.pd).minus(v.pc);
      const [od, oc] = splitNet(v.opening);
      const [cd, cc] = splitNet(closing);
      cols = { openingDebit: od, openingCredit: oc, periodDebit: v.pd, periodCredit: v.pc, closingDebit: cd, closingCredit: cc };
      totals = addCols(totals, cols);
      // Бүлэг биш данс хүүхэдтэй байх ёсгүй, гэхдээ байвал алгасахгүй
      for (const k of kids) if (!visiting.has(k.id)) visit(k, level + 1);
    }
    rows[rowIndex] = {
      accountId: a.id,
      code: a.code,
      name: a.name,
      isGroup: a.isGroup,
      level,
      ...colsToStrings(cols),
    };
    return cols;
  };

  for (const root of children.get(null) ?? []) visit(root, 0);

  return { from, to, rows, totals: colsToStrings(totals) };
}

/**
 * Ерөнхий дэвтэр. Үлдэгдлийг дансны хэвийн чиглэлээр (debit: Дт-Кт, credit: Кт-Дт) тооцно.
 * Бүлэг данс өгвөл бүх үр удмын мөрийг нэгтгэнэ.
 */
export function computeGeneralLedger(
  account: Account,
  accountIds: Set<string>,
  lines: LedgerLine[],
  from: string,
  to: string,
): GeneralLedger {
  const sign = account.normalBalance === 'debit' ? 1 : -1;
  const relevant = lines.filter((l) => accountIds.has(l.accountId) && l.date <= to);
  let opening = new Decimal(0);
  for (const l of relevant) {
    if (l.date < from) opening = opening.plus(new Decimal(l.debit).minus(l.credit).times(sign));
  }
  const inRange = relevant
    .filter((l) => l.date >= from)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.postSeq - b.postSeq || a.lineNo - b.lineNo));

  let running = opening;
  const out: GeneralLedgerLine[] = inRange.map((l) => {
    running = running.plus(new Decimal(l.debit).minus(l.credit).times(sign));
    return {
      entryId: l.entryId,
      entryNumber: l.entryNumber,
      date: l.date,
      description: l.description,
      debit: new Decimal(l.debit).toFixed(2),
      credit: new Decimal(l.credit).toFixed(2),
      balance: running.toFixed(2),
    };
  });

  return {
    account,
    from,
    to,
    openingBalance: opening.toFixed(2),
    lines: out,
    closingBalance: running.toFixed(2),
  };
}

/**
 * Авлага, өглөгийн товчоо: partnerId-тай мөрүүдийг данс × харилцагчаар нэгтгэнэ.
 * - Эхний үлдэгдэл: from-оос өмнөх; гүйлгээ: from..to; эцсийн үлдэгдэл. Цэвэр дүнг Дт/Кт баганад хуваана.
 * - accountId өгвөл (бүлэг бол үр удмыг нь хамруулна), partnerId өгвөл зөвхөн тэр харилцагч.
 * - Эхний үлдэгдэл тэг бөгөөд тухайн хугацаанд гүйлгээгүй мөрийг гаргахгүй.
 * - Дансны код, дараа нь харилцагчийн нэрээр эрэмбэлнэ. totals = бүх мөрийн нийлбэр.
 */
export function computePartnerBalances(
  accounts: Account[],
  partners: Pick<Partner, 'id' | 'name' | 'registrationNumber'>[],
  lines: LedgerLine[],
  query: PartnerBalanceQuery,
): PartnerBalanceReport {
  const { from, to } = query;
  let accountIds: Set<string> | null = null;
  if (query.accountId) {
    const acc = accounts.find((a) => a.id === query.accountId);
    accountIds = acc?.isGroup ? new Set([acc.id, ...descendantIds(accounts, acc.id)]) : new Set([query.accountId]);
  }

  type Acc = { accountId: string; partnerId: string; opening: Decimal; pd: Decimal; pc: Decimal };
  const groups = new Map<string, Acc>();
  for (const l of lines) {
    if (!l.partnerId || l.date > to) continue;
    if (accountIds && !accountIds.has(l.accountId)) continue;
    if (query.partnerId && l.partnerId !== query.partnerId) continue;
    const key = `${l.accountId}|${l.partnerId}`;
    const cur = groups.get(key) ?? {
      accountId: l.accountId,
      partnerId: l.partnerId,
      opening: new Decimal(0),
      pd: new Decimal(0),
      pc: new Decimal(0),
    };
    if (l.date < from) cur.opening = cur.opening.plus(l.debit).minus(l.credit);
    else {
      cur.pd = cur.pd.plus(l.debit);
      cur.pc = cur.pc.plus(l.credit);
    }
    groups.set(key, cur);
  }

  const accById = new Map(accounts.map((a) => [a.id, a]));
  const partnerById = new Map(partners.map((p) => [p.id, p]));
  let totals = zeroCols();
  const rows: PartnerBalanceRow[] = [];
  for (const g of groups.values()) {
    if (g.opening.isZero() && g.pd.isZero() && g.pc.isZero()) continue;
    const closing = g.opening.plus(g.pd).minus(g.pc);
    const [od, oc] = splitNet(g.opening);
    const [cd, cc] = splitNet(closing);
    const cols: Cols = { openingDebit: od, openingCredit: oc, periodDebit: g.pd, periodCredit: g.pc, closingDebit: cd, closingCredit: cc };
    totals = addCols(totals, cols);
    const acc = accById.get(g.accountId);
    const partner = partnerById.get(g.partnerId);
    rows.push({
      partnerId: g.partnerId,
      partnerName: partner?.name ?? '',
      registrationNumber: partner?.registrationNumber ?? null,
      accountId: g.accountId,
      accountCode: acc?.code ?? '',
      accountName: acc?.name ?? '',
      ...colsToStrings(cols),
    });
  }
  rows.sort((a, b) => compareCode({ code: a.accountCode }, { code: b.accountCode }) || a.partnerName.localeCompare(b.partnerName, 'mn'));
  return { from, to, rows, totals: colsToStrings(totals) };
}
