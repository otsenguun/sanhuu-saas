import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateTransactionTemplateInput, TransactionTemplate, UpdateTransactionTemplateInput } from '@sanhuu/shared';
import { and, asc, eq } from 'drizzle-orm';
import { DbService } from '../../../db/db.service';
import { accounts, transactionTemplates } from '../../../db/schema';
import { PG_UNIQUE_VIOLATION, pgErrorCode } from '../../ledger/ledger.common';
import { assertCounterAccount, toTemplateDto } from '../treasury.common';

@Injectable()
export class TemplatesService {
  constructor(private readonly dbs: DbService) {}

  list(companyId: string): Promise<TransactionTemplate[]> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const rows = await tx
        .select({ t: transactionTemplates, code: accounts.code, name: accounts.name })
        .from(transactionTemplates)
        .innerJoin(accounts, and(eq(accounts.id, transactionTemplates.counterAccountId), eq(accounts.companyId, companyId)))
        .where(eq(transactionTemplates.companyId, companyId))
        .orderBy(asc(transactionTemplates.direction), asc(transactionTemplates.code));
      return rows.map((r) => toTemplateDto(r.t, r));
    });
  }

  async create(companyId: string, input: CreateTransactionTemplateInput): Promise<TransactionTemplate> {
    const code = input.code.trim();
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const [dup] = await tx
          .select({ id: transactionTemplates.id })
          .from(transactionTemplates)
          .where(and(eq(transactionTemplates.companyId, companyId), eq(transactionTemplates.code, code)));
        if (dup) throw this.duplicateCode(code);
        const account = await assertCounterAccount(tx, companyId, input.counterAccountId);
        const [row] = await tx
          .insert(transactionTemplates)
          .values({
            companyId,
            code,
            name: input.name.trim(),
            direction: input.direction,
            counterAccountId: account.id,
            requiresPartner: input.requiresPartner ?? false,
          })
          .returning();
        return toTemplateDto(row, account);
      });
    } catch (err) {
      if (pgErrorCode(err) === PG_UNIQUE_VIOLATION) throw this.duplicateCode(code);
      throw err;
    }
  }

  update(companyId: string, id: string, input: UpdateTransactionTemplateInput): Promise<TransactionTemplate> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const [current] = await tx
        .select()
        .from(transactionTemplates)
        .where(and(eq(transactionTemplates.companyId, companyId), eq(transactionTemplates.id, id)))
        .for('update');
      if (!current) throw new NotFoundException('Гүйлгээний загвар олдсонгүй');

      const patch: Partial<typeof transactionTemplates.$inferInsert> = { updatedAt: new Date() };
      if (input.name !== undefined) patch.name = input.name.trim();
      if (input.requiresPartner !== undefined) patch.requiresPartner = input.requiresPartner;
      if (input.isActive !== undefined) patch.isActive = input.isActive;
      if (input.counterAccountId !== undefined && input.counterAccountId !== current.counterAccountId) {
        patch.counterAccountId = (await assertCounterAccount(tx, companyId, input.counterAccountId)).id;
      }
      const [row] = await tx
        .update(transactionTemplates)
        .set(patch)
        .where(and(eq(transactionTemplates.companyId, companyId), eq(transactionTemplates.id, id)))
        .returning();
      const [account] = await tx
        .select({ code: accounts.code, name: accounts.name })
        .from(accounts)
        .where(and(eq(accounts.companyId, companyId), eq(accounts.id, row.counterAccountId)));
      return toTemplateDto(row, account);
    });
  }

  private duplicateCode(code: string) {
    return new ConflictException(`"${code}" кодтой гүйлгээний загвар аль хэдийн бүртгэгдсэн байна`);
  }
}
