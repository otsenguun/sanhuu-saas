import Decimal from 'decimal.js';
import { dec, fmt, netToSides, ZERO } from './money';
import { type BalanceCols, isZeroRow, type RawSums } from './trial-balance';

/** Данс × харилцагчийн нийт (gross) дүн — SQL-ээс */
export interface PartnerSums extends RawSums {
  partnerId: string;
  partnerName: string;
  registrationNumber: string | null;
  accountId: string;
  accountCode: string;
  accountName: string;
}

export interface PartnerBalanceRowOut extends BalanceCols {
  partnerId: string;
  partnerName: string;
  registrationNumber: string | null;
  accountId: string;
  accountCode: string;
  accountName: string;
}

/** Эхний/эцсийн үлдэгдэл цэвэр дүнгээр байгалийн талд нь, тайлант хугацааны гүйлгээ gross (гүйлгээ балансын адил) */
export function toBalanceCols(s: RawSums): BalanceCols {
  const od = dec(s.openingDebit);
  const oc = dec(s.openingCredit);
  const pd = dec(s.periodDebit);
  const pc = dec(s.periodCredit);
  const opening = netToSides(od, oc);
  const closing = netToSides(od.plus(pd), oc.plus(pc));
  return {
    openingDebit: opening.debit,
    openingCredit: opening.credit,
    periodDebit: fmt(pd),
    periodCredit: fmt(pc),
    closingDebit: closing.debit,
    closingCredit: closing.credit,
  };
}

const collator = new Intl.Collator('mn');

/**
 * Авлага/өглөгийн товчоо: мөр бүр = данс × харилцагч. Үлдэгдэл тэг бөгөөд гүйлгээгүй мөрийг орхино.
 * Эрэмбэ: дансны код, харилцагчийн нэр (монгол цагаан толгой), харилцагчийн id. totals = мөрүүдийн нийлбэр.
 */
export function buildPartnerBalances(sums: PartnerSums[]): { rows: PartnerBalanceRowOut[]; totals: BalanceCols } {
  const rows = sums
    .map((s) => ({
      partnerId: s.partnerId,
      partnerName: s.partnerName,
      registrationNumber: s.registrationNumber,
      accountId: s.accountId,
      accountCode: s.accountCode,
      accountName: s.accountName,
      ...toBalanceCols(s),
    }))
    .filter((r) => !isZeroRow(r))
    .sort(
      (a, b) =>
        (a.accountCode < b.accountCode ? -1 : a.accountCode > b.accountCode ? 1 : 0) ||
        collator.compare(a.partnerName, b.partnerName) ||
        (a.partnerId < b.partnerId ? -1 : a.partnerId > b.partnerId ? 1 : 0),
    );

  const keys = ['openingDebit', 'openingCredit', 'periodDebit', 'periodCredit', 'closingDebit', 'closingCredit'] as const;
  const acc: Record<(typeof keys)[number], Decimal> = {
    openingDebit: ZERO,
    openingCredit: ZERO,
    periodDebit: ZERO,
    periodCredit: ZERO,
    closingDebit: ZERO,
    closingCredit: ZERO,
  };
  for (const r of rows) for (const k of keys) acc[k] = acc[k].plus(r[k]);
  const totals = Object.fromEntries(keys.map((k) => [k, fmt(acc[k])])) as unknown as BalanceCols;
  return { rows, totals };
}
