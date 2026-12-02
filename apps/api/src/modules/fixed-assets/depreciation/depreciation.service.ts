import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AssetSchedule,
  DepreciationReport,
  DepreciationReportQuery,
  DepreciationRun,
  DepreciationRunDetail,
  DepreciationRunLine,
  DepreciationRunPreview,
} from '@sanhuu/shared';
import { and, desc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { assetCategories, assets, depreciationLines, depreciationRuns, fiscalPeriods } from '../../../db/schema';
import { JournalService, type LedgerLineInput } from '../../ledger/journal/journal.service';
import {
  buildSchedule,
  chargeFor,
  d,
  type DepreciableAsset,
  fmt,
  lastDayOfMonth,
  monthOfDate,
  periodIndex,
  startPeriod,
  toPeriod,
} from '../domain/depreciation';

type RunRow = typeof depreciationRuns.$inferSelect;
const runPeriod = (r: { year: number; month: number }) => r.year * 12 + (r.month - 1);

interface Computed {
  lines: (DepreciationRunLine & { taxAccumulatedAfter: string; expenseAccountId: string; accumulatedAccountId: string })[];
  totalAmount: string;
  totalTaxAmount: string;
  blockedReason: string | null;
}

const toDepreciable = (a: typeof assets.$inferSelect): DepreciableAsset => ({
  cost: a.cost,
  salvageValue: a.salvageValue,
  method: a.method,
  decliningFactor: a.decliningFactor,
  usefulLifeMonths: a.usefulLifeMonths,
  taxUsefulLifeMonths: a.taxUsefulLifeMonths,
  openingAccumulatedDepreciation: a.openingAccumulatedDepreciation,
  openingTaxAccumulatedDepreciation: a.openingTaxAccumulatedDepreciation,
  openingPeriod: a.openingPeriod,
  inServiceDate: a.inServiceDate,
});

@Injectable()
export class DepreciationService {
  constructor(
    private readonly dbs: DbService,
    private readonly journal: JournalService,
  ) {}

  // ───────────── Run-ууд ─────────────

  list(companyId: string): Promise<DepreciationRun[]> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const rows = await tx
        .select()
        .from(depreciationRuns)
        .where(eq(depreciationRuns.companyId, companyId))
        .orderBy(desc(depreciationRuns.year), desc(depreciationRuns.month), desc(depreciationRuns.postedAt));
      const counts = await this.lineCounts(tx, companyId, rows.map((r) => r.id));
      return rows.map((r) => this.toRun(r, counts.get(r.id) ?? 0));
    });
  }

  async get(companyId: string, id: string): Promise<DepreciationRunDetail> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const run = await this.loadRun(tx, companyId, id);
      const rows = await tx
        .select({ l: depreciationLines, a: assets, c: assetCategories })
        .from(depreciationLines)
        .innerJoin(assets, and(eq(assets.companyId, depreciationLines.companyId), eq(assets.id, depreciationLines.assetId)))
        .innerJoin(assetCategories, and(eq(assetCategories.companyId, assets.companyId), eq(assetCategories.id, assets.categoryId)))
        .where(and(eq(depreciationLines.companyId, companyId), eq(depreciationLines.runId, id)))
        .orderBy(assets.code);
      const lines: DepreciationRunLine[] = rows.map(({ l, a, c }) => ({
        assetId: a.id,
        assetCode: a.code,
        assetName: a.name,
        categoryName: c.name,
        amount: l.amount,
        taxAmount: l.taxAmount,
        accumulatedAfter: l.accumulatedAfter,
        netBookValueAfter: fmt(d(a.cost).minus(l.accumulatedAfter)),
      }));
      return { ...this.toRun(run, lines.length), lines };
    });
  }

  async preview(companyId: string, year: number, month: number): Promise<DepreciationRunPreview> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const c = await this.compute(tx, companyId, year, month);
      return {
        year,
        month,
        totalAmount: c.totalAmount,
        totalTaxAmount: c.totalTaxAmount,
        lines: c.lines.map(publicLine),
        blockedReason: c.blockedReason,
      };
    });
  }

  async post(companyId: string, userId: string, year: number, month: number): Promise<DepreciationRun> {
    return this.dbs.withTenant(companyId, async (tx) => {
      await this.lock(tx, companyId);
      const c = await this.compute(tx, companyId, year, month);
      if (c.blockedReason) throw new ConflictException(c.blockedReason);

      const date = lastDayOfMonth(year, month);
      let journalEntryId: string | null = null;
      if (d(c.totalAmount).gt(0)) {
        // (зардал, хуримтлагдсан) хосоор бүлэглэнэ
        const groups = new Map<string, { exp: string; acc: string; amount: ReturnType<typeof d> }>();
        for (const l of c.lines) {
          if (!d(l.amount).gt(0)) continue;
          const k = `${l.expenseAccountId}|${l.accumulatedAccountId}`;
          const g = groups.get(k) ?? { exp: l.expenseAccountId, acc: l.accumulatedAccountId, amount: d(0) };
          g.amount = g.amount.plus(l.amount);
          groups.set(k, g);
        }
        const lines: LedgerLineInput[] = [];
        for (const g of [...groups.values()].sort((x, y) => (x.exp + x.acc).localeCompare(y.exp + y.acc))) {
          lines.push({ accountId: g.exp, debit: fmt(g.amount), credit: '0.00' });
          lines.push({ accountId: g.acc, debit: '0.00', credit: fmt(g.amount) });
        }
        const entry = await this.journal.createPostedEntry(tx, {
          companyId,
          userId,
          date,
          description: `${year} оны ${month}-р сарын элэгдэл`,
          source: 'fixed_assets',
          lines,
        });
        journalEntryId = entry.id;
      }

      const [run] = await tx
        .insert(depreciationRuns)
        .values({
          companyId,
          year,
          month,
          status: 'posted',
          totalAmount: c.totalAmount,
          totalTaxAmount: c.totalTaxAmount,
          journalEntryId,
          postedBy: userId,
        })
        .returning();
      if (c.lines.length) {
        await tx.insert(depreciationLines).values(
          c.lines.map((l) => ({
            companyId,
            runId: run.id,
            assetId: l.assetId,
            amount: l.amount,
            taxAmount: l.taxAmount,
            accumulatedAfter: l.accumulatedAfter,
            taxAccumulatedAfter: l.taxAccumulatedAfter,
          })),
        );
      }
      return this.toRun(run, c.lines.length);
    });
  }

  async cancel(companyId: string, userId: string, id: string): Promise<DepreciationRun> {
    return this.dbs.withTenant(companyId, async (tx) => {
      await this.lock(tx, companyId);
      const run = await this.loadRun(tx, companyId, id);
      if (run.status !== 'posted') throw new ConflictException('Энэ элэгдлийн тооцоо аль хэдийн цуцлагдсан байна');
      const last = await this.lastPosted(tx, companyId);
      if (!last || last.id !== run.id) {
        throw new ConflictException('Зөвхөн хамгийн сүүлийн элэгдлийн тооцоог цуцлах боломжтой');
      }
      const firstDay = `${toPeriod(run.year, run.month)}-01`;
      const [disposed] = await tx
        .select({ code: assets.code })
        .from(assets)
        .where(and(eq(assets.companyId, companyId), isNotNull(assets.disposalDate), gte(assets.disposalDate, firstDay)))
        .limit(1);
      if (disposed) {
        throw new ConflictException(`Энэ сараас хойш данснаас хассан хөрөнгө (${disposed.code}) байна — эхлээд хассан бичилтийг цуцална уу`);
      }
      const date = lastDayOfMonth(run.year, run.month);
      let reversalEntryId: string | null = null;
      if (run.journalEntryId) {
        const rev = await this.journal.reverseEntry(tx, { companyId, userId, entryId: run.journalEntryId, date, source: 'fixed_assets' });
        reversalEntryId = rev.id;
      }
      const [updated] = await tx
        .update(depreciationRuns)
        .set({ status: 'cancelled', reversalEntryId, cancelledAt: new Date(), cancelledBy: userId })
        .where(and(eq(depreciationRuns.companyId, companyId), eq(depreciationRuns.id, id)))
        .returning();
      const counts = await this.lineCounts(tx, companyId, [id]);
      return this.toRun(updated, counts.get(id) ?? 0);
    });
  }

  // ───────────── Хуваарь ─────────────

  async schedule(companyId: string, assetId: string): Promise<AssetSchedule> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const [a] = await tx.select().from(assets).where(and(eq(assets.companyId, companyId), eq(assets.id, assetId)));
      if (!a) throw new NotFoundException('Хөрөнгө олдсонгүй');
      const dep = toDepreciable(a);
      const rows = buildSchedule(dep);
      const last = await this.lastPosted(tx, companyId);
      const lastIdx = last ? runPeriod(last) : null;
      const posted = (await this.postedSums(tx, companyId, [assetId])).get(assetId)?.amount ?? d(0);
      const postedAcc = d(a.openingAccumulatedDepreciation).plus(posted);
      return {
        assetId,
        startPeriod: startPeriod(dep),
        rows: rows.map((r) => ({
          period: r.period,
          amount: fmt(r.amount),
          accumulated: fmt(r.accumulated),
          netBookValue: fmt(r.netBookValue),
          taxAmount: fmt(r.taxAmount),
          taxAccumulated: fmt(r.taxAccumulated),
          posted: lastIdx !== null && periodIndex(r.period) <= lastIdx && r.accumulated.lte(postedAcc),
        })),
      };
    });
  }

  // ───────────── Тайлан ─────────────

  async report(companyId: string, q: DepreciationReportQuery): Promise<DepreciationReport> {
    const from = periodIndex(q.from);
    const to = periodIndex(q.to);
    return this.dbs.withTenant(companyId, async (tx) => {
      const idx = sql`(${depreciationRuns.year} * 12 + ${depreciationRuns.month} - 1)`;
      const conds = [
        eq(depreciationLines.companyId, companyId),
        eq(depreciationRuns.status, 'posted'),
        sql`${idx} between ${from} and ${to}`,
      ];
      if (q.categoryId) conds.push(eq(assets.categoryId, q.categoryId));
      const rows = await tx
        .select({
          assetId: assets.id,
          code: assets.code,
          name: assets.name,
          categoryName: assetCategories.name,
          amount: sql<string>`sum(${depreciationLines.amount})`,
          taxAmount: sql<string>`sum(${depreciationLines.taxAmount})`,
        })
        .from(depreciationLines)
        .innerJoin(depreciationRuns, and(eq(depreciationRuns.companyId, depreciationLines.companyId), eq(depreciationRuns.id, depreciationLines.runId)))
        .innerJoin(assets, and(eq(assets.companyId, depreciationLines.companyId), eq(assets.id, depreciationLines.assetId)))
        .innerJoin(assetCategories, and(eq(assetCategories.companyId, assets.companyId), eq(assetCategories.id, assets.categoryId)))
        .where(and(...conds))
        .groupBy(assets.id, assets.code, assets.name, assetCategories.name)
        .orderBy(assets.code);
      let ta = d(0);
      let tt = d(0);
      const out = rows.map((r) => {
        ta = ta.plus(r.amount);
        tt = tt.plus(r.taxAmount);
        return {
          assetId: r.assetId,
          code: r.code,
          name: r.name,
          categoryName: r.categoryName,
          amount: fmt(r.amount),
          taxAmount: fmt(r.taxAmount),
          difference: fmt(d(r.amount).minus(r.taxAmount)),
        };
      });
      return { from: q.from, to: q.to, rows: out, totals: { amount: fmt(ta), taxAmount: fmt(tt), difference: fmt(ta.minus(tt)) } };
    });
  }

  // ───────────── Дотоод ─────────────

  /** Компани даяар нэг run — зэрэгцээ ажиллуулалтаас хамгаална (transaction дуустал) */
  private async lock(tx: Tx, companyId: string): Promise<void> {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'fa-depreciation-run:' + companyId}, 0))`);
  }

  private async lastPosted(tx: Tx, companyId: string): Promise<RunRow | null> {
    const [r] = await tx
      .select()
      .from(depreciationRuns)
      .where(and(eq(depreciationRuns.companyId, companyId), eq(depreciationRuns.status, 'posted')))
      .orderBy(desc(depreciationRuns.year), desc(depreciationRuns.month))
      .limit(1);
    return r ?? null;
  }

  private async loadRun(tx: Tx, companyId: string, id: string): Promise<RunRow> {
    const [r] = await tx.select().from(depreciationRuns).where(and(eq(depreciationRuns.companyId, companyId), eq(depreciationRuns.id, id)));
    if (!r) throw new NotFoundException('Элэгдлийн тооцоо олдсонгүй');
    return r;
  }

  private async lineCounts(tx: Tx, companyId: string, runIds: string[]): Promise<Map<string, number>> {
    if (!runIds.length) return new Map();
    const rows = await tx
      .select({ runId: depreciationLines.runId, n: sql<number>`count(*)::int` })
      .from(depreciationLines)
      .where(and(eq(depreciationLines.companyId, companyId), inArray(depreciationLines.runId, runIds)))
      .groupBy(depreciationLines.runId);
    return new Map(rows.map((r) => [r.runId, r.n]));
  }

  /** Posted run-уудын нийлбэр (хөрөнгө тус бүрээр) */
  private async postedSums(tx: Tx, companyId: string, assetIds?: string[]) {
    const conds = [eq(depreciationLines.companyId, companyId), eq(depreciationRuns.status, 'posted')];
    if (assetIds) conds.push(inArray(depreciationLines.assetId, assetIds));
    const rows = await tx
      .select({
        assetId: depreciationLines.assetId,
        amount: sql<string>`sum(${depreciationLines.amount})`,
        taxAmount: sql<string>`sum(${depreciationLines.taxAmount})`,
      })
      .from(depreciationLines)
      .innerJoin(depreciationRuns, and(eq(depreciationRuns.companyId, depreciationLines.companyId), eq(depreciationRuns.id, depreciationLines.runId)))
      .where(and(...conds))
      .groupBy(depreciationLines.assetId);
    return new Map(rows.map((r) => [r.assetId, { amount: d(r.amount), taxAmount: d(r.taxAmount) }]));
  }

  private async compute(tx: Tx, companyId: string, year: number, month: number): Promise<Computed> {
    const empty = (reason: string): Computed => ({ lines: [], totalAmount: '0.00', totalTaxAmount: '0.00', blockedReason: reason });
    const period = toPeriod(year, month);
    const last = await this.lastPosted(tx, companyId);
    if (last) {
      if (last.year === year && last.month === month) return empty(`${year} оны ${month}-р сарын элэгдэл аль хэдийн бодогдсон байна`);
      if (runPeriod({ year, month }) !== runPeriod(last) + 1) {
        const nx = runPeriod(last) + 1;
        return empty(
          `Элэгдлийг дарааллаар бодно: сүүлийн бодсон сар ${last.year}-${String(last.month).padStart(2, '0')}, дараагийнх ${Math.floor(nx / 12)} оны ${(nx % 12) + 1}-р сар байх ёстой`,
        );
      }
    }
    const date = lastDayOfMonth(year, month);
    const [fp] = await tx
      .select()
      .from(fiscalPeriods)
      .where(and(eq(fiscalPeriods.companyId, companyId), eq(fiscalPeriods.year, year), eq(fiscalPeriods.month, month)));
    if (!fp) return empty(`${date} огноонд тохирох тайлант үе бүртгэгдээгүй байна`);
    if (fp.status !== 'open') return empty(`${year} оны ${month}-р сарын тайлант үе хаагдсан байна`);

    const rows = await tx
      .select({ a: assets, c: assetCategories })
      .from(assets)
      .innerJoin(assetCategories, and(eq(assetCategories.companyId, assets.companyId), eq(assetCategories.id, assets.categoryId)))
      .where(and(eq(assets.companyId, companyId), inArray(assets.status, ['active', 'disposed']), isNotNull(assets.activatedAt)))
      .orderBy(assets.code);
    const sums = await this.postedSums(tx, companyId);

    const lines: Computed['lines'] = [];
    let ta = d(0);
    let tt = d(0);
    for (const { a, c } of rows) {
      // хассан сараас эхлэн элэгдэхгүй
      if (a.disposalDate && periodIndex(monthOfDate(a.disposalDate)) <= periodIndex(period)) continue;
      const dep = toDepreciable(a);
      if (periodIndex(startPeriod(dep)) > periodIndex(period)) continue;
      const s = sums.get(a.id);
      const already = d(a.openingAccumulatedDepreciation).plus(s?.amount ?? 0);
      const alreadyTax = d(a.openingTaxAccumulatedDepreciation).plus(s?.taxAmount ?? 0);
      const r = chargeFor(dep, period, already, alreadyTax);
      if (r.amount.isZero() && r.taxAmount.isZero()) continue;
      ta = ta.plus(r.amount);
      tt = tt.plus(r.taxAmount);
      lines.push({
        assetId: a.id,
        assetCode: a.code,
        assetName: a.name,
        categoryName: c.name,
        amount: fmt(r.amount),
        taxAmount: fmt(r.taxAmount),
        accumulatedAfter: fmt(r.accumulatedAfter),
        netBookValueAfter: fmt(d(a.cost).minus(r.accumulatedAfter)),
        taxAccumulatedAfter: fmt(r.taxAccumulatedAfter),
        expenseAccountId: c.expenseAccountId,
        accumulatedAccountId: c.accumulatedAccountId,
      });
    }
    return { lines, totalAmount: fmt(ta), totalTaxAmount: fmt(tt), blockedReason: null };
  }

  private toRun(r: RunRow, assetCount: number): DepreciationRun {
    return {
      id: r.id,
      year: r.year,
      month: r.month,
      status: r.status,
      totalAmount: r.totalAmount,
      totalTaxAmount: r.totalTaxAmount,
      assetCount,
      journalEntryId: r.journalEntryId,
      reversalEntryId: r.reversalEntryId,
      postedAt: r.postedAt.toISOString(),
      cancelledAt: r.cancelledAt ? r.cancelledAt.toISOString() : null,
    };
  }
}

const publicLine = (l: Computed['lines'][number]): DepreciationRunLine => ({
  assetId: l.assetId,
  assetCode: l.assetCode,
  assetName: l.assetName,
  categoryName: l.categoryName,
  amount: l.amount,
  taxAmount: l.taxAmount,
  accumulatedAfter: l.accumulatedAfter,
  netBookValueAfter: l.netBookValueAfter,
});
