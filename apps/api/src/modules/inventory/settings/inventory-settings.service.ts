import { Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../db/db.service';
import { accounts, inventorySettings, warehouses } from '../../../db/schema';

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
