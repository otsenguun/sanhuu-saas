import type { OpenItem, OpenItemDocument, PartnerLedger, Settlement } from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { type SQL, sql } from 'drizzle-orm';
import type { Tx } from '../../db/db.service';
import { daysPastDue, documentFromSource, remainingOf } from './arap.domain';

/** Нээлттэй мөрийн түүхий мөр (raw SQL) */
export type OpenItemRow = {
  line_id: string;
  line_no: number;
  entry_id: string;
  entry_number: string | null;
  source: OpenItem['source'];
  date: string;
  due_date: string;
  partner_id: string;
  partner_name: string;
  account_id: string;
  account_code: string;
  side: PartnerLedger;
  direction: 'debit' | 'credit';
  description: string | null;
  amount: string;
  settled: string;
  remaining: string;
  is_increase: boolean;
  overdue: boolean;
  inv_id: string | null;
  inv_kind: 'sales' | 'purchase' | null;
  inv_number: string | null;
  cd_id: string | null;
  cd_type: 'receipt' | 'payment' | null;
  cd_number: string | null;
};

/** Мөр бүрийн тулгагдсан дүн (Дт ба Кт талын нийлбэр) — компаниар нэг удаа бүлэглэнэ */
export const settledByLineSql = (companyId: string) => sql`(
  select u.line_id, sum(u.amount) as settled from (
    select debit_line_id as line_id, amount from arap.settlements where company_id = ${companyId}
    union all
    select credit_line_id as line_id, amount from arap.settlements where company_id = ${companyId}
  ) u group by u.line_id)`;

/**
 * Нээлттэй мөрүүдийн CTE (`items`): тооцооны дансны, харилцагчтай, батлагдсан (эсвэл сторнодсон — reversal тулгалтаар
 * хаагдсан) бичилтийн мөр бүр + үлдэгдэл, нэмэгдүүлэх чиглэл, хугацаа хэтэрсэн эсэх. `asOf` — хугацаа хэтрэлтийн огноо.
 */
export const itemsCte = (companyId: string, asOf: string) => sql`
  items as (
    select b.*, (b.amount - b.settled) as remaining,
           (b.direction = case when b.side = 'receivable' then 'debit' else 'credit' end) as is_increase,
           ((b.direction = case when b.side = 'receivable' then 'debit' else 'credit' end)
             and (b.amount - b.settled) > 0 and b.due_date < ${asOf}::date) as overdue
    from (
      select jl.id as line_id, jl.line_no, je.id as entry_id, je.number as entry_number, je.source::text as source,
             je.date as date, coalesce(inv.due_date, je.date) as due_date,
             jl.partner_id, p.name as partner_name, jl.account_id, a.code as account_code, a.partner_ledger::text as side,
             case when jl.debit > 0 then 'debit' else 'credit' end as direction,
             coalesce(jl.description, je.description) as description,
             greatest(jl.debit, jl.credit) as amount, coalesce(st.settled, 0) as settled,
             inv.id as inv_id, inv.kind::text as inv_kind, inv.number as inv_number,
             cd.id as cd_id, cd.type::text as cd_type, cd.number as cd_number
        from ledger.journal_lines jl
        join ledger.journal_entries je on je.company_id = jl.company_id and je.id = jl.entry_id and je.status in ('posted', 'reversed')
        join ledger.accounts a on a.company_id = jl.company_id and a.id = jl.account_id and a.partner_ledger is not null
        join partners.partners p on p.company_id = jl.company_id and p.id = jl.partner_id
        left join invoicing.invoices inv on inv.company_id = je.company_id and inv.journal_entry_id = je.id
        left join treasury.cash_documents cd on cd.company_id = je.company_id and cd.journal_entry_id = je.id
        left join ${settledByLineSql(companyId)} st on st.line_id = jl.id
       where jl.company_id = ${companyId} and jl.partner_id is not null
    ) b
  )`;

/** `where` нөхцлүүдийг (items дээр) AND-аар нэгтгэнэ */
export const whereAll = (conds: SQL[]): SQL => (conds.length ? sql`where ${sql.join(conds, sql` and `)}` : sql``);

export async function queryItems(
  tx: Tx,
  companyId: string,
  asOf: string,
  conds: SQL[],
  page?: { limit: number; offset: number },
): Promise<OpenItem[]> {
  const r = await tx.execute<OpenItemRow>(sql`
    with ${itemsCte(companyId, asOf)}
    select * from items ${whereAll(conds)}
    order by date, entry_number, line_no, line_id
    ${page ? sql`limit ${page.limit} offset ${page.offset}` : sql``}`);
  return r.rows.map((row) => toOpenItem(row, asOf));
}

export function toDocument(r: OpenItemRow): OpenItemDocument {
  if (r.inv_id) return { type: r.inv_kind === 'sales' ? 'sales_invoice' : 'purchase_invoice', id: r.inv_id, number: r.inv_number };
  if (r.cd_id) return { type: r.cd_type === 'receipt' ? 'cash_receipt' : 'cash_payment', id: r.cd_id, number: r.cd_number };
  return { type: documentFromSource(r.source), id: null, number: null };
}

export function toOpenItem(r: OpenItemRow, asOf: string): OpenItem {
  const remaining = remainingOf(r.amount, r.settled);
  return {
    lineId: r.line_id,
    entryId: r.entry_id,
    entryNumber: r.entry_number,
    source: r.source,
    document: toDocument(r),
    date: r.date,
    dueDate: r.due_date,
    overdue: r.overdue,
    daysOverdue: r.overdue ? daysPastDue(r.due_date, asOf) : 0,
    partnerId: r.partner_id,
    partnerName: r.partner_name,
    accountId: r.account_id,
    accountCode: r.account_code,
    side: r.side,
    direction: r.direction,
    description: r.description,
    amount: new Decimal(r.amount).toFixed(2),
    settled: new Decimal(r.settled).toFixed(2),
    remaining,
    status: new Decimal(remaining).gt(0) ? 'open' : 'settled',
  };
}

type SettlementRow = {
  id: string;
  debit_line_id: string;
  credit_line_id: string;
  partner_id: string;
  account_id: string;
  amount: string;
  date: string;
  kind: Settlement['kind'];
  created_at: Date | string;
  created_by_name: string | null;
}

/** Тулгалтуудыг уншина (`where` — alias `s` дээр) */
export async function selectSettlements(tx: Tx, companyId: string, where: SQL): Promise<Settlement[]> {
  const r = await tx.execute<SettlementRow>(sql`
    select s.id, s.debit_line_id, s.credit_line_id, s.partner_id, s.account_id, s.amount, s.date, s.kind::text as kind,
           s.created_at, u.full_name as created_by_name
      from arap.settlements s
      left join platform.users u on u.id = s.created_by
     where s.company_id = ${companyId} and ${where}
     order by s.created_at, s.id`);
  return r.rows.map((s) => ({
    id: s.id,
    debitLineId: s.debit_line_id,
    creditLineId: s.credit_line_id,
    partnerId: s.partner_id,
    accountId: s.account_id,
    amount: new Decimal(s.amount).toFixed(2),
    date: s.date,
    kind: s.kind,
    createdAt: new Date(s.created_at).toISOString(),
    createdByName: s.created_by_name,
  }));
}
