import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AutoSettleInput, AutoSettleResult, OpenItem, PartnerLedger, Settlement, SettlementKind } from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { sql } from 'drizzle-orm';
import type { Tx } from '../../db/db.service';
import { settlements } from '../../db/schema';
import { remainingOf, today } from './arap.domain';
import { queryItems, selectSettlements } from './arap.queries';

export interface CreateSettlementCmd {
  debitLineId: string;
  creditLineId: string;
  amount: string;
  kind: Exclude<SettlementKind, 'reversal'>;
}

type LockedLine = {
  id: string;
  debit: string;
  credit: string;
  account_id: string;
  partner_id: string | null;
  partner_ledger: PartnerLedger | null;
  status: string;
  date: string;
};

export interface LineRemaining {
  amount: string;
  settled: string;
  remaining: string;
}

/**
 * Нээлттэй мөрийн тулгалт. Бусад модуль (invoicing) өөрийн transaction дотроос дуудна — бүх метод `tx` авна
 * (DbService.withTenant-ийн transaction).
 */
@Injectable()
export class SettlementService {
  /** Мөр бүрийн нийт дүн, тулгагдсан, үлдэгдэл (мөрийн id-аар) */
  async remaining(tx: Tx, companyId: string, lineIds: string[]): Promise<Map<string, LineRemaining>> {
    const out = new Map<string, LineRemaining>();
    if (!lineIds.length) return out;
    const r = await tx.execute<{ id: string; amount: string; settled: string }>(sql`
      select jl.id, greatest(jl.debit, jl.credit) as amount,
             coalesce((select sum(s.amount) from arap.settlements s
                        where s.company_id = jl.company_id and (s.debit_line_id = jl.id or s.credit_line_id = jl.id)), 0) as settled
        from ledger.journal_lines jl
       where jl.company_id = ${companyId} and jl.id in (${sql.join(
         lineIds.map((id) => sql`${id}`),
         sql`, `,
       )})`);
    for (const row of r.rows) {
      out.set(row.id, {
        amount: new Decimal(row.amount).toFixed(2),
        settled: new Decimal(row.settled).toFixed(2),
        remaining: remainingOf(row.amount, row.settled),
      });
    }
    return out;
  }

  /** Тулгалт үүсгэнэ: хоёр мөрийг `for update` түгжиж бүх дүрмийг шалгана */
  async create(tx: Tx, companyId: string, userId: string | null, cmd: CreateSettlementCmd): Promise<Settlement> {
    const amount = new Decimal(cmd.amount);
    if (!amount.gt(0)) throw new BadRequestException('Тулгах дүн 0-ээс их байна');
    if (amount.decimalPlaces() > 2) throw new BadRequestException('Тулгах дүн 2 орноос илүү бутархайтай');
    if (cmd.debitLineId === cmd.creditLineId) throw new BadRequestException('Дебит ба кредит мөр өөр байх ёстой');

    const ids = [cmd.debitLineId, cmd.creditLineId].sort();
    const lockRes = await tx.execute<LockedLine>(sql`
      select jl.id, jl.debit, jl.credit, jl.account_id, jl.partner_id, a.partner_ledger::text as partner_ledger,
             je.status::text as status, je.date
        from ledger.journal_lines jl
        join ledger.journal_entries je on je.company_id = jl.company_id and je.id = jl.entry_id
        join ledger.accounts a on a.company_id = jl.company_id and a.id = jl.account_id
       where jl.company_id = ${companyId} and jl.id in (${ids[0]}, ${ids[1]})
       order by jl.id
         for update of jl`);
    const byId = new Map(lockRes.rows.map((l) => [l.id, l]));
    const d = byId.get(cmd.debitLineId);
    const c = byId.get(cmd.creditLineId);
    if (!d || !c) throw new NotFoundException('Журналын мөр олдсонгүй');
    if (d.status !== 'posted' || c.status !== 'posted') {
      throw new BadRequestException('Зөвхөн батлагдсан (сторнодоогүй) бичилтийн мөрийг тулгана');
    }
    if (!d.partner_id || d.partner_id !== c.partner_id) throw new BadRequestException('Хоёр мөрийн харилцагч ижил байх ёстой');
    if (d.account_id !== c.account_id) throw new BadRequestException('Хоёр мөрийн данс ижил байх ёстой');
    if (!d.partner_ledger) throw new BadRequestException('Энэ данс тооцооны данс биш байна');
    if (!new Decimal(d.debit).gt(0)) throw new BadRequestException('Дебит мөр дебит дүнтэй байх ёстой');
    if (!new Decimal(c.credit).gt(0)) throw new BadRequestException('Кредит мөр кредит дүнтэй байх ёстой');

    const rem = await this.remaining(tx, companyId, ids);
    const dl = new Decimal(rem.get(d.id)!.remaining);
    const cl = new Decimal(rem.get(c.id)!.remaining);
    if (amount.gt(dl)) {
      throw new BadRequestException(`Тулгах дүн (${amount.toFixed(2)}) дебит мөрийн үлдэгдлээс (${dl.toFixed(2)}) их байна`);
    }
    if (amount.gt(cl)) {
      throw new BadRequestException(`Тулгах дүн (${amount.toFixed(2)}) кредит мөрийн үлдэгдлээс (${cl.toFixed(2)}) их байна`);
    }

    const [row] = await tx
      .insert(settlements)
      .values({
        companyId,
        partnerId: d.partner_id,
        accountId: d.account_id,
        debitLineId: d.id,
        creditLineId: c.id,
        amount: amount.toFixed(2),
        date: d.date > c.date ? d.date : c.date,
        kind: cmd.kind,
        createdBy: userId,
      })
      .returning({ id: settlements.id });
    const [out] = await selectSettlements(tx, companyId, sql`s.id = ${row.id}`);
    return out;
  }

