import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  ItemCardQuery,
  ItemCardReport,
  StockBalanceQuery,
  StockBalanceReport,
  StockSummaryQuery,
  StockSummaryReport,
} from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, eq, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { items, warehouses } from '../../../db/schema';
import { averageCost, fmtMoney, fmtQty, runningBalances, splitInOut } from './report-math';

type BalRow = {
  item_id: string;
  warehouse_id: string;
  q: string;
  a: string;
};

/** Бүх тайлан зөвхөн inventory.movements-оос (батлагдсан өгөгдөл). */
@Injectable()
export class InventoryReportsService {
  constructor(private readonly dbs: DbService) {}

  /**
   * (бараа × агуулах)-ын `date` хүртэлх (оролцуулан) сүүлийн хөдөлгөөний үлдэгдэл. `inclusive=false` бол date-ээс өмнөх.
   */
  private async lastBalances(
    tx: Tx,
    companyId: string,
    date: string,
    inclusive: boolean,
    f: { warehouseId?: string; itemId?: string },
  ): Promise<BalRow[]> {
    const r = await tx.execute<BalRow>(sql`
      select distinct on (m.item_id, m.warehouse_id) m.item_id, m.warehouse_id,
             m.balance_quantity::text as q, m.balance_amount::text as a
        from inventory.movements m
       where m.company_id = ${companyId}
         and ${inclusive ? sql`m.date <= ${date}::date` : sql`m.date < ${date}::date`}
         ${f.warehouseId ? sql`and m.warehouse_id = ${f.warehouseId}::uuid` : sql``}
         ${f.itemId ? sql`and m.item_id = ${f.itemId}::uuid` : sql``}
       order by m.item_id, m.warehouse_id, m.seq desc`);
    return r.rows;
  }

