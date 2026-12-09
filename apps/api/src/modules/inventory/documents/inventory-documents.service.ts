import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  InventoryDocument,
  InventoryDocumentInput,
  InventoryDocumentLine,
  InventoryDocumentListQuery,
  InventoryDocumentSummary,
  Paginated,
} from '@sanhuu/shared';
import { and, asc, count, desc, eq, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { DbService, type Tx } from '../../../db/db.service';
import {
  accounts,
  inventoryDocumentLines,
  inventoryDocuments,
  invoices,
  items,
  partners,
  warehouses,
} from '../../../db/schema';
import { assertDate } from '../../ledger/ledger.common';
import { d, fmtMoney, fmtQty, fmtUnitCost, receiptAmount } from '../domain/costing';

type DocRow = typeof inventoryDocuments.$inferSelect;
export const OPENING_DOC_MSG = 'Эхний үлдэгдлийн баримтыг засах боломжгүй — цуцлаад дахин оруулна уу';
export const SOURCE_INVOICE_MSG = 'Нэхэмжлэхээс үүссэн баримт — нэхэмжлэхээр цуцална';
const toWh = alias(warehouses, 'to_wh');

@Injectable()
export class InventoryDocumentsService {
  constructor(private readonly dbs: DbService) {}

  // ---------------------------------------------------------------- queries

  list(companyId: string, q: InventoryDocumentListQuery): Promise<Paginated<InventoryDocumentSummary>> {
    if (q.from) assertDate(q.from, 'Эхлэх огноо');
    if (q.to) assertDate(q.to, 'Дуусах огноо');
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 50;
    return this.dbs.withTenant(companyId, async (tx) => {
      const search = q.search?.trim();
      const where = and(
        eq(inventoryDocuments.companyId, companyId),
        q.type ? eq(inventoryDocuments.type, q.type) : undefined,
        q.status ? eq(inventoryDocuments.status, q.status) : undefined,
        q.warehouseId
          ? or(eq(inventoryDocuments.warehouseId, q.warehouseId), eq(inventoryDocuments.toWarehouseId, q.warehouseId))
          : undefined,
        q.itemId
          ? sql`exists (select 1 from ${inventoryDocumentLines} l where l.company_id = ${companyId} and l.document_id = ${inventoryDocuments.id} and l.item_id = ${q.itemId})`
          : undefined,
        q.from ? gte(inventoryDocuments.date, q.from) : undefined,
        q.to ? lte(inventoryDocuments.date, q.to) : undefined,
        search
          ? or(
              ilike(inventoryDocuments.number, `%${escapeLike(search)}%`),
              ilike(inventoryDocuments.description, `%${escapeLike(search)}%`),
            )
          : undefined,
      );
      const [{ total }] = await tx.select({ total: count() }).from(inventoryDocuments).where(where);
      const ids = await tx
        .select({ id: inventoryDocuments.id })
        .from(inventoryDocuments)
        .where(where)
        .orderBy(
          desc(inventoryDocuments.date),
          sql`${inventoryDocuments.number} desc nulls first`,
          desc(inventoryDocuments.createdAt),
        )
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      const rows = await this.selectHeaders(tx, companyId, ids.map((r) => r.id));
      const order = new Map(ids.map((r, i) => [r.id, i]));
      rows.sort((a, b) => order.get(a.doc.id)! - order.get(b.doc.id)!);
      const aggs = await this.lineAggregates(tx, companyId, ids.map((r) => r.id));
      return { items: rows.map((r) => toSummary(r, aggs.get(r.doc.id))), total, page, pageSize };
    });
  }

  get(companyId: string, id: string): Promise<InventoryDocument> {
    return this.dbs.withTenant(companyId, (tx) => this.load(tx, companyId, id));
  }

  /** ТОГТМОЛ interface: баримтын DTO (404 байхгүй бол) */
  async load(tx: Tx, companyId: string, id: string): Promise<InventoryDocument> {
    const [h] = await this.selectHeaders(tx, companyId, [id]);
    if (!h) throw new NotFoundException('Баримт олдсонгүй');
    const rows = await tx
      .select({ line: inventoryDocumentLines, code: items.code, name: items.name, unit: items.unit })
      .from(inventoryDocumentLines)
      .innerJoin(items, and(eq(items.companyId, companyId), eq(items.id, inventoryDocumentLines.itemId)))
      .where(and(eq(inventoryDocumentLines.companyId, companyId), eq(inventoryDocumentLines.documentId, id)))
      .orderBy(asc(inventoryDocumentLines.lineNo));
    const lines: InventoryDocumentLine[] = rows.map((r) => ({
      id: r.line.id,
      lineNo: r.line.lineNo,
      itemId: r.line.itemId,
      itemCode: r.code,
      itemName: r.name,
      unit: r.unit,
      quantity: fmtQty(r.line.quantity),
      countedQuantity: r.line.countedQuantity === null ? null : fmtQty(r.line.countedQuantity),
      systemQuantity: r.line.systemQuantity === null ? null : fmtQty(r.line.systemQuantity),
      unitCost: r.line.unitCost === null ? null : fmtUnitCost(r.line.unitCost),
      amount: r.line.amount === null ? null : fmtMoney(r.line.amount),
      description: r.line.description,
    }));
    const agg = { count: lines.length, total: sumAbs(lines.map((l) => l.amount)) };
    return {
      ...toSummary(h, agg),
      counterAccount: h.counter,
      lines,
      journalEntryId: h.doc.journalEntryId,
      reversalEntryId: h.doc.reversalEntryId,
      postedAt: h.doc.postedAt ? h.doc.postedAt.toISOString() : null,
      cancelledAt: h.doc.cancelledAt ? h.doc.cancelledAt.toISOString() : null,
    };
  }

  // ---------------------------------------------------------------- drafts

  create(companyId: string, userId: string, input: InventoryDocumentInput): Promise<InventoryDocument> {
    assertDate(input.date);
    return this.dbs.withTenant(companyId, async (tx) => {
      await this.validateInput(tx, companyId, input);
      const [row] = await tx
        .insert(inventoryDocuments)
        .values({ companyId, ...headerOf(input), status: 'draft', createdBy: userId })
        .returning({ id: inventoryDocuments.id });
      await this.insertLines(tx, companyId, row.id, input);
      return this.load(tx, companyId, row.id);
    });
  }

  update(companyId: string, id: string, input: InventoryDocumentInput): Promise<InventoryDocument> {
    assertDate(input.date);
    return this.dbs.withTenant(companyId, async (tx) => {
      const doc = await this.lock(tx, companyId, id);
      if (doc.sourceInvoiceId) throw new ConflictException(SOURCE_INVOICE_MSG);
      if (doc.isOpening) throw new ConflictException(OPENING_DOC_MSG);
      if (doc.status !== 'draft') throw new ConflictException('Зөвхөн ноорог баримтыг засах боломжтой');
      if (doc.type !== input.type) throw new BadRequestException('Баримтын төрлийг өөрчлөх боломжгүй');
      await this.validateInput(tx, companyId, input);
      await tx
        .update(inventoryDocuments)
        .set({ ...headerOf(input), updatedAt: new Date() })
        .where(and(eq(inventoryDocuments.companyId, companyId), eq(inventoryDocuments.id, id)));
      await tx
        .delete(inventoryDocumentLines)
        .where(and(eq(inventoryDocumentLines.companyId, companyId), eq(inventoryDocumentLines.documentId, id)));
      await this.insertLines(tx, companyId, id, input);
      return this.load(tx, companyId, id);
    });
  }

  remove(companyId: string, id: string): Promise<void> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const doc = await this.lock(tx, companyId, id);
      if (doc.sourceInvoiceId) throw new ConflictException(SOURCE_INVOICE_MSG);
      if (doc.isOpening) throw new ConflictException(OPENING_DOC_MSG);
      if (doc.status !== 'draft') {
        throw new ConflictException('Батлагдсан баримтыг устгах боломжгүй — цуцлах үйлдлийг ашиглана уу');
      }
      await tx.delete(inventoryDocuments).where(and(eq(inventoryDocuments.companyId, companyId), eq(inventoryDocuments.id, id)));
    });
  }

  /** ДОТООД (нэхэмжлэх): нэхэмжлэхээс үүсэх ноорог баримт. Мөрийн өртөг/дүнг батлахад posting бөглөнө. */
  async createFromInvoice(
    tx: Tx,
    companyId: string,
    userId: string,
    input: {
      type: 'receipt' | 'issue';
      date: string;
      warehouseId: string;
      partnerId: string;
      counterAccountId: string | null;
      description: string;
      sourceInvoiceId: string;
      lines: { itemId: string; quantity: string; description: string | null }[];
    },
  ): Promise<string> {
    const { lines, ...h } = input;
    const [row] = await tx
      .insert(inventoryDocuments)
      .values({ companyId, ...h, status: 'draft', createdBy: userId })
      .returning({ id: inventoryDocuments.id });
    await tx.insert(inventoryDocumentLines).values(
      lines.map((l, i) => ({
        companyId,
        documentId: row.id,
        lineNo: i + 1,
        itemId: l.itemId,
        quantity: fmtQty(l.quantity),
        description: l.description?.trim() || null,
      })),
    );
    return row.id;
  }

  // ---------------------------------------------------------------- shared helpers (posting ашиглана)

  async lock(tx: Tx, companyId: string, id: string): Promise<DocRow> {
    const [doc] = await tx
      .select()
      .from(inventoryDocuments)
      .where(and(eq(inventoryDocuments.companyId, companyId), eq(inventoryDocuments.id, id)))
      .for('update');
    if (!doc) throw new NotFoundException('Баримт олдсонгүй');
    return doc;
  }

  /**
   * Холбоосуудыг шалгана: агуулах(ууд) идэвхтэй ба энэ компанийнх; барааны мөр бүр идэвхтэй; харилцагч байгаа;
   * харьцсан данс идэвхтэй, бүлэг биш.
   */
  async validate(
    tx: Tx,
    companyId: string,
    doc: {
      type: string;
      warehouseId: string;
      toWarehouseId?: string | null;
      partnerId?: string | null;
      counterAccountId?: string | null;
      itemIds: string[];
    },
  ): Promise<void> {
    const whIds = [...new Set([doc.warehouseId, doc.toWarehouseId].filter((x): x is string => !!x))];
    const whs = await tx
      .select({ id: warehouses.id, name: warehouses.name, isActive: warehouses.isActive })
      .from(warehouses)
      .where(and(eq(warehouses.companyId, companyId), inArray(warehouses.id, whIds)));
    for (const id of whIds) {
      const w = whs.find((x) => x.id === id);
      if (!w) throw new BadRequestException('Агуулах олдсонгүй');
      if (!w.isActive) throw new BadRequestException(`"${w.name}" агуулах идэвхгүй байна`);
    }

    const itemIds = [...new Set(doc.itemIds)];
    const its = await tx
      .select({ id: items.id, code: items.code, name: items.name, isActive: items.isActive })
      .from(items)
      .where(and(eq(items.companyId, companyId), inArray(items.id, itemIds)));
    for (const id of itemIds) {
      const it = its.find((x) => x.id === id);
      if (!it) throw new BadRequestException('Бараа олдсонгүй');
      if (!it.isActive) throw new BadRequestException(`${it.code} ${it.name} бараа идэвхгүй байна`);
    }

    if (doc.partnerId) {
      const [p] = await tx
        .select({ name: partners.name })
        .from(partners)
        .where(and(eq(partners.companyId, companyId), eq(partners.id, doc.partnerId)));
      if (!p) throw new BadRequestException('Харилцагч олдсонгүй');
    }

    if (doc.counterAccountId) {
      const [a] = await tx
        .select({ code: accounts.code, name: accounts.name, isGroup: accounts.isGroup, isActive: accounts.isActive })
        .from(accounts)
        .where(and(eq(accounts.companyId, companyId), eq(accounts.id, doc.counterAccountId)));
      if (!a) throw new BadRequestException('Харьцсан данс олдсонгүй');
      if (a.isGroup) throw new BadRequestException(`${a.code} ${a.name} нь бүлэг данс тул гүйлгээ бичих боломжгүй`);
      if (!a.isActive) throw new BadRequestException(`${a.code} ${a.name} данс идэвхгүй байна`);
    }
  }

  private insertLines(tx: Tx, companyId: string, documentId: string, input: InventoryDocumentInput): Promise<unknown> {
    return tx.insert(inventoryDocumentLines).values(
      input.lines.map((l, i) => {
        const isAdj = input.type === 'adjustment';
        const keepCost = input.type === 'receipt' || isAdj;
        return {
          companyId,
          documentId,
          lineNo: i + 1,
          itemId: l.itemId,
          quantity: isAdj ? '0' : fmtQty(l.quantity),
          countedQuantity: isAdj ? fmtQty(l.countedQuantity ?? '0') : null,
          unitCost: keepCost && l.unitCost !== null ? fmtUnitCost(l.unitCost) : null,
          amount: input.type === 'receipt' ? fmtMoney(receiptAmount(l.quantity, l.unitCost ?? '0')) : null,
          description: l.description?.trim() || null,
        };
      }),
    );
  }

  private validateInput(tx: Tx, companyId: string, input: InventoryDocumentInput): Promise<void> {
    const h = headerOf(input);
    return this.validate(tx, companyId, { ...h, itemIds: input.lines.map((l) => l.itemId) });
  }

  /** ДОТООД: баримтуудын summary жагсаалт */
  async summaries(tx: Tx, companyId: string, ids: string[]): Promise<InventoryDocumentSummary[]> {
    const rows = await this.selectHeaders(tx, companyId, ids);
    const aggs = await this.lineAggregates(tx, companyId, ids);
    return rows.map((r) => toSummary(r, aggs.get(r.doc.id)));
  }

  private selectHeaders(tx: Tx, companyId: string, ids: string[]) {
    if (!ids.length) return Promise.resolve([] as HeaderRow[]);
    const counterAcc = alias(accounts, 'counter_acc');
    return tx
      .select({
        doc: inventoryDocuments,
        wh: { id: warehouses.id, code: warehouses.code, name: warehouses.name },
        toWh: { id: toWh.id, code: toWh.code, name: toWh.name },
        partnerName: partners.name,
        counter: { id: counterAcc.id, code: counterAcc.code, name: counterAcc.name },
        srcId: invoices.id,
        srcKind: invoices.kind,
        srcNumber: invoices.number,
      })
      .from(inventoryDocuments)
      .innerJoin(warehouses, and(eq(warehouses.companyId, companyId), eq(warehouses.id, inventoryDocuments.warehouseId)))
      .leftJoin(toWh, and(eq(toWh.companyId, companyId), eq(toWh.id, inventoryDocuments.toWarehouseId)))
      .leftJoin(partners, and(eq(partners.companyId, companyId), eq(partners.id, inventoryDocuments.partnerId)))
      .leftJoin(counterAcc, and(eq(counterAcc.companyId, companyId), eq(counterAcc.id, inventoryDocuments.counterAccountId)))
      .leftJoin(invoices, and(eq(invoices.companyId, companyId), eq(invoices.id, inventoryDocuments.sourceInvoiceId)))
      .where(and(eq(inventoryDocuments.companyId, companyId), inArray(inventoryDocuments.id, ids)))
      .then((rows) =>
        rows.map(({ srcId, srcKind, srcNumber, ...r }) => ({
          ...r,
          srcInvoice: srcId && srcKind ? { id: srcId, kind: srcKind, number: srcNumber } : null,
        })),
      ) as Promise<HeaderRow[]>;
  }

  private async lineAggregates(tx: Tx, companyId: string, ids: string[]) {
    const out = new Map<string, { count: number; total: string | null }>();
    if (!ids.length) return out;
    const rows = await tx
      .select({
        documentId: inventoryDocumentLines.documentId,
        count: count(),
        total: sql<string | null>`sum(abs(${inventoryDocumentLines.amount}))`,
      })
      .from(inventoryDocumentLines)
      .where(and(eq(inventoryDocumentLines.companyId, companyId), inArray(inventoryDocumentLines.documentId, ids)))
      .groupBy(inventoryDocumentLines.documentId);
    for (const r of rows) out.set(r.documentId, { count: r.count, total: r.total === null ? null : fmtMoney(r.total) });
    return out;
  }
}

