import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { CloseCheckItem, PeriodCloseChecklist, YearEndCloseInput, YearEndClosePreview } from '@sanhuu/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { accounts, companies, fiscalPeriods } from '../../../db/schema';
import { carryForwardLines, closingEntryLines, type PlBalance, summarizePl } from '../domain/closing';
import { dec, fmt } from '../domain/money';
import { buildFiscalYearPeriods } from '../domain/periods';
import { FxService } from '../fx/fx.service';
import { JournalService } from '../journal/journal.service';

/** Стандарт дансны төлөвлөгөөний тайлант үеийн ашиг / өмнөх үеийн хуримтлагдсан ашиг */
export const CURRENT_EARNINGS_CODE = '5302';
export const RETAINED_EARNINGS_CODE = '5301';

const periodLabel = (p: { year: number; month: number }) => `${p.year} оны ${p.month}-р сар`;
const n = (v: unknown): number => Number(v ?? 0);

type YearState = YearEndClosePreview & { accountBlocker: string | null };

@Injectable()
export class ClosingService {
  constructor(
    private readonly dbs: DbService,
    private readonly journal: JournalService,
    private readonly fx: FxService,
  ) {}

  // ---------------------------------------------------------------- сарын хаалтын шалгах жагсаалт

  /** Үе хаахаас өмнөх шалгалт. Анхааруулга нь хаахыг хориглохгүй. */
  async checklist(companyId: string, periodId: string): Promise<PeriodCloseChecklist> {
    const { p, c } = await this.dbs.withTenant(companyId, async (tx) => {
      const [p] = await tx
        .select()
        .from(fiscalPeriods)
        .where(and(eq(fiscalPeriods.companyId, companyId), eq(fiscalPeriods.id, periodId)));
      if (!p) throw new NotFoundException('Тайлант үе олдсонгүй');
      const s = p.startDate;
      const e = p.endDate;
      const r = await tx.execute(sql`
        select
          (select count(*) from ledger.journal_entries where company_id = ${companyId} and status = 'draft' and date between ${s} and ${e}) as draft_journal,
          (select count(*) from treasury.cash_documents where company_id = ${companyId} and status = 'draft' and date between ${s} and ${e}) as draft_cash,
          (select count(*) from invoicing.invoices where company_id = ${companyId} and status = 'draft' and date between ${s} and ${e}) as draft_invoices,
          (select count(*) from inventory.documents where company_id = ${companyId} and status = 'draft' and date between ${s} and ${e}) as draft_inventory,
          (select count(*) from fixed_assets.assets where company_id = ${companyId} and status = 'active' and in_service_date < ${s}) as assets,
          (select count(*) from fixed_assets.depreciation_runs where company_id = ${companyId} and year = ${p.year} and month = ${p.month} and status = 'posted') as dep_runs,
          (select count(*) from payroll.employees where company_id = ${companyId} and is_active and hire_date <= ${e}
             and (termination_date is null or termination_date >= ${s})) as employees,
          (select count(*) from payroll.runs where company_id = ${companyId} and year = ${p.year} and month = ${p.month} and status = 'posted') as payroll_runs`);
      return { p, c: r.rows[0] as Record<string, unknown> };
    });
    const fx = await this.fx.preview(companyId, periodId);

    const draft = (key: CloseCheckItem['key'], label: string, count: number, link: string): CloseCheckItem => ({
      key,
      label,
      status: count ? 'warning' : 'ok',
      count,
      detail: count ? `${count} ноорог батлагдаагүй — хаасны дараа энэ үед батлах боломжгүй` : 'Ноорог алга',
      link,
    });
    const assets = n(c.assets);
    const depDone = n(c.dep_runs) > 0;
    const employees = n(c.employees);
    const payrollDone = n(c.payroll_runs) > 0;
    const fxPending = (fx.lines.length > 0 && !fx.postedEntryId) || fx.missingRates.length > 0;

    const items: CloseCheckItem[] = [
      draft('draft_journal', 'Журналын ноорог бичилт', n(c.draft_journal), '/journal'),
      draft('draft_cash', 'Мөнгөн баримтын ноорог', n(c.draft_cash), '/treasury/documents'),
      draft('draft_invoices', 'Нэхэмжлэхийн ноорог', n(c.draft_invoices), '/sales/invoices'),
      draft('draft_inventory', 'Бараа материалын баримтын ноорог', n(c.draft_inventory), '/inventory/documents'),
      {
        key: 'depreciation',
        label: 'Үндсэн хөрөнгийн элэгдэл',
        status: assets && !depDone ? 'warning' : 'ok',
        count: assets,
        detail: !assets ? 'Элэгдүүлэх хөрөнгө алга' : depDone ? 'Энэ сарын элэгдэл байгуулагдсан' : `${assets} хөрөнгөтэй — энэ сарын элэгдэл байгуулаагүй`,
        link: '/fixed-assets/depreciation',
      },
      {
        key: 'payroll',
        label: 'Цалингийн тооцоо',
        status: employees && !payrollDone ? 'warning' : 'ok',
        count: employees,
        detail: !employees ? 'Ажилтан алга' : payrollDone ? 'Энэ сарын цалин батлагдсан' : `${employees} ажилтантай — энэ сарын цалин батлагдаагүй`,
        link: '/payroll/runs',
      },
      {
        key: 'fx_revaluation',
        label: 'Ханшийн тэгшитгэл',
        status: fxPending ? 'warning' : 'ok',
        count: fx.lines.length,
        detail: fx.missingRates.length
          ? `Ханш бүртгэгдээгүй: ${fx.missingRates.join(', ')}`
          : fx.postedEntryId
            ? `Хийгдсэн (${fx.postedEntryNumber})`
            : fx.lines.length
              ? `${fx.lines.length} дансанд тэгшитгэх зөрүү байна`
              : 'Тэгшитгэх зөрүү алга',
        link: '/fx-revaluation',
      },
    ];
    return {
      periodId: p.id,
      year: p.year,
      month: p.month,
      startDate: p.startDate,
      endDate: p.endDate,
      status: p.status,
      items,
      warnings: items.filter((i) => i.status === 'warning').length,
    };
  }