  balance(companyId: string, q: StockBalanceQuery): Promise<StockBalanceReport> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const bal = await this.lastBalances(tx, companyId, q.date, true, q);
      const search = q.search?.trim();
      const needle = search ? search.toLowerCase() : null;
      const [itemRows, whRows] = await Promise.all([
        tx.select({ id: items.id, code: items.code, name: items.name, unit: items.unit, barcode: items.barcode }).from(items).where(eq(items.companyId, companyId)),
        tx.select({ id: warehouses.id, code: warehouses.code, name: warehouses.name }).from(warehouses).where(eq(warehouses.companyId, companyId)),
      ]);
      const itemBy = new Map(itemRows.map((i) => [i.id, i]));
      const whBy = new Map(whRows.map((w) => [w.id, w]));
      const like = (v: string | null) => !!v && v.toLowerCase().includes(needle!);
      let total = new Decimal(0);
      const rows = bal
        .filter((b) => !(new Decimal(b.q).isZero() && new Decimal(b.a).isZero()))
        .map((b) => ({ b, it: itemBy.get(b.item_id)!, wh: whBy.get(b.warehouse_id)! }))
        .filter(({ it }) => !needle || like(it.code) || like(it.name) || like(it.barcode))
        .sort((x, y) => x.it.code.localeCompare(y.it.code) || x.wh.code.localeCompare(y.wh.code))
        .map(({ b, it, wh }) => {
          total = total.plus(b.a);
          return {
            itemId: it.id,
            itemCode: it.code,
            itemName: it.name,
            unit: it.unit,
            warehouseId: wh.id,
            warehouseCode: wh.code,
            warehouseName: wh.name,
            quantity: fmtQty(b.q),
            amount: fmtMoney(b.a),
            averageCost: averageCost(b.a, b.q),
          };
        });
      return { date: q.date, rows, totalAmount: fmtMoney(total) };
    });
  }

  summary(companyId: string, q: StockSummaryQuery): Promise<StockSummaryReport> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const filt = { warehouseId: q.warehouseId, itemId: q.itemId };
      const opening = await this.lastBalances(tx, companyId, q.from, false, filt);
      const flow = await tx.execute<{ item_id: string; in_q: string; in_a: string; out_q: string; out_a: string }>(sql`
        select m.item_id,
               coalesce(sum(m.quantity) filter (where m.quantity > 0), 0)::text as in_q,
               coalesce(sum(m.amount) filter (where m.quantity > 0), 0)::text as in_a,
               coalesce(-sum(m.quantity) filter (where m.quantity < 0), 0)::text as out_q,
               coalesce(-sum(m.amount) filter (where m.quantity < 0), 0)::text as out_a
          from inventory.movements m
         where m.company_id = ${companyId} and m.date >= ${q.from}::date and m.date <= ${q.to}::date
           ${q.warehouseId ? sql`and m.warehouse_id = ${q.warehouseId}::uuid` : sql``}
           ${q.itemId ? sql`and m.item_id = ${q.itemId}::uuid` : sql``}
         group by m.item_id`);

      const acc = new Map<string, Record<'oq' | 'oa' | 'iq' | 'ia' | 'xq' | 'xa', Decimal>>();
      const slot = (id: string) => {
        let s = acc.get(id);
        if (!s) {
          const z = () => new Decimal(0);
          s = { oq: z(), oa: z(), iq: z(), ia: z(), xq: z(), xa: z() };
          acc.set(id, s);
        }
        return s;
      };
      for (const o of opening) {
        const s = slot(o.item_id);
        s.oq = s.oq.plus(o.q);
        s.oa = s.oa.plus(o.a);
      }
      for (const f of flow.rows) {
        const s = slot(f.item_id);
        s.iq = new Decimal(f.in_q);
        s.ia = new Decimal(f.in_a);
        s.xq = new Decimal(f.out_q);
        s.xa = new Decimal(f.out_a);
      }
      const itemRows = await tx
        .select({ id: items.id, code: items.code, name: items.name, unit: items.unit })
        .from(items)
        .where(eq(items.companyId, companyId));
      const itemBy = new Map(itemRows.map((i) => [i.id, i]));
      const tot = { o: new Decimal(0), i: new Decimal(0), x: new Decimal(0), c: new Decimal(0) };
      const rows = [...acc.entries()]
        .filter(([, s]) => Object.values(s).some((v) => !v.isZero()))
        .map(([id, s]) => ({ it: itemBy.get(id)!, s }))
        .sort((a, b) => a.it.code.localeCompare(b.it.code))
        .map(({ it, s }) => {
          const cq = s.oq.plus(s.iq).minus(s.xq);
          const ca = s.oa.plus(s.ia).minus(s.xa);
          tot.o = tot.o.plus(s.oa);
          tot.i = tot.i.plus(s.ia);
          tot.x = tot.x.plus(s.xa);
          tot.c = tot.c.plus(ca);
          return {
            itemId: it.id,
            itemCode: it.code,
            itemName: it.name,
            unit: it.unit,
            openingQuantity: fmtQty(s.oq),
            openingAmount: fmtMoney(s.oa),
            inQuantity: fmtQty(s.iq),
            inAmount: fmtMoney(s.ia),
            outQuantity: fmtQty(s.xq),
            outAmount: fmtMoney(s.xa),
            closingQuantity: fmtQty(cq),
            closingAmount: fmtMoney(ca),
          };
        });
      return {
        from: q.from,
        to: q.to,
        warehouseId: q.warehouseId ?? null,
        rows,
        totals: { openingAmount: fmtMoney(tot.o), inAmount: fmtMoney(tot.i), outAmount: fmtMoney(tot.x), closingAmount: fmtMoney(tot.c) },
      };
    });
  }

  /** Барааны карт. `amount` — тэмдэгтэй (+орлого / −зарлага). Үлдэгдлийг seq дарааллаар хуримтлуулж тооцно. */
  itemCard(companyId: string, q: ItemCardQuery): Promise<ItemCardReport> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const [it] = await tx
        .select({ id: items.id, code: items.code, name: items.name, unit: items.unit })
        .from(items)
        .where(and(eq(items.companyId, companyId), eq(items.id, q.itemId)));
      if (!it) throw new NotFoundException('Бараа олдсонгүй');
      const opening = (await this.lastBalances(tx, companyId, q.from, false, { itemId: q.itemId, warehouseId: q.warehouseId })).reduce(
        (s, b) => ({ quantity: s.quantity.plus(b.q), amount: s.amount.plus(b.a) }),
        { quantity: new Decimal(0), amount: new Decimal(0) },
      );
      const r = await tx.execute<{
        date: string;
        document_id: string;
        document_type: 'receipt' | 'issue' | 'transfer' | 'adjustment';
        number: string | null;
        description: string;
        warehouse_code: string;
        quantity: string;
        unit_cost: string;
        amount: string;
      }>(sql`
        select to_char(m.date, 'YYYY-MM-DD') as date, m.document_id, d.type as document_type, d.number, d.description,
               w.code as warehouse_code, m.quantity::text, m.unit_cost::text, m.amount::text
          from inventory.movements m
          join inventory.documents d on d.company_id = m.company_id and d.id = m.document_id
          join inventory.warehouses w on w.company_id = m.company_id and w.id = m.warehouse_id
         where m.company_id = ${companyId} and m.item_id = ${q.itemId}::uuid
           and m.date >= ${q.from}::date and m.date <= ${q.to}::date
           ${q.warehouseId ? sql`and m.warehouse_id = ${q.warehouseId}::uuid` : sql``}
         order by m.date, m.seq`);
      const op = { quantity: opening.quantity.toFixed(4), amount: opening.amount.toFixed(2) };
      const bal = runningBalances(op, r.rows);
      const rows = r.rows.map((m, i) => ({
        date: m.date,
        documentId: m.document_id,
        documentType: m.document_type,
        documentNumber: m.number ?? '',
        warehouseCode: m.warehouse_code,
        description: m.description,
        ...splitInOut(m.quantity),
        unitCost: new Decimal(m.unit_cost).toFixed(6),
        amount: fmtMoney(m.amount),
        ...bal[i],
      }));
      const last = bal[bal.length - 1];
      return {
        itemId: it.id,
        itemCode: it.code,
        itemName: it.name,
        unit: it.unit,
        from: q.from,
        to: q.to,
        warehouseId: q.warehouseId ?? null,
        openingQuantity: op.quantity,
        openingAmount: op.amount,
        rows,
        closingQuantity: last?.balanceQuantity ?? op.quantity,
        closingAmount: last?.balanceAmount ?? op.amount,
      };
    });
  }
}
