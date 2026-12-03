import Decimal from 'decimal.js';
import type {
  AgingBucketTotals,
  ArapSummary,
  EntrySource,
  OpenItem,
  OpenItemDocument,
  OpenItemPage,
  OpenItemQuery,
  PartnerLedger,
  Settlement,
} from '@sanhuu/shared';

/**
 * Mock backend-ийн авлага/өглөгийн нээлттэй тооцооны цэвэр логик (arap контракт). Мөнгөн тооцоо decimal.js-ээр.
 */

export type ArapLine = {
  lineId: string;
  entryId: string;
  entryNumber: string | null;
  source: EntrySource;
  document: OpenItemDocument | null;
  date: string;
  dueDate: string;
  partnerId: string;
  partnerName: string;
  accountId: string;
  accountCode: string;
  side: PartnerLedger;
  debit: string;
  credit: string;
  description: string | null;
};

export type StoredSettlement = Settlement;

export const isIncrease = (side: PartnerLedger, direction: 'debit' | 'credit'): boolean =>
  side === 'receivable' ? direction === 'debit' : direction === 'credit';

const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function buildOpenItems(lines: ArapLine[], settlements: StoredSettlement[], asOf: string): OpenItem[] {
  const settled = new Map<string, Decimal>();
  for (const s of settlements) {
    for (const id of [s.debitLineId, s.creditLineId]) settled.set(id, (settled.get(id) ?? new Decimal(0)).plus(s.amount));
  }
  const out: OpenItem[] = [];
  for (const l of lines) {
    const net = new Decimal(l.debit).minus(l.credit);
    if (net.isZero()) continue;
    const amount = net.abs();
    const done = Decimal.min(settled.get(l.lineId) ?? new Decimal(0), amount);
    const remaining = amount.minus(done);
    const increase = isIncrease(l.side, net.gt(0) ? "debit" : "credit");
    const overdue = increase && remaining.gt(0) && l.dueDate < asOf;
    out.push({
      lineId: l.lineId,
      entryId: l.entryId,
      entryNumber: l.entryNumber,
      source: l.source,
      document: l.document,
      date: l.date,
      dueDate: l.dueDate,
      overdue,
      daysOverdue: overdue ? daysBetween(l.dueDate, asOf) : 0,
      partnerId: l.partnerId,
      partnerName: l.partnerName,
      accountId: l.accountId,
      accountCode: l.accountCode,
      side: l.side,
      direction: net.gt(0) ? 'debit' : 'credit',
      description: l.description,
      amount: amount.toFixed(2),
      settled: done.toFixed(2),
      remaining: remaining.toFixed(2),
      status: remaining.gt(0) ? 'open' : 'settled',
    });
  }
  // Огноогоор (тогтвортой: оролтын дараалал хадгална)
  return out
    .map((v, i) => ({ v, i }))
    .sort((a, b) => a.v.date.localeCompare(b.v.date) || a.i - b.i)
    .map((x) => x.v);
}