interface HeaderRow {
  doc: DocRow;
  wh: { id: string; code: string; name: string };
  toWh: { id: string; code: string; name: string } | null;
  partnerName: string | null;
  counter: { id: string; code: string; name: string } | null;
  srcInvoice: { id: string; kind: 'sales' | 'purchase'; number: string | null } | null;
}

function toSummary(h: HeaderRow, agg: { count: number; total: string | null } | undefined): InventoryDocumentSummary {
  return {
    id: h.doc.id,
    type: h.doc.type,
    number: h.doc.number,
    date: h.doc.date,
    status: h.doc.status,
    warehouse: h.wh,
    toWarehouse: h.toWh && h.toWh.id ? h.toWh : null,
    partner: h.doc.partnerId && h.partnerName ? { id: h.doc.partnerId, name: h.partnerName } : null,
    description: h.doc.description,
    totalAmount: agg?.total ?? null,
    lineCount: agg?.count ?? 0,
    sourceInvoice: h.srcInvoice,
    isOpening: h.doc.isOpening,
  };
}

function sumAbs(vals: (string | null)[]): string | null {
  const nn = vals.filter((v): v is string => v !== null);
  if (!nn.length) return null;
  return fmtMoney(nn.reduce((a, v) => a.plus(d(v).abs()), d(0)));
}

function headerOf(input: InventoryDocumentInput) {
  const t = input.type;
  return {
    type: t,
    date: input.date,
    warehouseId: input.warehouseId,
    toWarehouseId: t === 'transfer' ? input.toWarehouseId : null,
    partnerId: t === 'receipt' || t === 'issue' ? input.partnerId : null,
    counterAccountId: t === 'receipt' || t === 'issue' ? input.counterAccountId : null,
    description: input.description.trim(),
  };
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
