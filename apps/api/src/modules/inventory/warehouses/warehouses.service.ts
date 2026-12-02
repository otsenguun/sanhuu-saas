import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Warehouse, WarehouseInput } from '@sanhuu/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { inventorySettings, stockBalances, warehouses } from '../../../db/schema';
import { PG_UNIQUE_VIOLATION, pgErrorCode } from '../../ledger/ledger.common';

const toDto = (r: typeof warehouses.$inferSelect): Warehouse => ({ id: r.id, code: r.code, name: r.name, isActive: r.isActive });

@Injectable()
export class WarehousesService {
  constructor(private readonly dbs: DbService) {}

  list(companyId: string, includeInactive: boolean): Promise<Warehouse[]> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const rows = await tx
        .select()
        .from(warehouses)
        .where(and(eq(warehouses.companyId, companyId), includeInactive ? undefined : eq(warehouses.isActive, true)))
        .orderBy(asc(warehouses.code));
      return rows.map(toDto);
    });
  }

  async create(companyId: string, input: WarehouseInput): Promise<Warehouse> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const [row] = await tx.insert(warehouses).values({ companyId, ...input }).returning();
        return toDto(row);
      });
    } catch (e) {
      this.rethrow(e);
    }
  }

  async update(companyId: string, id: string, input: WarehouseInput): Promise<Warehouse> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const [cur] = await tx
          .select()
          .from(warehouses)
          .where(and(eq(warehouses.companyId, companyId), eq(warehouses.id, id)))
          .for('update');
        if (!cur) throw new NotFoundException('Агуулах олдсонгүй');
        if (cur.isActive && !input.isActive) await this.assertCanDeactivate(tx, companyId, id);
        const [row] = await tx
          .update(warehouses)
          .set({ ...input, updatedAt: new Date() })
          .where(and(eq(warehouses.companyId, companyId), eq(warehouses.id, id)))
          .returning();
        return toDto(row);
      });
    } catch (e) {
      this.rethrow(e);
    }
  }

  private async assertCanDeactivate(tx: Tx, companyId: string, id: string): Promise<void> {
    const [s] = await tx
      .select({ id: inventorySettings.defaultWarehouseId })
      .from(inventorySettings)
      .where(eq(inventorySettings.companyId, companyId));
    if (s?.id === id) throw new ConflictException('Анхдагч агуулахыг идэвхгүй болгох боломжгүй');
    const r = await tx
      .select({ q: sql<string>`coalesce(sum(abs(${stockBalances.quantity})), 0)::text` })
      .from(stockBalances)
      .where(and(eq(stockBalances.companyId, companyId), eq(stockBalances.warehouseId, id)));
    if (Number(r[0]?.q ?? 0) !== 0) throw new ConflictException('Үлдэгдэлтэй агуулахыг идэвхгүй болгох боломжгүй');
  }

  private rethrow(e: unknown): never {
    if (pgErrorCode(e) === PG_UNIQUE_VIOLATION) throw new ConflictException('Ийм кодтой агуулах бүртгэлтэй байна');
    throw e;
  }
}
