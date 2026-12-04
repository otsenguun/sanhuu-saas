import Decimal from 'decimal.js';
import { dec, fmt, ZERO } from './money';

/** Валютын данс (тооцооны дансанд харилцагчаар) бүрийн тухайн өдрийн эцсийн үлдэгдэл. Дт+ / Кт− */
export interface FxBalance {
  accountId: string;
  accountCode: string;
  accountName: string;
  partnerId: string | null;
  partnerName: string | null;
  currency: string;
  balanceCurrency: Decimal.Value;
  balanceMnt: Decimal.Value;
}

export interface FxRevaluationRow {
  accountId: string;
  accountCode: string;
  accountName: string;
  partnerId: string | null;
  partnerName: string | null;
  currency: string;
  balanceCurrency: string;
  balanceMnt: string;
  rate: string;
  revaluedMnt: string;
  /** revaluedMnt − balanceMnt: эерэг = олз (дансны Дт нэмэгдэнэ), сөрөг = гарз */
  difference: string;
}

export interface FxRevaluationResult {
  rows: FxRevaluationRow[];
  missingRates: string[];
  totalGain: string;
  totalLoss: string;
}

/**
 * Ханшийн тэгшитгэл: төгрөгийн үлдэгдлийг валютын үлдэгдэл × ханш (2 орон, half-up) болгоно.
 * Хөрөнгө, өр төлбөрийн аль алинд: зөрүү эерэг бол олз (хөрөнгө өссөн / өр буурсан), сөрөг бол гарз.
 * Зөрүүгүй мөрийг алгасна. Ханшгүй валютын мөрийг тооцохгүй, `missingRates`-д нэмнэ.
 */
export function computeFxRevaluation(balances: FxBalance[], rates: ReadonlyMap<string, Decimal.Value>): FxRevaluationResult {
  const rows: FxRevaluationRow[] = [];
  const missing = new Set<string>();
  let gain = ZERO;
  let loss = ZERO;
  for (const b of balances) {
    const rate = rates.get(b.currency);
    if (rate === undefined) {
      missing.add(b.currency);
      continue;
    }
    const cur = dec(b.balanceCurrency);
    const mnt = dec(b.balanceMnt);
    const revalued = cur.times(rate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const diff = revalued.minus(mnt);
    if (diff.isZero()) continue;
    if (diff.gt(0)) gain = gain.plus(diff);
    else loss = loss.plus(diff.neg());
    rows.push({
      accountId: b.accountId,
      accountCode: b.accountCode,
      accountName: b.accountName,
      partnerId: b.partnerId,
      partnerName: b.partnerName,
      currency: b.currency,
      balanceCurrency: fmt(cur),
      balanceMnt: fmt(mnt),
      rate: dec(rate).toString(),
      revaluedMnt: fmt(revalued),
      difference: fmt(diff),
    });
  }
  return { rows, missingRates: [...missing].sort(), totalGain: fmt(gain), totalLoss: fmt(loss) };
}

export interface FxEntryLine {
  accountId: string;
  debit: string;
  credit: string;
  description: string;
  partnerId: string | null;
  currency: string | null;
  amountCurrency: string | null;
}

/**
 * Тэгшитгэлийн бичилтийн мөрүүд: данс бүрт зөрүү (валютын дүн 0), нийт олз → олзын дансны Кт, нийт гарз → гарзын дансны Дт.
 * Олз, гарзыг цэвэрлэхгүй (тайланд тус тусдаа харагдана).
 */
export function fxEntryLines(r: FxRevaluationResult, gainAccountId: string, lossAccountId: string): FxEntryLine[] {
  const lines: FxEntryLine[] = r.rows.map((row) => {
    const d = dec(row.difference);
    return {
      accountId: row.accountId,
      debit: d.gt(0) ? fmt(d) : '0.00',
      credit: d.lt(0) ? fmt(d.neg()) : '0.00',
      description: `${row.currency} ${row.balanceCurrency} × ${row.rate}`,
      partnerId: row.partnerId,
      currency: row.currency,
      amountCurrency: '0.00',
    };
  });
  if (dec(r.totalGain).gt(0)) {
    lines.push({ accountId: gainAccountId, debit: '0.00', credit: r.totalGain, description: 'Ханшийн зөрүүний олз', partnerId: null, currency: null, amountCurrency: null });
  }
  if (dec(r.totalLoss).gt(0)) {
    lines.push({ accountId: lossAccountId, debit: r.totalLoss, credit: '0.00', description: 'Ханшийн зөрүүний гарз', partnerId: null, currency: null, amountCurrency: null });
  }
  return lines;
}
