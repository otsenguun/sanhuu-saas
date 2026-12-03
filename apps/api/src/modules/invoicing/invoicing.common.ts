import { BadRequestException } from '@nestjs/common';
import type { CompanyRole, InvoiceKind } from '@sanhuu/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Tx } from '../../db/db.service';
import { accounts, cashBankAccounts, companies } from '../../db/schema';

/** Нэхэмжлэх, тулгалт бичих эрх. Унших — компанийн бүх гишүүн. */
export const INVOICING_WRITE_ROLES: CompanyRole[] = ['owner', 'chief_accountant', 'accountant'];
/** Тохиргоо (данс) өөрчлөх */
export const INVOICING_SETTINGS_ROLES: CompanyRole[] = ['owner', 'chief_accountant'];

export const KIND_GENITIVE: Record<InvoiceKind, string> = { sales: 'Борлуулалтын', purchase: 'Худалдан авалтын' };

type AccountType = (typeof accounts.$inferSelect)['type'];

export interface AccountRef {
  id: string;
  code: string;
  name: string;
  type: AccountType;
}

/**
 * Данснуудыг шалгана: энэ компанийнх, бүлэг биш, идэвхтэй, зөвшөөрөгдсөн төрлийнх; `noCashBank` бол касс/харилцахад
 * холбогдоогүй. Алдааг `label`-ээр тайлбарлана.
 */
export async function assertAccounts(
  tx: Tx,
  companyId: string,
  checks: { accountId: string; label: string; types: AccountType[]; noCashBank?: boolean }[],
): Promise<Map<string, AccountRef>> {
  const ids = [...new Set(checks.map((c) => c.accountId))];
  const out = new Map<string, AccountRef>();
  if (!ids.length) return out;
  const rows = await tx
    .select({ id: accounts.id, code: accounts.code, name: accounts.name, type: accounts.type, isGroup: accounts.isGroup, isActive: accounts.isActive })
    .from(accounts)
    .where(and(eq(accounts.companyId, companyId), inArray(accounts.id, ids)));
  const linked = new Set(
    (
      await tx
        .select({ accountId: cashBankAccounts.accountId })
        .from(cashBankAccounts)
        .where(and(eq(cashBankAccounts.companyId, companyId), inArray(cashBankAccounts.accountId, ids)))
    ).map((r) => r.accountId),
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  const errors: string[] = [];
  for (const c of checks) {
    const a = byId.get(c.accountId);
    if (!a) errors.push(`${c.label}: данс олдсонгүй`);
    else if (a.isGroup) errors.push(`${c.label}: ${a.code} ${a.name} нь бүлэг данс тул гүйлгээ бичих боломжгүй`);
    else if (!a.isActive) errors.push(`${c.label}: ${a.code} ${a.name} данс идэвхгүй байна`);
    else if (!c.types.includes(a.type)) errors.push(`${c.label}: ${a.code} ${a.name} дансны төрөл тохирохгүй байна`);
    else if (c.noCashBank && linked.has(a.id)) errors.push(`${c.label}: ${a.code} ${a.name} нь касс/харилцахын данс байна`);
    else out.set(a.id, { id: a.id, code: a.code, name: a.name, type: a.type });
  }
  if (errors.length) throw new BadRequestException([...new Set(errors)]);
  return out;
}

/** Компани НӨАТ төлөгч эсэх (platform.companies — RLS-гүй, зөвхөн уншина) */
export async function companyIsVatPayer(tx: Tx, companyId: string): Promise<boolean> {
  const [c] = await tx.select({ v: companies.isVatPayer }).from(companies).where(eq(companies.id, companyId));
  return c?.v ?? false;
}

/**
 * Нэхэмжлэхийн төлөгдсөн дүн = нэхэмжлэхийн авлага/өглөгийн мөрөнд (arap) хийгдсэн тулгалтуудын нийлбэр (reversal-аас бусад
 * бүх төрөл). Сторнодсон бичилтийн тулгалт устдаг тул цуцлагдсан баримтынх орохгүй. `asOf` өгвөл тулгалтын огноо ≤ asOf.
 * Гаднах query-ийн invoicing.invoices (alias-гүй) мөртэй correlated subquery — drizzle нэг хүснэгтийн select-д баганыг
 * qualify хийдэггүй тул гаднах баганыг хүснэгтийн нэрээр шууд заана.
 */
export const paidSql = (asOf?: string) => sql<string>`coalesce((
  select sum(s.amount) from arap.settlements s
    join ledger.journal_lines jl on jl.company_id = s.company_id and jl.entry_id = "invoices"."journal_entry_id"
     and jl.account_id = "invoices"."party_account_id" and jl.partner_id = "invoices"."partner_id"
   where s.company_id = "invoices"."company_id" and s.kind <> 'reversal' and jl.id in (s.debit_line_id, s.credit_line_id)
   ${asOf ? sql`and s.date <= ${asOf}` : sql``}), 0)`;
