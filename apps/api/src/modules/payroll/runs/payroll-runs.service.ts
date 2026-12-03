import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  CreatePayrollRunInput,
  PayrollLine,
  PayrollLineInput,
  PayrollParameters,
  PayrollRun,
  PayrollRunSummary,
  Payslip,
} from '@sanhuu/shared';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { companies, employees, fiscalPeriods, payrollLines, payrollRuns } from '../../../db/schema';
import { JournalService, type LedgerLineInput } from '../../ledger/journal/journal.service';
import {
  calcLine,
  d,
  defaultWorkedDays,
  fmt,
  isEligibleInMonth,
  monthEnd,
  sumTotals,
  weekdaysInMonth,
} from '../domain/payroll-calc';
import { PayrollParametersService } from '../parameters/parameters.service';
import { PayrollSettingsService } from '../settings/payroll-settings.service';

type RunRow = typeof payrollRuns.$inferSelect;
type LineRow = typeof payrollLines.$inferSelect;
type EmployeeRow = typeof employees.$inferSelect;

const empName = (e: Pick<EmployeeRow, 'lastName' | 'firstName'>): string => `${e.lastName} ${e.firstName}`;
const rateStr = (v: string | number): string => String(Number(v));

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
  gross: l.gross,
  ndshBase: l.ndshBase,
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
      const employerRate = rateStr(st.employerNdshRate ?? parameters.employerNdshRate);

      const [run] = await tx
        .insert(payrollRuns)
        .values({ companyId, year, month, scheduledDays, parameters, employerNdshRate: employerRate, createdBy: userId })
        .returning();

      const emps = await this.eligibleEmployees(tx, companyId, year, month);
      for (const e of emps) {
        await tx.insert(payrollLines).values(this.newLine(run, e, parameters, employerRate));
      }
      return this.detail(tx, run);
    });
  }

  refresh(companyId: string, id: string): Promise<PayrollRun> {
    return this.dbs.withTenant(companyId, async (tx) => {
      let run = await this.lockDraft(tx, companyId, id);
      const parameters = await this.params.forDate(monthEnd(run.year, run.month), tx);
      const st = await this.settings.ensure(tx, companyId);
      const employerRate = rateStr(st.employerNdshRate ?? parameters.employerNdshRate);
      [run] = await tx
        .update(payrollRuns)
        .set({ parameters, employerNdshRate: employerRate, updatedAt: new Date() })
        .where(eq(payrollRuns.id, id))
        .returning();

      const emps = await this.eligibleEmployees(tx, companyId, run.year, run.month);
      const existing = await tx.select().from(payrollLines).where(and(eq(payrollLines.companyId, companyId), eq(payrollLines.runId, id)));
      const byEmp = new Map(existing.map((l) => [l.employeeId, l]));
      const keep = new Set(emps.map((e) => e.id));
      const removed = existing.filter((l) => !keep.has(l.employeeId)).map((l) => l.id);
      if (removed.length) await tx.delete(payrollLines).where(inArray(payrollLines.id, removed));

      for (const e of emps) {
        const old = byEmp.get(e.id);
        if (!old) {
          await tx.insert(payrollLines).values(this.newLine(run, e, parameters, employerRate));
          continue;
        }
        const calc = this.compute(run, parameters, employerRate, {
          baseSalary: e.baseSalary,
          workedDays: old.workedDays,
          overtime: old.overtime,
          bonus: old.bonus,
          otherAdditions: old.otherAdditions,
          advance: old.advance,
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
      const calc = this.compute(run, run.parameters as PayrollParameters, rateStr(run.employerNdshRate), {
        baseSalary: line.baseSalary,
        workedDays: input.workedDays,
        overtime: input.overtime,
        bonus: input.bonus,
        otherAdditions: input.otherAdditions,
        advance: input.advance,
        otherDeductions: input.otherDeductions,
        ndshInsured: line.ndshInsured,
        pitCreditEligible: line.pitCreditEligible,
      });
      this.assertNet(calc.net, line.employeeName);
      await tx
        .update(payrollLines)
        .set({
          workedDays: input.workedDays,
          overtime: input.overtime,
          bonus: input.bonus,
          otherAdditions: input.otherAdditions,
          advance: input.advance,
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
      const missing = required.filter(([, v]) => !v).map(([n]) => n);
      if (missing.length) throw new BadRequestException(`Цалингийн тохиргоонд данс сонгогдоогүй байна: ${missing.join(', ')}`);

      const t = sumTotals(lines);
      const ndsh = d(t.employeeNdsh).plus(t.employerNdsh);
      const ded = d(t.advance).plus(t.otherDeductions);
      const candidates: [string, string, string][] = [
        [st.salaryExpenseAccountId!, t.gross, '0'],
        [st.employerNdshExpenseAccountId!, t.employerNdsh, '0'],
        [st.salaryPayableAccountId!, '0', t.net],
        [st.ndshPayableAccountId!, '0', fmt(ndsh)],
        [st.pitPayableAccountId!, '0', t.pit],
        [st.deductionAccountId!, '0', fmt(ded)],
      ];
      const jl: LedgerLineInput[] = candidates
        .filter(([, dr, cr]) => d(dr).gt(0) || d(cr).gt(0))
        .map(([accountId, dr, cr]) => ({ accountId, debit: fmt(dr), credit: fmt(cr) }));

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
    employerRate: string,
    i: Omit<Parameters<typeof calcLine>[0], 'scheduledDays'>,
  ) {
    return calcLine({ ...i, scheduledDays: run.scheduledDays }, p, employerRate);
  }

  private async assertPeriodOpen(tx: Tx, companyId: string, year: number, month: number): Promise<void> {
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

  private newLine(run: RunRow, e: EmployeeRow, p: PayrollParameters, employerRate: string): typeof payrollLines.$inferInsert {
    const workedDays = defaultWorkedDays(run.year, run.month, run.scheduledDays, e.hireDate, e.terminationDate);
    const { net, ...calc } = this.compute(run, p, employerRate, {
      baseSalary: e.baseSalary,
      workedDays,
      overtime: '0.00',
      bonus: '0.00',
      otherAdditions: '0.00',
      advance: '0.00',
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
      workedDays,
      net,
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
      employerNdshRate: rateStr(r.employerNdshRate),
      lines: lines.map(toLine),
    };
  }
}
