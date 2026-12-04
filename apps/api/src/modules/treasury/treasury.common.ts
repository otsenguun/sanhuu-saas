import { BadRequestException } from '@nestjs/common';
import type { CashBankAccount, CompanyRole, TransactionTemplate } from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, asc, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import type { Tx } from '../../db/db.service';
import { accounts, cashBankAccounts, journalEntries, journalLines, transactionTemplates } from '../../db/schema';
import { BOOKED_STATUSES } from '../ledger/ledger.common';
import { availableCash } from './domain/cash-rules';

/** Касс/харилцах, загвар, мөнгөн баримт бичих эрх. Унших — компанийн бүх гишүүн. */
export const TREASURY_WRITE_ROLES: CompanyRole[] = ['owner', 'chief_accountant', 'accountant', 'cashier'];

export type CashBankAccountRow = typeof cashBankAccounts.$inferSelect;
export type TemplateRow = typeof transactionTemplates.$inferSelect;

/** Монголын цагаар өнөөдрийн огноо (DB талд) */
export const TODAY_UB = sql`(now() at time zone 'Asia/Ulaanbaatar')::date`;

export const toCashBankAccountDto = (
  r: CashBankAccountRow,
  account: { code: string; name: string; currency?: string | null },
  balance: Decimal,
): CashBankAccount => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  accountId: r.accountId,
  accountCode: account.code,
  accountName: account.name,
  bankName: r.bankName,
  bankAccountNumber: r.bankAccountNumber,
  isActive: r.isActive,
  balance: balance.toFixed(2),
  currency: (account.currency as CashBankAccount['currency']) ?? null,
});

export const toTemplateDto = (r: TemplateRow, account: { code: string; name: string }): TransactionTemplate => ({
  id: r.id,
  code: r.code,
  name: r.name,
  direction: r.direction,
  counterAccountId: r.counterAccountId,
  counterAccountCode: account.code,
  counterAccountName: account.name,
  requiresPartner: r.requiresPartner,
  isActive: r.isActive,
});

/**
 * ЕД-ийн дансны Дт − Кт үлдэгдэл (posted + reversed мөрүүд; ноорог орохгүй) данс тус бүрээр.
 * `upTo` өгвөл тухайн огноо хүртэл (оруулаад), `today: true` бол Улаанбаатарын өнөөдөр хүртэл.
 */
export async function glBalances(
  tx: Tx,
  companyId: string,
  accountIds: string[],
  opts: { upTo?: string; today?: boolean } = {},
): Promise<Map<string, Decimal>> {
  const out = new Map<string, Decimal>(accountIds.map((id) => [id, new Decimal(0)]));
  if (!accountIds.length) return out;
  const rows = await tx
    .select({
      accountId: journalLines.accountId,
      net: sql<string>`coalesce(sum(${journalLines.debit} - ${journalLines.credit}), 0)`,
    })
    .from(journalLines)
    .innerJoin(journalEntries, and(eq(journalEntries.id, journalLines.entryId), eq(journalEntries.companyId, companyId)))
    .where(
      and(
        eq(journalLines.companyId, companyId),
        inArray(journalLines.accountId, accountIds),
        inArray(journalEntries.status, [...BOOKED_STATUSES]),
        opts.upTo ? lte(journalEntries.date, opts.upTo) : undefined,
        opts.today ? sql`${journalEntries.date} <= ${TODAY_UB}` : undefined,
      ),
    )
    .groupBy(journalLines.accountId);
  for (const r of rows) out.set(r.accountId, new Decimal(r.net));
  return out;
}

/**
 * Кассын үлдэгдэл хасах болохоос сэргийлнэ (зөвхөн kind=cash): `date`-нд `amount` гаргахад тухайн өдөр болон
 * хойших өдрүүдийн аль нэгний эцсийн үлдэгдэл хасах болох бол 400. Caller касс/харилцахын мөрийг FOR UPDATE түгжсэн байна.
 */
export async function assertCashSufficient(
  tx: Tx,
  companyId: string,
  cba: Pick<CashBankAccountRow, 'kind' | 'name' | 'accountId'>,
  date: string,
  amount: Decimal.Value,
): Promise<void> {
  if (cba.kind !== 'cash') return;
  const atDate = (await glBalances(tx, companyId, [cba.accountId], { upTo: date })).get(cba.accountId)!;
  const later = await tx
    .select({ net: sql<string>`sum(${journalLines.debit} - ${journalLines.credit})` })
    .from(journalLines)
    .innerJoin(journalEntries, and(eq(journalEntries.id, journalLines.entryId), eq(journalEntries.companyId, companyId)))
    .where(
      and(
        eq(journalLines.companyId, companyId),
        eq(journalLines.accountId, cba.accountId),
        inArray(journalEntries.status, [...BOOKED_STATUSES]),
        gt(journalEntries.date, date),
      ),
    )
    .groupBy(journalEntries.date)
    .orderBy(asc(journalEntries.date));
  const available = availableCash(
    atDate,
    later.map((r) => r.net),
  );
  const need = new Decimal(amount);
  if (need.gt(available)) {
    throw new BadRequestException(
      `${cba.name}: кассын үлдэгдэл хүрэлцэхгүй байна (${date}-ны байдлаар боломжит үлдэгдэл ${available.toFixed(2)}, гаргах дүн ${need.toFixed(2)})`,
    );
  }
}

/**
 * Харьцсан данс: энэ компанийнх, бүлэг биш, идэвхтэй, касс/харилцахад холбогдоогүй (тэр тохиолдолд шилжүүлэг ашиглана).
 */
export async function assertCounterAccount(
  tx: Tx,
  companyId: string,
  accountId: string,
): Promise<{ id: string; code: string; name: string }> {
  const [a] = await tx
    .select({ id: accounts.id, code: accounts.code, name: accounts.name, isGroup: accounts.isGroup, isActive: accounts.isActive })
    .from(accounts)
    .where(and(eq(accounts.companyId, companyId), eq(accounts.id, accountId)));
  if (!a) throw new BadRequestException('Харьцсан данс олдсонгүй');
  if (a.isGroup) throw new BadRequestException(`${a.code} ${a.name} нь бүлэг данс тул гүйлгээ бичих боломжгүй`);
  if (!a.isActive) throw new BadRequestException(`${a.code} ${a.name} данс идэвхгүй байна`);
  const [linked] = await tx
    .select({ id: cashBankAccounts.id })
    .from(cashBankAccounts)
    .where(and(eq(cashBankAccounts.companyId, companyId), eq(cashBankAccounts.accountId, accountId)));
  if (linked) {
    throw new BadRequestException(
      `${a.code} ${a.name} нь касс/харилцахын данс тул харьцсан данс болохгүй — дотоод шилжүүлэг ашиглана уу`,
    );
  }
  return { id: a.id, code: a.code, name: a.name };
}
