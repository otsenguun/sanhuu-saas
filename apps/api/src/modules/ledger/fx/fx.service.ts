import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  CurrencyCode,
  EffectiveRate,
  ExchangeRate,
  ExchangeRateQuery,
  FxRevaluationPreview,
  JournalEntry,
  PostFxRevaluationInput,
  UpsertExchangeRatesInput,
} from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { accounts, exchangeRates, fiscalPeriods, journalEntries } from '../../../db/schema';
import { computeFxRevaluation, type FxBalance, fxEntryLines } from '../domain/fx';
import { JournalService } from '../journal/journal.service';
import { assertDate, type PeriodRow } from '../ledger.common';

type RateRow = typeof exchangeRates.$inferSelect;

/** numeric(19,6) → илүүдэл тэггүй ('3395.500000' → '3395.5') */
const normRate = (v: string): string => new Decimal(v).toString();

/** Стандарт дансны төлөвлөгөөний ханшийн зөрүүний олз / гарз */
export const FX_GAIN_ACCOUNT_CODE = '6301';
export const FX_LOSS_ACCOUNT_CODE = '8301';

const toRateDto = (r: RateRow): ExchangeRate => ({
  id: r.id,
  currency: r.currency as CurrencyCode,
  date: r.date,
  rate: normRate(r.rate),
  createdAt: r.createdAt.toISOString(),
});

@Injectable()
export class FxService {
  constructor(
    private readonly dbs: DbService,
    private readonly journal: JournalService,
  ) {}

  // ---------------------------------------------------------------- ханш

  listRates(companyId: string, q: ExchangeRateQuery): Promise<ExchangeRate[]> {
    if (q.from) assertDate(q.from, 'Эхлэх огноо');
    if (q.to) assertDate(q.to, 'Дуусах огноо');
    return this.dbs.withTenant(companyId, async (tx) => {
      const rows = await tx
        .select()
        .from(exchangeRates)
        .where(
          and(
            eq(exchangeRates.companyId, companyId),
            q.from ? gte(exchangeRates.date, q.from) : undefined,
            q.to ? lte(exchangeRates.date, q.to) : undefined,
            q.currency ? eq(exchangeRates.currency, q.currency) : undefined,
          ),
        )
        .orderBy(desc(exchangeRates.date), asc(exchangeRates.currency))
        .limit(1000);
      return rows.map(toRateDto);
    });
  }

  /** Өдрийн ханшуудыг оруулна; тухайн өдөр, валютад байгаа бол шинэчилнэ */
  upsertRates(companyId: string, userId: string, input: UpsertExchangeRatesInput): Promise<ExchangeRate[]> {
    assertDate(input.date);
    return this.dbs.withTenant(companyId, async (tx) => {
      const now = new Date();
      const rows = await tx
        .insert(exchangeRates)
        .values(input.rates.map((r) => ({ companyId, currency: r.currency, date: input.date, rate: r.rate, createdBy: userId })))
        .onConflictDoUpdate({
          target: [exchangeRates.companyId, exchangeRates.currency, exchangeRates.date],
          set: { rate: sql`excluded.rate`, updatedAt: now },
        })
        .returning();
      return rows.sort((a, b) => a.currency.localeCompare(b.currency)).map(toRateDto);
    });
  }