  // ---------------------------------------------------------------- жилийн хаалт

  async yearPreview(companyId: string, fiscalYear: number): Promise<YearEndClosePreview> {
    const { accountBlocker, ...rest } = await this.dbs.withTenant(companyId, (tx) => this.yearState(tx, companyId, fiscalYear));
    return { ...rest, blockers: accountBlocker ? [...rest.blockers, accountBlocker] : rest.blockers };
  }

  /**
   * Жилийн хаалт (нэг transaction): тайлант жилийн сүүлийн үеийг түгжиж, бүх шалгалтыг дахин хийнэ;
   * хаалтын бичилт (жилийн сүүлийн өдөр) + 5302 → 5301 шилжүүлэг (дараа оны эхний өдөр).
   */
  yearClose(companyId: string, userId: string, input: YearEndCloseInput): Promise<YearEndClosePreview> {
    return this.dbs.withTenant(companyId, async (tx) => {
      await this.lockLastPeriod(tx, companyId, input.fiscalYear);
      const st = await this.yearState(tx, companyId, input.fiscalYear);
      if (st.closingEntryId) throw new ConflictException(`${input.fiscalYear} оны хаалт аль хэдийн хийгдсэн байна (${st.closingEntryNumber})`);
      const current = input.currentEarningsAccountId ?? st.currentEarningsAccountId;
      const retained = input.retainedEarningsAccountId ?? st.retainedEarningsAccountId;
      const blockers = [...st.blockers, ...(current && retained ? [] : [st.accountBlocker ?? 'Ашгийн данс сонгоно уу'])];
      if (!st.lines.length) blockers.push('Хаах орлого, зардлын үлдэгдэл алга');
      if (blockers.length) throw new BadRequestException(blockers);

      const summary = { lines: st.lines, totalRevenue: st.totalRevenue, totalExpense: st.totalExpense, netProfit: st.netProfit };
      await this.journal.createPostedEntry(tx, {
        companyId,
        userId,
        date: st.endDate,
        description: `Жилийн хаалт: ${input.fiscalYear} оны орлого, зардал`,
        reference: `ХААЛТ-${input.fiscalYear}`,
        source: 'closing',
        lines: closingEntryLines(summary, current!),
      });
      const cf = carryForwardLines(await this.accountBalance(tx, companyId, current!, st.endDate), current!, retained!);
      if (cf.length) {
        await this.journal.createPostedEntry(tx, {
          companyId,
          userId,
          date: st.carryForwardDate,
          description: `Хуримтлагдсан ашгийн шилжүүлэг: ${input.fiscalYear} он`,
          reference: `ХААЛТ-${input.fiscalYear}`,
          source: 'closing',
          lines: cf,
        });
      }
      const { accountBlocker: _a, ...after } = await this.yearState(tx, companyId, input.fiscalYear);
      return after;
    });
  }

