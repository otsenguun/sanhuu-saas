import Decimal from 'decimal.js';
import type {
  InventoryDocumentType,
  ItemCardReport,
  StockBalanceReport,
  StockSummaryReport,
} from '@sanhuu/shared';
import { ApiRequestError } from '../errors';

/**
 * Бараа материалын mock тооцоолол (цэвэр функц, тестлэгдсэн).
 * ТАЙЛБАР: Mock-д FIFO нь жигнэсэн дунджаар тооцогдоно (cost layer хадгалахгүй). Жинхэнэ backend FIFO-г зөв хэрэгжүүлнэ.
 */

const D = (v: Decimal.Value) => new Decimal(v);
export const round2 = (v: Decimal.Value): Decimal => D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const fail = (status: number, message: string): never => {
  throw new ApiRequestError(status, message);
};

/** Хөдөлгөөн: quantity, amount нь тэмдэгтэй (+ орлого, − зарлага) */
export type StockMovement = {
  id: string;
  /** Нийт дараалал (хамгийн сүүлийн эсэхийг тодорхойлно) */
  seq: number;
  documentId: string;
  documentNumber: string;
  documentType: InventoryDocumentType;
  /** Урвуу хөдөлгөөн (баримт цуцлагдсан) */
  reversal: boolean;
  date: string;
  itemId: string;
  warehouseId: string;
  quantity: string;
  amount: string;
  /** |amount| / |quantity|, 6 орон */
  unitCost: string;
  description: string;
};

export type ItemRefLite = { id: string; code: string; name: string; unit: string };
export type WarehouseRefLite = { id: string; code: string; name: string };

/** round2(тоо × нэгж өртөг) */
export const lineAmount = (quantity: Decimal.Value, unitCost: Decimal.Value): Decimal => round2(D(quantity).times(D(unitCost)));

export const unitCostOf = (amount: Decimal.Value, quantity: Decimal.Value): string =>
  D(quantity).isZero() ? '0.000000' : D(amount).abs().div(D(quantity).abs()).toFixed(6, Decimal.ROUND_HALF_UP);

export type Balance = { qty: Decimal; amount: Decimal };

const key = (itemId: string, warehouseId: string) => `${itemId}|${warehouseId}`;

/** (бараа × агуулах)-ын үлдэгдэл. `upTo` — энэ огноог оруулаад */
export function balanceOf(movements: StockMovement[], itemId: string, warehouseId: string | null, upTo?: string): Balance {
  let qty = D(0);
  let amount = D(0);
  for (const m of movements) {
    if (m.itemId !== itemId) continue;
    if (warehouseId && m.warehouseId !== warehouseId) continue;
    if (upTo && m.date > upTo) continue;
    qty = qty.plus(m.quantity);
    amount = amount.plus(m.amount);
  }
  return { qty, amount };
}

/** Жигнэсэн дундаж: зарлагын дүн. Бүх үлдэгдлийг гаргавал үлдэгдлийн дүн яг гарна. */
export function issueAmount(bal: Balance, quantity: Decimal.Value): Decimal {
  const q = D(quantity);
  if (q.eq(bal.qty)) return bal.amount;
  return round2(q.times(bal.amount.div(bal.qty)));
}

export function averageCost(bal: Balance): string | null {
  return bal.qty.isZero() ? null : bal.amount.div(bal.qty).toFixed(6, Decimal.ROUND_HALF_UP);
}

/** Идэвхтэй (цуцлагдаагүй баримтын) хөдөлгөөнүүд. Цуцлагдсан баримтын хөдөлгөөн + урвуу нь хоорондоо нийлж 0 болно, гэхдээ карт, товчоонд харагдана. */
export type PlanLine = { itemId: string; quantity: string; unitCost: string | null; countedQuantity: string | null };

export type PlanInput = {
  type: InventoryDocumentType;
  date: string;
  warehouseId: string;
  toWarehouseId: string | null;
  lines: PlanLine[];
  /** Одоогийн бүх хөдөлгөөн */
  movements: StockMovement[];
  /** Цуцлагдсан баримтуудын id — "сүүлийн хөдөлгөөн" шалгахад тооцохгүй */
  cancelledDocIds: Set<string>;
  itemLabel: (itemId: string) => string;
};