export function queryOpenItems(all: OpenItem[], q: OpenItemQuery): OpenItemPage {
  const search = q.search?.trim().toLowerCase();
  const rows = all.filter((i) => {
    if (i.side !== q.side) return false;
    if (q.partnerId && i.partnerId !== q.partnerId) return false;
    if (q.accountId && i.accountId !== q.accountId) return false;
    if (q.status !== 'all' && i.status !== q.status) return false;
    if (q.direction !== 'all' && isIncrease(i.side, i.direction) !== (q.direction === 'increase')) return false;
    if (q.from && i.date < q.from) return false;
    if (q.to && i.date > q.to) return false;
    if (q.overdue === 'true' && !i.overdue) return false;
    if (q.overdue === 'false' && i.overdue) return false;
    if (search) {
      const hay = [i.partnerName, i.entryNumber, i.document?.number, i.description, i.accountCode].join(' ').toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
  const inc = (i: OpenItem) => isIncrease(i.side, i.direction);
  const sum = (f: (i: OpenItem) => string, pred: (i: OpenItem) => boolean = () => true) =>
    rows.filter(pred).reduce((a, i) => a.plus(f(i)), new Decimal(0)).toFixed(2);
  const page = Math.max(1, q.page);
  return {
    items: rows.slice((page - 1) * q.pageSize, page * q.pageSize),
    total: rows.length,
    page,
    pageSize: q.pageSize,
    totals: {
      increase: sum((i) => i.amount, inc),
      increaseRemaining: sum((i) => i.remaining, inc),
      decrease: sum((i) => i.amount, (i) => !inc(i)),
      decreaseRemaining: sum((i) => i.remaining, (i) => !inc(i)),
      outstanding: new Decimal(sum((i) => i.remaining, inc)).minus(sum((i) => i.remaining, (i) => !inc(i))).toFixed(2),
      overdue: sum(
        (i) => i.remaining,
        (i) => i.overdue,
      ),
    },
  };
}

export type SettlementCheck = { status: number; message: string } | null;

/** Гараар тулгах хүсэлтийн шалгалт (ижил харилцагч × данс, Дт ↔ Кт, amount ≤ хоёр талын үлдэгдэл) */
export function checkSettlement(
  byId: Map<string, OpenItem>,
  input: { debitLineId: string; creditLineId: string; amount: string },
): SettlementCheck {
  const d = byId.get(input.debitLineId);
  const c = byId.get(input.creditLineId);
  if (!d || !c) return { status: 404, message: 'Тооцооны мөр олдсонгүй' };
  if (d.lineId === c.lineId) return { status: 400, message: 'Мөрийг өөртэй нь тулгах боломжгүй' };
  if (d.direction !== 'debit' || c.direction !== 'credit') return { status: 400, message: 'Нэг дебит, нэг кредит мөр сонгоно уу' };
  if (d.partnerId !== c.partnerId) return { status: 400, message: 'Харилцагч ижил байх ёстой' };
  if (d.accountId !== c.accountId) return { status: 400, message: 'Данс ижил байх ёстой' };
  const amount = new Decimal(input.amount);
  if (amount.lte(0)) return { status: 400, message: 'Дүн 0-ээс их байна' };
  if (amount.gt(d.remaining) || amount.gt(c.remaining)) {
    return { status: 400, message: `Дүн мөрүүдийн үлдэгдлээс (${d.remaining} / ${c.remaining}) их байна` };
  }
  return null;
}

export type AutoPlanRow = { debitLineId: string; creditLineId: string; partnerId: string; accountId: string; amount: string };

/** Автомат тулгалт (FIFO): данс бүрт хамгийн хуучин Дт ↔ хамгийн хуучин Кт. `items` нь огноогоор эрэмбэлэгдсэн. */
export function planAutoSettle(items: OpenItem[]): AutoPlanRow[] {
  const plan: AutoPlanRow[] = [];
  const groups = new Map<string, OpenItem[]>();
  for (const i of items) {
    if (i.status !== 'open') continue;
    const k = `${i.partnerId}|${i.accountId}`;
    groups.set(k, [...(groups.get(k) ?? []), i]);
  }
  for (const g of groups.values()) {
    const debits = g.filter((i) => i.direction === 'debit').map((i) => ({ i, rem: new Decimal(i.remaining) }));
    const credits = g.filter((i) => i.direction === 'credit').map((i) => ({ i, rem: new Decimal(i.remaining) }));
    let di = 0;
    let ci = 0;
    while (di < debits.length && ci < credits.length) {
      const d = debits[di]!;
      const c = credits[ci]!;
      const amt = Decimal.min(d.rem, c.rem);
      plan.push({ debitLineId: d.i.lineId, creditLineId: c.i.lineId, partnerId: d.i.partnerId, accountId: d.i.accountId, amount: amt.toFixed(2) });
      d.rem = d.rem.minus(amt);
      c.rem = c.rem.minus(amt);
      if (d.rem.isZero()) di++;
      if (c.rem.isZero()) ci++;
    }
  }
  return plan;
}

type Bucket = keyof AgingBucketTotals;

export function buildSummary(all: OpenItem[], asOf: string, unassignedLines: number): ArapSummary {
  const side = (s: PartnerLedger) => {
    const items = all.filter((i) => i.side === s && i.status === 'open' && i.date <= asOf);
    let outstanding = new Decimal(0);
    let overdue = new Decimal(0);
    let credits = new Decimal(0);
    const aging: Record<Bucket, Decimal> = {
      current: new Decimal(0),
      d1_30: new Decimal(0),
      d31_60: new Decimal(0),
      d61_90: new Decimal(0),
      over90: new Decimal(0),
    };
    const partners = new Map<string, { partnerId: string; partnerName: string; outstanding: Decimal; overdue: Decimal }>();
    for (const i of items) {
      const rem = new Decimal(i.remaining);
      const p = partners.get(i.partnerId) ?? { partnerId: i.partnerId, partnerName: i.partnerName, outstanding: new Decimal(0), overdue: new Decimal(0) };
      partners.set(i.partnerId, p);
      if (!isIncrease(s, i.direction)) {
        outstanding = outstanding.minus(rem);
        credits = credits.plus(rem);
        p.outstanding = p.outstanding.minus(rem);
        continue;
      }
      outstanding = outstanding.plus(rem);
      p.outstanding = p.outstanding.plus(rem);
      const days = i.dueDate < asOf ? daysBetween(i.dueDate, asOf) : 0;
      if (days > 0) {
        overdue = overdue.plus(rem);
        p.overdue = p.overdue.plus(rem);
      }
      const b: Bucket = days <= 0 ? 'current' : days <= 30 ? 'd1_30' : days <= 60 ? 'd31_60' : days <= 90 ? 'd61_90' : 'over90';
      aging[b] = aging[b].plus(rem);
    }
    return {
      outstanding: outstanding.toFixed(2),
      overdue: overdue.toFixed(2),
      unappliedCredits: credits.toFixed(2),
      openItemCount: items.length,
      partnerCount: partners.size,
      aging: {
        current: aging.current.toFixed(2),
        d1_30: aging.d1_30.toFixed(2),
        d31_60: aging.d31_60.toFixed(2),
        d61_90: aging.d61_90.toFixed(2),
        over90: aging.over90.toFixed(2),
      },
      topPartners: [...partners.values()]
        .filter((p) => p.outstanding.gt(0))
        .sort((a, b) => b.outstanding.comparedTo(a.outstanding))
        .slice(0, 5)
        .map((p) => ({ partnerId: p.partnerId, partnerName: p.partnerName, outstanding: p.outstanding.toFixed(2), overdue: p.overdue.toFixed(2) })),
    };
  };
  return { date: asOf, receivable: side('receivable'), payable: side('payable'), unassignedLines };
}