  /** Хаалтыг цуцлах: шилжүүлэг, хаалтын бичилтийг өөрсдийн огноогоор сторнодоно (тухайн үеүд нээлттэй байх ёстой) */
  cancelYearClose(companyId: string, userId: string, fiscalYear: number): Promise<YearEndClosePreview> {
    return this.dbs.withTenant(companyId, async (tx) => {
      await this.lockLastPeriod(tx, companyId, fiscalYear);
      const st = await this.yearState(tx, companyId, fiscalYear);
      if (!st.closingEntryId && !st.carryForwardEntryId) throw new ConflictException(`${fiscalYear} оны хаалт хийгдээгүй байна`);
      if (st.carryForwardEntryId) {
        await this.journal.reverseEntry(tx, {
          companyId,
          userId,
          entryId: st.carryForwardEntryId,
          date: st.carryForwardDate,
          description: `Цуцлав: хуримтлагдсан ашгийн шилжүүлэг ${fiscalYear}`,
          source: 'closing',
        });
      }
      if (st.closingEntryId) {
        await this.journal.reverseEntry(tx, {
          companyId,
          userId,
          entryId: st.closingEntryId,
          date: st.endDate,
          description: `Цуцлав: ${fiscalYear} оны жилийн хаалт`,
          source: 'closing',
        });
      }
      const { accountBlocker: _a, ...after } = await this.yearState(tx, companyId, fiscalYear);
      return after;
    });
  }

  private async fiscalSpecs(tx: Tx, companyId: string, fiscalYear: number) {
    const [company] = await tx.select({ startMonth: companies.fiscalYearStartMonth }).from(companies).where(eq(companies.id, companyId));
    if (!company) throw new NotFoundException('Компани олдсонгүй');
    const specs = buildFiscalYearPeriods(fiscalYear, company.startMonth);
    const next = buildFiscalYearPeriods(fiscalYear + 1, company.startMonth)[0];
    return { specs, startDate: specs[0].startDate, endDate: specs[11].endDate, carryForwardDate: next.startDate };
  }

  /** Тайлант жилийн сүүлийн үеийг FOR UPDATE түгжинэ — зэрэг хаалт/цуцлалтыг дараалуулна */
  private async lockLastPeriod(tx: Tx, companyId: string, fiscalYear: number): Promise<void> {
    const { endDate } = await this.fiscalSpecs(tx, companyId, fiscalYear);
    await tx
      .select({ id: fiscalPeriods.id })
      .from(fiscalPeriods)
      .where(and(eq(fiscalPeriods.companyId, companyId), eq(fiscalPeriods.endDate, endDate)))
      .for('update');
  }

  private async accountBalance(tx: Tx, companyId: string, accountId: string, asOf: string): Promise<string> {
    const r = await tx.execute(sql`
      select coalesce(sum(l.debit - l.credit), 0) as bal
        from ledger.journal_lines l
        join ledger.journal_entries e on e.company_id = l.company_id and e.id = l.entry_id
       where l.company_id = ${companyId} and l.account_id = ${accountId}
         and e.status in ('posted', 'reversed') and e.date <= ${asOf}::date`);
    return String((r.rows[0] as { bal: string }).bal);
  }