export type PlannedMovement = { itemId: string; warehouseId: string; quantity: string; amount: string; unitCost: string };
export type PlannedLine = { quantity: string; systemQuantity: string | null; unitCost: string | null; amount: string };
export type JournalPart = { itemId: string; kind: 'in' | 'out' | 'shortage' | 'surplus'; amount: string };

export type Plan = { movements: PlannedMovement[]; lines: PlannedLine[]; journal: JournalPart[] };

/**
 * Баримтыг батлах төлөвлөгөө: хөдөлгөөн, мөр бүрийн өртөг/дүн, журналын хэсгүүд.
 * Алдаа: 409 (хасах үлдэгдэл, өмнөх огноо), 400 (тооллогын илүүдэл өртөггүй).
 */
export function planPosting(p: PlanInput): Plan {
  const live = p.movements.filter((m) => !p.cancelledDocIds.has(m.documentId));

  // Огнооны шалгалт: (бараа × агуулах)-ын хамгийн сүүлийн хөдөлгөөнөөс өмнө байж болохгүй
  const lastDate = new Map<string, string>();
  for (const m of live) {
    const k = key(m.itemId, m.warehouseId);
    if (!lastDate.has(k) || m.date > lastDate.get(k)!) lastDate.set(k, m.date);
  }
  const whs = p.type === 'transfer' && p.toWarehouseId ? [p.warehouseId, p.toWarehouseId] : [p.warehouseId];
  for (const l of p.lines) {
    for (const w of whs) {
      const last = lastDate.get(key(l.itemId, w));
      if (last && p.date < last) {
        fail(409, `«${p.itemLabel(l.itemId)}» барааны сүүлийн хөдөлгөөн ${last}-нд хийгдсэн тул ${p.date} огноогоор батлах боломжгүй (өмнөх огноогоор өртөг дахин тооцохгүй)`);
      }
    }
  }

  // Баримт доторх мөрүүд дараалан үлдэгдэлд нөлөөлнө
  const running = new Map<string, Balance>();
  const bal = (itemId: string, w: string): Balance => {
    const k = key(itemId, w);
    if (!running.has(k)) running.set(k, balanceOf(live, itemId, w));
    return running.get(k)!;
  };
  const apply = (itemId: string, w: string, qty: Decimal, amount: Decimal) => {
    const b = bal(itemId, w);
    running.set(key(itemId, w), { qty: b.qty.plus(qty), amount: b.amount.plus(amount) });
  };

  const movements: PlannedMovement[] = [];
  const journal: JournalPart[] = [];
  const lines: PlannedLine[] = [];

  const doIssue = (itemId: string, w: string, qty: Decimal): Decimal => {
    const b = bal(itemId, w);
    if (qty.gt(b.qty)) {
      fail(409, `«${p.itemLabel(itemId)}» барааны үлдэгдэл хүрэлцэхгүй байна: үлдэгдэл ${b.qty.toString()}, зарлага ${qty.toString()} (хасах үлдэгдэл хориотой)`);
    }
    const amt = issueAmount(b, qty);
    apply(itemId, w, qty.negated(), amt.negated());
    movements.push({ itemId, warehouseId: w, quantity: qty.negated().toString(), amount: amt.negated().toFixed(2), unitCost: unitCostOf(amt, qty) });
    return amt;
  };
  const doReceipt = (itemId: string, w: string, qty: Decimal, amt: Decimal) => {
    apply(itemId, w, qty, amt);
    movements.push({ itemId, warehouseId: w, quantity: qty.toString(), amount: amt.toFixed(2), unitCost: unitCostOf(amt, qty) });
  };

  for (const l of p.lines) {
    const qty = D(l.quantity);
    if (p.type === 'receipt') {
      const amt = lineAmount(qty, l.unitCost ?? 0);
      doReceipt(l.itemId, p.warehouseId, qty, amt);
      journal.push({ itemId: l.itemId, kind: 'in', amount: amt.toFixed(2) });
      lines.push({ quantity: qty.toString(), systemQuantity: null, unitCost: l.unitCost, amount: amt.toFixed(2) });
    } else if (p.type === 'issue') {
      const amt = doIssue(l.itemId, p.warehouseId, qty);
      journal.push({ itemId: l.itemId, kind: 'out', amount: amt.toFixed(2) });
      lines.push({ quantity: qty.toString(), systemQuantity: null, unitCost: unitCostOf(amt, qty), amount: amt.toFixed(2) });
    } else if (p.type === 'transfer') {
      const amt = doIssue(l.itemId, p.warehouseId, qty);
      doReceipt(l.itemId, p.toWarehouseId!, qty, amt);
      lines.push({ quantity: qty.toString(), systemQuantity: null, unitCost: unitCostOf(amt, qty), amount: amt.toFixed(2) });
    } else {
      const b = bal(l.itemId, p.warehouseId);
      const system = b.qty;
      const diff = D(l.countedQuantity ?? 0).minus(system);
      if (diff.isZero()) {
        lines.push({ quantity: '0', systemQuantity: system.toString(), unitCost: averageCost(b), amount: '0.00' });
      } else if (diff.isNeg()) {
        const amt = doIssue(l.itemId, p.warehouseId, diff.abs());
        journal.push({ itemId: l.itemId, kind: 'shortage', amount: amt.toFixed(2) });
        lines.push({ quantity: diff.toString(), systemQuantity: system.toString(), unitCost: unitCostOf(amt, diff), amount: amt.negated().toFixed(2) });
      } else {
        const cost = l.unitCost ?? averageCost(b);
        if (cost === null) fail(400, `«${p.itemLabel(l.itemId)}» барааны үлдэгдэл байхгүй тул тооллогын илүүдэлд нэгж өртөг оруулна уу`);
        const amt = lineAmount(diff, cost!);
        doReceipt(l.itemId, p.warehouseId, diff, amt);
        journal.push({ itemId: l.itemId, kind: 'surplus', amount: amt.toFixed(2) });
        lines.push({ quantity: diff.toString(), systemQuantity: system.toString(), unitCost: cost, amount: amt.toFixed(2) });
      }
    }
  }
  return { movements, lines, journal };
}

