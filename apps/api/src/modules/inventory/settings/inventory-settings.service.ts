import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { InventorySettings, InventorySettingsInput } from '@sanhuu/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { accounts, inventorySettings, stockMovements, warehouses } from '../../../db/schema';
import { assertAccounts } from '../../invoicing/invoicing.common';
/** Стандарт дансны кодууд (Сангийн яамны жишиг дансны төлөвлөгөө) */
export const DEFAULT_INVENTORY_ACCOUNT_CODES = {
  inventoryAccountId: '1504',
  cogsAccountId: '7101',
  shortageAccountId: '8209',
  surplusAccountId: '6209',
} as const;
type AccountKey = keyof typeof DEFAULT_INVENTORY_ACCOUNT_CODES;

export const DEFAULT_WAREHOUSE = { code: '01', name: 'Үндсэн агуулах' } as const;

export type InventorySettingsRow = typeof inventorySettings.$inferSelect;

/**
 * Тохиргооны мөр — ТОГТМОЛ interface (documents/posting, reports ашиглана):
 *   ensure(tx, companyId): байхгүй бол стандарт кодоор + "01 Үндсэн агуулах" үүсгэнэ (idempotent, caller-ийн tenant tx-д).
 * DTO / PUT (validation, costingMethod-ийн хориг) — `settings.controller.ts` / энэ class-д агент A нэмнэ.
 */
@Injectable()
export class InventorySettingsService {
  constructor(private readonly dbs: DbService) {}

  get(companyId: string): Promise<InventorySettings> {
    return this.dbs.withTenant(companyId, async (tx) => this.toDto(tx, companyId, await this.ensure(tx, companyId)));
  }

  update(companyId: string, input: InventorySettingsInput): Promise<InventorySettings> {
    return this.dbs.withTenant(companyId, async (tx) => {
      await assertAccounts(tx, companyId, [
        { accountId: input.inventoryAccountId, label: 'Бараа материалын данс', types: ['asset'], noCashBank: true },
        { accountId: input.cogsAccountId, label: 'Борлуулсан барааны өртгийн данс', types: ['expense'] },
        { accountId: input.shortageAccountId, label: 'Тооллогын дутагдлын данс', types: ['expense'] },
        { accountId: input.surplusAccountId, label: 'Тооллогын илүүдлийн данс', types: ['revenue'] },
      ]);
      if (input.defaultWarehouseId) {
        const [w] = await tx
          .select({ isActive: warehouses.isActive })
          .from(warehouses)
          .where(and(eq(warehouses.companyId, companyId), eq(warehouses.id, input.defaultWarehouseId)));
        if (!w) throw new BadRequestException('Анхдагч агуулах олдсонгүй');
        if (!w.isActive) throw new BadRequestException('Анхдагч агуулах идэвхгүй байна');
      }
      const cur = await this.ensure(tx, companyId);
      if (cur.costingMethod !== input.costingMethod && (await this.hasMovements(tx, companyId))) {
        throw new ConflictException('Хөдөлгөөн гарсан тул өртөг тооцоолох аргыг өөрчлөх боломжгүй');
      }
      const [row] = await tx
        .update(inventorySettings)
        .set({
          costingMethod: input.costingMethod,
          inventoryAccountId: input.inventoryAccountId,
          cogsAccountId: input.cogsAccountId,
          shortageAccountId: input.shortageAccountId,
          surplusAccountId: input.surplusAccountId,
          defaultWarehouseId: input.defaultWarehouseId,
          updatedAt: new Date(),
        })
        .where(eq(inventorySettings.companyId, companyId))
        .returning();
      return this.toDto(tx, companyId, row);
    });
  }

  private async hasMovements(tx: Tx, companyId: string): Promise<boolean> {
    const r = await tx.execute(sql`select 1 from ${stockMovements} where company_id = ${companyId} limit 1`);
    return r.rows.length > 0;
  }

  private async toDto(tx: Tx, companyId: string, row: InventorySettingsRow): Promise<InventorySettings> {
    const ids = [row.inventoryAccountId, row.cogsAccountId, row.shortageAccountId, row.surplusAccountId].filter((x): x is string => !!x);
    const accs = ids.length
      ? await tx
          .select({ id: accounts.id, code: accounts.code, name: accounts.name })
          .from(accounts)
          .where(and(eq(accounts.companyId, companyId), inArray(accounts.id, ids)))
      : [];
    const byId = new Map(accs.map((a) => [a.id, a]));
    const ref = (id: string | null) => (id ? (byId.get(id) ?? null) : null);
    return {
      costingMethod: row.costingMethod,
      hasMovements: await this.hasMovements(tx, companyId),
      inventoryAccount: ref(row.inventoryAccountId),
      cogsAccount: ref(row.cogsAccountId),
      shortageAccount: ref(row.shortageAccountId),
      surplusAccount: ref(row.surplusAccountId),
      defaultWarehouseId: row.defaultWarehouseId,
    };
  }

  async ensure(tx: Tx, companyId: string): Promise<InventorySettingsRow> {
    const [existing] = await tx
      .select()
      .from(inventorySettings)
      .where(eq(inventorySettings.companyId, companyId))
      .limit(1);
    if (existing) return existing;

    const rows = await tx
      .select({ id: accounts.id, code: accounts.code, isGroup: accounts.isGroup, isActive: accounts.isActive })
      .from(accounts)
      .where(and(eq(accounts.companyId, companyId), inArray(accounts.code, Object.values(DEFAULT_INVENTORY_ACCOUNT_CODES))));
    const byCode = new Map(rows.filter((r) => !r.isGroup && r.isActive).map((r) => [r.code, r.id]));
    const acc = Object.fromEntries(
      (Object.keys(DEFAULT_INVENTORY_ACCOUNT_CODES) as AccountKey[]).map((k) => [k, byCode.get(DEFAULT_INVENTORY_ACCOUNT_CODES[k]) ?? null]),
    ) as Record<AccountKey, string | null>;

    // Агуулахгүй компанид "01 Үндсэн агуулах"
    let [wh] = await tx
      .select({ id: warehouses.id })
      .from(warehouses)
      .where(and(eq(warehouses.companyId, companyId), eq(warehouses.isActive, true)))
      .limit(1);
    if (!wh) {
      [wh] = await tx
        .insert(warehouses)
        .values({ companyId, ...DEFAULT_WAREHOUSE })
        .onConflictDoNothing({ target: [warehouses.companyId, warehouses.code] })
        .returning({ id: warehouses.id });
      wh ??= (
        await tx
          .select({ id: warehouses.id })
          .from(warehouses)
          .where(and(eq(warehouses.companyId, companyId), eq(warehouses.code, DEFAULT_WAREHOUSE.code)))
          .limit(1)
      )[0];
    }

    await tx
      .insert(inventorySettings)
      .values({ companyId, ...acc, defaultWarehouseId: wh?.id ?? null })
      .onConflictDoNothing({ target: inventorySettings.companyId });
    const [row] = await tx.select().from(inventorySettings).where(eq(inventorySettings.companyId, companyId)).limit(1);
    return row;
  }
}
