import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AssetCategory, AssetCategoryInput } from '@sanhuu/shared';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { accounts, assetCategories, assets } from '../../../db/schema';
import { assertAccounts } from '../../invoicing/invoicing.common';
import { PG_UNIQUE_VIOLATION, pgErrorCode } from '../../ledger/ledger.common';
import { FaSettingsService } from '../settings/fa-settings.service';

type CatRow = typeof assetCategories.$inferSelect;

@Injectable()
export class CategoriesService {
  constructor(
    private readonly dbs: DbService,
    private readonly settings: FaSettingsService,
  ) {}

  list(companyId: string, includeInactive: boolean): Promise<AssetCategory[]> {
    return this.dbs.withTenant(companyId, async (tx) => {
      await this.settings.ensure(tx, companyId);
      const rows = await tx
        .select()
        .from(assetCategories)
        .where(and(eq(assetCategories.companyId, companyId), includeInactive ? undefined : eq(assetCategories.isActive, true)))
        .orderBy(asc(assetCategories.code));
      return this.toDtos(tx, companyId, rows);
    });
  }

  async create(companyId: string, input: AssetCategoryInput): Promise<AssetCategory> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        await this.validate(tx, companyId, input);
        const [row] = await tx.insert(assetCategories).values({ companyId, ...input }).returning();
        return (await this.toDtos(tx, companyId, [row]))[0];
      });
    } catch (e) {
      this.rethrow(e);
    }
  }

  async update(companyId: string, id: string, input: AssetCategoryInput): Promise<AssetCategory> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const [cur] = await tx
          .select()
          .from(assetCategories)
          .where(and(eq(assetCategories.companyId, companyId), eq(assetCategories.id, id)))
          .for('update');
        if (!cur) throw new NotFoundException('Ангилал олдсонгүй');
        await this.validate(tx, companyId, input);
        const accountChanged =
          cur.assetAccountId !== input.assetAccountId ||
          cur.accumulatedAccountId !== input.accumulatedAccountId ||
          cur.expenseAccountId !== input.expenseAccountId;
        if (accountChanged) {
          const [{ n }] = await tx
            .select({ n: sql<number>`count(*)::int` })
            .from(assets)
            .where(and(eq(assets.companyId, companyId), eq(assets.categoryId, id), eq(assets.status, 'active')));
          if (n > 0) throw new ConflictException('Идэвхтэй хөрөнгөтэй ангиллын дансыг өөрчлөх боломжгүй');
        }
        const [row] = await tx
          .update(assetCategories)
          .set({ ...input, updatedAt: new Date() })
          .where(and(eq(assetCategories.companyId, companyId), eq(assetCategories.id, id)))
          .returning();
        return (await this.toDtos(tx, companyId, [row]))[0];
      });
    } catch (e) {
      this.rethrow(e);
    }
  }

  private async validate(tx: Tx, companyId: string, i: AssetCategoryInput): Promise<void> {
    await assertAccounts(tx, companyId, [
      { accountId: i.assetAccountId, label: 'Хөрөнгийн данс', types: ['asset'] },
      { accountId: i.accumulatedAccountId, label: 'Хуримтлагдсан элэгдлийн данс', types: ['asset'] },
      { accountId: i.expenseAccountId, label: 'Элэгдлийн зардлын данс', types: ['expense'] },
    ]);
  }

  private async toDtos(tx: Tx, companyId: string, rows: CatRow[]): Promise<AssetCategory[]> {
    if (!rows.length) return [];
    const ids = [...new Set(rows.flatMap((r) => [r.assetAccountId, r.accumulatedAccountId, r.expenseAccountId]))];
    const accs = await tx
      .select({ id: accounts.id, code: accounts.code, name: accounts.name })
      .from(accounts)
      .where(and(eq(accounts.companyId, companyId), inArray(accounts.id, ids)));
    const byId = new Map(accs.map((a) => [a.id, a]));
    const counts = await tx
      .select({ categoryId: assets.categoryId, n: sql<number>`count(*)::int` })
      .from(assets)
      .where(and(eq(assets.companyId, companyId), eq(assets.status, 'active')))
      .groupBy(assets.categoryId);
    const cnt = new Map(counts.map((c) => [c.categoryId, c.n]));
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      isIntangible: r.isIntangible,
      assetAccount: byId.get(r.assetAccountId)!,
      accumulatedAccount: byId.get(r.accumulatedAccountId)!,
      expenseAccount: byId.get(r.expenseAccountId)!,
      defaultMethod: r.defaultMethod,
      defaultUsefulLifeMonths: r.defaultUsefulLifeMonths,
      taxUsefulLifeMonths: r.taxUsefulLifeMonths,
      isActive: r.isActive,
      activeAssetCount: cnt.get(r.id) ?? 0,
    }));
  }

  private rethrow(e: unknown): never {
    if (pgErrorCode(e) === PG_UNIQUE_VIOLATION) throw new ConflictException('Ийм кодтой ангилал бүртгэлтэй байна');
    throw e;
  }
}
