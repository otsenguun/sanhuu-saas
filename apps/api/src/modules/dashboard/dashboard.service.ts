import { BadRequestException, Injectable } from '@nestjs/common';
import type { CompanyOverviewMetrics, DashboardData, DashboardTasks } from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../db/db.service';
import { ArapService } from '../arap/arap.service';
import { EntitlementService } from '../billing/entitlement.service';
import { itemsCte } from '../arap/arap.queries';
import { occurrences } from '../ledger/domain/recurring';
import { monthStart, periodWindows, today, trendMonths, ym } from './dashboard.domain';

const isoDateOk = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const money = (v: Decimal.Value | null | undefined) => new Decimal(v ?? 0).toFixed(2);

@Injectable()
export class DashboardService {
  constructor(
    private readonly dbs: DbService,
    private readonly arap: ArapService,
    private readonly entitlements: EntitlementService,
  ) {}

  async get(companyId: string, dateInput?: string): Promise<DashboardData> {
    const date = dateInput ?? today();
    if (!isoDateOk(date)) throw new BadRequestException(`Огноо буруу байна: ${date}`);
    const [summary, hasInventory] = await Promise.all([this.arap.summary(companyId, date), this.entitlements.hasModule(companyId, 'inventory')]);

    return this.dbs.withTenant(companyId, async (tx) => {
      const c = await tx.execute<{ m: number }>(sql`select fiscal_year_start_month as m from platform.companies where id = ${companyId}`);
      const w = periodWindows(date, Number(c.rows[0]?.m ?? 1));
      const months = trendMonths(date);
      const trendFrom = `${months[0]}-01`;
      const lowFrom = [w.ytd.from, w.prevMonth.from, trendFrom].sort()[0];

      const plMap = await this.plByMonth(tx, companyId, lowFrom, date);
      const sumRange = (from: string, to: string) => {
        let revenue = new Decimal(0);
        let expense = new Decimal(0);
        for (const [k, v] of plMap) {
          if (k >= from.slice(0, 7) && k <= to.slice(0, 7)) {
            revenue = revenue.plus(v.revenue);
            expense = expense.plus(v.expense);
          }
        }
        return { revenue: money(revenue), expense: money(expense), profit: money(revenue.minus(expense)) };
      };

      // Касс/харилцахын урсгал: бичилт тус бүрийн цэвэр (шилжүүлэг өөрөө цуцлагдана)
      const cf = await tx.execute<{ ym: string; cash_in: string; cash_out: string }>(sql`
        select ym, sum(greatest(d - c, 0)) as cash_in, sum(greatest(c - d, 0)) as cash_out from (
          select to_char(je.date, 'YYYY-MM') as ym, je.id, sum(jl.debit) as d, sum(jl.credit) as c
            from ledger.journal_lines jl
            join ledger.journal_entries je on je.company_id = jl.company_id and je.id = jl.entry_id
           where jl.company_id = ${companyId} and je.status in ('posted', 'reversed')
             and jl.account_id in (select account_id from treasury.cash_bank_accounts where company_id = ${companyId})
             and je.date >= ${trendFrom}::date and je.date <= ${date}::date
           group by 1, 2) t group by ym`);
      const cfMap = new Map(cf.rows.map((r) => [r.ym, r]));
      const trend = months.map((p) => {
        const v = plMap.get(p);
        const revenue = v?.revenue ?? new Decimal(0);
        const expense = v?.expense ?? new Decimal(0);
        return {
          period: p,
          revenue: money(revenue),
          expense: money(expense),
          profit: money(revenue.minus(expense)),
          cashIn: money(cfMap.get(p)?.cash_in),
          cashOut: money(cfMap.get(p)?.cash_out),
        };
      });

      const cashRes = await this.cashAccounts(tx, companyId, date);
      const cashTotal = cashRes.rows.reduce((s, r) => s.plus(r.balance), new Decimal(0));

      const top = await tx.execute<{ partner_id: string; name: string; revenue: string }>(sql`
        select i.partner_id, p.name, sum(i.net_amount) as revenue
          from invoicing.invoices i
          join partners.partners p on p.company_id = i.company_id and p.id = i.partner_id
         where i.company_id = ${companyId} and i.kind = 'sales' and i.status = 'posted'
           and i.date >= ${w.ytd.from}::date and i.date <= ${date}::date
         group by i.partner_id, p.name
         order by sum(i.net_amount) desc, p.name limit 5`);

      let inventoryValue: string | null = null;
      if (hasInventory) {
        const inv = await tx.execute<{ n: string; v: string }>(sql`
          select count(*) as n, coalesce(sum(amount), 0) as v from inventory.movements
           where company_id = ${companyId} and date <= ${date}::date`);
        if (Number(inv.rows[0].n) > 0) inventoryValue = money(inv.rows[0].v);
      }

      const tasks = await this.tasksIn(tx, companyId, date);

      return {
        date,
        cash: {
          total: money(cashTotal),
          accounts: cashRes.rows.map((r) => ({ id: r.id, name: r.name, kind: r.kind, balance: money(r.balance) })),
        },
        receivable: { outstanding: summary.receivable.outstanding, overdue: summary.receivable.overdue },
        payable: { outstanding: summary.payable.outstanding, overdue: summary.payable.overdue },
        pnl: { month: sumRange(w.month.from, w.month.to), prevMonth: sumRange(w.prevMonth.from, w.prevMonth.to), ytd: sumRange(w.ytd.from, w.ytd.to) },
        trend,
        topCustomers: top.rows.map((r) => ({ partnerId: r.partner_id, name: r.name, revenue: money(r.revenue) })),
        inventoryValue,
        tasks,
      };
    });
  }

