import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { OrgUnit, OrgUnitInput, OrgUnitKind } from '@sanhuu/shared';
import { and, asc, eq } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { orgUnits } from '../../../db/schema';
import { PG_UNIQUE_VIOLATION, pgErrorCode } from '../../ledger/ledger.common';

type Row = typeof orgUnits.$inferSelect;
const toDto = (r: Row): OrgUnit => ({ id: r.id, kind: r.kind, name: r.name, isActive: r.isActive });
const DUP = 'Ийм нэртэй салбар/хэлтэс бүртгэлтэй байна';

@Injectable()
export class OrgUnitsService {
  constructor(private readonly dbs: DbService) {}

  list(companyId: string, kind?: OrgUnitKind, includeInactive = false): Promise<OrgUnit[]> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const rows = await tx
        .select()
        .from(orgUnits)
        .where(and(eq(orgUnits.companyId, companyId), kind ? eq(orgUnits.kind, kind) : undefined, includeInactive ? undefined : eq(orgUnits.isActive, true)))
        .orderBy(asc(orgUnits.kind), asc(orgUnits.name));
      return rows.map(toDto);
    });
  }

  async create(companyId: string, input: OrgUnitInput): Promise<OrgUnit> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const [row] = await tx.insert(orgUnits).values({ companyId, ...input }).returning();
        return toDto(row);
      });
    } catch (e) {
      if (pgErrorCode(e) === PG_UNIQUE_VIOLATION) throw new ConflictException(DUP);
      throw e;
    }
  }

  /**
   * Нэрээр (том/жижиг үсэг ялгахгүй) хайж, байхгүй бол үүсгэнэ — дуудагчийн transaction дотор (data-import).
   * Идэвхгүй нэгж олдвол null буцаана (дуудагч алдаа гаргана).
   */
  async findOrCreateInTx(tx: Tx, companyId: string, kind: OrgUnitKind, name: string): Promise<string | null> {
    const wanted = name.trim().toLowerCase();
    const rows = await tx
      .select()
      .from(orgUnits)
      .where(and(eq(orgUnits.companyId, companyId), eq(orgUnits.kind, kind)));
    const hit = rows.find((r) => r.name.trim().toLowerCase() === wanted);
    if (hit) return hit.isActive ? hit.id : null;
    const [row] = await tx.insert(orgUnits).values({ companyId, kind, name: name.trim() }).returning();
    return row.id;
  }

  async update(companyId: string, id: string, input: OrgUnitInput): Promise<OrgUnit> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const [cur] = await tx.select().from(orgUnits).where(and(eq(orgUnits.companyId, companyId), eq(orgUnits.id, id)));
        if (!cur) throw new NotFoundException('Салбар/хэлтэс олдсонгүй');
        if (cur.kind !== input.kind) throw new BadRequestException('Салбар/хэлтсийн төрлийг өөрчлөх боломжгүй');
        const [row] = await tx
          .update(orgUnits)
          .set({ name: input.name, isActive: input.isActive, updatedAt: new Date() })
          .where(eq(orgUnits.id, id))
          .returning();
        return toDto(row);
      });
    } catch (e) {
      if (pgErrorCode(e) === PG_UNIQUE_VIOLATION) throw new ConflictException(DUP);
      throw e;
    }
  }
}