/** Цуцлах: сүүлийн хөдөлгөөн мөн эсэх. Баримтын хөдөлгөөнөөс хойш (цуцлагдаагүй) өөр баримтын хөдөлгөөн байвал 409. */
export function assertLatest(movements: StockMovement[], documentId: string, cancelledDocIds: Set<string>): void {
  const own = movements.filter((m) => m.documentId === documentId);
  for (const m of own) {
    const later = movements.find(
      (x) => x.documentId !== documentId && !cancelledDocIds.has(x.documentId) && x.itemId === m.itemId && x.warehouseId === m.warehouseId && x.seq > m.seq,
    );
    if (later) fail(409, `Энэ баримтаас хойш өөр хөдөлгөөн (${later.documentNumber}) байна. Сүүлийн баримтыг эхэлж цуцална уу`);
  }
}

/* ---------------- Тайлан ---------------- */

export function computeBalanceReport(
  movements: StockMovement[],
  items: ItemRefLite[],
  warehouses: WarehouseRefLite[],
  q: { date: string; warehouseId?: string; itemId?: string; search?: string },
): StockBalanceReport {
  const search = q.search?.trim().toLowerCase();
  const rows: StockBalanceReport['rows'] = [];
  for (const it of [...items].sort((a, b) => a.code.localeCompare(b.code))) {
    if (q.itemId && it.id !== q.itemId) continue;
    if (search && !it.code.toLowerCase().includes(search) && !it.name.toLowerCase().includes(search)) continue;
    for (const w of [...warehouses].sort((a, b) => a.code.localeCompare(b.code))) {
      if (q.warehouseId && w.id !== q.warehouseId) continue;
      const b = balanceOf(movements, it.id, w.id, q.date);
      if (b.qty.isZero() && b.amount.isZero()) continue;
      rows.push({
        itemId: it.id,
        itemCode: it.code,
        itemName: it.name,
        unit: it.unit,
        warehouseId: w.id,
        warehouseCode: w.code,
        warehouseName: w.name,
        quantity: b.qty.toString(),
        amount: b.amount.toFixed(2),
        averageCost: averageCost(b),
      });
    }
  }
  return { date: q.date, rows, totalAmount: rows.reduce((a, r) => a.plus(r.amount), D(0)).toFixed(2) };
}