  /**
   * Нэг компанийн үзүүлэлтүүд (cash, авлага/өглөг, сарын ашиг, ажлууд) — ТУХАЙН компанийн нээлттэй tenant transaction дотор.
   * trend, topCustomers-ийг тооцохгүй. Тодорхойлолт нь get()-тэй ижил (нэг л хэрэгжилт). lastClosedPeriod-ийг дуудагч нэмнэ.
   */
  async metricsIn(tx: Tx, companyId: string, date: string): Promise<Omit<CompanyOverviewMetrics, 'lastClosedPeriod'>> {
    const { year, month } = ym(date);
    const summary = await this.arap.summaryIn(tx, companyId, date);
    const cash = await this.cashAccounts(tx, companyId, date);
    const cashTotal = cash.rows.reduce((s, r) => s.plus(r.balance), new Decimal(0));
    const pl = await this.plByMonth(tx, companyId, monthStart(year, month), date);
    const m = pl.get(date.slice(0, 7));
    const profit = (m?.revenue ?? new Decimal(0)).minus(m?.expense ?? new Decimal(0));
    return {
      cash: money(cashTotal),
      receivable: { outstanding: summary.receivable.outstanding, overdue: summary.receivable.overdue },
      payable: { outstanding: summary.payable.outstanding, overdue: summary.payable.overdue },
      monthProfit: money(profit),
      tasks: await this.tasksIn(tx, companyId, date),
    };
  }

  /** Орлого/зардал: сар бүрээр (хаалт, нээлтийн бичилтгүй), нэг хүсэлт. from..to хооронд. */
  private async plByMonth(tx: Tx, companyId: string, from: string, to: string) {
    const pl = await tx.execute<{ ym: string; type: string; net: string }>(sql`
      select to_char(je.date, 'YYYY-MM') as ym, a.type::text as type,
             sum(case when a.type = 'revenue' then jl.credit - jl.debit else jl.debit - jl.credit end) as net
        from ledger.journal_lines jl
        join ledger.journal_entries je on je.company_id = jl.company_id and je.id = jl.entry_id
        join ledger.accounts a on a.company_id = jl.company_id and a.id = jl.account_id
       where jl.company_id = ${companyId} and je.status in ('posted', 'reversed') and je.source not in ('closing', 'opening')
         and a.type in ('revenue', 'expense') and je.date >= ${from}::date and je.date <= ${to}::date
       group by 1, 2`);
    const plMap = new Map<string, { revenue: Decimal; expense: Decimal }>();
    for (const r of pl.rows) {
      const e = plMap.get(r.ym) ?? { revenue: new Decimal(0), expense: new Decimal(0) };
      if (r.type === 'revenue') e.revenue = e.revenue.plus(r.net);
      else e.expense = e.expense.plus(r.net);
      plMap.set(r.ym, e);
    }
    return plMap;
  }

  private cashAccounts(tx: Tx, companyId: string, date: string) {
    return tx.execute<{ id: string; name: string; kind: 'cash' | 'bank'; balance: string }>(sql`
      select cba.id, cba.name, cba.kind::text as kind,
             coalesce((select sum(jl.debit - jl.credit) from ledger.journal_lines jl
                        join ledger.journal_entries je on je.company_id = jl.company_id and je.id = jl.entry_id
                       where jl.company_id = cba.company_id and jl.account_id = cba.account_id
                         and je.status in ('posted', 'reversed') and je.date <= ${date}::date), 0) as balance
        from treasury.cash_bank_accounts cba
       where cba.company_id = ${companyId} and cba.is_active
       order by cba.kind, cba.name`);
  }

  private async tasksIn(tx: Tx, companyId: string, date: string): Promise<DashboardTasks> {
    const { year, month } = ym(date);
    const t = await tx.execute<Record<string, string>>(sql`
      select
        (select count(*) from ledger.journal_entries where company_id = ${companyId} and status = 'draft') as dje,
        (select count(*) from invoicing.invoices where company_id = ${companyId} and status = 'draft') as dinv,
        (select count(*) from treasury.cash_documents where company_id = ${companyId} and status = 'draft') as dcd,
        (select count(*) from treasury.bank_statement_lines where company_id = ${companyId} and status = 'new') as bl,
        (select count(*) from ledger.fiscal_periods where company_id = ${companyId} and status = 'open'
            and end_date < ${monthStart(year, month)}::date) as op`);
    const od = await tx.execute<{ n: string }>(sql`
      with ${itemsCte(companyId, date)}
      select count(distinct inv_id) as n from items where overdue and inv_id is not null`);
    const rec = await tx.execute<{ frequency: string; day_of_month: number; start_date: string; end_date: string | null; last_generated_date: string | null }>(sql`
      select frequency, day_of_month, start_date::text, end_date::text, last_generated_date::text
        from ledger.recurring_entries where company_id = ${companyId} and is_active`);
    const dueRecurringEntries = rec.rows.reduce(
      (n, r) =>
        n +
        occurrences(
          { frequency: r.frequency as 'monthly' | 'quarterly' | 'yearly', dayOfMonth: Number(r.day_of_month), startDate: r.start_date, endDate: r.end_date },
          r.last_generated_date,
          date,
          600,
        ).length,
      0,
    );
    const tr = t.rows[0];
    return {
      draftJournalEntries: Number(tr.dje),
      draftInvoices: Number(tr.dinv),
      draftCashDocuments: Number(tr.dcd),
      newBankLines: Number(tr.bl),
      overdueInvoices: Number(od.rows[0].n),
      openPastPeriods: Number(tr.op),
      dueRecurringEntries,
    };
  }
}
