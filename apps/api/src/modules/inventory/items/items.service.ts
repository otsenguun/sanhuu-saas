import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Item, ItemInput, ItemListQuery, Paginated } from '@sanhuu/shared';
import { and, asc, count, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { accounts, items, stockBalances, stockMovements } from '../../../db/schema';
import { assertAccounts } from '../../invoicing/invoicing.common';
import { PG_UNIQUE_VIOLATION, pgErrorCode } from '../../ledger/ledger.common';
import { escapeLike } from '../../partners/partners.common';
import { fmtQty } from '../reports/report-math';

type ItemRow = typeof items.$inferSelect;

@Injectable()
export class ItemsService {
  constructor(private readonly dbs: DbService) {}

  list(companyId: string, q: ItemListQuery): Promise<Paginated<Item>> {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 50;
    const search = q.search?.trim();
    const pattern = search ? `%${escapeLike(search)}%` : undefined;
    return this.dbs.withTenant(companyId, async (tx) => {
      const where = and(
        eq(items.companyId, companyId),
        pattern ? or(ilike(items.code, pattern), ilike(items.name, pattern), ilike(items.barcode, pattern)) : undefined,
        q.type ? eq(items.type, q.type) : undefined,
        q.isActive ? eq(items.isActive, q.isActive === 'true') : undefined,
      );
      const [{ total }] = await tx.select({ total: count() }).from(items).where(where);
      const rows = await tx
        .select()
        .from(items)
        .where(where)
        .orderBy(asc(items.code))
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      return { items: await this.toDtos(tx, companyId, rows), total, page, pageSize };
    });
  }

  get(companyId: string, id: string): Promise<Item> {
    return this.dbs.withTenant(companyId, async (tx) => (await this.toDtos(tx, companyId, [await this.find(tx, companyId, id)]))[0]);
  }

  async create(companyId: string, input: ItemInput): Promise<Item> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const row = await this.insertInTx(tx, companyId, input);
        return (await this.toDtos(tx, companyId, [row]))[0];
      });
    } catch (e) {
      this.rethrow(e);
    }
  }

  /** `create`-ийн логик (данс шалгах + оруулах) — дуудагчийн transaction дотор (data-import). */
  async insertInTx(tx: Tx, companyId: string, input: ItemInput): Promise<ItemRow> {
    await this.assertAccount(tx, companyId, input.inventoryAccountId);
    const [row] = await tx.insert(items).values({ companyId, ...input }).returning();
    return row;
  }

  async update(companyId: string, id: string, input: ItemInput): Promise<Item> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const [cur] = await tx
          .select()
          .from(items)
          .where(and(eq(items.companyId, companyId), eq(items.id, id)))
          .for('update');
        if (!cur) throw new NotFoundException('Бараа олдсонгүй');
        if (cur.unit !== input.unit && (await this.movedIds(tx, companyId, [id])).has(id)) {
          throw new ConflictException('Хөдөлгөөнтэй барааны хэмжих нэгжийг өөрчлөх боломжгүй');
        }
        await this.assertAccount(tx, companyId, input.inventoryAccountId);
        const [row] = await tx
          .update(items)
          .set({ ...input, updatedAt: new Date() })
          .where(and(eq(items.companyId, companyId), eq(items.id, id)))
          .returning();
        return (await this.toDtos(tx, companyId, [row]))[0];
      });
    } catch (e) {
      this.rethrow(e);
    }
  }

  private async find(tx: Tx, companyId: string, id: string): Promise<ItemRow> {
    const [row] = await tx.select().from(items).where(and(eq(items.companyId, companyId), eq(items.id, id)));
    if (!row) throw new NotFoundException('Бараа олдсонгүй');
    return row;
  }

  private async assertAccount(tx: Tx, companyId: string, accountId: string | null): Promise<void> {
    if (!accountId) return;
    await assertAccounts(tx, companyId, [{ accountId, label: 'Бараа материалын данс', types: ['asset'], noCashBank: true }]);
  }

  /** Хөдөлгөөнтэй барааны id-ууд */
  private async movedIds(tx: Tx, companyId: string, ids: string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const r = await tx
      .selectDistinct({ id: stockMovements.itemId })
      .from(stockMovements)
      .where(and(eq(stockMovements.companyId, companyId), inArray(stockMovements.itemId, ids)));
    return new Set(r.map((x) => x.id));
  }

  private async toDtos(tx: Tx, companyId: string, rows: ItemRow[]): Promise<Item[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const accIds = [...new Set(rows.map((r) => r.inventoryAccountId).filter((x): x is string => !!x))];
    const accs = accIds.length
      ? await tx
          .select({ id: accounts.id, code: accounts.code, name: accounts.name })
          .from(accounts)
          .where(and(eq(accounts.companyId, companyId), inArray(accounts.id, accIds)))
      : [];
    const accById = new Map(accs.map((a) => [a.id, a]));
    const qr = await tx
      .select({ itemId: stockBalances.itemId, q: sql<string>`sum(${stockBalances.quantity})::text` })
      .from(stockBalances)
      .where(and(eq(stockBalances.companyId, companyId), inArray(stockBalances.itemId, ids)))
      .groupBy(stockBalances.itemId);
    const qty = new Map(qr.map((x) => [x.itemId, x.q]));
    const mv = await this.movedIds(tx, companyId, ids);
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      type: r.type,
      unit: r.unit,
      barcode: r.barcode,
      inventoryAccount: r.inventoryAccountId ? (accById.get(r.inventoryAccountId) ?? null) : null,
      salesPrice: r.salesPrice,
      isActive: r.isActive,
      quantityOnHand: fmtQty(qty.get(r.id)),
      hasMovements: mv.has(r.id),
    }));
  }

  private rethrow(e: unknown): never {
    if (pgErrorCode(e) === PG_UNIQUE_VIOLATION) throw new ConflictException('Ийм кодтой бараа бүртгэлтэй байна');
    throw e;
  }
}
