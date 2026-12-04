import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { JournalEntry, ReverseTransferInput, TransferInput } from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, asc, eq, inArray, isNotNull, or } from 'drizzle-orm';
import { DbService } from '../../../db/db.service';
import { accounts, cashBankAccounts, cashDocuments } from '../../../db/schema';
import { JournalService } from '../../ledger/journal/journal.service';
import { assertDate } from '../../ledger/ledger.common';
import { buildTransferLines } from '../domain/cash-rules';
import { assertCashSufficient } from '../treasury.common';

@Injectable()
export class TransfersService {
  constructor(
    private readonly dbs: DbService,
    private readonly journal: JournalService,
  ) {}

  /**
   * Дотоод шилжүүлэг (касс → банк г.м.): нэг батлагдсан бичилт Дт хүлээн авах / Кт илгээх, source=treasury.
   * Хоёр касс/харилцахыг id-ийн дарааллаар түгжинэ (deadlock-гүй); илгээгч нь касс бол үлдэгдэл хасах болохгүй.
   */
  transfer(companyId: string, userId: string, input: TransferInput): Promise<JournalEntry> {
    assertDate(input.date);
    return this.dbs.withTenant(companyId, async (tx) => {
      const rows = await tx
        .select()
        .from(cashBankAccounts)
        .where(
          and(
            eq(cashBankAccounts.companyId, companyId),
            inArray(cashBankAccounts.id, [input.fromCashBankAccountId, input.toCashBankAccountId]),
          ),
        )
        .orderBy(asc(cashBankAccounts.id))
        .for('update');
      const from = rows.find((r) => r.id === input.fromCashBankAccountId);
      const to = rows.find((r) => r.id === input.toCashBankAccountId);
      if (!from) throw new BadRequestException('Илгээх касс/харилцах данс олдсонгүй');
      if (!to) throw new BadRequestException('Хүлээн авах касс/харилцах данс олдсонгүй');
      for (const a of [from, to]) if (!a.isActive) throw new BadRequestException(`${a.name} идэвхгүй байна`);
      // Iteration 11: валют солих (USD ↔ MNT г.м.) шилжүүлэг хоёр өөр дүнтэй тул одоогоор мөнгөн баримтаар хийнэ
      const fx = await tx
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.companyId, companyId), inArray(accounts.id, [from.accountId, to.accountId]), isNotNull(accounts.currency)))
        .limit(1);
      if (fx.length) {
        throw new BadRequestException('Валютын касс/харилцахтай шилжүүлэг одоогоор дэмжигдээгүй — орлого, зарлагын мөнгөн баримтаар хийнэ үү');
      }

      await assertCashSufficient(tx, companyId, from, input.date, input.amount);
      return this.journal.createPostedEntry(tx, {
        companyId,
        userId,
        date: input.date,
        description: input.description,
        source: 'treasury',
        lines: buildTransferLines({ fromAccountId: from.accountId, toAccountId: to.accountId, amount: input.amount }),
      });
    });
  }

  /**
   * Шилжүүлгийг буцаана: мөнгөн баримтад холбогдоогүй source=treasury бичилтийг сторнодоно.
   * Сторно нь хүлээн авсан данснаас мөнгө гаргах тул тэр нь касс бол үлдэгдэл хасах болохгүй.
   */
  reverse(companyId: string, userId: string, entryId: string, input: ReverseTransferInput): Promise<JournalEntry> {
    assertDate(input.date);
    return this.dbs.withTenant(companyId, async (tx) => {
      const linked = await tx
        .select({ id: cashDocuments.id })
        .from(cashDocuments)
        .where(
          and(
            eq(cashDocuments.companyId, companyId),
            or(eq(cashDocuments.journalEntryId, entryId), eq(cashDocuments.reversalEntryId, entryId)),
          ),
        )
        .limit(1);
      if (linked.length) {
        throw new ConflictException('Энэ бичилт мөнгөн баримтаас үүссэн — мөнгөн баримтаар цуцална');
      }

      const entry = await this.journal.getInTx(tx, companyId, entryId);
      if (entry.source !== 'treasury') throw new ConflictException('Энэ бичилт шилжүүлэг биш байна');

      const received = entry.lines.find((l) => new Decimal(l.debit).gt(0));
      if (received) {
        const [toAccount] = await tx
          .select()
          .from(cashBankAccounts)
          .where(and(eq(cashBankAccounts.companyId, companyId), eq(cashBankAccounts.accountId, received.accountId)))
          .for('update');
        if (toAccount) await assertCashSufficient(tx, companyId, toAccount, input.date, received.debit);
      }

      return this.journal.reverseEntry(tx, {
        companyId,
        userId,
        entryId,
        date: input.date,
        description: input.description ?? null,
        source: 'treasury',
      });
    });
  }
}
