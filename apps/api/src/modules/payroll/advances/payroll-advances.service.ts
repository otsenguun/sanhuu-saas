import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { CancelPayrollAdvanceInput, PayrollAdvance, PayrollAdvanceInput, PayrollAdvanceSummary, PayrollAdvancesQuery } from '@sanhuu/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { accounts, cashBankAccounts, employees, payrollAdvanceLines, payrollAdvances, payrollRuns } from '../../../db/schema';
import { JournalService, type LedgerLineInput } from '../../ledger/journal/journal.service';
import { assertDate } from '../../ledger/ledger.common';
import { assertCashSufficient } from '../../treasury/treasury.common';
import { d, fmt, monthEnd, monthStart } from '../domain/payroll-calc';
import { PayrollRunsService } from '../runs/payroll-runs.service';
import { PayrollSettingsService } from '../settings/payroll-settings.service';

type AdvanceRow = typeof payrollAdvances.$inferSelect;
type LineRow = typeof payrollAdvanceLines.$inferSelect;

@Injectable()
export class PayrollAdvancesService {
  constructor(
    private readonly dbs: DbService,
    private readonly journal: JournalService,
    private readonly settings: PayrollSettingsService,
    private readonly runs: PayrollRunsService,
  ) {}

  list(companyId: string, q: PayrollAdvancesQuery): Promise<PayrollAdvanceSummary[]> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const empAdvanceIds = q.employeeId
        ? tx
            .select({ id: payrollAdvanceLines.advanceId })
            .from(payrollAdvanceLines)
            .where(and(eq(payrollAdvanceLines.companyId, companyId), eq(payrollAdvanceLines.employeeId, q.employeeId)))
        : undefined;
      const rows = await tx
        .select()
        .from(payrollAdvances)
        .where(
          and(
            eq(payrollAdvances.companyId, companyId),
            q.year ? eq(payrollAdvances.year, q.year) : undefined,
            q.month ? eq(payrollAdvances.month, q.month) : undefined,
            empAdvanceIds ? inArray(payrollAdvances.id, empAdvanceIds) : undefined,
          ),
        )
        .orderBy(desc(payrollAdvances.date), desc(payrollAdvances.createdAt))
        .limit(500);
      return this.summaries(tx, companyId, rows);
    });
  }

  get(companyId: string, id: string): Promise<PayrollAdvance> {
    return this.dbs.withTenant(companyId, async (tx) => this.detail(tx, companyId, await this.load(tx, companyId, id)));
  }

  create(companyId: string, userId: string, input: PayrollAdvanceInput): Promise<PayrollAdvance> {
    const { year, month } = input;
    return this.dbs.withTenant(companyId, async (tx) => {
      assertDate(input.date);
      if (input.date > monthEnd(year, month)) {
        throw new BadRequestException(`Олголтын огноо ${year} оны ${month}-р сарын сүүлийн өдрөөс хэтэрч болохгүй`);
      }
      // Ажилтнууд
      const ids = input.lines.map((l) => l.employeeId);
      const emps = await tx.select().from(employees).where(and(eq(employees.companyId, companyId), inArray(employees.id, ids)));
      const byId = new Map(emps.map((e) => [e.id, e]));
      for (const l of input.lines) {
        const e = byId.get(l.employeeId);
        if (!e) throw new BadRequestException('Ажилтан олдсонгүй');
        if (e.hireDate > monthEnd(year, month) || (e.terminationDate && e.terminationDate < monthStart(year, month))) {
          throw new BadRequestException(`${e.lastName} ${e.firstName}: ${year} оны ${month}-р сард ажиллаагүй байна`);
        }
      }
      // Касс/харилцах
      const [cba] = await tx
        .select()
        .from(cashBankAccounts)
        .where(and(eq(cashBankAccounts.companyId, companyId), eq(cashBankAccounts.id, input.cashBankAccountId)))
        .for('update');
      if (!cba) throw new BadRequestException('Касс/харилцах данс олдсонгүй');
      if (!cba.isActive) throw new BadRequestException(`${cba.name} идэвхгүй байна`);
      const [cashLedger] = await tx
        .select({ currency: accounts.currency })
        .from(accounts)
        .where(and(eq(accounts.companyId, companyId), eq(accounts.id, cba.accountId)));
      if (cashLedger?.currency) throw new BadRequestException('Валютын касс/харилцахаас урьдчилгаа олгох боломжгүй');

      const total = input.lines.reduce((s, l) => s.plus(l.amount), d(0));
      await assertCashSufficient(tx, companyId, cba, input.date, total);

      const st = await this.settings.ensure(tx, companyId);
      if (!st.advanceAccountId) throw new ConflictException('Цалингийн тохиргоонд урьдчилгааны данс сонгогдоогүй байна');
      await this.assertNoPostedRun(tx, companyId, year, month);

      await this.runs.assertPeriodOpen(tx, companyId, Number(input.date.slice(0, 4)), Number(input.date.slice(5, 7)));
      const description = input.description?.trim() || `${year} оны ${month}-р сарын цалингийн урьдчилгаа`;
      const jl: LedgerLineInput[] = input.lines.map((l) => {
        const e = byId.get(l.employeeId)!;
        return { accountId: st.advanceAccountId!, debit: fmt(l.amount), credit: '0', description: `${e.code} ${e.lastName} ${e.firstName}` };
      });
      jl.push({ accountId: cba.accountId, debit: '0', credit: fmt(total) });
      const entry = await this.journal.createPostedEntry(tx, { companyId, userId, date: input.date, description, source: 'payroll', lines: jl });

      const [adv] = await tx
        .insert(payrollAdvances)
        .values({
          companyId,
          date: input.date,
          year,
          month,
          cashBankAccountId: cba.id,
          description: input.description?.trim() || null,
          status: 'posted',
          journalEntryId: entry.id,
          createdBy: userId,
        })
        .returning();
      await tx.insert(payrollAdvanceLines).values(input.lines.map((l) => ({ companyId, advanceId: adv.id, employeeId: l.employeeId, amount: fmt(l.amount) })));
      await this.runs.recalcAdvances(tx, companyId, year, month, ids);
      return this.detail(tx, companyId, adv);
    });
  }

  cancel(companyId: string, userId: string, id: string, input: CancelPayrollAdvanceInput): Promise<PayrollAdvance> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const [adv] = await tx
        .select()
        .from(payrollAdvances)
        .where(and(eq(payrollAdvances.companyId, companyId), eq(payrollAdvances.id, id)))
        .for('update');
      if (!adv) throw new NotFoundException('Урьдчилгааны олголт олдсонгүй');
      if (adv.status !== 'posted') throw new ConflictException('Зөвхөн олгосон урьдчилгааг цуцлах боломжтой');
      await this.assertNoPostedRun(tx, companyId, adv.year, adv.month);
      const revDate = input.date ?? adv.date;
      if (input.date) assertDate(input.date);
      await this.runs.assertPeriodOpen(tx, companyId, Number(revDate.slice(0, 4)), Number(revDate.slice(5, 7)));
      let reversalEntryId: string | null = null;
      if (adv.journalEntryId) {
        const rev = await this.journal.reverseEntry(tx, {
          companyId,
          userId,
          entryId: adv.journalEntryId,
          date: revDate,
          source: 'payroll',
        });
        reversalEntryId = rev.id;
      }
      const [updated] = await tx
        .update(payrollAdvances)
        .set({ status: 'cancelled', reversalEntryId })
        .where(eq(payrollAdvances.id, id))
        .returning();
      const lines = await tx
        .select({ employeeId: payrollAdvanceLines.employeeId })
        .from(payrollAdvanceLines)
        .where(and(eq(payrollAdvanceLines.companyId, companyId), eq(payrollAdvanceLines.advanceId, id)));
      await this.runs.recalcAdvances(tx, companyId, adv.year, adv.month, lines.map((l) => l.employeeId));
      return this.detail(tx, companyId, updated);
    });
  }

  /** Тухайн сарын run-ийг түгжиж, батлагдсан бол 409 (батлах үйлдэлтэй зэрэгцэх уралдаанаас хамгаална) */
  private async assertNoPostedRun(tx: Tx, companyId: string, year: number, month: number): Promise<void> {
    const runs = await tx
      .select({ status: payrollRuns.status })
      .from(payrollRuns)
      .where(and(eq(payrollRuns.companyId, companyId), eq(payrollRuns.year, year), eq(payrollRuns.month, month), inArray(payrollRuns.status, ['draft', 'posted'])))
      .for('update');
    if (runs.some((r) => r.status === 'posted')) {
      throw new ConflictException(`${year} оны ${month}-р сарын цалин батлагдсан тул урьдчилгаа бүртгэх/цуцлах боломжгүй`);
    }
  }

  private async load(tx: Tx, companyId: string, id: string): Promise<AdvanceRow> {
    const [r] = await tx.select().from(payrollAdvances).where(and(eq(payrollAdvances.companyId, companyId), eq(payrollAdvances.id, id)));
    if (!r) throw new NotFoundException('Урьдчилгааны олголт олдсонгүй');
    return r;
  }

  private async summaries(tx: Tx, companyId: string, rows: AdvanceRow[]): Promise<PayrollAdvanceSummary[]> {
    if (!rows.length) return [];
    const cbas = await tx
      .select({ id: cashBankAccounts.id, name: cashBankAccounts.name, kind: cashBankAccounts.kind })
      .from(cashBankAccounts)
      .where(and(eq(cashBankAccounts.companyId, companyId), inArray(cashBankAccounts.id, [...new Set(rows.map((r) => r.cashBankAccountId))])));
    const cbaById = new Map(cbas.map((c) => [c.id, c]));
    const agg = await tx
      .select({ advanceId: payrollAdvanceLines.advanceId, n: sql<number>`count(*)::int`, total: sql<string>`sum(${payrollAdvanceLines.amount})` })
      .from(payrollAdvanceLines)
      .where(and(eq(payrollAdvanceLines.companyId, companyId), inArray(payrollAdvanceLines.advanceId, rows.map((r) => r.id))))
      .groupBy(payrollAdvanceLines.advanceId);
    const aggById = new Map(agg.map((a) => [a.advanceId, a]));
    return rows.map((r) => ({
      id: r.id,
      date: r.date,
      year: r.year,
      month: r.month,
      status: r.status,
      cashBankAccount: cbaById.get(r.cashBankAccountId)!,
      description: r.description,
      employeeCount: aggById.get(r.id)?.n ?? 0,
      total: fmt(aggById.get(r.id)?.total ?? 0),
      journalEntryId: r.journalEntryId,
      reversalEntryId: r.reversalEntryId,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  private async detail(tx: Tx, companyId: string, r: AdvanceRow): Promise<PayrollAdvance> {
    const [summary] = await this.summaries(tx, companyId, [r]);
    const lines: (LineRow & { code: string; lastName: string; firstName: string })[] = await tx
      .select({
        id: payrollAdvanceLines.id,
        companyId: payrollAdvanceLines.companyId,
        advanceId: payrollAdvanceLines.advanceId,
        employeeId: payrollAdvanceLines.employeeId,
        amount: payrollAdvanceLines.amount,
        code: employees.code,
        lastName: employees.lastName,
        firstName: employees.firstName,
      })
      .from(payrollAdvanceLines)
      .innerJoin(employees, and(eq(employees.companyId, payrollAdvanceLines.companyId), eq(employees.id, payrollAdvanceLines.employeeId)))
      .where(and(eq(payrollAdvanceLines.companyId, companyId), eq(payrollAdvanceLines.advanceId, r.id)))
      .orderBy(employees.code);
    return {
      ...summary,
      lines: lines.map((l) => ({ id: l.id, employeeId: l.employeeId, employeeCode: l.code, employeeName: `${l.lastName} ${l.firstName}`, amount: fmt(l.amount) })),
    };
  }
}
