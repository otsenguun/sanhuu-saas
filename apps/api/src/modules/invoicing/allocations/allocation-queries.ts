import type { PaymentAllocation } from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { type SQL, sql } from 'drizzle-orm';
import type { Tx } from '../../../db/db.service';

/** Тулгалтыг нэхэмжлэх ↔ мөнгөн баримтын хос болгон уншихад хэрэглэх шүүлт */
export interface AllocationFilter {
  id?: string;
  invoiceId?: string;
  cashDocumentId?: string;
}

interface AllocationRow {
  id: string;
  amount: string;
  created_at: Date | string;
  doc_id: string;
  doc_number: string | null;
  doc_date: string;
  doc_type: 'receipt' | 'payment';
  doc_status: 'draft' | 'posted' | 'cancelled';
  inv_id: string;
  inv_kind: 'sales' | 'purchase';
  inv_number: string | null;
  inv_date: string;
  partner_id: string;
  [k: string]: unknown;
}

/**
 * Төлбөрийн тулгалт = arap.settlements (reversal-аас бусад), нэг тал нь нэхэмжлэхийн авлага/өглөгийн мөр, нөгөө тал нь
 * мөнгөн баримтын мөр (sales: Дт = нэхэмжлэх, Кт = орлого; purchase: Дт = зарлага, Кт = нэхэмжлэх). id = тулгалтын id.
 */
export async function selectAllocations(tx: Tx, companyId: string, f: AllocationFilter): Promise<PaymentAllocation[]> {
  const conds: SQL[] = [];
  if (f.id) conds.push(sql`s.id = ${f.id}`);
  if (f.invoiceId) conds.push(sql`i.id = ${f.invoiceId}`);
  if (f.cashDocumentId) conds.push(sql`cd.id = ${f.cashDocumentId}`);
  const r = await tx.execute<AllocationRow>(sql`
    select s.id, s.amount, s.created_at,
           cd.id as doc_id, cd.number as doc_number, cd.date as doc_date, cd.type::text as doc_type, cd.status::text as doc_status,
           i.id as inv_id, i.kind::text as inv_kind, i.number as inv_number, i.date as inv_date, i.partner_id
      from arap.settlements s
      join ledger.journal_lines dl on dl.company_id = s.company_id and dl.id = s.debit_line_id
      join ledger.journal_lines cl on cl.company_id = s.company_id and cl.id = s.credit_line_id
      join invoicing.invoices i on i.company_id = s.company_id and i.partner_id = s.partner_id and i.party_account_id = s.account_id
       and i.journal_entry_id = case when i.kind = 'sales' then dl.entry_id else cl.entry_id end
      join treasury.cash_documents cd on cd.company_id = s.company_id
       and cd.journal_entry_id = case when i.kind = 'sales' then cl.entry_id else dl.entry_id end
       and cd.type = case when i.kind = 'sales' then 'receipt'::treasury.cash_doc_type else 'payment'::treasury.cash_doc_type end
     where s.company_id = ${companyId} and s.kind <> 'reversal' ${conds.length ? sql`and ${sql.join(conds, sql` and `)}` : sql``}
     order by cd.date, cd.number, s.created_at`);
  return r.rows.map((x) => ({
    id: x.id,
    cashDocumentId: x.doc_id,
    cashDocumentNumber: x.doc_number,
    cashDocumentDate: x.doc_date,
    cashDocumentType: x.doc_type,
    cashDocumentStatus: x.doc_status,
    invoiceId: x.inv_id,
    invoiceKind: x.inv_kind,
    invoiceNumber: x.inv_number,
    invoiceDate: x.inv_date,
    partnerId: x.partner_id,
    amount: new Decimal(x.amount).toFixed(2),
    isActive: x.doc_status === 'posted',
    createdAt: new Date(x.created_at).toISOString(),
  }));
}