export function computeSummaryReport(
  movements: StockMovement[],
  items: ItemRefLite[],
  q: { from: string; to: string; warehouseId?: string; itemId?: string },
): StockSummaryReport {
  const rows: StockSummaryReport['rows'] = [];
  const sum = { openingAmount: D(0), inAmount: D(0), outAmount: D(0), closingAmount: D(0) };
  for (const it of [...items].sort((a, b) => a.code.localeCompare(b.code))) {
    if (q.itemId && it.id !== q.itemId) continue;
    let oq = D(0), oa = D(0), iq = D(0), ia = D(0), xq = D(0), xa = D(0);
    for (const m of movements) {
      if (m.itemId !== it.id || m.date > q.to) continue;
      if (q.warehouseId && m.warehouseId !== q.warehouseId) continue;
      if (m.date < q.from) {
        oq = oq.plus(m.quantity);
        oa = oa.plus(m.amount);
      } else if (D(m.quantity).gt(0)) {
        iq = iq.plus(m.quantity);
        ia = ia.plus(m.amount);
      } else {
        xq = xq.plus(D(m.quantity).abs());
        xa = xa.plus(D(m.amount).abs());
      }
    }
    const cq = oq.plus(iq).minus(xq);
    const ca = oa.plus(ia).minus(xa);
    if ([oq, oa, iq, ia, xq, xa, cq, ca].every((v) => v.isZero())) continue;
    rows.push({
      itemId: it.id,
      itemCode: it.code,
      itemName: it.name,
      unit: it.unit,
      openingQuantity: oq.toString(),
      openingAmount: oa.toFixed(2),
      inQuantity: iq.toString(),
      inAmount: ia.toFixed(2),
      outQuantity: xq.toString(),
      outAmount: xa.toFixed(2),
      closingQuantity: cq.toString(),
      closingAmount: ca.toFixed(2),
    });
    sum.openingAmount = sum.openingAmount.plus(oa);
    sum.inAmount = sum.inAmount.plus(ia);
    sum.outAmount = sum.outAmount.plus(xa);
    sum.closingAmount = sum.closingAmount.plus(ca);
  }
  return {
    from: q.from,
    to: q.to,
    warehouseId: q.warehouseId ?? null,
    rows,
    totals: {
      openingAmount: sum.openingAmount.toFixed(2),
      inAmount: sum.inAmount.toFixed(2),
      outAmount: sum.outAmount.toFixed(2),
      closingAmount: sum.closingAmount.toFixed(2),
    },
  };
}

export function computeItemCard(
  movements: StockMovement[],
  item: ItemRefLite,
  warehouses: WarehouseRefLite[],
  q: { from: string; to: string; warehouseId?: string },
): ItemCardReport {
  const mine = movements
    .filter((m) => m.itemId === item.id && m.date <= q.to && (!q.warehouseId || m.warehouseId === q.warehouseId))
    .sort((a, b) => a.seq - b.seq);
  let qty = D(0);
  let amt = D(0);
  for (const m of mine) {
    if (m.date < q.from) {
      qty = qty.plus(m.quantity);
      amt = amt.plus(m.amount);
    }
  }
  const openingQuantity = qty.toString();
  const openingAmount = amt.toFixed(2);
  const whCode = new Map(warehouses.map((w) => [w.id, w.code]));
  const rows: ItemCardReport['rows'] = [];
  for (const m of mine.filter((x) => x.date >= q.from).sort((a, b) => (a.date === b.date ? a.seq - b.seq : a.date < b.date ? -1 : 1))) {
    qty = qty.plus(m.quantity);
    amt = amt.plus(m.amount);
    const inn = D(m.quantity).gt(0);
    rows.push({
      date: m.date,
      documentId: m.documentId,
      documentType: m.documentType,
      documentNumber: m.documentNumber,
      warehouseCode: whCode.get(m.warehouseId) ?? '',
      description: m.description,
      inQuantity: inn ? D(m.quantity).toString() : null,
      outQuantity: inn ? null : D(m.quantity).abs().toString(),
      unitCost: m.unitCost,
      amount: m.amount,
      balanceQuantity: qty.toString(),
      balanceAmount: amt.toFixed(2),
    });
  }
  return {
    itemId: item.id,
    itemCode: item.code,
    itemName: item.name,
    unit: item.unit,
    from: q.from,
    to: q.to,
    warehouseId: q.warehouseId ?? null,
    openingQuantity,
    openingAmount,
    rows,
    closingQuantity: qty.toString(),
    closingAmount: amt.toFixed(2),
  };
}
