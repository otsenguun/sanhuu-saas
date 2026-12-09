import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  ActivateAssetInput,
  Asset,
  AssetInput,
  AssetListQuery,
  AssetSummary,
  CancelDisposalInput,
  DisposeAssetInput,
  Paginated,
} from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, asc, count, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { accounts, assetCategories, assets } from '../../../db/schema';
import { assertAccounts } from '../../invoicing/invoicing.common';
import { PG_UNIQUE_VIOLATION, pgErrorCode } from '../../ledger/ledger.common';
import { JournalService } from '../../ledger/journal/journal.service';
import { escapeLike } from '../../partners/partners.common';
import { dateIndex, depreciationStartIndex, postedSums } from '../fixed-assets.common';
import { FaSettingsService } from '../settings/fa-settings.service';

type AssetRow = typeof assets.$inferSelect;
type CatRow = typeof assetCategories.$inferSelect;

const d = (v: string | number | null | undefined) => new Decimal(v ?? 0);
const money = (v: Decimal) => v.toFixed(2);

@Injectable()
export class AssetsService {
  constructor(
    private readonly dbs: DbService,
    private readonly journal: JournalService,
    private readonly settings: FaSettingsService,
  ) {}

  list(companyId: string, q: AssetListQuery): Promise<Paginated<AssetSummary>> {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 50;
    const search = q.search?.trim();
    const pattern = search ? `%${escapeLike(search)}%` : undefined;
    return this.dbs.withTenant(companyId, async (tx) => {
      const where = and(
        eq(assets.companyId, companyId),
        pattern ? or(ilike(assets.code, pattern), ilike(assets.name, pattern)) : undefined,
        q.categoryId ? eq(assets.categoryId, q.categoryId) : undefined,
        q.status ? eq(assets.status, q.status) : undefined,
      );
      const [{ total }] = await tx.select({ total: count() }).from(assets).where(where);
      const rows = await tx
        .select()
        .from(assets)
        .where(where)
        .orderBy(asc(assets.code))
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      return { items: await this.toDtos(tx, companyId, rows), total, page, pageSize };
    });
  }

  get(companyId: string, id: string): Promise<Asset> {
    return this.dbs.withTenant(companyId, async (tx) => (await this.toDtos(tx, companyId, [await this.find(tx, companyId, id)]))[0]);
  }

