import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Account, CreateAccountInput, UpdateAccountInput } from '@sanhuu/shared';
import { and, asc, eq } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { accounts, journalLines, settlements } from '../../../db/schema';
import { defaultNormalBalance } from '../domain/chart';
import { type AccountRow, PG_UNIQUE_VIOLATION, pgErrorCode, toAccountDto } from '../ledger.common';

@Injectable()
export class AccountsService {
  constructor(private readonly dbs: DbService) {}

  list(companyId: string): Promise<Account[]> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const rows = await tx.select().from(accounts).where(eq(accounts.companyId, companyId)).orderBy(asc(accounts.code));
      return rows.map(toAccountDto);
    });
  }

  async create(companyId: string, input: CreateAccountInput): Promise<Account> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const [dup] = await tx
          .select({ id: accounts.id })
          .from(accounts)
          .where(and(eq(accounts.companyId, companyId), eq(accounts.code, input.code)));
        if (dup) throw this.duplicateCode(input.code);

        if (input.parentId) {
          const parent = await this.findParent(tx, companyId, input.parentId);
          this.assertValidParent(parent, input.type);
        }

        this.assertPartnerLedgerAllowed(input.partnerLedger, input.type, input.isGroup ?? false);
        this.assertCurrencyAllowed(input.currency, input.type, input.isGroup ?? false);
        const [row] = await tx
          .insert(accounts)
          .values({
            companyId,
            code: input.code,
            name: input.name.trim(),
            type: input.type,
            normalBalance: input.normalBalance ?? defaultNormalBalance(input.type),
            parentId: input.parentId ?? null,
            isGroup: input.isGroup ?? false,
            partnerLedger: input.partnerLedger ?? null,
            currency: input.currency ?? null,
          })
          .returning();
        return toAccountDto(row);
      });
    } catch (err) {
      if (pgErrorCode(err) === PG_UNIQUE_VIOLATION) throw this.duplicateCode(input.code);
      throw err;
    }
  }

  /** Төрөл, код, бүлэг эсэхийг өөрчлөхгүй. Нэр, идэвх, эцэг дансыг өөрчилнө. */
  update(companyId: string, id: string, input: UpdateAccountInput): Promise<Account> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const [current] = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.companyId, companyId), eq(accounts.id, id)))
        .for('update');
      if (!current) throw new NotFoundException('Данс олдсонгүй');

      const patch: Partial<typeof accounts.$inferInsert> = {};
      if (input.name !== undefined) patch.name = input.name.trim();
      if (input.isActive !== undefined) patch.isActive = input.isActive;
      if (input.partnerLedger !== undefined && input.partnerLedger !== current.partnerLedger) {
        this.assertPartnerLedgerAllowed(input.partnerLedger, current.type, current.isGroup);
        if (input.partnerLedger === null) {
          const [used] = await tx
            .select({ id: settlements.id })
            .from(settlements)
            .where(and(eq(settlements.companyId, companyId), eq(settlements.accountId, id)))
            .limit(1);
          if (used) {
            throw new ConflictException('Энэ дансанд тулгалт хийгдсэн тул тооцооны тэмдгийг авах боломжгүй — эхлээд тулгалтуудыг устгана уу');
          }
        }
        patch.partnerLedger = input.partnerLedger;
      }
      if (input.currency !== undefined && input.currency !== current.currency) {
        this.assertCurrencyAllowed(input.currency, current.type, current.isGroup);
        const [used] = await tx
          .select({ id: journalLines.id })
          .from(journalLines)
          .where(and(eq(journalLines.companyId, companyId), eq(journalLines.accountId, id)))
          .limit(1);
        if (used) {
          throw new ConflictException('Энэ дансанд гүйлгээ бичигдсэн тул валютыг өөрчлөх боломжгүй — шинэ данс нээнэ үү');
        }
        patch.currency = input.currency;
      }
      if (input.parentId !== undefined && input.parentId !== current.parentId) {
        if (input.parentId !== null) {
          if (input.parentId === id) throw new BadRequestException('Данс өөрийгөө эцэг данс болгох боломжгүй');
          const parent = await this.findParent(tx, companyId, input.parentId);
          this.assertValidParent(parent, current.type);
          await this.assertNotDescendant(tx, companyId, id, parent);
        }
        patch.parentId = input.parentId;
      }
      if (Object.keys(patch).length === 0) return toAccountDto(current);

      const [row] = await tx
        .update(accounts)
        .set({ ...patch, updatedAt: new Date() })
        .where(and(eq(accounts.companyId, companyId), eq(accounts.id, id)))
        .returning();
      return toAccountDto(row);
    });
  }

  /** Тооцооны тэмдэг зөвхөн бүлэг биш хөрөнгө/өр төлбөрийн дансанд */
  private assertPartnerLedgerAllowed(value: Account['partnerLedger'] | undefined, type: AccountRow['type'], isGroup: boolean): void {
    if (!value) return;
    if (isGroup) throw new BadRequestException('Бүлэг дансанд тооцооны тэмдэг тавих боломжгүй');
    if (type !== 'asset' && type !== 'liability') {
      throw new BadRequestException('Тооцооны тэмдэг зөвхөн хөрөнгө эсвэл өр төлбөрийн дансанд тавигдана');
    }
  }

  /** Валют зөвхөн бүлэг биш хөрөнгө/өр төлбөрийн (мөнгөн, тооцооны) дансанд */
  private assertCurrencyAllowed(value: string | null | undefined, type: AccountRow['type'], isGroup: boolean): void {
    if (!value) return;
    if (isGroup) throw new BadRequestException('Бүлэг дансанд валют тохируулах боломжгүй');
    if (type !== 'asset' && type !== 'liability') {
      throw new BadRequestException('Валют зөвхөн хөрөнгө эсвэл өр төлбөрийн дансанд тохируулагдана');
    }
  }

  private duplicateCode(code: string) {
    return new ConflictException(`${code} кодтой данс аль хэдийн бүртгэгдсэн байна`);
  }

  private async findParent(tx: Tx, companyId: string, parentId: string): Promise<AccountRow> {
    const [parent] = await tx
      .select()
      .from(accounts)
      .where(and(eq(accounts.companyId, companyId), eq(accounts.id, parentId)));
    if (!parent) throw new BadRequestException('Эцэг данс олдсонгүй');
    return parent;
  }

  private assertValidParent(parent: AccountRow, type: AccountRow['type']): void {
    if (!parent.isGroup) {
      throw new BadRequestException(`Эцэг данс (${parent.code} ${parent.name}) бүлэг данс байх ёстой`);
    }
    if (parent.type !== type) {
      throw new BadRequestException(`Эцэг данс (${parent.code} ${parent.name}) ижил төрлийн байх ёстой`);
    }
  }

  /** Шинэ эцэг нь энэ дансны үр удам биш эсэх (мод дотор давталт үүсгэхгүй) */
  private async assertNotDescendant(tx: Tx, companyId: string, id: string, newParent: AccountRow): Promise<void> {
    const all = await tx
      .select({ id: accounts.id, parentId: accounts.parentId })
      .from(accounts)
      .where(eq(accounts.companyId, companyId));
    const parentOf = new Map(all.map((a) => [a.id, a.parentId]));
    let cursor: string | null = newParent.id;
    for (let guard = 0; cursor && guard <= all.length; guard++) {
      if (cursor === id) throw new BadRequestException('Дансыг өөрийн дэд данс руу зөөх боломжгүй');
      cursor = parentOf.get(cursor) ?? null;
    }
  }
}