  deleteRate(companyId: string, id: string): Promise<void> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const r = await tx
        .delete(exchangeRates)
        .where(and(eq(exchangeRates.companyId, companyId), eq(exchangeRates.id, id)))
        .returning({ id: exchangeRates.id });
      if (!r.length) throw new NotFoundException('Ханш олдсонгүй');
    });
  }

  effectiveRate(companyId: string, currency: CurrencyCode, date: string): Promise<EffectiveRate> {
    assertDate(date);
    return this.dbs.withTenant(companyId, async (tx) => {
      const rates = await this.ratesAsOf(tx, companyId, [currency], date);
      const r = rates.get(currency);
      if (!r) throw new NotFoundException(`${date}-ний байдлаар ${currency}-ийн ханш бүртгэгдээгүй байна`);
      return { currency, date, rate: normRate(r.rate), rateDate: r.date };
    });
  }

  /** Валют бүрийн `date` хүртэлх хамгийн сүүлийн ханш */
  private async ratesAsOf(tx: Tx, companyId: string, currencies: string[], date: string): Promise<Map<string, { rate: string; date: string }>> {
    if (!currencies.length) return new Map();
    const rows = await tx
      .selectDistinctOn([exchangeRates.currency], { currency: exchangeRates.currency, rate: exchangeRates.rate, date: exchangeRates.date })
      .from(exchangeRates)
      .where(and(eq(exchangeRates.companyId, companyId), inArray(exchangeRates.currency, currencies), lte(exchangeRates.date, date)))
      .orderBy(exchangeRates.currency, desc(exchangeRates.date));
    return new Map(rows.map((r) => [r.currency, { rate: r.rate, date: r.date }]));
  }

  // ---------------------------------------------------------------- ханшийн тэгшитгэл

  preview(companyId: string, periodId: string): Promise<FxRevaluationPreview> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const period = await this.findPeriod(tx, companyId, periodId);
      return this.buildPreview(tx, companyId, period);
    });
  }

  /**
   * Үеийн эцсийн өдрөөр тэгшитгэлийн бичилт батална. Үе нээлттэй, тухайн үед өөр батлагдсан тэгшитгэл байхгүй,
   * бүх валютын ханш бүртгэгдсэн байх ёстой. Үеийг FOR UPDATE түгжинэ — зэрэг хоёр удаа батлахгүй.
   */
  post(companyId: string, userId: string, input: PostFxRevaluationInput): Promise<JournalEntry> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const period = await this.findPeriod(tx, companyId, input.periodId, true);
      if (period.status !== 'open') throw new ConflictException(`${period.year} оны ${period.month}-р сарын үе хаагдсан байна`);
      const preview = await this.buildPreview(tx, companyId, period);
      if (preview.postedEntryId) {
        throw new ConflictException(`Энэ үед ханшийн тэгшитгэл аль хэдийн хийгдсэн байна (${preview.postedEntryNumber}) — эхлээд цуцална уу`);
      }
      if (preview.missingRates.length) {
        throw new BadRequestException(`${period.endDate}-ний байдлаар ханш бүртгэгдээгүй валют: ${preview.missingRates.join(', ')}`);
      }
      if (!preview.lines.length) throw new BadRequestException('Тэгшитгэх зөрүү алга');

      const gainAccountId = input.gainAccountId ?? preview.gainAccountId;
      const lossAccountId = input.lossAccountId ?? preview.lossAccountId;
      if (!gainAccountId || !lossAccountId) {
        throw new BadRequestException(
          `Ханшийн зөрүүний олз (${FX_GAIN_ACCOUNT_CODE}) / гарз (${FX_LOSS_ACCOUNT_CODE}) данс олдсонгүй — дансаа сонгоно уу`,
        );
      }
      const lines = fxEntryLines(
        { rows: preview.lines, missingRates: [], totalGain: preview.totalGain, totalLoss: preview.totalLoss },
        gainAccountId,
        lossAccountId,
      );
      return this.journal.createPostedEntry(tx, {
        companyId,
        userId,
        date: period.endDate,
        description: `Ханшийн тэгшитгэл: ${period.year} оны ${period.month}-р сар`,
        source: 'fx_revaluation',
        lines,
      });
    });
  }

  /** Тэгшитгэлийн бичилтийг ижил огноогоор сторнодоно (үе нээлттэй байх ёстой) */
  cancel(companyId: string, userId: string, entryId: string): Promise<JournalEntry> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const [e] = await tx
        .select({ date: journalEntries.date, source: journalEntries.source })
        .from(journalEntries)
        .where(and(eq(journalEntries.companyId, companyId), eq(journalEntries.id, entryId)));
      if (!e || e.source !== 'fx_revaluation') throw new NotFoundException('Ханшийн тэгшитгэлийн бичилт олдсонгүй');
      return this.journal.reverseEntry(tx, {
        companyId,
        userId,
        entryId,
        date: e.date,
        description: null,
        source: 'fx_revaluation',
      });
    });
  }

  private async findPeriod(tx: Tx, companyId: string, id: string, lock = false): Promise<PeriodRow> {
    const q = tx
      .select()
      .from(fiscalPeriods)
      .where(and(eq(fiscalPeriods.companyId, companyId), eq(fiscalPeriods.id, id)));
    const [p] = lock ? await q.for('update') : await q;
    if (!p) throw new NotFoundException('Тайлант үе олдсонгүй');
    return p;
  }

  private async buildPreview(tx: Tx, companyId: string, period: PeriodRow): Promise<FxRevaluationPreview> {
    const balances = await this.balancesAsOf(tx, companyId, period.endDate);
    const currencies = [...new Set(balances.map((b) => b.currency))];
    const rates = await this.ratesAsOf(tx, companyId, currencies, period.endDate);
    const result = computeFxRevaluation(balances, new Map([...rates].map(([c, r]) => [c, normRate(r.rate)])));

    const [posted] = await tx
      .select({ id: journalEntries.id, number: journalEntries.number })
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.companyId, companyId),
          eq(journalEntries.periodId, period.id),
          eq(journalEntries.source, 'fx_revaluation'),
          eq(journalEntries.status, 'posted'),
          sql`${journalEntries.reversalOfId} is null`,
        ),
      )
      .limit(1);

    const fxAccounts = await tx
      .select({ id: accounts.id, code: accounts.code })
      .from(accounts)
      .where(
        and(
          eq(accounts.companyId, companyId),
          inArray(accounts.code, [FX_GAIN_ACCOUNT_CODE, FX_LOSS_ACCOUNT_CODE]),
          eq(accounts.isGroup, false),
          eq(accounts.isActive, true),
        ),
      );
    const byCode = new Map(fxAccounts.map((a) => [a.code, a.id]));

    return {
      periodId: period.id,
      date: period.endDate,
      lines: result.rows.map((r) => ({ ...r, currency: r.currency as CurrencyCode })),
      missingRates: result.missingRates as CurrencyCode[],
      totalGain: result.totalGain,
      totalLoss: result.totalLoss,
      postedEntryId: posted?.id ?? null,
      postedEntryNumber: posted?.number ?? null,
      gainAccountId: byCode.get(FX_GAIN_ACCOUNT_CODE) ?? null,
      lossAccountId: byCode.get(FX_LOSS_ACCOUNT_CODE) ?? null,
    };
  }

  /** Валютын дансуудын `date` хүртэлх үлдэгдэл; тооцооны дансанд харилцагчаар */
  private async balancesAsOf(tx: Tx, companyId: string, date: string): Promise<FxBalance[]> {
    const r = await tx.execute(sql`
      select a.id as account_id, a.code as account_code, a.name as account_name, a.currency,
             case when a.partner_ledger is not null then l.partner_id end as partner_id,
             max(p.name) as partner_name,
             sum(case when l.debit > 0 then coalesce(l.amount_currency, 0) else -coalesce(l.amount_currency, 0) end) as balance_currency,
             sum(l.debit - l.credit) as balance_mnt
        from ledger.journal_lines l
        join ledger.journal_entries e on e.company_id = l.company_id and e.id = l.entry_id
        join ledger.accounts a on a.company_id = l.company_id and a.id = l.account_id
        left join partners.partners p on p.company_id = l.company_id and p.id = l.partner_id and a.partner_ledger is not null
       where l.company_id = ${companyId}
         and e.status in ('posted', 'reversed')
         and e.date <= ${date}::date
         and a.currency is not null
       group by a.id, a.code, a.name, a.currency, 5
      having sum(l.debit - l.credit) <> 0 or sum(case when l.debit > 0 then coalesce(l.amount_currency, 0) else -coalesce(l.amount_currency, 0) end) <> 0
       order by a.code, partner_name nulls first`);
    return (r.rows as Record<string, string | null>[]).map((row) => ({
      accountId: row.account_id!,
      accountCode: row.account_code!,
      accountName: row.account_name!,
      partnerId: row.partner_id,
      partnerName: row.partner_name,
      currency: row.currency!,
      balanceCurrency: row.balance_currency ?? '0',
      balanceMnt: row.balance_mnt ?? '0',
    }));
  }
}