  async create(companyId: string, userId: string, input: AssetInput): Promise<Asset> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const row = await this.insertInTx(tx, companyId, userId, input);
        return (await this.toDtos(tx, companyId, [row]))[0];
      });
    } catch (e) {
      this.rethrow(e);
    }
  }

  /** `create`-ийн логик (ангилал шалгах + draft оруулах) — дуудагчийн transaction дотор (data-import). */
  async insertInTx(tx: Tx, companyId: string, userId: string, input: AssetInput): Promise<AssetRow> {
    await this.assertCategory(tx, companyId, input.categoryId);
    const [row] = await tx
      .insert(assets)
      .values({ companyId, createdBy: userId, ...input })
      .returning();
    return row;
  }

  async update(companyId: string, id: string, input: AssetInput): Promise<Asset> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const cur = await this.find(tx, companyId, id, true);
        if (cur.status === 'disposed') throw new ConflictException('Данснаас хассан хөрөнгийг засах боломжгүй');
        if (cur.status === 'active') {
          const same =
            cur.code === input.code &&
            cur.categoryId === input.categoryId &&
            cur.acquisitionDate === input.acquisitionDate &&
            cur.inServiceDate === input.inServiceDate &&
            d(cur.cost).eq(input.cost) &&
            d(cur.salvageValue).eq(input.salvageValue) &&
            cur.method === input.method &&
            d(cur.decliningFactor).eq(input.decliningFactor) &&
            cur.usefulLifeMonths === input.usefulLifeMonths &&
            cur.taxUsefulLifeMonths === input.taxUsefulLifeMonths &&
            d(cur.openingAccumulatedDepreciation).eq(input.openingAccumulatedDepreciation) &&
            d(cur.openingTaxAccumulatedDepreciation).eq(input.openingTaxAccumulatedDepreciation) &&
            (cur.openingPeriod ?? null) === (input.openingPeriod ?? null);
          if (!same) {
            throw new ConflictException('Ашиглалтад орсон хөрөнгийн зөвхөн нэр, байршил, хариуцагч, тайлбарыг засна');
          }
          const [row] = await tx
            .update(assets)
            .set({
              name: input.name,
              location: input.location,
              responsiblePerson: input.responsiblePerson,
              description: input.description,
              updatedAt: new Date(),
            })
            .where(and(eq(assets.companyId, companyId), eq(assets.id, id)))
            .returning();
          return (await this.toDtos(tx, companyId, [row]))[0];
        }
        if (cur.categoryId !== input.categoryId) await this.assertCategory(tx, companyId, input.categoryId);
        const [row] = await tx
          .update(assets)
          .set({ ...input, updatedAt: new Date() })
          .where(and(eq(assets.companyId, companyId), eq(assets.id, id)))
          .returning();
        return (await this.toDtos(tx, companyId, [row]))[0];
      });
    } catch (e) {
      this.rethrow(e);
    }
  }

  remove(companyId: string, id: string): Promise<void> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const cur = await this.find(tx, companyId, id, true);
      if (cur.status !== 'draft') throw new ConflictException('Зөвхөн ноорог хөрөнгийг устгана');
      await tx.delete(assets).where(and(eq(assets.companyId, companyId), eq(assets.id, id)));
    });
  }

  activate(companyId: string, userId: string, id: string, input: ActivateAssetInput): Promise<Asset> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const cur = await this.find(tx, companyId, id, true);
      if (cur.status !== 'draft') throw new ConflictException('Зөвхөн ноорог хөрөнгийг ашиглалтад оруулна');
      const [cat] = await tx
        .select()
        .from(assetCategories)
        .where(and(eq(assetCategories.companyId, companyId), eq(assetCategories.id, cur.categoryId)));
      if (!cat.isActive) throw new BadRequestException('Хөрөнгийн ангилал идэвхгүй байна');

      let entryId: string | null = null;
      if (input.acquisitionPosting === 'journal') {
        await assertAccounts(tx, companyId, [
          { accountId: input.counterAccountId!, label: 'Харьцсан данс', types: ['asset', 'liability', 'equity', 'revenue', 'expense'] },
        ]);
        const entry = await this.journal.createPostedEntry(tx, {
          companyId,
          userId,
          date: cur.acquisitionDate,
          description: `Үндсэн хөрөнгө олж авсан: ${cur.code} ${cur.name}`.slice(0, 500),
          reference: cur.code,
          source: 'fixed_assets',
          lines: [
            { accountId: cat.assetAccountId, debit: money(d(cur.cost)), credit: '0.00', description: cur.name },
            { accountId: input.counterAccountId!, debit: '0.00', credit: money(d(cur.cost)), description: cur.name, partnerId: input.partnerId },
          ],
        });
        entryId = entry.id;
      }
      const [row] = await tx
        .update(assets)
        .set({ status: 'active', acquisitionEntryId: entryId, activatedAt: new Date(), activatedBy: userId, updatedAt: new Date() })
        .where(and(eq(assets.companyId, companyId), eq(assets.id, id)))
        .returning();
      return (await this.toDtos(tx, companyId, [row]))[0];
    });
  }

  dispose(companyId: string, userId: string, id: string, input: DisposeAssetInput): Promise<Asset> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const cur = await this.find(tx, companyId, id, true);
      if (cur.status !== 'active') throw new ConflictException('Зөвхөн ашиглалтад байгаа хөрөнгийг данснаас хасна');
      if (input.date < cur.inServiceDate) throw new BadRequestException('Данснаас хасах огноо ашиглалтад орсон огнооноос өмнө байж болохгүй');

      // Элэгдлийн run шалгах: сүүлийн posted run нь хасах сараас өмнө, хасах сарын өмнөх сар хүртэл бодогдсон байх ёстой
      const disposalIdx = dateIndex(input.date);
      const latest = await this.latestPostedIndex(tx, companyId);
      if (latest !== null && latest >= disposalIdx) {
        throw new ConflictException('Данснаас хасах сард (эсвэл түүнээс хойш) элэгдлийн run бодогдсон байна — эхлээд run-ийг цуцална уу');
      }
      if (depreciationStartIndex(cur.inServiceDate, cur.openingPeriod) <= disposalIdx - 1 && (latest === null || latest < disposalIdx - 1)) {
        throw new ConflictException('Данснаас хасах огнооны сарын өмнөх сар хүртэл элэгдэл бодогдоогүй байна');
      }

      const [cat] = await tx
        .select()
        .from(assetCategories)
        .where(and(eq(assetCategories.companyId, companyId), eq(assetCategories.id, cur.categoryId)));
      const sums = await postedSums(tx, companyId, { assetIds: [id] });
      const accumulated = d(cur.openingAccumulatedDepreciation).plus(sums.get(id)?.dep ?? 0);
      const proceeds = input.type === 'sale' ? d(input.proceeds) : d(0);
      const gainLoss = proceeds.minus(d(cur.cost).minus(accumulated));

      const settings = await this.settings.ensure(tx, companyId);
      const checks: { accountId: string; label: string; types: ('asset' | 'revenue' | 'expense')[] }[] = [];
      if (input.type === 'sale') {
        checks.push({ accountId: input.proceedsAccountId!, label: 'Орлого орох данс', types: ['asset', 'revenue'] });
      }
      if (gainLoss.gt(0)) {
        if (!settings.gainAccountId) throw new ConflictException('Данснаас хассаны олзын данс тохируулаагүй байна');
        checks.push({ accountId: settings.gainAccountId, label: 'Олзын данс', types: ['revenue'] });
      }
      if (gainLoss.lt(0)) {
        if (!settings.lossAccountId) throw new ConflictException('Данснаас хассаны гарзын данс тохируулаагүй байна');
        checks.push({ accountId: settings.lossAccountId, label: 'Гарзын данс', types: ['expense'] });
      }
      if (checks.length) await assertAccounts(tx, companyId, checks);

      const lines: { accountId: string; debit: string; credit: string; description?: string; partnerId?: string | null }[] = [];
      if (accumulated.gt(0)) lines.push({ accountId: cat.accumulatedAccountId, debit: money(accumulated), credit: '0.00' });
      if (proceeds.gt(0)) lines.push({ accountId: input.proceedsAccountId!, debit: money(proceeds), credit: '0.00', partnerId: input.partnerId });
      if (gainLoss.lt(0)) lines.push({ accountId: settings.lossAccountId!, debit: money(gainLoss.abs()), credit: '0.00' });
      lines.push({ accountId: cat.assetAccountId, debit: '0.00', credit: money(d(cur.cost)) });
      if (gainLoss.gt(0)) lines.push({ accountId: settings.gainAccountId!, debit: '0.00', credit: money(gainLoss) });

      const label = input.type === 'sale' ? 'борлуулсан' : 'актласан';
      const entry = await this.journal.createPostedEntry(tx, {
        companyId,
        userId,
        date: input.date,
        description: `Үндсэн хөрөнгө ${label}: ${cur.code} ${cur.name}`.slice(0, 500),
        reference: cur.code,
        source: 'fixed_assets',
        lines,
      });
      const [row] = await tx
        .update(assets)
        .set({
          status: 'disposed',
          disposalDate: input.date,
          disposalType: input.type,
          disposalProceeds: money(proceeds),
          disposalProceedsAccountId: input.type === 'sale' ? input.proceedsAccountId : null,
          disposalPartnerId: input.type === 'sale' ? input.partnerId : null,
          disposalGainLoss: money(gainLoss),
          disposalReason: input.reason,
          disposalEntryId: entry.id,
          disposedBy: userId,
          updatedAt: new Date(),
        })
        .where(and(eq(assets.companyId, companyId), eq(assets.id, id)))
        .returning();
      return (await this.toDtos(tx, companyId, [row]))[0];
    });
  }

  cancelDisposal(companyId: string, userId: string, id: string, input: CancelDisposalInput): Promise<Asset> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const cur = await this.find(tx, companyId, id, true);
      if (cur.status !== 'disposed' || !cur.disposalDate || !cur.disposalEntryId) {
        throw new ConflictException('Данснаас хассан хөрөнгө биш байна');
      }
      const latest = await this.latestPostedIndex(tx, companyId);
      if (latest !== null && latest >= dateIndex(cur.disposalDate)) {
        throw new ConflictException('Данснаас хассан сараас хойш элэгдлийн run бодогдсон тул цуцлах боломжгүй');
      }
      await this.journal.reverseEntry(tx, {
        companyId,
        userId,
        entryId: cur.disposalEntryId,
        date: input.date,
        description: `Данснаас хассыг цуцалсан: ${cur.code} ${cur.name}`.slice(0, 500),
        source: 'fixed_assets',
      });
      const [row] = await tx
        .update(assets)
        .set({
          status: 'active',
          disposalDate: null,
          disposalType: null,
          disposalProceeds: null,
          disposalProceedsAccountId: null,
          disposalPartnerId: null,
          disposalGainLoss: null,
          disposalReason: null,
          disposalEntryId: null,
          disposedBy: null,
          updatedAt: new Date(),
        })
        .where(and(eq(assets.companyId, companyId), eq(assets.id, id)))
        .returning();
      return (await this.toDtos(tx, companyId, [row]))[0];
    });
  }

  // ------------------------------------------------------------ helpers

  /** Сүүлийн posted run-ийн year*12+month (байхгүй бол null) */
  private async latestPostedIndex(tx: Tx, companyId: string): Promise<number | null> {
    const r = await tx.execute(
      sql`select max(year * 12 + month)::int as m from fixed_assets.depreciation_runs where company_id = ${companyId} and status = 'posted'`,
    );
    const m = (r.rows[0] as { m: number | null } | undefined)?.m;
    return m ?? null;
  }

  private async assertCategory(tx: Tx, companyId: string, categoryId: string): Promise<void> {
    const [c] = await tx
      .select({ isActive: assetCategories.isActive })
      .from(assetCategories)
      .where(and(eq(assetCategories.companyId, companyId), eq(assetCategories.id, categoryId)));
    if (!c) throw new BadRequestException('Хөрөнгийн ангилал олдсонгүй');
    if (!c.isActive) throw new BadRequestException('Хөрөнгийн ангилал идэвхгүй байна');
  }

  private async find(tx: Tx, companyId: string, id: string, lock = false): Promise<AssetRow> {
    const q = tx
      .select()
      .from(assets)
      .where(and(eq(assets.companyId, companyId), eq(assets.id, id)));
    const [row] = await (lock ? q.for('update') : q);
    if (!row) throw new NotFoundException('Хөрөнгө олдсонгүй');
    return row;
  }

  private async toDtos(tx: Tx, companyId: string, rows: AssetRow[]): Promise<Asset[]> {
    if (!rows.length) return [];
    const catIds = [...new Set(rows.map((r) => r.categoryId))];
    const cats = await tx
      .select()
      .from(assetCategories)
      .where(and(eq(assetCategories.companyId, companyId), inArray(assetCategories.id, catIds)));
    const catById = new Map<string, CatRow>(cats.map((c) => [c.id, c]));
    const sums = await postedSums(tx, companyId, { assetIds: rows.map((r) => r.id) });
    const accIds = rows.map((r) => r.disposalProceedsAccountId).filter((x): x is string => !!x);
    const accs = accIds.length
      ? await tx
          .select({ id: accounts.id, code: accounts.code, name: accounts.name })
          .from(accounts)
          .where(and(eq(accounts.companyId, companyId), inArray(accounts.id, accIds)))
      : [];
    const accById = new Map(accs.map((a) => [a.id, a]));
    return rows.map((r) => {
      const cat = catById.get(r.categoryId)!;
      const s = sums.get(r.id);
      const acc = d(r.openingAccumulatedDepreciation).plus(s?.dep ?? 0);
      const taxAcc = d(r.openingTaxAccumulatedDepreciation).plus(s?.tax ?? 0);
      return {
        id: r.id,
        code: r.code,
        name: r.name,
        category: { id: cat.id, code: cat.code, name: cat.name },
        status: r.status,
        inServiceDate: r.inServiceDate,
        cost: money(d(r.cost)),
        accumulatedDepreciation: money(acc),
        netBookValue: money(d(r.cost).minus(acc)),
        location: r.location,
        responsiblePerson: r.responsiblePerson,
        acquisitionDate: r.acquisitionDate,
        salvageValue: money(d(r.salvageValue)),
        method: r.method,
        decliningFactor: r.decliningFactor,
        usefulLifeMonths: r.usefulLifeMonths,
        taxUsefulLifeMonths: r.taxUsefulLifeMonths,
        openingAccumulatedDepreciation: money(d(r.openingAccumulatedDepreciation)),
        openingTaxAccumulatedDepreciation: money(d(r.openingTaxAccumulatedDepreciation)),
        openingPeriod: r.openingPeriod,
        taxAccumulatedDepreciation: money(taxAcc),
        description: r.description,
        acquisitionEntryId: r.acquisitionEntryId,
        activatedAt: r.activatedAt ? r.activatedAt.toISOString() : null,
        disposal:
          r.status === 'disposed' && r.disposalDate && r.disposalType && r.disposalEntryId
            ? {
                date: r.disposalDate,
                type: r.disposalType,
                proceeds: money(d(r.disposalProceeds)),
                proceedsAccount: r.disposalProceedsAccountId ? (accById.get(r.disposalProceedsAccountId) ?? null) : null,
                gainLoss: money(d(r.disposalGainLoss)),
                reason: r.disposalReason ?? '',
                entryId: r.disposalEntryId,
              }
            : null,
      };
    });
  }

  private rethrow(e: unknown): never {
    if (pgErrorCode(e) === PG_UNIQUE_VIOLATION) throw new ConflictException('Ийм инвентарийн дугаартай хөрөнгө бүртгэлтэй байна');
    throw e;
  }
}