  private async yearState(tx: Tx, companyId: string, fiscalYear: number): Promise<YearState> {
    const { specs, startDate, endDate, carryForwardDate } = await this.fiscalSpecs(tx, companyId, fiscalYear);
    const periods = await tx
      .select()
      .from(fiscalPeriods)
      .where(
        and(
          eq(fiscalPeriods.companyId, companyId),
          sql`${fiscalPeriods.startDate} >= ${startDate} and ${fiscalPeriods.endDate} <= ${carryForwardDate}::date + interval '1 month'`,
        ),
      );
    const byStart = new Map(periods.map((p) => [p.startDate, p]));
    const yearPeriods = specs.map((s) => byStart.get(s.startDate));
    const nextPeriod = byStart.get(carryForwardDate);

    const r = await tx.execute(sql`
      select a.id, a.code, a.name, a.type,
             coalesce(sum(l.debit - l.credit), 0) as balance,
             coalesce(sum(l.debit - l.credit) filter (where e.date < ${startDate}::date), 0) as prior
        from ledger.journal_lines l
        join ledger.journal_entries e on e.company_id = l.company_id and e.id = l.entry_id
        join ledger.accounts a on a.company_id = l.company_id and a.id = l.account_id
       where l.company_id = ${companyId} and a.type in ('revenue', 'expense')
         and e.status in ('posted', 'reversed') and e.date <= ${endDate}::date
       group by a.id, a.code, a.name, a.type
       order by a.code`);
    const rows = r.rows as { id: string; code: string; name: string; type: 'revenue' | 'expense'; balance: string; prior: string }[];
    const summary = summarizePl(
      rows.map((x): PlBalance => ({ accountId: x.id, accountCode: x.code, accountName: x.name, type: x.type, balance: x.balance })),
    );
    const prior = rows.reduce((a, x) => a.plus(x.prior), dec(0));

    const closing = await tx.execute(sql`
      select id, number, date from ledger.journal_entries
       where company_id = ${companyId} and source = 'closing' and status = 'posted' and reversal_of_id is null
         and reference = ${`ХААЛТ-${fiscalYear}`}`);
    const closingRows = closing.rows as { id: string; number: string; date: string }[];
    const closingEntry = closingRows.find((x) => String(x.date) === endDate);
    const carryEntry = closingRows.find((x) => String(x.date) === carryForwardDate);

    const eq5 = await tx
      .select({ id: accounts.id, code: accounts.code })
      .from(accounts)
      .where(
        and(
          eq(accounts.companyId, companyId),
          inArray(accounts.code, [CURRENT_EARNINGS_CODE, RETAINED_EARNINGS_CODE]),
          eq(accounts.isGroup, false),
          eq(accounts.isActive, true),
        ),
      );
    const byCode = new Map(eq5.map((a) => [a.code, a.id]));

    const blockers: string[] = [];
    if (yearPeriods.some((p) => !p)) blockers.push(`${fiscalYear} оны тайлант үе бүрэн үүсээгүй байна`);
    const last = yearPeriods[11];
    const openEarlier = yearPeriods.slice(0, 11).filter((p) => p && p.status === 'open');
    if (openEarlier.length) blockers.push(`Хаагдаагүй үе: ${openEarlier.map((p) => periodLabel(p!)).join(', ')} — сүүлийн сараас бусдыг хаана уу`);
    if (last?.status === 'closed' && !closingEntry) blockers.push(`Сүүлийн үе (${periodLabel(last)}) хаагдсан — хаалтын бичилт оруулахын тулд түр нээнэ үү`);
    if (!prior.isZero()) blockers.push(`Өмнөх тайлант жилийн орлого, зардал хаагдаагүй байна (${fmt(prior.neg())}) — эхлээд өмнөх жилийн хаалтыг хийнэ үү`);
    if (!nextPeriod) blockers.push(`Дараа оны эхний тайлант үе (${carryForwardDate}) нээгдээгүй — «Тайлант үе» хэсгээс ${fiscalYear + 1} оныг нээнэ үү`);
    else if (nextPeriod.status === 'closed' && !carryEntry) blockers.push(`Дараа оны эхний үе (${periodLabel(nextPeriod)}) хаагдсан байна`);
    if (closingEntry && summary.lines.length) blockers.push('Хаалтын дараа орлого, зардлын гүйлгээ нэмэгдсэн — хаалтыг цуцалж дахин хийнэ үү');

    const currentEarningsAccountId = byCode.get(CURRENT_EARNINGS_CODE) ?? null;
    const retainedEarningsAccountId = byCode.get(RETAINED_EARNINGS_CODE) ?? null;
    return {
      fiscalYear,
      startDate,
      endDate,
      carryForwardDate,
      lines: summary.lines,
      totalRevenue: summary.totalRevenue,
      totalExpense: summary.totalExpense,
      netProfit: summary.netProfit,
      currentEarningsAccountId,
      retainedEarningsAccountId,
      closingEntryId: closingEntry?.id ?? null,
      closingEntryNumber: closingEntry?.number ?? null,
      carryForwardEntryId: carryEntry?.id ?? null,
      carryForwardEntryNumber: carryEntry?.number ?? null,
      blockers,
      accountBlocker:
        currentEarningsAccountId && retainedEarningsAccountId
          ? null
          : `Хуримтлагдсан ашгийн данс (${CURRENT_EARNINGS_CODE} / ${RETAINED_EARNINGS_CODE}) олдсонгүй — дансаа сонгоно уу`,
    };
  }
}
