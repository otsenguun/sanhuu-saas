import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { CreatePartnerInput, Paginated, Partner, PartnerQuery, PartnerType, UpdatePartnerInput } from '@sanhuu/shared';
import { and, asc, count, eq, ilike, ne, or, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../db/db.service';
import { partnerCodeSequences, partners } from '../../db/schema';
import { isUuid } from '../../platform/uuid';
import { formatPartnerCode, INVALID_REGNO_MESSAGE, isValidRegNo, normalizeRegNo } from './domain/regno';
import {
  escapeLike,
  normalizeBankAccounts,
  optionalText,
  PG_UNIQUE_VIOLATION,
  type PartnerRow,
  pgError,
  REGNO_UNIQUE_CONSTRAINT,
  toPartnerDto,
} from './partners.common';

@Injectable()
export class PartnersService {
  constructor(private readonly dbs: DbService) {}

  // ---------------------------------------------------------------- queries

  /** search: нэр, регистр, код дээр ILIKE. Нэрээр (том/жижиг үсэг ялгахгүй) эрэмбэлнэ. */
  list(companyId: string, q: PartnerQuery): Promise<Paginated<Partner>> {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 50;
    const search = q.search?.trim();
    const pattern = search ? `%${escapeLike(search)}%` : undefined;

    return this.dbs.withTenant(companyId, async (tx) => {
      const where = and(
        eq(partners.companyId, companyId),
        pattern
          ? or(ilike(partners.name, pattern), ilike(partners.registrationNumber, pattern), ilike(partners.code, pattern))
          : undefined,
        q.type ? eq(partners.type, q.type) : undefined,
        q.role === 'customer' ? eq(partners.isCustomer, true) : undefined,
        q.role === 'supplier' ? eq(partners.isSupplier, true) : undefined,
        q.isActive ? eq(partners.isActive, q.isActive === 'true') : undefined,
      );
      const [{ total }] = await tx.select({ total: count() }).from(partners).where(where);
      const rows = await tx
        .select()
        .from(partners)
        .where(where)
        .orderBy(sql`lower(${partners.name})`, asc(partners.code))
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      return { items: rows.map(toPartnerDto), total, page, pageSize };
    });
  }

  get(companyId: string, id: string): Promise<Partner> {
    return this.dbs.withTenant(companyId, async (tx) => toPartnerDto(await this.findOrFail(tx, companyId, id)));
  }

  // ---------------------------------------------------------------- writes

  async create(companyId: string, input: CreatePartnerInput): Promise<Partner> {
    const regNo = normalizeRegNo(input.registrationNumber);
    assertRegNo(input.type, regNo);
    try {
      return await this.dbs.withTenant(companyId, (tx) => this.createInTx(tx, companyId, input));
    } catch (err) {
      throw mapUniqueViolation(err, regNo);
    }
  }

  /** `create`-ийн логик — дуудагчийн transaction дотор (data-import). `tx` нь `withTenant(companyId, ...)`-аас. */
  async createInTx(tx: Tx, companyId: string, input: CreatePartnerInput): Promise<Partner> {
    const regNo = normalizeRegNo(input.registrationNumber);
    assertRegNo(input.type, regNo);
    await this.assertRegNoFree(tx, companyId, regNo);
    const code = await this.nextCode(tx, companyId);
    const [row] = await tx
      .insert(partners)
      .values({
        companyId,
        code,
        type: input.type,
        name: input.name.trim(),
        registrationNumber: regNo,
        isVatPayer: input.isVatPayer ?? false,
        isCustomer: input.isCustomer ?? true,
        isSupplier: input.isSupplier ?? false,
        bankAccounts: normalizeBankAccounts(input.bankAccounts ?? []),
        phone: optionalText(input.phone) ?? null,
        email: optionalText(input.email) ?? null,
        address: optionalText(input.address) ?? null,
        note: optionalText(input.note) ?? null,
      })
      .returning();
    return toPartnerDto(row);
  }

  /**
   * Илгээсэн талбаруудыг л өөрчилнө. Төрөл/регистрийн аль нэг нь ирсэн ч одоогийн мөртэй нийлүүлсэн
   * үр дүнг (merged) шалгана. Код өөрчлөгдөхгүй.
   */
  async update(companyId: string, id: string, input: UpdatePartnerInput): Promise<Partner> {
    let regNo: string | null = null;
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(partners)
          .where(and(eq(partners.companyId, companyId), eq(partners.id, id)))
          .for('update');
        if (!current) throw notFound();

        const type = input.type ?? current.type;
        regNo =
          input.registrationNumber !== undefined ? normalizeRegNo(input.registrationNumber) : current.registrationNumber;
        assertRegNo(type, regNo);
        if (regNo !== current.registrationNumber) await this.assertRegNoFree(tx, companyId, regNo, id);

        const patch: Partial<typeof partners.$inferInsert> = {};
        if (input.type !== undefined) patch.type = input.type;
        if (input.name !== undefined) patch.name = input.name.trim();
        if (input.registrationNumber !== undefined) patch.registrationNumber = regNo;
        if (input.isVatPayer !== undefined) patch.isVatPayer = input.isVatPayer;
        if (input.isCustomer !== undefined) patch.isCustomer = input.isCustomer;
        if (input.isSupplier !== undefined) patch.isSupplier = input.isSupplier;
        if (input.isActive !== undefined) patch.isActive = input.isActive;
        if (input.bankAccounts !== undefined) patch.bankAccounts = normalizeBankAccounts(input.bankAccounts);
        if (input.phone !== undefined) patch.phone = optionalText(input.phone);
        if (input.email !== undefined) patch.email = optionalText(input.email);
        if (input.address !== undefined) patch.address = optionalText(input.address);
        if (input.note !== undefined) patch.note = optionalText(input.note);
        if (Object.keys(patch).length === 0) return toPartnerDto(current);

        const [row] = await tx
          .update(partners)
          .set({ ...patch, updatedAt: new Date() })
          .where(and(eq(partners.companyId, companyId), eq(partners.id, id)))
          .returning();
        return toPartnerDto(row);
      });
    } catch (err) {
      throw mapUniqueViolation(err, regNo);
    }
  }

  // ---------------------------------------------------------------- reuse (бусад модуль)

  /**
   * Бусад модуль (treasury, ledger) өөрийн transaction дотор харилцагчийг ашиглахын өмнө дуудна:
   * тухайн компанид байгаа + идэвхтэй эсэхийг шалгаж, мөрийг буцаана (үгүй бол 400).
   * Мөрийг FOR SHARE-ээр түгжинэ — transaction дуустал идэвхгүй болгох/засахыг хүлээлгэнэ.
   * `tx` нь `DbService.withTenant(companyId, ...)`-аас ирсэн байх ёстой.
   */
  async assertUsablePartner(tx: Tx, companyId: string, partnerId: string): Promise<PartnerRow> {
    if (!isUuid(partnerId)) throw new BadRequestException('Харилцагч олдсонгүй');
    const [row] = await tx
      .select()
      .from(partners)
      .where(and(eq(partners.companyId, companyId), eq(partners.id, partnerId)))
      .for('share');
    if (!row) throw new BadRequestException('Харилцагч олдсонгүй');
    if (!row.isActive) throw new BadRequestException(`Харилцагч (${row.code} ${row.name}) идэвхгүй байна`);
    return row;
  }

  // ---------------------------------------------------------------- helpers

  private async findOrFail(tx: Tx, companyId: string, id: string): Promise<PartnerRow> {
    const [row] = await tx
      .select()
      .from(partners)
      .where(and(eq(partners.companyId, companyId), eq(partners.id, id)));
    if (!row) throw notFound();
    return row;
  }

  /** Ижил компанид ижил регистртэй харилцагч байвал 409 (null регистр давхардаж болно) */
  private async assertRegNoFree(tx: Tx, companyId: string, regNo: string | null, exceptId?: string): Promise<void> {
    if (regNo === null) return;
    const [dup] = await tx
      .select({ code: partners.code, name: partners.name })
      .from(partners)
      .where(
        and(
          eq(partners.companyId, companyId),
          eq(partners.registrationNumber, regNo),
          exceptId ? ne(partners.id, exceptId) : undefined,
        ),
      );
    if (dup) throw duplicateRegNo(regNo, `${dup.code} ${dup.name}`);
  }

  /** Завсаргүй код: тоолуурын мөрийг SELECT ... FOR UPDATE-ээр түгжинэ; transaction буцвал дугаар ч буцна */
  private async nextCode(tx: Tx, companyId: string): Promise<string> {
    await tx.insert(partnerCodeSequences).values({ companyId, lastNumber: 0 }).onConflictDoNothing();
    const [seq] = await tx
      .select({ lastNumber: partnerCodeSequences.lastNumber })
      .from(partnerCodeSequences)
      .where(eq(partnerCodeSequences.companyId, companyId))
      .for('update');
    const next = seq.lastNumber + 1;
    await tx
      .update(partnerCodeSequences)
      .set({ lastNumber: next })
      .where(eq(partnerCodeSequences.companyId, companyId));
    return formatPartnerCode(next);
  }
}

function assertRegNo(type: PartnerType, regNo: string | null): void {
  if (!isValidRegNo(type, regNo)) throw new BadRequestException([`registrationNumber: ${INVALID_REGNO_MESSAGE}`]);
}

const notFound = () => new NotFoundException('Харилцагч олдсонгүй');

function duplicateRegNo(regNo: string | null, existing?: string): ConflictException {
  const who = existing ? ` (${existing})` : '';
  return new ConflictException(`${regNo ?? ''} регистрийн дугаартай харилцагч аль хэдийн бүртгэгдсэн байна${who}`);
}

/** Зэрэг үүсгэх үед unique constraint зөрчигдвөл (pre-check-ийг давсан) 409 болгоно */
function mapUniqueViolation(err: unknown, regNo: string | null): unknown {
  const { code, constraint } = pgError(err);
  if (code === PG_UNIQUE_VIOLATION && constraint === REGNO_UNIQUE_CONSTRAINT) return duplicateRegNo(regNo);
  return err;
}
