import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  CashBankAccount,
  CashBook,
  CashBookLine,
  CreateCashBankAccountInput,
  UpdateCashBankAccountInput,
} from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, asc, eq, gte, inArray, lt, lte, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { DbService, type Tx } from '../../../db/db.service';
import {
  accounts,
  cashBankAccounts,
  cashDocuments,
  journalEntries,
  journalLines,
  partners,
  transactionTemplates,
} from '../../../db/schema';
import { withRunningBalance } from '../../ledger/domain/general-ledger';
import { assertDateRange, BOOKED_STATUSES, PG_UNIQUE_VIOLATION, pgErrorCode } from '../../ledger/ledger.common';
import { glBalances, toCashBankAccountDto } from '../treasury.common';

@Injectable()
export class CashBankAccountsService {
  constructor(private readonly dbs: DbService) {}

  list(companyId: string): Promise<CashBankAccount[]> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const rows = await tx
        .select({ cba: cashBankAccounts, code: accounts.code, name: accounts.name, currency: accounts.currency })
        .from(cashBankAccounts)
        .innerJoin(accounts, and(eq(accounts.id, cashBankAccounts.accountId), eq(accounts.companyId, companyId)))
        .where(eq(cashBankAccounts.companyId, companyId))
        .orderBy(asc(cashBankAccounts.kind), asc(accounts.code), asc(cashBankAccounts.name));
      const balances = await glBalances(
        tx,
        companyId,
        rows.map((r) => r.cba.accountId),
        { today: true },
      );
      return rows.map((r) => toCashBankAccountDto(r.cba, r, balances.get(r.cba.accountId)!));
    });
  }

  async create(companyId: string, input: CreateCashBankAccountInput): Promise<CashBankAccount> {
    try {
      return await this.dbs.withTenant(companyId, async (tx) => {
        const [a] = await tx
          .select()
          .from(accounts)
          .where(and(eq(accounts.companyId, companyId), eq(accounts.id, input.accountId)));
        if (!a) throw new BadRequestException('Данс олдсонгүй');
        if (a.isGroup) throw new BadRequestException(`${a.code} ${a.name} нь бүлэг данс — касс/харилцахыг бүлэг биш дансанд холбоно`);
        if (!a.isActive) throw new BadRequestException(`${a.code} ${a.name} данс идэвхгүй байна`);
        if (a.type !== 'asset') throw new BadRequestException(`${a.code} ${a.name} нь хөрөнгийн данс биш байна`);

        const [linked] = await tx
          .select({ name: cashBankAccounts.name })
          .from(cashBankAccounts)
          .where(and(eq(cashBankAccounts.companyId, companyId), eq(cashBankAccounts.accountId, a.id)));
        if (linked) throw this.alreadyLinked(a.code, linked.name);
        const [usedByTemplate] = await tx
          .select({ code: transactionTemplates.code, name: transactionTemplates.name })
          .from(transactionTemplates)
          .where(and(eq(transactionTemplates.companyId, companyId), eq(transactionTemplates.counterAccountId, a.id)));
        if (usedByTemplate) {
          throw new BadRequestException(
            `${a.code} данс "${usedByTemplate.code} ${usedByTemplate.name}" гүйлгээний загварт харьцсан данс болсон байна`,
          );
        }

        const [row] = await tx
          .insert(cashBankAccounts)
          .values({
            companyId,
            kind: input.kind,
            name: input.name.trim(),
            accountId: a.id,
            bankName: input.bankName?.trim() || null,
            bankAccountNumber: input.bankAccountNumber?.trim() || null,
          })
          .returning();
        const balance = (await glBalances(tx, companyId, [a.id], { today: true })).get(a.id)!;
        return toCashBankAccountDto(row, a, balance);
      });
    } catch (err) {
      if (pgErrorCode(err) === PG_UNIQUE_VIOLATION) throw this.alreadyLinked();
      throw err;
    }
  }

  update(companyId: string, id: string, input: UpdateCashBankAccountInput): Promise<CashBankAccount> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const current = await this.find(tx, companyId, id);
      const patch: Partial<typeof cashBankAccounts.$inferInsert> = { updatedAt: new Date() };
      if (input.name !== undefined) patch.name = input.name.trim();
      if (input.bankName !== undefined) patch.bankName = input.bankName?.trim() || null;
      if (input.bankAccountNumber !== undefined) patch.bankAccountNumber = input.bankAccountNumber?.trim() || null;
      if (input.isActive !== undefined) patch.isActive = input.isActive;
      const [row] = await tx
        .update(cashBankAccounts)
        .set(patch)
        .where(and(eq(cashBankAccounts.companyId, companyId), eq(cashBankAccounts.id, id)))
        .returning();
      const balance = (await glBalances(tx, companyId, [row.accountId], { today: true })).get(row.accountId)!;
      return toCashBankAccountDto(row, current.account, balance);
    });
  }

  /**
   * Кассын / харилцахын дэвтэр: холбогдсон ЕД дансны posted + reversed мөрүүд (ноорог орохгүй).
   * Орлого = Дт, зарлага = Кт, үлдэгдэл = эхний үлдэгдэл + Дт − Кт. Мөнгөн баримтаас үүссэн (эсвэл цуцлалтын сторно)
   * бичилтэд баримтын дугаарыг холбоно. Харилцагч: баримтынх, эс бөгөөс мөрийнх.
   */
  book(companyId: string, id: string, from: string, to: string): Promise<CashBook> {
    assertDateRange(from, to);
    return this.dbs.withTenant(companyId, async (tx) => {
      const { row, account } = await this.find(tx, companyId, id);
      const accountId = row.accountId;
      const entryJoin = and(eq(journalEntries.id, journalLines.entryId), eq(journalEntries.companyId, companyId));
      const scope = and(
        eq(journalLines.companyId, companyId),
        eq(journalLines.accountId, accountId),
        inArray(journalEntries.status, [...BOOKED_STATUSES]),
      );

      const [opening] = await tx
        .select({ net: sql<string>`coalesce(sum(${journalLines.debit} - ${journalLines.credit}), 0)` })
        .from(journalLines)
        .innerJoin(journalEntries, entryJoin)
        .where(and(scope, lt(journalEntries.date, from)));
      const openingBalance = new Decimal(opening.net);

      const linePartner = alias(partners, 'line_partner');
      const docPartner = alias(partners, 'doc_partner');
      const movements = await tx
        .select({
          date: journalEntries.date,
          entryId: journalEntries.id,
          entryNumber: journalEntries.number,
          documentId: cashDocuments.id,
          documentNumber: cashDocuments.number,
          description: sql<string>`coalesce(${journalLines.description}, ${journalEntries.description})`,
          partnerName: sql<string | null>`coalesce(${docPartner.name}, ${linePartner.name})`,
          debit: journalLines.debit,
          credit: journalLines.credit,
        })
        .from(journalLines)
        .innerJoin(journalEntries, entryJoin)
        .leftJoin(
          cashDocuments,
          and(
            eq(cashDocuments.companyId, companyId),
            or(eq(cashDocuments.journalEntryId, journalEntries.id), eq(cashDocuments.reversalEntryId, journalEntries.id)),
          ),
        )
        .leftJoin(docPartner, and(eq(docPartner.id, cashDocuments.partnerId), eq(docPartner.companyId, companyId)))
        .leftJoin(linePartner, and(eq(linePartner.id, journalLines.partnerId), eq(linePartner.companyId, companyId)))
        .where(and(scope, gte(journalEntries.date, from), lte(journalEntries.date, to)))
        .orderBy(asc(journalEntries.date), asc(journalEntries.number), asc(journalLines.lineNo));

      const { lines: running, closingBalance } = withRunningBalance('debit', openingBalance, movements);
      const lines: CashBookLine[] = running.map((m) => ({
        date: m.date,
        entryId: m.entryId,
        entryNumber: m.entryNumber ?? '',
        documentId: m.documentId ?? null,
        documentNumber: m.documentNumber ?? null,
        description: m.description,
        partnerName: m.partnerName ?? null,
        receipt: m.debit,
        payment: m.credit,
        balance: m.balance,
      }));
      const totalReceipt = lines.reduce((a, l) => a.plus(l.receipt), new Decimal(0));
      const totalPayment = lines.reduce((a, l) => a.plus(l.payment), new Decimal(0));
      const balanceToday = (await glBalances(tx, companyId, [accountId], { today: true })).get(accountId)!;

      return {
        account: toCashBankAccountDto(row, account, balanceToday),
        from,
        to,
        openingBalance: openingBalance.toFixed(2),
        lines,
        totalReceipt: totalReceipt.toFixed(2),
        totalPayment: totalPayment.toFixed(2),
        closingBalance,
      };
    });
  }

  private async find(tx: Tx, companyId: string, id: string) {
    const [r] = await tx
      .select({ row: cashBankAccounts, code: accounts.code, name: accounts.name })
      .from(cashBankAccounts)
      .innerJoin(accounts, and(eq(accounts.id, cashBankAccounts.accountId), eq(accounts.companyId, companyId)))
      .where(and(eq(cashBankAccounts.companyId, companyId), eq(cashBankAccounts.id, id)));
    if (!r) throw new NotFoundException('Касс/харилцах данс олдсонгүй');
    return { row: r.row, account: { code: r.code, name: r.name } };
  }

  private alreadyLinked(code?: string, name?: string) {
    return new ConflictException(
      code ? `${code} данс "${name}" касс/харилцахад аль хэдийн холбогдсон байна` : 'Энэ данс касс/харилцахад аль хэдийн холбогдсон байна',
    );
  }
}