  /** Тулгалт устгана (мөрүүд дахин нээгдэнэ). reversal → 409 */
  async remove(tx: Tx, companyId: string, id: string): Promise<void> {
    const r = await tx.execute<{ kind: string }>(
      sql`select kind::text as kind from arap.settlements where company_id = ${companyId} and id = ${id} for update`,
    );
    const s = r.rows[0];
    if (!s) throw new NotFoundException('Тулгалт олдсонгүй');
    if (s.kind === 'reversal') throw new ConflictException('Сторногийн тулгалтыг устгах боломжгүй');
    await tx.execute(sql`delete from arap.settlements where company_id = ${companyId} and id = ${id}`);
  }

  /** FIFO: хамгийн хуучин Дт ↔ хамгийн хуучин Кт (огноо, бичилтийн дугаараар) */
  async autoSettle(tx: Tx, companyId: string, userId: string, input: AutoSettleInput): Promise<AutoSettleResult> {
    const acc = input.accountId ? sql`and a.id = ${input.accountId}` : sql``;
    // Холбогдох бүх мөрийг түгжинэ (зэрэг тулгалтаас хамгаална), дараа нь үлдэгдлийг уншина
    await tx.execute(sql`
      select jl.id from ledger.journal_lines jl
        join ledger.accounts a on a.company_id = jl.company_id and a.id = jl.account_id
        join ledger.journal_entries je on je.company_id = jl.company_id and je.id = jl.entry_id and je.status = 'posted'
       where jl.company_id = ${companyId} and jl.partner_id = ${input.partnerId} and a.partner_ledger::text = ${input.side} ${acc}
       order by jl.id for update of jl`);
    const items = await queryItems(tx, companyId, today(), [
      sql`side = ${input.side}`,
      sql`partner_id = ${input.partnerId}`,
      sql`remaining > 0`,
      ...(input.accountId ? [sql`account_id = ${input.accountId}`] : []),
    ]);
    const byAccount = new Map<string, OpenItem[]>();
    for (const it of items) byAccount.set(it.accountId, [...(byAccount.get(it.accountId) ?? []), it]);

    const rows: (typeof settlements.$inferInsert)[] = [];
    let total = new Decimal(0);
    for (const [accountId, list] of byAccount) {
      const debits = list.filter((i) => i.direction === 'debit').map((i) => ({ i, left: new Decimal(i.remaining) }));
      const credits = list.filter((i) => i.direction === 'credit').map((i) => ({ i, left: new Decimal(i.remaining) }));
      let di = 0;
      let ci = 0;
      while (di < debits.length && ci < credits.length) {
        const d = debits[di];
        const c = credits[ci];
        const amt = Decimal.min(d.left, c.left);
        rows.push({
          companyId,
          partnerId: input.partnerId,
          accountId,
          debitLineId: d.i.lineId,
          creditLineId: c.i.lineId,
          amount: amt.toFixed(2),
          date: d.i.date > c.i.date ? d.i.date : c.i.date,
          kind: 'auto',
          createdBy: userId,
        });
        total = total.plus(amt);
        d.left = d.left.minus(amt);
        c.left = c.left.minus(amt);
        if (d.left.isZero()) di++;
        if (c.left.isZero()) ci++;
      }
    }
    if (rows.length) await tx.insert(settlements).values(rows);
    return { created: rows.length, amount: total.toFixed(2) };
  }
}
