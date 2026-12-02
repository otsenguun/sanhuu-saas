import { Injectable } from '@nestjs/common';
import type { FixedAssetSettings, FixedAssetSettingsInput } from '@sanhuu/shared';
import { and, eq, inArray } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { accounts, assetCategories, faSettings } from '../../../db/schema';
import { assertAccounts } from '../../invoicing/invoicing.common';

export const DEFAULT_GAIN_ACCOUNT = '6302';
export const DEFAULT_LOSS_ACCOUNT = '8302';
const EXPENSE_ACCOUNT = '7304';

/**
 * Стандарт ангиллууд: [хөрөнгийн данс, хуримтлагдсан элэгдлийн данс, нэр, санхүүгийн хугацаа (сар), татварын хугацаа (сар), биет бус эсэх].
 * ТАМААГЛАЛ: татварын элэгдүүлэх хугацаа (сар) нь ААНОАТ-ын хуулийн заалтаар баталгаажуулах шаардлагатай.
 */
const STANDARD_CATEGORIES: [string, string, string, number, number, boolean][] = [
  ['2101', '2201', 'Барилга', 480, 300, false],
  ['2102', '2202', 'Машин, тоног төхөөрөмж', 120, 120, false],
  ['2103', '2203', 'Тээврийн хэрэгсэл', 120, 120, false],
  ['2104', '2204', 'Тавилга, эд хогшил', 120, 120, false],
  ['2105', '2205', 'Компьютер, дагалдах хэрэгсэл', 36, 24, false],
  ['2106', '2206', 'Бусад', 120, 120, false],
  ['2301', '2309', 'Программ хангамж', 36, 24, true],
];

export type FaSettingsRow = typeof faSettings.$inferSelect;

@Injectable()
export class FaSettingsService {
  constructor(private readonly dbs: DbService) {}

  get(companyId: string): Promise<FixedAssetSettings> {
    return this.dbs.withTenant(companyId, async (tx) => this.toDto(tx, companyId, await this.ensure(tx, companyId)));
  }

  update(companyId: string, input: FixedAssetSettingsInput): Promise<FixedAssetSettings> {
    return this.dbs.withTenant(companyId, async (tx) => {
      await assertAccounts(tx, companyId, [
        { accountId: input.gainAccountId, label: 'Данснаас хассаны олзын данс', types: ['revenue'] },
        { accountId: input.lossAccountId, label: 'Данснаас хассаны гарзын данс', types: ['expense'] },
      ]);
      await this.ensure(tx, companyId);
      const [row] = await tx
        .update(faSettings)
        .set({ gainAccountId: input.gainAccountId, lossAccountId: input.lossAccountId, updatedAt: new Date() })
        .where(eq(faSettings.companyId, companyId))
        .returning();
      return this.toDto(tx, companyId, row);
    });
  }

  /** Тохиргоо байхгүй бол стандарт кодоор + стандарт ангиллуудыг үүсгэнэ (idempotent, caller-ийн tenant tx-д). */
  async ensure(tx: Tx, companyId: string): Promise<FaSettingsRow> {
    const [existing] = await tx.select().from(faSettings).where(eq(faSettings.companyId, companyId)).limit(1);
    if (existing) return existing;

    const codes = [DEFAULT_GAIN_ACCOUNT, DEFAULT_LOSS_ACCOUNT, EXPENSE_ACCOUNT, ...STANDARD_CATEGORIES.flatMap((c) => [c[0], c[1]])];
    const rows = await tx
      .select({ id: accounts.id, code: accounts.code, isGroup: accounts.isGroup, isActive: accounts.isActive })
      .from(accounts)
      .where(and(eq(accounts.companyId, companyId), inArray(accounts.code, codes)));
    const byCode = new Map(rows.filter((r) => !r.isGroup && r.isActive).map((r) => [r.code, r.id]));

    await tx
      .insert(faSettings)
      .values({ companyId, gainAccountId: byCode.get(DEFAULT_GAIN_ACCOUNT) ?? null, lossAccountId: byCode.get(DEFAULT_LOSS_ACCOUNT) ?? null })
      .onConflictDoNothing({ target: faSettings.companyId });

    const [anyCat] = await tx.select({ id: assetCategories.id }).from(assetCategories).where(eq(assetCategories.companyId, companyId)).limit(1);
    const expenseId = byCode.get(EXPENSE_ACCOUNT);
    if (!anyCat && expenseId) {
      const values = STANDARD_CATEGORIES.flatMap(([a, acc, name, fin, tax, intangible]) => {
        const assetId = byCode.get(a);
        const accId = byCode.get(acc);
        if (!assetId || !accId) return [];
        return [
          {
            companyId,
            code: a,
            name,
            isIntangible: intangible,
            assetAccountId: assetId,
            accumulatedAccountId: accId,
            expenseAccountId: expenseId,
            defaultUsefulLifeMonths: fin,
            taxUsefulLifeMonths: tax,
          },
        ];
      });
      if (values.length) await tx.insert(assetCategories).values(values).onConflictDoNothing();
    }
    const [row] = await tx.select().from(faSettings).where(eq(faSettings.companyId, companyId)).limit(1);
    return row;
  }

  private async toDto(tx: Tx, companyId: string, row: FaSettingsRow): Promise<FixedAssetSettings> {
    const ids = [row.gainAccountId, row.lossAccountId].filter((x): x is string => !!x);
    const accs = ids.length
      ? await tx
          .select({ id: accounts.id, code: accounts.code, name: accounts.name })
          .from(accounts)
          .where(and(eq(accounts.companyId, companyId), inArray(accounts.id, ids)))
      : [];
    const byId = new Map(accs.map((a) => [a.id, a]));
    const ref = (id: string | null) => (id ? (byId.get(id) ?? null) : null);
    return { gainAccount: ref(row.gainAccountId), lossAccount: ref(row.lossAccountId) };
  }
}
