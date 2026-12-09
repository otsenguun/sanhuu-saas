import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Employee, EmployeeInput, EmployeeListQuery, Paginated } from '@sanhuu/shared';
import { and, asc, count, eq, ilike, or } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { employees, orgUnits } from '../../../db/schema';
import { PG_UNIQUE_VIOLATION, pgErrorCode } from '../../ledger/ledger.common';
import { escapeLike } from '../../partners/partners.common';
import { InsuredTypesService } from '../parameters/insured-types.service';

type Row = typeof employees.$inferSelect;

type Refs = { units: Map<string, { id: string; name: string }>; typeNames: Map<string, string> };
const ref = (refs: Refs, id: string | null) => (id ? (refs.units.get(id) ?? null) : null);

const toDto = (r: Row, refs: Refs): Employee => ({
  id: r.id,
  code: r.code,
  lastName: r.lastName,
  firstName: r.firstName,
  registrationNumber: r.registrationNumber,
  position: r.position,
  branch: ref(refs, r.branchId),
  department: ref(refs, r.departmentId),
  hireDate: r.hireDate,
  terminationDate: r.terminationDate,
  baseSalary: r.baseSalary,
  insuredTypeCode: r.insuredTypeCode,
  insuredTypeName: refs.typeNames.get(r.insuredTypeCode) ?? null,
  accidentRate: r.accidentRate === null ? null : String(Number(r.accidentRate)),
  residency: r.residency,
  taxpayerNumber: r.taxpayerNumber,
  ndshInsured: r.ndshInsured,
  pitCreditEligible: r.pitCreditEligible,
  bankName: r.bankName,
  bankAccount: r.bankAccount,
  phone: r.phone,
  isActive: r.isActive,
});

@Injectable()
export class EmployeesService {
  constructor(
    private readonly dbs: DbService,
    private readonly insuredTypes: InsuredTypesService,
  ) {}

  private async refs(tx: Tx, companyId: string): Promise<Refs> {
    const units = await tx.select({ id: orgUnits.id, name: orgUnits.name }).from(orgUnits).where(eq(orgUnits.companyId, companyId));
    const types = await this.insuredTypes.listForDate(new Date().toISOString().slice(0, 10), tx);
    return { units: new Map(units.map((u) => [u.id, u])), typeNames: new Map(types.map((t) => [t.code, t.name])) };
  }

  /** Код, салбар, хэлтсийг шалгана (хуучин утгаа хадгалж буй идэвхгүй нэгжийг зөвшөөрнө) */
  private async validate(tx: Tx, companyId: string, input: EmployeeInput, current?: Row): Promise<void> {
    if (!(await this.insuredTypes.exists(input.insuredTypeCode, tx))) {
      throw new BadRequestException(`Даатгуулагчийн төрлийн код олдсонгүй: ${input.insuredTypeCode}`);
    }
    const check = async (id: string | null, kind: 'branch' | 'department', label: string, curId: string | null | undefined) => {
      if (!id) return;
      const [u] = await tx.select().from(orgUnits).where(and(eq(orgUnits.companyId, companyId), eq(orgUnits.id, id)));
      if (!u || u.kind !== kind) throw new BadRequestException(`${label} буруу байна`);
      if (!u.isActive && id !== curId) throw new BadRequestException(`${label} идэвхгүй байна`);
    };
    await check(input.branchId, 'branch', 'Салбар', current?.branchId);
    await check(input.departmentId, 'department', 'Хэлтэс', current?.departmentId);
  }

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
      const refs = await this.refs(tx, companyId);
      return { items: rows.map((r) => toDto(r, refs)), total, page: q.page, pageSize: q.pageSize };
    });
  }

  get(companyId: string, id: string): Promise<Employee> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const [row] = await tx.select().from(employees).where(and(eq(employees.companyId, companyId), eq(employees.id, id)));
      if (!row) throw new NotFoundException('Ажилтан олдсонгүй');
      return toDto(row, await this.refs(tx, companyId));
    });
  }

  async create(companyId: string, input: EmployeeInput): Promise<Employee> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const row = await this.insertInTx(tx, companyId, input);
        return toDto(row, await this.refs(tx, companyId));
      });
    } catch (e) {
      this.rethrow(e);
    }
  }

  /** `create`-ийн логик (шалгах + оруулах) — дуудагчийн transaction дотор (data-import). */
  async insertInTx(tx: Tx, companyId: string, input: EmployeeInput): Promise<Row> {
    await this.validate(tx, companyId, input);
    const [row] = await tx.insert(employees).values({ companyId, ...input }).returning();
    return row;
  }

  async update(companyId: string, id: string, input: EmployeeInput): Promise<Employee> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const [cur] = await tx.select().from(employees).where(and(eq(employees.companyId, companyId), eq(employees.id, id)));
        if (!cur) throw new NotFoundException('Ажилтан олдсонгүй');
        await this.validate(tx, companyId, input, cur);
        const [row] = await tx
          .update(employees)
          .set({ ...input, updatedAt: new Date() })
          .where(and(eq(employees.companyId, companyId), eq(employees.id, id)))
          .returning();
        return toDto(row, await this.refs(tx, companyId));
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
