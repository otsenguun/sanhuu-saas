import { BadRequestException, Injectable } from '@nestjs/common';
import type { JournalEntry, TransferInput } from '@sanhuu/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { DbService } from '../../../db/db.service';
import { cashBankAccounts } from '../../../db/schema';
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
}
