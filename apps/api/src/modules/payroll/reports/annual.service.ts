import { Injectable } from '@nestjs/common';
import type { AnnualPayrollReport } from '@sanhuu/shared';
import { Decimal } from 'decimal.js';
import { sql } from 'drizzle-orm';
import { DbService } from '../../../db/db.service';

const COLS = ['gross', 'employeeNdsh', 'employerNdsh', 'pitBeforeCredit', 'pitCredit', 'pit', 'net'] as const;

/** Жилийн тайлан: батлагдсан (posted) run-ийн мөрүүдийн ажилтан бүрийн нийлбэр */
@Injectable()
export class PayrollAnnualService {
  constructor(private readonly dbs: DbService) {}

  annual(companyId: string, year: number): Promise<AnnualPayrollReport> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const r = await tx.execute(sql`
        select l.employee_id, max(l.employee_code) as code, max(l.employee_name) as name, max(l.registration_number) as regno,
               count(distinct r.id)::int as months,
               sum(l.gross)::text as gross, sum(l.employee_ndsh)::text as employee_ndsh, sum(l.employer_ndsh)::text as employer_ndsh,
               sum(l.pit_before_credit)::text as pit_before_credit, sum(l.pit_credit)::text as pit_credit,
               sum(l.pit)::text as pit, sum(l.net)::text as net
        from payroll.run_lines l join payroll.runs r on r.company_id = l.company_id and r.id = l.run_id
        where l.company_id = ${companyId} and r.year = ${year} and r.status = 'posted'
        group by l.employee_id order by max(l.employee_code)`);
      const rows = (r.rows as Record<string, string | number>[]).map((x) => ({
        employeeId: String(x.employee_id),
        employeeCode: String(x.code),
        employeeName: String(x.name),
        registrationNumber: String(x.regno),
        months: Number(x.months),
        gross: new Decimal(x.gross).toFixed(2),
        employeeNdsh: new Decimal(x.employee_ndsh).toFixed(2),
        employerNdsh: new Decimal(x.employer_ndsh).toFixed(2),
        pitBeforeCredit: new Decimal(x.pit_before_credit).toFixed(2),
        pitCredit: new Decimal(x.pit_credit).toFixed(2),
        pit: new Decimal(x.pit).toFixed(2),
        net: new Decimal(x.net).toFixed(2),
      }));
      const totals = Object.fromEntries(
        COLS.map((c) => [c, rows.reduce((a, x) => a.plus(x[c]), new Decimal(0)).toFixed(2)]),
      ) as AnnualPayrollReport['totals'];
      return { year, rows, totals };
    });
  }
}
