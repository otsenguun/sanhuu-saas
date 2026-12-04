import Decimal from 'decimal.js';
import { dec, fmt, ZERO } from './money';

/** Орлого/зардлын дансны тайлант жилийн эцсийн үлдэгдэл (Дт+ / Кт−) */
export interface PlBalance {
  accountId: string;
  accountCode: string;
  accountName: string;
  type: 'revenue' | 'expense';
  balance: Decimal.Value;
}

export interface PlSummary {
  lines: (Omit<PlBalance, 'balance'> & { balance: string })[];
  totalRevenue: string;
  totalExpense: string;
  /** Цэвэр ашиг = Кт − Дт (алдагдал бол сөрөг) */
  netProfit: string;
}

export interface ClosingLine {
  accountId: string;
  debit: string;
  credit: string;
  description: string;
}

/** 0 үлдэгдэлтэйг хасаж нэгтгэнэ. Орлого = −Σ(орлогын Дт−Кт), зардал = Σ(зардлын Дт−Кт) */
export function summarizePl(balances: PlBalance[]): PlSummary {
  let revenue = ZERO;
  let expense = ZERO;
  const lines: PlSummary['lines'] = [];
  for (const b of balances) {
    const v = dec(b.balance);
    if (v.isZero()) continue;
    if (b.type === 'revenue') revenue = revenue.minus(v);
    else expense = expense.plus(v);
    lines.push({ ...b, balance: fmt(v) });
  }
  return { lines, totalRevenue: fmt(revenue), totalExpense: fmt(expense), netProfit: fmt(revenue.minus(expense)) };
}

/**
 * Жилийн хаалтын бичилт: орлого/зардлын данс бүрийн үлдэгдлийг эсрэг талд нь бичиж тэглэнэ, цэвэр ашгийг
 * тайлант үеийн ашгийн дансны Кт-д (алдагдлыг Дт-д). Мөрүүд үргэлж тэнцүү.
 */
export function closingEntryLines(summary: PlSummary, currentEarningsAccountId: string): ClosingLine[] {
  const lines: ClosingLine[] = summary.lines.map((l) => {
    const v = dec(l.balance);
    return {
      accountId: l.accountId,
      debit: v.lt(0) ? fmt(v.neg()) : '0.00',
      credit: v.gt(0) ? fmt(v) : '0.00',
      description: `Хаалт: ${l.accountCode} ${l.accountName}`.slice(0, 500),
    };
  });
  const profit = dec(summary.netProfit);
  if (!profit.isZero()) {
    lines.push({
      accountId: currentEarningsAccountId,
      debit: profit.lt(0) ? fmt(profit.neg()) : '0.00',
      credit: profit.gt(0) ? fmt(profit) : '0.00',
      description: profit.gt(0) ? 'Тайлант жилийн цэвэр ашиг' : 'Тайлант жилийн цэвэр алдагдал',
    });
  }
  return lines;
}

/**
 * Дараа оны эхэнд тайлант үеийн ашгийн дансны үлдэгдлийг (Дт+ / Кт−) өмнөх үеийн хуримтлагдсан ашиг руу шилжүүлнэ.
 * 0 бол хоосон.
 */
export function carryForwardLines(currentEarningsBalance: Decimal.Value, currentEarningsAccountId: string, retainedEarningsAccountId: string): ClosingLine[] {
  const v = dec(currentEarningsBalance);
  if (v.isZero()) return [];
  const amount = fmt(v.abs());
  // Кт үлдэгдэл (ашиг): Дт 5302 / Кт 5301; Дт үлдэгдэл (алдагдал): Дт 5301 / Кт 5302
  return v.lt(0)
    ? [
        { accountId: currentEarningsAccountId, debit: amount, credit: '0.00', description: 'Тайлант үеийн ашгийг хуримтлагдсан ашигт шилжүүлэв' },
        { accountId: retainedEarningsAccountId, debit: '0.00', credit: amount, description: 'Өмнөх үеийн хуримтлагдсан ашиг' },
      ]
    : [
        { accountId: retainedEarningsAccountId, debit: amount, credit: '0.00', description: 'Өмнөх үеийн хуримтлагдсан алдагдал' },
        { accountId: currentEarningsAccountId, debit: '0.00', credit: amount, description: 'Тайлант үеийн алдагдлыг хуримтлагдсан ашигт шилжүүлэв' },
      ];
}
