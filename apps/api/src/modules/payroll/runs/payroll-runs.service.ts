import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  type AverageWage,
  type CreatePayrollRunInput,
  type InsuredType,
  type NdshBreakdown,
  type PayrollLine,
  type PayrollLineInput,
  type PayrollParameters,
  type PayrollRun,
  type PayrollRunSummary,
  type Payslip,
  VACATION_AVERAGE_MONTHS,
} from '@sanhuu/shared';
import { and, asc, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { companies, employees, fiscalPeriods, payrollAdvanceLines, payrollAdvances, payrollLines, payrollRuns } from '../../../db/schema';
import { JournalService, type LedgerLineInput } from '../../ledger/journal/journal.service';
import Decimal from 'decimal.js';
import {
  calcAverageWage,
  calcLine,
  d,
  daysWithinSchedule,
  defaultWorkedDays,
  fmt,
  isEligibleInMonth,
  monthEnd,
  sumTotals,
  weekdaysInMonth,
  type AverageWageCalc,
} from '../domain/payroll-calc';
import { InsuredTypesService } from '../parameters/insured-types.service';
import { PayrollParametersService } from '../parameters/parameters.service';
import { PayrollSettingsService } from '../settings/payroll-settings.service';

type RunRow = typeof payrollRuns.$inferSelect;
type LineRow = typeof payrollLines.$inferSelect;
type EmployeeRow = typeof employees.$inferSelect;

const empName = (e: Pick<EmployeeRow, 'lastName' | 'firstName'>): string => `${e.lastName} ${e.firstName}`;
const rateStr = (v: string | number): string => String(Number(v));

interface Ctx {
  parameters: PayrollParameters;
  types: Map<string, InsuredType>;
  defaultAccidentRate: string;
}

const toLine = (l: LineRow): PayrollLine => ({
  id: l.id,
  employeeId: l.employeeId,
  employeeCode: l.employeeCode,
  employeeName: l.employeeName,
  registrationNumber: l.registrationNumber,
  position: l.position,
  baseSalary: l.baseSalary,
  workedDays: l.workedDays,
  earned: l.earned,
  overtime: l.overtime,
  bonus: l.bonus,
  otherAdditions: l.otherAdditions,
  vacationDays: l.vacationDays,
  averageDailyWage: l.averageDailyWage ?? '0.00',
  vacationPay: l.vacationPay ?? '0.00',
  gross: l.gross,
  ndshBase: l.ndshBase,
  insuredTypeCode: l.insuredTypeCode,
  accidentRate: rateStr(l.accidentRate),
  ndshBreakdown: l.ndshBreakdown as NdshBreakdown,
  employeeNdsh: l.employeeNdsh,
  employerNdsh: l.employerNdsh,
  pitBeforeCredit: l.pitBeforeCredit,
  pitCredit: l.pitCredit,
  pit: l.pit,
  advance: l.advance,
  otherDeductions: l.otherDeductions,
  net: l.net,
  note: l.note,
});

@Injectable()
export class PayrollRunsService {
  constructor(
    private readonly dbs: DbService,
    private readonly journal: JournalService,
    private readonly params: PayrollParametersService,
    private readonly insuredTypes: InsuredTypesService,
    private readonly settings: PayrollSettingsService,
  ) {}

  // ───────────── Унших ─────────────

  list(companyId: string): Promise<PayrollRunSummary[]> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const runs = await tx
        .select()
        .from(payrollRuns)
        .where(eq(payrollRuns.companyId, companyId))
        .orderBy(desc(payrollRuns.year), desc(payrollRuns.month), desc(payrollRuns.createdAt));
      if (!runs.length) return [];
      const lines = await tx
        .select()
        .from(payrollLines)
        .where(and(eq(payrollLines.companyId, companyId), inArray(payrollLines.runId, runs.map((r) => r.id))));
      return runs.map((r) => this.summary(r, lines.filter((l) => l.runId === r.id)));
    });
  }

  get(companyId: string, id: string): Promise<PayrollRun> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const run = await this.loadRun(tx, companyId, id);
      return this.detail(tx, run);
    });
  }

  payslip(companyId: string, id: string, employeeId: string): Promise<Payslip> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const run = await this.loadRun(tx, companyId, id);
      const [line] = await tx
        .select()
        .from(payrollLines)
        .where(and(eq(payrollLines.companyId, companyId), eq(payrollLines.runId, id), eq(payrollLines.employeeId, employeeId)));
      if (!line) throw new NotFoundException('Энэ ажилтан тухайн тооцоонд байхгүй байна');
      const [c] = await tx.select({ name: companies.name }).from(companies).where(eq(companies.id, companyId));
      return {
        companyName: c?.name ?? '',
        year: run.year,
        month: run.month,
        status: run.status,
        scheduledDays: run.scheduledDays,
        line: toLine(line),
      };
    });
  }

  // ───────────── Бичих ─────────────

  create(companyId: string, userId: string, input: CreatePayrollRunInput): Promise<PayrollRun> {
    const { year, month } = input;
    return this.dbs.withTenant(companyId, async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`payroll-run:${companyId}:${year}-${month}`}, 0))`);
      const [dup] = await tx
        .select({ id: payrollRuns.id })
        .from(payrollRuns)
        .where(
          and(
            eq(payrollRuns.companyId, companyId),
            eq(payrollRuns.year, year),
            eq(payrollRuns.month, month),
            inArray(payrollRuns.status, ['draft', 'posted']),
          ),
        );
      if (dup) throw new ConflictException(`${year} оны ${month}-р сарын цалингийн тооцоо аль хэдийн үүссэн байна`);

      const scheduledDays = input.scheduledDays ?? weekdaysInMonth(year, month);
      const parameters = await this.params.forDate(monthEnd(year, month), tx);
      const st = await this.settings.ensure(tx, companyId);
      const emps = await this.eligibleEmployees(tx, companyId, year, month);
      const types = await this.resolveTypes(tx, emps, year, month);
      const ctx: Ctx = { parameters, types, defaultAccidentRate: rateStr(st.accidentRate) };

      const [run] = await tx
        .insert(payrollRuns)
        .values({ companyId, year, month, scheduledDays, parameters, insuredTypes: [...types.values()], createdBy: userId })
        .returning();

      const adv = await this.advanceSums(tx, companyId, year, month);
      for (const e of emps) {
        const line = this.newLine(run, e, ctx, adv.get(e.id) ?? '0.00');
        this.assertNet(line.net!, empName(e));
        await tx.insert(payrollLines).values(line);
      }
      return this.detail(tx, run);
    });
  }

  refresh(companyId: string, id: string): Promise<PayrollRun> {
    return this.dbs.withTenant(companyId, async (tx) => {
      let run = await this.lockDraft(tx, companyId, id);
      const parameters = await this.params.forDate(monthEnd(run.year, run.month), tx);
      const st = await this.settings.ensure(tx, companyId);
      const emps = await this.eligibleEmployees(tx, companyId, run.year, run.month);
      const types = await this.resolveTypes(tx, emps, run.year, run.month);
      const ctx: Ctx = { parameters, types, defaultAccidentRate: rateStr(st.accidentRate) };
      [run] = await tx
        .update(payrollRuns)
        .set({ parameters, insuredTypes: [...types.values()], updatedAt: new Date() })
        .where(eq(payrollRuns.id, id))
        .returning();

      const existing = await tx.select().from(payrollLines).where(and(eq(payrollLines.companyId, companyId), eq(payrollLines.runId, id)));
      const byEmp = new Map(existing.map((l) => [l.employeeId, l]));
      const adv = await this.advanceSums(tx, companyId, run.year, run.month);
      const keep = new Set(emps.map((e) => e.id));
      const removed = existing.filter((l) => !keep.has(l.employeeId)).map((l) => l.id);
      if (removed.length) await tx.delete(payrollLines).where(inArray(payrollLines.id, removed));

      for (const e of emps) {
        const old = byEmp.get(e.id);
        if (!old) {
          const line = this.newLine(run, e, ctx, adv.get(e.id) ?? '0.00');
          this.assertNet(line.net!, empName(e));
          await tx.insert(payrollLines).values(line);
          continue;
        }
        const accidentRate = this.accidentOf(e, ctx);
        const vac = await this.vacationInputs(tx, run, e.id, empName(e), e.baseSalary, old.workedDays, old.vacationDays);
        const calc = this.compute(run, parameters, types.get(e.insuredTypeCode)!, accidentRate, {
          baseSalary: e.baseSalary,
          workedDays: old.workedDays,
          ...vac,
          overtime: old.overtime,
          bonus: old.bonus,
          otherAdditions: old.otherAdditions,
          advance: adv.get(e.id) ?? '0.00',
          otherDeductions: old.otherDeductions,
          ndshInsured: e.ndshInsured,
          pitCreditEligible: e.pitCreditEligible,
        });
        this.assertNet(calc.net, empName(e));
        await tx
          .update(payrollLines)
          .set({
            employeeCode: e.code,
            employeeName: empName(e),
            registrationNumber: e.registrationNumber,
            position: e.position,
            ndshInsured: e.ndshInsured,
            pitCreditEligible: e.pitCreditEligible,
            baseSalary: e.baseSalary,
            insuredTypeCode: e.insuredTypeCode,
            accidentRate,
            ...calc,
          })
          .where(eq(payrollLines.id, old.id));
      }
      return this.detail(tx, run);
    });
  }

  updateLine(companyId: string, id: string, lineId: string, input: PayrollLineInput): Promise<PayrollRun> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const run = await this.lockDraft(tx, companyId, id);
      const [line] = await tx
        .select()
        .from(payrollLines)
        .where(and(eq(payrollLines.companyId, companyId), eq(payrollLines.runId, id), eq(payrollLines.id, lineId)));
      if (!line) throw new NotFoundException('Цалингийн мөр олдсонгүй');
      if (d(input.workedDays).gt(run.scheduledDays)) {
        throw new BadRequestException(`${line.employeeName}: ажилласан өдөр ${run.scheduledDays}-аас хэтэрч болохгүй`);
      }
      const vac = await this.vacationInputs(tx, run, line.employeeId, line.employeeName, line.baseSalary, input.workedDays, input.vacationDays);
      const type = (run.insuredTypes as InsuredType[]).find((t) => t.code === line.insuredTypeCode);
      if (!type) throw new BadRequestException(`${line.employeeName}: даатгуулагчийн төрлийн код (${line.insuredTypeCode}) олдсонгүй — тооцоог шинэчилнэ үү`);
      const calc = this.compute(run, run.parameters as PayrollParameters, type, rateStr(line.accidentRate), {
        baseSalary: line.baseSalary,
        workedDays: input.workedDays,
        ...vac,
        overtime: input.overtime,
        bonus: input.bonus,
        otherAdditions: input.otherAdditions,
        advance: (await this.advanceSums(tx, companyId, run.year, run.month, [line.employeeId])).get(line.employeeId) ?? '0.00',
        otherDeductions: input.otherDeductions,
        ndshInsured: line.ndshInsured,
        pitCreditEligible: line.pitCreditEligible,
      });
      this.assertNet(calc.net, line.employeeName);
      await tx
        .update(payrollLines)
        .set({
          workedDays: input.workedDays,
          vacationDays: input.vacationDays,
          overtime: input.overtime,
          bonus: input.bonus,
          otherAdditions: input.otherAdditions,
          otherDeductions: input.otherDeductions,
          note: input.note,
          ...calc,
        })
        .where(eq(payrollLines.id, lineId));
      return this.detail(tx, run);
    });
  }

  remove(companyId: string, id: string): Promise<void> {
    return this.dbs.withTenant(companyId, async (tx) => {
      await this.lockDraft(tx, companyId, id);
      await tx.delete(payrollRuns).where(and(eq(payrollRuns.companyId, companyId), eq(payrollRuns.id, id)));
    });
  }

  post(companyId: string, userId: string, id: string): Promise<PayrollRun> {
    return this.dbs.withTenant(companyId, async (tx) => {
      let run = await this.lockDraft(tx, companyId, id);
      const lines = await tx.select().from(payrollLines).where(and(eq(payrollLines.companyId, companyId), eq(payrollLines.runId, id)));
      if (!lines.length) throw new BadRequestException('Цалингийн тооцоонд ажилтан байхгүй байна');
      for (const l of lines) this.assertNet(l.net, l.employeeName);

      const st = await this.settings.ensure(tx, companyId);
      const required: [string, string | null][] = [
        ['Цалингийн зардлын данс', st.salaryExpenseAccountId],
        ['Ажил олгогчийн НДШ-ийн зардлын данс', st.employerNdshExpenseAccountId],
        ['Цалингийн өглөгийн данс', st.salaryPayableAccountId],
        ['НДШ-ийн өглөгийн данс', st.ndshPayableAccountId],
        ['ХХОАТ-ын өглөгийн данс', st.pitPayableAccountId],
        ['Суутгалын данс', st.deductionAccountId],
      ];
      if (d(sumTotals(lines).advance).gt(0)) required.push(['Урьдчилгааны данс', st.advanceAccountId]);
      const missing = required.filter(([, v]) => !v).map(([n]) => n);
      if (missing.length) throw new BadRequestException(`Цалингийн тохиргоонд данс сонгогдоогүй байна: ${missing.join(', ')}`);

      const t = sumTotals(lines);
      const ndsh = d(t.employeeNdsh).plus(t.employerNdsh);
      const candidates: [string, string, string][] = [
        [st.salaryExpenseAccountId!, t.gross, '0'],
        [st.employerNdshExpenseAccountId!, t.employerNdsh, '0'],
        [st.salaryPayableAccountId!, '0', t.net],
        [st.ndshPayableAccountId!, '0', fmt(ndsh)],
        [st.pitPayableAccountId!, '0', t.pit],
        [st.advanceAccountId ?? '', '0', t.advance],
        [st.deductionAccountId!, '0', t.otherDeductions],
      ];
      // Ижил данс бол нэг мөр болгож нэгтгэнэ (дарааллыг хадгална)
      const merged = new Map<string, { dr: Decimal; cr: Decimal }>();
      for (const [accountId, dr, cr] of candidates) {
        if (!d(dr).gt(0) && !d(cr).gt(0)) continue;
        const m = merged.get(accountId) ?? { dr: d(0), cr: d(0) };
        merged.set(accountId, { dr: m.dr.plus(dr), cr: m.cr.plus(cr) });
      }
      const jl: LedgerLineInput[] = [...merged.entries()].map(([accountId, m]) => ({ accountId, debit: fmt(m.dr), credit: fmt(m.cr) }));

      await this.assertPeriodOpen(tx, companyId, run.year, run.month);
      let journalEntryId: string | null = null;
      if (jl.length) {
        const entry = await this.journal.createPostedEntry(tx, {
          companyId,
          userId,
          date: monthEnd(run.year, run.month),
          description: `${run.year} оны ${run.month}-р сарын цалин`,
          source: 'payroll',
          lines: jl,
        });
        journalEntryId = entry.id;
      }
      [run] = await tx
        .update(payrollRuns)
        .set({ status: 'posted', journalEntryId, postedAt: new Date(), postedBy: userId, updatedAt: new Date() })
        .where(eq(payrollRuns.id, id))
        .returning();
      return this.detail(tx, run);
    });
  }

  cancel(companyId: string, userId: string, id: string): Promise<PayrollRun> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const run = await this.lockRun(tx, companyId, id);
      if (run.status !== 'posted') throw new ConflictException('Зөвхөн батлагдсан цалингийн тооцоог цуцлах боломжтой');
      await this.assertPeriodOpen(tx, companyId, run.year, run.month);
      let reversalEntryId: string | null = null;
      if (run.journalEntryId) {
        const rev = await this.journal.reverseEntry(tx, {
          companyId,
          userId,
          entryId: run.journalEntryId,
          date: monthEnd(run.year, run.month),
          source: 'payroll',
        });
        reversalEntryId = rev.id;
      }
      const [updated] = await tx
        .update(payrollRuns)
        .set({ status: 'cancelled', reversalEntryId, cancelledAt: new Date(), cancelledBy: userId, updatedAt: new Date() })
        .where(eq(payrollRuns.id, id))
        .returning();
      return this.detail(tx, updated);
    });
  }

  // ───────────── Дотоод ─────────────

  private compute(
    run: RunRow,
    p: PayrollParameters,
    type: InsuredType,
    accidentRate: string,
    i: Omit<Parameters<typeof calcLine>[0], 'scheduledDays'>,
  ) {
    return { ...calcLine({ ...i, scheduledDays: run.scheduledDays }, p, type, accidentRate), advance: i.advance };
  }

  /** workedDays + vacationDays шалгаж, vacationDays > 0 үед run-ийн сарын дундаж өдрийн цалинг гаргана */
  private async vacationInputs(
    tx: Tx,
    run: RunRow,
    employeeId: string,
    name: string,
    baseSalary: string,
    workedDays: string,
    vacationDays: string,
  ): Promise<{ vacationDays: string; averageDailyWage: string }> {
    if (!daysWithinSchedule(workedDays, vacationDays, run.scheduledDays)) {
      throw new BadRequestException(`${name}: ажилласан өдөр + амралтын өдөр ${run.scheduledDays}-аас хэтэрч болохгүй`);
    }
    if (!d(vacationDays).gt(0)) return { vacationDays, averageDailyWage: '0.00' };
    const avg = await this.averageFor(tx, run.companyId, employeeId, run.year, run.month, baseSalary, run.scheduledDays);
    return { vacationDays, averageDailyWage: avg.dailyAverage };
  }

  /** Тухайн сарын ӨМНӨХ батлагдсан сүүлийн VACATION_AVERAGE_MONTHS run-ийн мөрөөс дундаж (cancelled/draft оруулахгүй) */
  private async averageFor(
    tx: Tx,
    companyId: string,
    employeeId: string,
    year: number,
    month: number,
    baseSalary: string,
    fallbackDays: number,
  ): Promise<AverageWageCalc> {
    const rows = await tx
      .select({
        year: payrollRuns.year,
        month: payrollRuns.month,
        gross: payrollLines.gross,
        vacationPay: payrollLines.vacationPay,
        workedDays: payrollLines.workedDays,
      })
      .from(payrollLines)
      .innerJoin(payrollRuns, and(eq(payrollRuns.companyId, payrollLines.companyId), eq(payrollRuns.id, payrollLines.runId)))
      .where(
        and(
          eq(payrollLines.companyId, companyId),
          eq(payrollLines.employeeId, employeeId),
          eq(payrollRuns.status, 'posted'),
          or(lt(payrollRuns.year, year), and(eq(payrollRuns.year, year), lt(payrollRuns.month, month))),
        ),
      )
      .orderBy(desc(payrollRuns.year), desc(payrollRuns.month))
      .limit(VACATION_AVERAGE_MONTHS);
    return calcAverageWage(
      rows.map((r) => ({ ...r, vacationPay: r.vacationPay ?? '0' })),
      baseSalary,
      fallbackDays,
      VACATION_AVERAGE_MONTHS,
    );
  }

  async averageWage(companyId: string, employeeId: string, year: number, month: number): Promise<AverageWage> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const [e] = await tx.select().from(employees).where(and(eq(employees.companyId, companyId), eq(employees.id, employeeId)));
      if (!e) throw new NotFoundException('Ажилтан олдсонгүй');
      const [run] = await tx
        .select({ scheduledDays: payrollRuns.scheduledDays })
        .from(payrollRuns)
        .where(and(eq(payrollRuns.companyId, companyId), eq(payrollRuns.year, year), eq(payrollRuns.month, month), inArray(payrollRuns.status, ['draft', 'posted'])));
      const avg = await this.averageFor(tx, companyId, employeeId, year, month, e.baseSalary, run?.scheduledDays ?? weekdaysInMonth(year, month));
      return { employeeId, year, month, ...avg };
    });
  }

  /** Тухайн сарын posted олголтын мөрүүдийн ажилтан тус бүрийн нийлбэр */
  async advanceSums(tx: Tx, companyId: string, year: number, month: number, employeeIds?: string[]): Promise<Map<string, string>> {
    const rows = await tx
      .select({ employeeId: payrollAdvanceLines.employeeId, total: sql<string>`sum(${payrollAdvanceLines.amount})` })
      .from(payrollAdvanceLines)
      .innerJoin(payrollAdvances, and(eq(payrollAdvances.companyId, payrollAdvanceLines.companyId), eq(payrollAdvances.id, payrollAdvanceLines.advanceId)))
      .where(
        and(
          eq(payrollAdvanceLines.companyId, companyId),
          eq(payrollAdvances.year, year),
          eq(payrollAdvances.month, month),
          eq(payrollAdvances.status, 'posted'),
          employeeIds ? inArray(payrollAdvanceLines.employeeId, employeeIds) : undefined,
        ),
      )
      .groupBy(payrollAdvanceLines.employeeId);
    return new Map(rows.map((r) => [r.employeeId, fmt(r.total)]));
  }

  /**
   * Олголт бүртгэх/цуцлахад: тухайн сарын DRAFT run-ийн заасан ажилтнуудын мөрийн advance, net-ийг дахин тооцно
   * (caller-ийн transaction). net сөрөг бол 400. Draft run байхгүй бол юу ч хийхгүй.
   */
  async recalcAdvances(tx: Tx, companyId: string, year: number, month: number, employeeIds: string[]): Promise<void> {
    const [run] = await tx
      .select()
      .from(payrollRuns)
      .where(and(eq(payrollRuns.companyId, companyId), eq(payrollRuns.year, year), eq(payrollRuns.month, month), eq(payrollRuns.status, 'draft')))
      .for('update');
    if (!run || !employeeIds.length) return;
    const sums = await this.advanceSums(tx, companyId, year, month, employeeIds);
    const lines = await tx
      .select()
      .from(payrollLines)
      .where(and(eq(payrollLines.companyId, companyId), eq(payrollLines.runId, run.id), inArray(payrollLines.employeeId, employeeIds)));
    for (const line of lines) {
      const type = (run.insuredTypes as InsuredType[]).find((t) => t.code === line.insuredTypeCode);
      if (!type) throw new BadRequestException(`${line.employeeName}: даатгуулагчийн төрлийн код (${line.insuredTypeCode}) олдсонгүй — тооцоог шинэчилнэ үү`);
      const calc = this.compute(run, run.parameters as PayrollParameters, type, rateStr(line.accidentRate), {
        baseSalary: line.baseSalary,
        workedDays: line.workedDays,
        vacationDays: line.vacationDays,
        averageDailyWage: line.averageDailyWage ?? '0.00',
        overtime: line.overtime,
        bonus: line.bonus,
        otherAdditions: line.otherAdditions,
        advance: sums.get(line.employeeId) ?? '0.00',
        otherDeductions: line.otherDeductions,
        ndshInsured: line.ndshInsured,
        pitCreditEligible: line.pitCreditEligible,
      });
      this.assertNet(calc.net, line.employeeName);
      await tx.update(payrollLines).set(calc).where(eq(payrollLines.id, line.id));
    }
  }

  async assertPeriodOpen(tx: Tx, companyId: string, year: number, month: number): Promise<void> {
    const [fp] = await tx
      .select({ status: fiscalPeriods.status })
      .from(fiscalPeriods)
      .where(and(eq(fiscalPeriods.companyId, companyId), eq(fiscalPeriods.year, year), eq(fiscalPeriods.month, month)));
    if (!fp) throw new ConflictException(`${year} оны ${month}-р сарын тайлант үе бүртгэгдээгүй байна`);
    if (fp.status !== 'open') throw new ConflictException(`${year} оны ${month}-р сарын тайлант үе хаагдсан байна`);
  }

  private assertNet(net: string, name: string): void {
    if (d(net).lt(0)) throw new BadRequestException(`${name}: гарт олгох дүн сөрөг (${net}) байна — суутгал, урьдчилгааг засна уу`);
  }

  private accidentOf(e: EmployeeRow, ctx: Ctx): string {
    return e.accidentRate === null ? ctx.defaultAccidentRate : rateStr(e.accidentRate);
  }

  /** Ажилтан бүрийн даатгуулагчийн төрлийг сарын эцэст хүчинтэйгээр шийднэ; олдохгүй бол 400 */
  private async resolveTypes(tx: Tx, emps: EmployeeRow[], year: number, month: number): Promise<Map<string, InsuredType>> {
    const all = new Map((await this.insuredTypes.listForDate(monthEnd(year, month), tx)).map((t) => [t.code, t]));
    const used = new Map<string, InsuredType>();
    for (const e of emps) {
      const t = all.get(e.insuredTypeCode);
      if (!t) throw new BadRequestException(`${empName(e)}: даатгуулагчийн төрлийн код (${e.insuredTypeCode}) ${year} оны ${month}-р сард хүчинтэй биш байна`);
      used.set(t.code, t);
    }
    return new Map([...used.entries()].sort(([a], [b]) => a.localeCompare(b)));
  }

  private newLine(run: RunRow, e: EmployeeRow, ctx: Ctx, advance: string): typeof payrollLines.$inferInsert {
    const workedDays = defaultWorkedDays(run.year, run.month, run.scheduledDays, e.hireDate, e.terminationDate);
    const accidentRate = this.accidentOf(e, ctx);
    const calc = this.compute(run, ctx.parameters, ctx.types.get(e.insuredTypeCode)!, accidentRate, {
      baseSalary: e.baseSalary,
      workedDays,
      vacationDays: '0',
      averageDailyWage: '0.00',
      overtime: '0.00',
      bonus: '0.00',
      otherAdditions: '0.00',
      advance,
      otherDeductions: '0.00',
      ndshInsured: e.ndshInsured,
      pitCreditEligible: e.pitCreditEligible,
    });
    return {
      companyId: run.companyId,
      runId: run.id,
      employeeId: e.id,
      employeeCode: e.code,
      employeeName: empName(e),
      registrationNumber: e.registrationNumber,
      position: e.position,
      ndshInsured: e.ndshInsured,
      pitCreditEligible: e.pitCreditEligible,
      baseSalary: e.baseSalary,
      insuredTypeCode: e.insuredTypeCode,
      accidentRate,
      workedDays,
      ...calc,
    };
  }

  private async eligibleEmployees(tx: Tx, companyId: string, year: number, month: number): Promise<EmployeeRow[]> {
    const rows = await tx.select().from(employees).where(and(eq(employees.companyId, companyId), eq(employees.isActive, true))).orderBy(asc(employees.code));
    return rows.filter((e) => isEligibleInMonth(e, year, month));
  }

  private async loadRun(tx: Tx, companyId: string, id: string): Promise<RunRow> {
    const [r] = await tx.select().from(payrollRuns).where(and(eq(payrollRuns.companyId, companyId), eq(payrollRuns.id, id)));
    if (!r) throw new NotFoundException('Цалингийн тооцоо олдсонгүй');
    return r;
  }

  private async lockRun(tx: Tx, companyId: string, id: string): Promise<RunRow> {
    const [r] = await tx
      .select()
      .from(payrollRuns)
      .where(and(eq(payrollRuns.companyId, companyId), eq(payrollRuns.id, id)))
      .for('update');
    if (!r) throw new NotFoundException('Цалингийн тооцоо олдсонгүй');
    return r;
  }

  private async lockDraft(tx: Tx, companyId: string, id: string): Promise<RunRow> {
    const r = await this.lockRun(tx, companyId, id);
    if (r.status !== 'draft') throw new ConflictException('Зөвхөн ноорог цалингийн тооцоог өөрчлөх боломжтой');
    return r;
  }

  private summary(r: RunRow, lines: LineRow[]): PayrollRunSummary {
    return {
      id: r.id,
      year: r.year,
      month: r.month,
      status: r.status,
      scheduledDays: r.scheduledDays,
      employeeCount: lines.length,
      totals: sumTotals(lines),
      journalEntryId: r.journalEntryId,
      reversalEntryId: r.reversalEntryId,
      postedAt: r.postedAt ? r.postedAt.toISOString() : null,
    };
  }

  private async detail(tx: Tx, r: RunRow): Promise<PayrollRun> {
    const lines = await tx
      .select()
      .from(payrollLines)
      .where(and(eq(payrollLines.companyId, r.companyId), eq(payrollLines.runId, r.id)))
      .orderBy(asc(payrollLines.employeeCode));
    return {
      ...this.summary(r, lines),
      parameters: r.parameters as PayrollParameters,
      insuredTypes: r.insuredTypes as InsuredType[],
      lines: lines.map(toLine),
    };
  }
}
