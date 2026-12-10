import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AgingBucketTotals,
  ArapSummary,
  AutoSettleInput,
  AutoSettleResult,
  CreateSettlementInput,
  OpenItem,
  OpenItemDetail,
  OpenItemPage,
  OpenItemQuery,
  PartnerLedger,
  Settlement,
} from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { type SQL, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../db/db.service';
import { agingBucket, daysPastDue, today } from './arap.domain';
import { itemsCte, queryItems, selectSettlements, whereAll } from './arap.queries';
import { SettlementService } from './settlement.service';

const isoDateOk = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const emptyAging = (): Record<keyof AgingBucketTotals, Decimal> => ({
  current: new Decimal(0),
  d1_30: new Decimal(0),
  d31_60: new Decimal(0),
  d61_90: new Decimal(0),
  over90: new Decimal(0),
});

@Injectable()
export class ArapService {
  constructor(
    private readonly dbs: DbService,
    private readonly settlements: SettlementService,
  ) {}

  // ---------------------------------------------------------------- items

  items(companyId: string, q: OpenItemQuery): Promise<OpenItemPage> {
    if (q.from && !isoDateOk(q.from)) throw new BadRequestException(`Эхлэх огноо буруу байна: ${q.from}`);
    if (q.to && !isoDateOk(q.to)) throw new BadRequestException(`Дуусах огноо буруу байна: ${q.to}`);
    const asOf = today();
    const conds: SQL[] = [sql`side = ${q.side}`];
    if (q.partnerId) conds.push(sql`partner_id = ${q.partnerId}`);
    if (q.accountId) conds.push(sql`account_id = ${q.accountId}`);
    if (q.status === 'open') conds.push(sql`remaining > 0`);
    if (q.status === 'settled') conds.push(sql`remaining <= 0`);
    if (q.direction === 'increase') conds.push(sql`is_increase`);
    if (q.direction === 'decrease') conds.push(sql`not is_increase`);
    if (q.from) conds.push(sql`date >= ${q.from}::date`);
    if (q.to) conds.push(sql`date <= ${q.to}::date`);
    if (q.overdue === 'true') conds.push(sql`overdue`);
    if (q.overdue === 'false') conds.push(sql`not overdue`);
    if (q.search) {
      const p = `%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      conds.push(
        sql`(partner_name ilike ${p} or entry_number ilike ${p} or description ilike ${p} or inv_number ilike ${p} or cd_number ilike ${p})`,
      );
    }
    return this.dbs.withTenant(companyId, async (tx) => {
      const t = await tx.execute<{ total: string; inc: string; inc_rem: string; dec: string; dec_rem: string; overdue: string }>(sql`
        with ${itemsCte(companyId, asOf)}
        select count(*) as total,
               coalesce(sum(amount) filter (where is_increase), 0) as inc,
               coalesce(sum(remaining) filter (where is_increase), 0) as inc_rem,
               coalesce(sum(amount) filter (where not is_increase), 0) as dec,
               coalesce(sum(remaining) filter (where not is_increase), 0) as dec_rem,
               coalesce(sum(remaining) filter (where overdue), 0) as overdue
          from items ${whereAll(conds)}`);
      const totals = t.rows[0];
      const items = await queryItems(tx, companyId, asOf, conds, { limit: q.pageSize, offset: (q.page - 1) * q.pageSize });
      return {
        items,
        total: Number(totals.total),
        page: q.page,
        pageSize: q.pageSize,
        totals: {
          increase: new Decimal(totals.inc).toFixed(2),
          increaseRemaining: new Decimal(totals.inc_rem).toFixed(2),
          decrease: new Decimal(totals.dec).toFixed(2),
          decreaseRemaining: new Decimal(totals.dec_rem).toFixed(2),
          outstanding: new Decimal(totals.inc_rem).minus(totals.dec_rem).toFixed(2),
          overdue: new Decimal(totals.overdue).toFixed(2),
        },
      };
    });
  }

  item(companyId: string, lineId: string): Promise<OpenItemDetail> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const asOf = today();
      const [item] = await queryItems(tx, companyId, asOf, [sql`line_id = ${lineId}`]);
      if (!item) throw new NotFoundException('Нээлттэй мөр олдсонгүй');
      const list = await selectSettlements(tx, companyId, sql`(s.debit_line_id = ${lineId} or s.credit_line_id = ${lineId})`);
      const counterIds = [...new Set(list.map((s) => (s.debitLineId === lineId ? s.creditLineId : s.debitLineId)))];
      const counterparts = counterIds.length
        ? await queryItems(tx, companyId, asOf, [sql`line_id in (${sql.join(counterIds.map((id) => sql`${id}`), sql`, `)})`])
        : [];
      const byId = new Map(counterparts.map((c) => [c.lineId, c]));
      return {
        ...item,
        settlements: list.flatMap((s) => {
          const counterpart = byId.get(s.debitLineId === lineId ? s.creditLineId : s.debitLineId);
          return counterpart ? [{ ...s, counterpart }] : [];
        }),
      };
    });
  }

  /** Ижил харилцагч, данс, эсрэг чиглэлийн нээлттэй мөрүүд (огноогоор) */
  candidates(companyId: string, lineId: string): Promise<OpenItem[]> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const asOf = today();
      const [item] = await queryItems(tx, companyId, asOf, [sql`line_id = ${lineId}`]);
      if (!item) throw new NotFoundException('Нээлттэй мөр олдсонгүй');
      return queryItems(tx, companyId, asOf, [
        sql`partner_id = ${item.partnerId}`,
        sql`account_id = ${item.accountId}`,
        sql`direction = ${item.direction === 'debit' ? 'credit' : 'debit'}`,
        sql`remaining > 0`,
        sql`entry_id in (select id from ledger.journal_entries where company_id = ${companyId} and status = 'posted')`,
      ]);
    });
  }

  // ---------------------------------------------------------------- settlements

  createSettlement(companyId: string, userId: string, input: CreateSettlementInput): Promise<Settlement> {
    return this.dbs.withTenant(companyId, (tx) =>
      this.settlements.create(tx, companyId, userId, {
        debitLineId: input.debitLineId,
        creditLineId: input.creditLineId,
        amount: input.amount,
        kind: 'manual',
      }),
    );
  }

  autoSettle(companyId: string, userId: string, input: AutoSettleInput): Promise<AutoSettleResult> {
    return this.dbs.withTenant(companyId, (tx) => this.settlements.autoSettle(tx, companyId, userId, input));
  }

  removeSettlement(companyId: string, id: string): Promise<void> {
    return this.dbs.withTenant(companyId, (tx) => this.settlements.remove(tx, companyId, id));
  }

  // ---------------------------------------------------------------- summary

  summary(companyId: string, dateInput?: string): Promise<ArapSummary> {
    const date = dateInput ?? today();
    if (!isoDateOk(date)) throw new BadRequestException(`Огноо буруу байна: ${date}`);
    return this.dbs.withTenant(companyId, (tx) => this.summaryIn(tx, companyId, date));
  }

  /** Нэгтгэл — аль хэдийн нээгдсэн tenant transaction дотор (dashboard, нягтлан оффисын самбар). date баталгаажсан байх. */
  async summaryIn(tx: Tx, companyId: string, date: string): Promise<ArapSummary> {
    {
      const r = await tx.execute<{
        side: PartnerLedger;
        partner_id: string;
        partner_name: string;
        is_increase: boolean;
        due_date: string;
        remaining: string;
      }>(sql`
        with ${itemsCte(companyId, date)}
        select side, partner_id, partner_name, is_increase, due_date, sum(remaining) as remaining, count(*) as n
          from items
         where remaining > 0 and date <= ${date}::date
         group by side, partner_id, partner_name, is_increase, due_date`);
      const unassigned = await tx.execute<{ n: string }>(sql`
        select count(*) as n from ledger.journal_lines jl
          join ledger.journal_entries je on je.company_id = jl.company_id and je.id = jl.entry_id and je.status = 'posted'
          join ledger.accounts a on a.company_id = jl.company_id and a.id = jl.account_id and a.partner_ledger is not null
         where jl.company_id = ${companyId} and jl.partner_id is null`);
      const countRes = await tx.execute<{ side: PartnerLedger; n: string; partners: string }>(sql`
        with ${itemsCte(companyId, date)}
        select side, count(*) as n, count(distinct partner_id) as partners from items
         where remaining > 0 and date <= ${date}::date group by side`);

      const build = (side: PartnerLedger): ArapSummary['receivable'] => {
        const aging = emptyAging();
        let increase = new Decimal(0);
        let decrease = new Decimal(0);
        let overdue = new Decimal(0);
        const per = new Map<string, { name: string; net: Decimal; overdue: Decimal }>();
        for (const row of r.rows.filter((x) => x.side === side)) {
          const rem = new Decimal(row.remaining);
          const p = per.get(row.partner_id) ?? { name: row.partner_name, net: new Decimal(0), overdue: new Decimal(0) };
          if (row.is_increase) {
            const days = daysPastDue(row.due_date, date);
            aging[agingBucket(days)] = aging[agingBucket(days)].plus(rem);
            increase = increase.plus(rem);
            p.net = p.net.plus(rem);
            if (days > 0) {
              overdue = overdue.plus(rem);
              p.overdue = p.overdue.plus(rem);
            }
          } else {
            decrease = decrease.plus(rem);
            p.net = p.net.minus(rem);
          }
          per.set(row.partner_id, p);
        }
        const c = countRes.rows.find((x) => x.side === side);
        return {
          outstanding: increase.minus(decrease).toFixed(2),
          overdue: overdue.toFixed(2),
          unappliedCredits: decrease.toFixed(2),
          openItemCount: Number(c?.n ?? 0),
          partnerCount: Number(c?.partners ?? 0),
          aging: {
            current: aging.current.toFixed(2),
            d1_30: aging.d1_30.toFixed(2),
            d31_60: aging.d31_60.toFixed(2),
            d61_90: aging.d61_90.toFixed(2),
            over90: aging.over90.toFixed(2),
          },
          topPartners: [...per.entries()]
            .map(([partnerId, p]) => ({ partnerId, partnerName: p.name, outstanding: p.net, overdue: p.overdue }))
            .sort((a, b) => b.outstanding.comparedTo(a.outstanding))
            .slice(0, 5)
            .map((p) => ({ ...p, outstanding: p.outstanding.toFixed(2), overdue: p.overdue.toFixed(2) })),
        };
      };

      return {
        date,
        receivable: build('receivable'),
        payable: build('payable'),
        unassignedLines: Number(unassigned.rows[0].n),
      };
    }
  }
}
