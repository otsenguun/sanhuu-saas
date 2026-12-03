import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Employee, EmployeeInput, EmployeeListQuery, Paginated } from '@sanhuu/shared';
import { and, asc, count, eq, ilike, or } from 'drizzle-orm';
import { DbService } from '../../../db/db.service';
import { employees } from '../../../db/schema';
import { PG_UNIQUE_VIOLATION, pgErrorCode } from '../../ledger/ledger.common';
import { escapeLike } from '../../partners/partners.common';

type Row = typeof employees.$inferSelect;

const toDto = (r: Row): Employee => ({
  id: r.id,
  code: r.code,
  lastName: r.lastName,
  firstName: r.firstName,
  registrationNumber: r.registrationNumber,
  position: r.position,
  department: r.department,
  hireDate: r.hireDate,
  terminationDate: r.terminationDate,
  baseSalary: r.baseSalary,
  ndshInsured: r.ndshInsured,
  pitCreditEligible: r.pitCreditEligible,
  bankName: r.bankName,
  bankAccount: r.bankAccount,
  phone: r.phone,
  isActive: r.isActive,
});

@Injectable()
export class EmployeesService {
  constructor(private readonly dbs: DbService) {}

  list(companyId: string, q: EmployeeListQuery): Promise<Paginated<Employee>> {
    const search = q.search?.trim();
    const p = search ? `%${escapeLike(search)}%` : undefined;
    return this.dbs.withTenant(companyId, async (tx) => {
      const where = and(
        eq(employees.companyId, companyId),
        p ? or(ilike(employees.code, p), ilike(employees.lastName, p), ilike(employees.firstName, p), ilike(employees.registrationNumber, p)) : undefined,
        q.isActive ? eq(employees.isActive, q.isActive === 'true') : undefined,
      );
      const [{ total }] = await tx.select({ total: count() }).from(employees).where(where);
      const rows = await tx
        .select()
        .from(employees)
        .where(where)
        .orderBy(asc(employees.code))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize);
      return { items: rows.map(toDto), total, page: q.page, pageSize: q.pageSize };
    });
  }

  get(companyId: string, id: string): Promise<Employee> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const [row] = await tx.select().from(employees).where(and(eq(employees.companyId, companyId), eq(employees.id, id)));
      if (!row) throw new NotFoundException('Ажилтан олдсонгүй');
      return toDto(row);
    });
  }

  async create(companyId: string, input: EmployeeInput): Promise<Employee> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const [row] = await tx.insert(employees).values({ companyId, ...input }).returning();
        return toDto(row);
      });
    } catch (e) {
      this.rethrow(e);
    }
  }

  async update(companyId: string, id: string, input: EmployeeInput): Promise<Employee> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const [row] = await tx
          .update(employees)
          .set({ ...input, updatedAt: new Date() })
          .where(and(eq(employees.companyId, companyId), eq(employees.id, id)))
          .returning();
        if (!row) throw new NotFoundException('Ажилтан олдсонгүй');
        return toDto(row);
      });
    } catch (e) {
      this.rethrow(e);
    }
  }

  private rethrow(e: unknown): never {
    if (pgErrorCode(e) === PG_UNIQUE_VIOLATION) {
      const c = [(e as { constraint?: string }).constraint, (e as { cause?: { constraint?: string } }).cause?.constraint].join(' ');
      throw new ConflictException(
        c.includes('regno') ? 'Ийм регистрийн дугаартай ажилтан бүртгэлтэй байна' : 'Ийм кодтой ажилтан бүртгэлтэй байна',
      );
    }
    throw e;
  }
}
