import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import {
  type CancelInventoryDocumentInput,
  type InventoryDocument,
  InventoryDocumentPrefix,
  InventoryDocumentTypeLabel,
} from '@sanhuu/shared';
import type Decimal from 'decimal.js';
import { and, asc, eq, gt, inArray, lte, gte, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import {
  costLayers,
  fiscalPeriods,
  inventoryDocumentLines,
  inventoryDocumentSequences,
  inventoryDocuments,
  items,
  layerConsumptions,
  stockBalances,
  stockMovements,
} from '../../../db/schema';
import { JournalService, type LedgerLineInput } from '../../ledger/journal/journal.service';
import { assertDate } from '../../ledger/ledger.common';
import {
  adjustmentDiff,
  averageCost,
  d,
  fifoIssue,
  fmtMoney,
  fmtQty,
  fmtUnitCost,
  type FifoResult,
  InsufficientStockError,
  receiptAmount,
  round2,
  round6,
  weightedAverageIssue,
} from '../domain/costing';
import { InventoryDocumentsService, SOURCE_INVOICE_MSG } from '../documents/inventory-documents.service';
import { InventorySettingsService, type InventorySettingsRow } from '../settings/inventory-settings.service';

type DocRow = typeof inventoryDocuments.$inferSelect;
type LineRow = typeof inventoryDocumentLines.$inferSelect;
type CostingMethod = InventorySettingsRow['costingMethod'];

interface BalState {
  itemId: string;
  warehouseId: string;
  qty: Decimal;
  amt: Decimal;
  lastDate: string | null;
  lastSeq: number | null;
  dirty: boolean;
}
type Balances = Map<string, BalState>;
const key = (itemId: string, warehouseId: string) => `${itemId}|${warehouseId}`;

interface ItemInfo {
  id: string;
  code: string;
  name: string;
  inventoryAccountId: string | null;
}

interface MoveOut {
  amount: Decimal;
  unitCost: Decimal;
  fifo?: FifoResult;
}

const DESCRIPTION_MAX = 500;

@Injectable()
export class InventoryPostingService {
  constructor(
    private readonly dbs: DbService,
    private readonly journal: JournalService,
    private readonly docs: InventoryDocumentsService,
    private readonly settingsSvc: InventorySettingsService,
  ) {}

  // ---------------------------------------------------------------- post

  post(companyId: string, id: string, userId: string): Promise<InventoryDocument> {
    return this.dbs.withTenant(companyId, (tx) => this.postInTx(tx, companyId, id, userId, undefined, false));
  }

  /**
   * ДОТООД: нэхэмжлэхийн transaction-д баримт батлах. `opts.lineAmounts` (lineNo → дүн) — орлогын мөрийн өртгийг
   * урьдчилан тооцсон дүнгээр (нэгж өртөг = дүн / тоо, 6 орон) батлана; `withJournal:false` — өөрийн журналгүй.
   */
  postForInvoice(
    tx: Tx,
    companyId: string,
    id: string,
    userId: string,
    opts: { lineAmounts?: Map<number, string>; withJournal?: boolean } = {},
  ): Promise<InventoryDocument> {
    return this.postInTx(tx, companyId, id, userId, opts, true);
  }

  private async postInTx(
    tx: Tx,
    companyId: string,
    id: string,
    userId: string,
    opts: { lineAmounts?: Map<number, string>; withJournal?: boolean } | undefined,
    internal: boolean,
  ): Promise<InventoryDocument> {
    {
      const doc = await this.docs.lock(tx, companyId, id);
      if (doc.sourceInvoiceId && !internal) throw new ConflictException(SOURCE_INVOICE_MSG);
      if (doc.status !== 'draft') throw new ConflictException('Зөвхөн ноорог баримтыг батлах боломжтой');
      const lines = await tx
        .select()
        .from(inventoryDocumentLines)
        .where(and(eq(inventoryDocumentLines.companyId, companyId), eq(inventoryDocumentLines.documentId, id)))
        .orderBy(asc(inventoryDocumentLines.lineNo));
      if (!lines.length) throw new BadRequestException('Баримтад мөр байхгүй байна');

      const settings = await this.settingsSvc.ensure(tx, companyId);
      await this.assertOpenPeriod(tx, companyId, doc.date, doc.isOpening);
      await this.docs.validate(tx, companyId, { ...doc, itemIds: lines.map((l) => l.itemId) });

      const itemMap = await this.loadItems(tx, companyId, lines.map((l) => l.itemId));
      const pairs: [string, string][] = [];
      for (const l of lines) {
        pairs.push([l.itemId, doc.warehouseId]);
        if (doc.type === 'transfer') pairs.push([l.itemId, doc.toWarehouseId!]);
      }
      const bal = await this.lockBalances(tx, companyId, pairs);
      for (const st of bal.values()) {
        if (st.lastDate && doc.date < st.lastDate) {
          const it = itemMap.get(st.itemId)!;
          throw new ConflictException(
            `${it.code} ${it.name}: сүүлийн хөдөлгөөний огноо (${st.lastDate})-оос өмнөх огноогоор батлах боломжгүй`,
          );
        }
      }

      const ctx: Ctx = { tx, companyId, doc, method: settings.costingMethod, bal, itemMap };
      const flows: Flow[] = []; // журналын мөр бүрийн дүн (+ орлого / − зарлага)

      for (const l of lines) {
        const it = itemMap.get(l.itemId)!;
        if (doc.type === 'receipt') {
          const fixed = opts?.lineAmounts?.get(l.lineNo);
          const amount = fixed !== undefined ? round2(fixed) : receiptAmount(l.quantity, d(l.unitCost ?? 0));
          const unitCost = fixed !== undefined ? round6(amount.div(l.quantity)) : d(l.unitCost ?? 0);
          await this.receiveIn(ctx, l, doc.warehouseId, d(l.quantity), unitCost, amount, doc.date);
          await this.setLine(tx, l.id, { unitCost: fmtUnitCost(unitCost), amount: fmtMoney(amount) });
          flows.push({ item: it, kind: 'in', amount });
        } else if (doc.type === 'issue') {
          const out = await this.issueOut(ctx, l, doc.warehouseId, d(l.quantity), doc.date);
          await this.setLine(tx, l.id, { unitCost: fmtUnitCost(out.unitCost), amount: fmtMoney(out.amount) });
          flows.push({ item: it, kind: 'out', amount: out.amount });
        } else if (doc.type === 'transfer') {
          const qty = d(l.quantity);
          const out = await this.issueOut(ctx, l, doc.warehouseId, qty, doc.date);
          await this.receiveIn(ctx, l, doc.toWarehouseId!, qty, out.unitCost, out.amount, doc.date, out.fifo);
          await this.setLine(tx, l.id, { unitCost: fmtUnitCost(out.unitCost), amount: fmtMoney(out.amount) });
        } else {
          await this.adjustLine(ctx, l, flows);
        }
      }

      const entryId = opts?.withJournal === false ? null : await this.createJournal(ctx, userId, settings, flows);
      const number = await this.nextNumber(tx, companyId, doc.type, Number(doc.date.slice(0, 4)));
      await this.flushBalances(tx, companyId, bal);
      const now = new Date();
      await tx
        .update(inventoryDocuments)
        .set({ status: 'posted', number, journalEntryId: entryId, postedAt: now, postedBy: userId, updatedAt: now })
        .where(and(eq(inventoryDocuments.companyId, companyId), eq(inventoryDocuments.id, id)));
      return this.docs.load(tx, companyId, id);
    }
  }

  // ---------------------------------------------------------------- cancel

  cancel(companyId: string, id: string, userId: string, input: CancelInventoryDocumentInput): Promise<InventoryDocument> {
    assertDate(input.date);
    return this.dbs.withTenant(companyId, (tx) => this.cancelInTx(tx, companyId, id, userId, input, false));
  }

  /** ДОТООД: нэхэмжлэхийг цуцлахад холбогдсон баримтыг цуцлах (нэг transaction) */
  cancelForInvoice(tx: Tx, companyId: string, id: string, userId: string, input: CancelInventoryDocumentInput): Promise<InventoryDocument> {
    assertDate(input.date);
    return this.cancelInTx(tx, companyId, id, userId, input, true);
  }

  private async cancelInTx(
    tx: Tx,
    companyId: string,
    id: string,
    userId: string,
    input: CancelInventoryDocumentInput,
    internal: boolean,
  ): Promise<InventoryDocument> {
    {
      const doc = await this.docs.lock(tx, companyId, id);
      if (doc.sourceInvoiceId && !internal) throw new ConflictException(SOURCE_INVOICE_MSG);
      if (doc.status === 'draft') throw new ConflictException('Ноорог баримтыг цуцлах шаардлагагүй — устгана уу');
      if (doc.status === 'cancelled') throw new ConflictException('Баримт аль хэдийн цуцлагдсан байна');
      if (input.date < doc.date) {
        throw new BadRequestException(`Цуцлах огноо баримтын огнооноос (${doc.date}) өмнө байж болохгүй`);
      }
      await this.assertOpenPeriod(tx, companyId, input.date, doc.isOpening);

      const moves = await tx
        .select()
        .from(stockMovements)
        .where(and(eq(stockMovements.companyId, companyId), eq(stockMovements.documentId, id)))
        .orderBy(sql`${stockMovements.seq} desc`);
      const settings = await this.settingsSvc.ensure(tx, companyId);
      const itemMap = await this.loadItems(tx, companyId, moves.map((m) => m.itemId));
      const bal = await this.lockBalances(tx, companyId, moves.map((m) => [m.itemId, m.warehouseId]));

      // Хойшхи (цуцлагдаагүй баримтын) хөдөлгөөн байвал цуцлахгүй
      const maxSeq = new Map<string, number>();
      for (const m of moves) maxSeq.set(key(m.itemId, m.warehouseId), Math.max(maxSeq.get(key(m.itemId, m.warehouseId)) ?? 0, m.seq));
      for (const [k, seq] of maxSeq) {
        const [itemId, warehouseId] = k.split('|');
        const later = await tx
          .select({ id: stockMovements.id })
          .from(stockMovements)
          .innerJoin(
            inventoryDocuments,
            and(eq(inventoryDocuments.companyId, companyId), eq(inventoryDocuments.id, stockMovements.documentId)),
          )
          .where(
            and(
              eq(stockMovements.companyId, companyId),
              eq(stockMovements.itemId, itemId),
              eq(stockMovements.warehouseId, warehouseId),
              gt(stockMovements.seq, seq),
              sql`${inventoryDocuments.status} <> 'cancelled'`,
              sql`${inventoryDocuments.id} <> ${id}`,
            ),
          )
          .limit(1);
        if (later.length) {
          const it = itemMap.get(itemId)!;
          throw new ConflictException(
            `${it.code} ${it.name}: энэ баримтаас хойш өөр хөдөлгөөн байна — сүүлийн баримтыг эхэлж цуцална уу`,
          );
        }
      }

      const ctx: Ctx = { tx, companyId, doc, method: settings.costingMethod, bal, itemMap };
      for (const m of moves) {
        if (m.reversesMovementId) continue;
        await this.reverseMovement(ctx, m, doc.isOpening ? doc.date : input.date);
      }
      if (doc.isOpening) {
        // Эхний үлдэгдлийг цуцалсны дараа сүүлийн хөдөлгөөний огноо/дарааллыг цуцлагдаагүй баримтуудаас дахин тооцно
        for (const st of bal.values()) {
          const [last] = await tx
            .select({ date: sql<string | null>`max(${stockMovements.date})`, seq: sql<number | null>`max(${stockMovements.seq})` })
            .from(stockMovements)
            .innerJoin(
              inventoryDocuments,
              and(eq(inventoryDocuments.companyId, companyId), eq(inventoryDocuments.id, stockMovements.documentId)),
            )
            .where(
              and(
                eq(stockMovements.companyId, companyId),
                eq(stockMovements.itemId, st.itemId),
                eq(stockMovements.warehouseId, st.warehouseId),
                sql`${inventoryDocuments.status} <> 'cancelled'`,
                sql`${inventoryDocuments.id} <> ${id}`,
              ),
            );
          st.lastDate = last?.date ?? null;
          st.lastSeq = last?.seq === null || last?.seq === undefined ? null : Number(last.seq);
          st.dirty = true;
        }
      }

      let reversalId: string | null = null;
      const reason = input.reason?.trim();
      if (doc.journalEntryId) {
        const description = `Цуцлав: ${doc.number} ${doc.description}${reason ? ` (${reason})` : ''}`.slice(0, DESCRIPTION_MAX);
        const rev = await this.journal.reverseEntry(tx, {
          companyId,
          userId,
          entryId: doc.journalEntryId,
          date: input.date,
          description,
          source: 'inventory',
        });
        reversalId = rev.id;
      }
      await this.flushBalances(tx, companyId, bal);
      const now = new Date();
      await tx
        .update(inventoryDocuments)
        .set({
          status: 'cancelled',
          reversalEntryId: reversalId,
          cancelReason: reason || null,
          cancelledBy: userId,
          cancelledAt: now,
          updatedAt: now,
        })
        .where(and(eq(inventoryDocuments.companyId, companyId), eq(inventoryDocuments.id, id)));
      return this.docs.load(tx, companyId, id);
    }
  }

  // ---------------------------------------------------------------- movements

  /** Тооллогын мөр: зөрүүг тооцож дутагдал = зарлага, илүүдэл = орлого */
  private async adjustLine(ctx: Ctx, l: LineRow, flows: Flow[]): Promise<void> {
    const { doc, tx, bal, itemMap } = ctx;
    const it = itemMap.get(l.itemId)!;
    const st = bal.get(key(l.itemId, doc.warehouseId))!;
    const system = st.qty;
    const { diff, kind } = adjustmentDiff(system, l.countedQuantity ?? 0);
    const base = { systemQuantity: fmtQty(system), quantity: fmtQty(diff) };
    if (kind === 'none') {
      await this.setLine(tx, l.id, { ...base, amount: '0.00' });
    } else if (kind === 'shortage') {
      const out = await this.issueOut(ctx, l, doc.warehouseId, diff.abs(), doc.date);
      await this.setLine(tx, l.id, { ...base, unitCost: fmtUnitCost(out.unitCost), amount: fmtMoney(out.amount.neg()) });
      flows.push({ item: it, kind: 'shortage', amount: out.amount });
    } else {
      let unit: Decimal;
      let amount: Decimal;
      if (l.unitCost !== null) {
        unit = d(l.unitCost);
        amount = receiptAmount(diff, unit);
      } else {
        const avg = averageCost(st.qty, st.amt);
        if (!avg) {
          throw new BadRequestException(`${it.code} ${it.name}: үлдэгдэлгүй тул илүүдлийн нэгж өртөг оруулна уу`);
        }
        unit = round6(avg);
        amount = round2(diff.mul(st.amt).div(st.qty));
      }
      await this.receiveIn(ctx, l, doc.warehouseId, diff, unit, amount, doc.date);
      await this.setLine(tx, l.id, { ...base, unitCost: fmtUnitCost(unit), amount: fmtMoney(amount) });
      flows.push({ item: it, kind: 'surplus', amount });
    }
  }

  /** Зарлага (тоо > 0). Өртгийг method-оор тооцож movement бичнэ; FIFO бол давхарга хэрэглэнэ. */
  private async issueOut(ctx: Ctx, line: LineRow, warehouseId: string, qty: Decimal, date: string): Promise<MoveOut> {
    const { tx, companyId, bal, itemMap } = ctx;
    const st = bal.get(key(line.itemId, warehouseId))!;
    const it = itemMap.get(line.itemId)!;
    let res: MoveOut;
    try {
      if (ctx.method === 'fifo') {
        const layers = await tx
          .select({ id: costLayers.id, remaining: costLayers.remainingQuantity, unitCost: costLayers.unitCost })
          .from(costLayers)
          .where(
            and(
              eq(costLayers.companyId, companyId),
              eq(costLayers.itemId, line.itemId),
              eq(costLayers.warehouseId, warehouseId),
              gt(costLayers.remainingQuantity, '0'),
            ),
          )
          .orderBy(asc(costLayers.seq))
          .for('update');
        const fifo = fifoIssue(layers, qty, { quantity: st.qty, amount: st.amt });
        res = { amount: fifo.amount, unitCost: fifo.unitCost, fifo };
      } else {
        res = weightedAverageIssue(st.qty, st.amt, qty);
      }
      if (qty.gt(st.qty)) throw new InsufficientStockError(st.qty, qty);
    } catch (e) {
      if (e instanceof InsufficientStockError) {
        throw new ConflictException(
          `${it.code} ${it.name}: үлдэгдэл хүрэлцэхгүй (үлдэгдэл ${fmtQty(st.qty)}, шаардлагатай ${fmtQty(qty)})`,
        );
      }
      throw e;
    }
    const mv = await this.writeMovement(ctx, st, line, date, qty.neg(), res.unitCost, res.amount.neg());
    if (res.fifo) {
      for (const c of res.fifo.consumptions) {
        await tx
          .update(costLayers)
          .set({ remainingQuantity: sql`${costLayers.remainingQuantity} - ${fmtQty(c.quantity)}` })
          .where(and(eq(costLayers.companyId, companyId), eq(costLayers.id, c.layerId)));
        await tx.insert(layerConsumptions).values({
          companyId,
          movementId: mv.id,
          layerId: c.layerId,
          quantity: fmtQty(c.quantity),
          amount: fmtMoney(c.amount),
        });
      }
    }
    return res;
  }

  /** Орлого (тоо > 0). FIFO бол давхарга үүсгэнэ (шилжүүлэгт эх давхаргуудын өртгийг хадгална). */
  private async receiveIn(
    ctx: Ctx,
    line: LineRow,
    warehouseId: string,
    qty: Decimal,
    unitCost: Decimal,
    amount: Decimal,
    date: string,
    fromFifo?: FifoResult,
  ): Promise<void> {
    const { tx, companyId, bal, method } = ctx;
    const st = bal.get(key(line.itemId, warehouseId))!;
    const mv = await this.writeMovement(ctx, st, line, date, qty, unitCost, amount);
    if (method !== 'fifo') return;
    const specs = fromFifo
      ? fromFifo.consumptions.map((c) => ({ qty: c.quantity, unitCost: c.unitCost }))
      : [{ qty, unitCost }];
    await tx.insert(costLayers).values(
      specs.map((s) => ({
        companyId,
        itemId: line.itemId,
        warehouseId,
        movementId: mv.id,
        seq: mv.seq,
        originalQuantity: fmtQty(s.qty),
        remainingQuantity: fmtQty(s.qty),
        unitCost: fmtUnitCost(s.unitCost),
      })),
    );
  }

  /** Нэг хөдөлгөөнийг урвуулна (ижил өртөг). FIFO: давхарга сэргээнэ / орлогын давхаргыг хаана. */
  private async reverseMovement(ctx: Ctx, m: typeof stockMovements.$inferSelect, date: string): Promise<void> {
    const { tx, companyId, bal, itemMap, method } = ctx;
    const st = bal.get(key(m.itemId, m.warehouseId))!;
    const it = itemMap.get(m.itemId)!;
    const qty = d(m.quantity);
    if (qty.gt(0)) {
      if (st.qty.lt(qty)) {
        throw new ConflictException(`${it.code} ${it.name}: үлдэгдэл хүрэлцэхгүй тул орлогыг цуцлах боломжгүй`);
      }
      if (method === 'fifo') {
        const layers = await tx
          .select()
          .from(costLayers)
          .where(and(eq(costLayers.companyId, companyId), eq(costLayers.movementId, m.id)))
          .for('update');
        if (layers.some((l) => !d(l.remainingQuantity).eq(l.originalQuantity))) {
          throw new ConflictException(`${it.code} ${it.name}: орлогын давхарга ашиглагдсан тул цуцлах боломжгүй`);
        }
        await tx
          .update(costLayers)
          .set({ remainingQuantity: '0' })
          .where(and(eq(costLayers.companyId, companyId), eq(costLayers.movementId, m.id)));
      }
    } else if (method === 'fifo') {
      const cons = await tx
        .select()
        .from(layerConsumptions)
        .where(and(eq(layerConsumptions.companyId, companyId), eq(layerConsumptions.movementId, m.id)));
      for (const c of cons) {
        await tx
          .update(costLayers)
          .set({ remainingQuantity: sql`${costLayers.remainingQuantity} + ${c.quantity}` })
          .where(and(eq(costLayers.companyId, companyId), eq(costLayers.id, c.layerId)));
      }
    }
    const line = { id: m.documentLineId, itemId: m.itemId } as LineRow;
    await this.writeMovement(ctx, st, line, date, qty.neg(), d(m.unitCost), d(m.amount).neg(), m.id);
  }

  private async writeMovement(
    ctx: Ctx,
    st: BalState,
    line: Pick<LineRow, 'id' | 'itemId'>,
    date: string,
    qty: Decimal,
    unitCost: Decimal,
    amount: Decimal,
    reverses?: string,
  ): Promise<{ id: string; seq: number }> {
    const newQty = st.qty.plus(qty);
    const newAmt = st.amt.plus(amount);
    if (newQty.isNeg()) throw new ConflictException('Үлдэгдэл хасах болох тул гүйлгээ хийх боломжгүй');
    const [row] = await ctx.tx
      .insert(stockMovements)
      .values({
        companyId: ctx.companyId,
        itemId: st.itemId,
        warehouseId: st.warehouseId,
        documentId: ctx.doc.id,
        documentLineId: line.id,
        date,
        quantity: fmtQty(qty),
        unitCost: fmtUnitCost(unitCost),
        amount: fmtMoney(amount),
        balanceQuantity: fmtQty(newQty),
        balanceAmount: fmtMoney(newAmt),
        reversesMovementId: reverses ?? null,
      })
      .returning({ id: stockMovements.id, seq: stockMovements.seq });
    st.qty = newQty;
    st.amt = newAmt;
    st.lastSeq = row.seq;
    if (!st.lastDate || date > st.lastDate) st.lastDate = date;
    st.dirty = true;
    return row;
  }

  // ---------------------------------------------------------------- journal

  private async createJournal(ctx: Ctx, userId: string, settings: InventorySettingsRow, flows: Flow[]): Promise<string | null> {
    const { tx, doc } = ctx;
    if (doc.type === 'transfer') return null;

    const invAccount = (it: ItemInfo): string => {
      const a = it.inventoryAccountId ?? settings.inventoryAccountId;
      if (!a) throw new BadRequestException('Бараа материалын данс тохируулаагүй байна (тохиргоо)');
      return a;
    };
    const group = (kinds: Flow['kind'][]): Map<string, Decimal> => {
      const m = new Map<string, Decimal>();
      for (const f of flows) {
        if (!kinds.includes(f.kind) || f.amount.isZero()) continue;
        const a = invAccount(f.item);
        m.set(a, (m.get(a) ?? d(0)).plus(f.amount));
      }
      return m;
    };
    const sum = (m: Map<string, Decimal>) => [...m.values()].reduce((a, v) => a.plus(v), d(0));
    const lines: LedgerLineInput[] = [];
    const inv = (m: Map<string, Decimal>, side: 'debit' | 'credit') => {
      for (const [accountId, v] of m) {
        lines.push({ accountId, debit: side === 'debit' ? fmtMoney(v) : '0.00', credit: side === 'credit' ? fmtMoney(v) : '0.00' });
      }
    };

    if (doc.type === 'receipt') {
      const m = group(['in']);
      const total = sum(m);
      inv(m, 'debit');
      if (total.gt(0)) {
        lines.push({ accountId: doc.counterAccountId!, debit: '0.00', credit: fmtMoney(total), partnerId: doc.partnerId });
      }
    } else if (doc.type === 'issue') {
      const m = group(['out']);
      const total = sum(m);
      if (total.gt(0)) lines.push({ accountId: doc.counterAccountId!, debit: fmtMoney(total), credit: '0.00' });
      inv(m, 'credit');
    } else {
      const sh = group(['shortage']);
      const su = group(['surplus']);
      if (sum(sh).gt(0)) {
        if (!settings.shortageAccountId) throw new BadRequestException('Тооллогын дутагдлын данс тохируулаагүй байна (тохиргоо)');
        lines.push({ accountId: settings.shortageAccountId, debit: fmtMoney(sum(sh)), credit: '0.00' });
        inv(sh, 'credit');
      }
      if (sum(su).gt(0)) {
        if (!settings.surplusAccountId) throw new BadRequestException('Тооллогын илүүдлийн данс тохируулаагүй байна (тохиргоо)');
        inv(su, 'debit');
        lines.push({ accountId: settings.surplusAccountId, debit: '0.00', credit: fmtMoney(sum(su)) });
      }
    }
    if (!lines.length) return null;

    // Дугаар батлах үед олгогдох тул журналын тайлбарт төрлийн нэр, огноо ашиглана
    const number = await this.peekNumberLabel(tx, ctx.companyId, doc);
    const description = `${InventoryDocumentTypeLabel[doc.type]} ${number}${doc.description ? `: ${doc.description}` : ''}`.slice(
      0,
      DESCRIPTION_MAX,
    );
    const entry = await this.journal.createPostedEntry(tx, {
      companyId: ctx.companyId,
      userId,
      date: doc.date,
      description,
      reference: number,
      source: 'inventory',
      lines,
    });
    return entry.id;
  }

  /** Дараагийн дугаарыг (олгохгүйгээр) урьдчилан харна — post дотор nextNumber яг үүнийг олгоно (тоолуур түгжигдсэн) */
  private async peekNumberLabel(tx: Tx, companyId: string, doc: DocRow): Promise<string> {
    const year = Number(doc.date.slice(0, 4));
    const last = await this.lockSequence(tx, companyId, doc.type, year);
    return formatNumber(doc.type, year, last + 1);
  }

  private async lockSequence(tx: Tx, companyId: string, type: DocRow['type'], year: number): Promise<number> {
    await tx.insert(inventoryDocumentSequences).values({ companyId, type, year, lastNumber: 0 }).onConflictDoNothing();
    const [seq] = await tx
      .select({ lastNumber: inventoryDocumentSequences.lastNumber })
      .from(inventoryDocumentSequences)
      .where(
        and(
          eq(inventoryDocumentSequences.companyId, companyId),
          eq(inventoryDocumentSequences.type, type),
          eq(inventoryDocumentSequences.year, year),
        ),
      )
      .for('update');
    return seq.lastNumber;
  }

  /** Завсаргүй дугаар: тоолуурын мөрийг түгжиж нэмэгдүүлнэ; transaction буцвал дугаар ч буцна */
  private async nextNumber(tx: Tx, companyId: string, type: DocRow['type'], year: number): Promise<string> {
    const next = (await this.lockSequence(tx, companyId, type, year)) + 1;
    await tx
      .update(inventoryDocumentSequences)
      .set({ lastNumber: next })
      .where(
        and(
          eq(inventoryDocumentSequences.companyId, companyId),
          eq(inventoryDocumentSequences.type, type),
          eq(inventoryDocumentSequences.year, year),
        ),
      );
    return formatNumber(type, year, next);
  }

  // ---------------------------------------------------------------- helpers

  private setLine(tx: Tx, lineId: string, set: Partial<typeof inventoryDocumentLines.$inferInsert>): Promise<unknown> {
    return tx.update(inventoryDocumentLines).set(set).where(eq(inventoryDocumentLines.id, lineId));
  }

  private async loadItems(tx: Tx, companyId: string, ids: string[]): Promise<Map<string, ItemInfo>> {
    const rows = await tx
      .select({ id: items.id, code: items.code, name: items.name, inventoryAccountId: items.inventoryAccountId })
      .from(items)
      .where(and(eq(items.companyId, companyId), inArray(items.id, [...new Set(ids)])));
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** (бараа × агуулах) мөрүүдийг байхгүй бол үүсгээд, тогтвортой дарааллаар for update түгжинэ */
  private async lockBalances(tx: Tx, companyId: string, pairs: [string, string][]): Promise<Balances> {
    const uniq = [...new Map(pairs.map((p) => [key(p[0], p[1]), p])).values()].sort((a, b) =>
      a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1,
    );
    await tx
      .insert(stockBalances)
      .values(uniq.map(([itemId, warehouseId]) => ({ companyId, itemId, warehouseId })))
      .onConflictDoNothing();
    const rows = await tx
      .select()
      .from(stockBalances)
      .where(
        and(
          eq(stockBalances.companyId, companyId),
          inArray(stockBalances.itemId, [...new Set(uniq.map((p) => p[0]))]),
          inArray(stockBalances.warehouseId, [...new Set(uniq.map((p) => p[1]))]),
        ),
      )
      .orderBy(asc(stockBalances.itemId), asc(stockBalances.warehouseId))
      .for('update');
    const bal: Balances = new Map();
    const wanted = new Set(uniq.map((p) => key(p[0], p[1])));
    for (const r of rows) {
      if (!wanted.has(key(r.itemId, r.warehouseId))) continue;
      bal.set(key(r.itemId, r.warehouseId), {
        itemId: r.itemId,
        warehouseId: r.warehouseId,
        qty: d(r.quantity),
        amt: d(r.amount),
        lastDate: r.lastDate,
        lastSeq: r.lastMovementSeq,
        dirty: false,
      });
    }
    return bal;
  }

  private async flushBalances(tx: Tx, companyId: string, bal: Balances): Promise<void> {
    for (const st of bal.values()) {
      if (!st.dirty) continue;
      await tx
        .update(stockBalances)
        .set({
          quantity: fmtQty(st.qty),
          amount: fmtMoney(st.amt),
          lastDate: st.lastDate,
          lastMovementSeq: st.lastSeq,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(stockBalances.companyId, companyId),
            eq(stockBalances.itemId, st.itemId),
            eq(stockBalances.warehouseId, st.warehouseId),
          ),
        );
    }
  }

  /** Огноо нээлттэй тайлант үед байх ёстой (хаахтай зэрэгцэхээс сэргийлж FOR SHARE) */
  private async assertOpenPeriod(tx: Tx, companyId: string, date: string, skipStatus = false): Promise<void> {
    const [period] = await tx
      .select()
      .from(fiscalPeriods)
      .where(and(eq(fiscalPeriods.companyId, companyId), lte(fiscalPeriods.startDate, date), gte(fiscalPeriods.endDate, date)))
      .for('share');
    if (!period) throw new BadRequestException(`${date} огноонд тохирох тайлант үе бүртгэгдээгүй байна`);
    if (!skipStatus && period.status !== 'open') {
      throw new BadRequestException(`${period.year} оны ${period.month}-р сарын тайлант үе хаагдсан байна`);
    }
  }
}

interface Ctx {
  tx: Tx;
  companyId: string;
  doc: DocRow;
  method: CostingMethod;
  bal: Balances;
  itemMap: Map<string, ItemInfo>;
}
interface Flow {
  item: ItemInfo;
  kind: 'in' | 'out' | 'surplus' | 'shortage';
  amount: Decimal;
}

function formatNumber(type: DocRow['type'], year: number, seq: number): string {
  return `${InventoryDocumentPrefix[type]}-${year}-${String(seq).padStart(5, '0')}`;
}

