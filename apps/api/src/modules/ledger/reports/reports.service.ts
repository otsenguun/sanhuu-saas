import { Injectable, NotFoundException } from '@nestjs/common';
import type { GeneralLedger, PartnerBalanceQuery, PartnerBalanceReport, TrialBalance } from '@sanhuu/shared';
import { and, asc, eq, inArray, isNotNull, lte, not, type SQL, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { accounts, journalEntries, journalLines, partners } from '../../../db/schema';
import { withRunningBalance } from '../domain/general-ledger';
import { signedBalance } from '../domain/money';
import { buildPartnerBalances } from '../domain/partner-balances';
import { buildTrialBalance, type RawSums } from '../domain/trial-balance';
import { assertDateRange, BOOKED_STATUSES, OPENING_SOURCE, toAccountDto } from '../ledger.common';

/**
 * `from` огнооны эхний үлдэгдэлд орох бичилт: огноо < from, эсвэл яг from-нд огноолсон эхний үлдэгдлийн
 * (source='opening') бичилт — эхний үлдэгдэл нь тухайн өдрийн гүйлгээ биш, өмнөх өдрийн эцсийн үлдэгдэл.
 * Үлдсэн нь (not openingAt) тайлант хугацааны гүйлгээ.
 */
export const openingAt = (from: string): SQL =>
  sql`(${journalEntries.date} < ${from} or (${journalEntries.source} = ${OPENING_SOURCE} and ${journalEntries.date} = ${from}))`;

/**
 * Тайлангууд: батлагдсан (posted) болон буцаагдсан (reversed) бичилтийг тооцно —
 * буцаагдсан эх бичилт дэвтэрт үлдэж, түүний сторно бичилт нь нөлөөг нь тэглэнэ. Ноорог орохгүй.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly dbs: DbService) {}

  trialBalance(companyId: string, from: string, to: string): Promise<TrialBalance> {
    assertDateRange(from, to);
    return this.dbs.withTenant(companyId, async (tx) => {
      const accountRows = await tx
        .select({
          id: accounts.id,
          code: accounts.code,
          name: accounts.name,
          parentId: accounts.parentId,
          isGroup: accounts.isGroup,
        })
        .from(accounts)
        .where(eq(accounts.companyId, companyId));

      const sumRows = await tx
        .select({
          accountId: journalLines.accountId,
          openingDebit: sql<string>`coalesce(sum(${journalLines.debit}) filter (where ${openingAt(from)}), 0)`,
          openingCredit: sql<string>`coalesce(sum(${journalLines.credit}) filter (where ${openingAt(from)}), 0)`,
          periodDebit: sql<string>`coalesce(sum(${journalLines.debit}) filter (where not ${openingAt(from)}), 0)`,
          periodCredit: sql<string>`coalesce(sum(${journalLines.credit}) filter (where not ${openingAt(from)}), 0)`,
        })
        .from(journalLines)
        .innerJoin(
          journalEntries,
          and(eq(journalEntries.id, journalLines.entryId), eq(journalEntries.companyId, companyId)),
        )
        .where(
          and(
            eq(journalLines.companyId, companyId),
            inArray(journalEntries.status, [...BOOKED_STATUSES]),
            lte(journalEntries.date, to),
          ),
        )
        .groupBy(journalLines.accountId);

      const sums = new Map<string, RawSums>(sumRows.map((r) => [r.accountId, r]));
      const { rows, totals } = buildTrialBalance(accountRows, sums);
      return { from, to, rows, totals };
    });
  }

  /** Нэг дансны ерөнхий дэвтэр. Бүлэг данс бол доорх бүх дансны гүйлгээг хамруулна. */
  generalLedger(companyId: string, accountId: string, from: string, to: string): Promise<GeneralLedger> {
    assertDateRange(from, to);
    return this.dbs.withTenant(companyId, async (tx) => {
      const [account] = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.companyId, companyId), eq(accounts.id, accountId)));
      if (!account) throw new NotFoundException('Данс олдсонгүй');

      const accountIds = account.isGroup ? await this.subtreeIds(tx, companyId, account.id) : [account.id];
      const scope = and(
        eq(journalLines.companyId, companyId),
        inArray(journalLines.accountId, accountIds),
        inArray(journalEntries.status, [...BOOKED_STATUSES]),
      );
      const entryJoin = and(eq(journalEntries.id, journalLines.entryId), eq(journalEntries.companyId, companyId));

      const [opening] = await tx
        .select({
          debit: sql<string>`coalesce(sum(${journalLines.debit}), 0)`,
          credit: sql<string>`coalesce(sum(${journalLines.credit}), 0)`,
        })
        .from(journalLines)
        .innerJoin(journalEntries, entryJoin)
        .where(and(scope, openingAt(from)));
      const openingBalance = signedBalance(account.normalBalance, opening.debit, opening.credit);

      const movements = await tx
        .select({
          entryId: journalEntries.id,
          entryNumber: journalEntries.number,
          date: journalEntries.date,
          description: sql<string>`coalesce(${journalLines.description}, ${journalEntries.description})`,
          debit: journalLines.debit,
          credit: journalLines.credit,
        })
        .from(journalLines)
        .innerJoin(journalEntries, entryJoin)
        .where(and(scope, not(openingAt(from)), lte(journalEntries.date, to)))
        .orderBy(asc(journalEntries.date), asc(journalEntries.number), asc(journalLines.lineNo));

      const { lines, closingBalance } = withRunningBalance(
        account.normalBalance,
        openingBalance,
        movements.map((m) => ({ ...m, entryNumber: m.entryNumber ?? '' })),
      );

      return {
        account: toAccountDto(account),
        from,
        to,
        openingBalance: openingBalance.toFixed(2),
        lines,
        closingBalance,
      };
    });
  }

  /**
   * Авлага/өглөгийн товчоо: partnerId-тай posted/reversed мөрүүд, данс × харилцагчаар.
   * accountId бүлэг данс бол доорх бүх дансыг хамруулна.
   */
  partnerBalances(companyId: string, q: PartnerBalanceQuery): Promise<PartnerBalanceReport> {
    const { from, to } = q;
    assertDateRange(from, to);
    return this.dbs.withTenant(companyId, async (tx) => {
      let accountIds: string[] | undefined;
      if (q.accountId) {
        const [account] = await tx
          .select({ id: accounts.id, isGroup: accounts.isGroup })
          .from(accounts)
          .where(and(eq(accounts.companyId, companyId), eq(accounts.id, q.accountId)));
        if (!account) throw new NotFoundException('Данс олдсонгүй');
        accountIds = account.isGroup ? await this.subtreeIds(tx, companyId, account.id) : [account.id];
      }

      const sums = await tx
        .select({
          partnerId: partners.id,
          partnerName: partners.name,
          registrationNumber: partners.registrationNumber,
          accountId: accounts.id,
          accountCode: accounts.code,
          accountName: accounts.name,
          openingDebit: sql<string>`coalesce(sum(${journalLines.debit}) filter (where ${openingAt(from)}), 0)`,
          openingCredit: sql<string>`coalesce(sum(${journalLines.credit}) filter (where ${openingAt(from)}), 0)`,
          periodDebit: sql<string>`coalesce(sum(${journalLines.debit}) filter (where not ${openingAt(from)}), 0)`,
          periodCredit: sql<string>`coalesce(sum(${journalLines.credit}) filter (where not ${openingAt(from)}), 0)`,
        })
        .from(journalLines)
        .innerJoin(journalEntries, and(eq(journalEntries.id, journalLines.entryId), eq(journalEntries.companyId, companyId)))
        .innerJoin(accounts, and(eq(accounts.id, journalLines.accountId), eq(accounts.companyId, companyId)))
        .innerJoin(partners, and(eq(partners.id, journalLines.partnerId), eq(partners.companyId, companyId)))
        .where(
          and(
            eq(journalLines.companyId, companyId),
            isNotNull(journalLines.partnerId),
            inArray(journalEntries.status, [...BOOKED_STATUSES]),
            lte(journalEntries.date, to),
            accountIds ? inArray(journalLines.accountId, accountIds) : undefined,
            q.partnerId ? eq(journalLines.partnerId, q.partnerId) : undefined,
          ),
        )
        .groupBy(partners.id, partners.name, partners.registrationNumber, accounts.id, accounts.code, accounts.name);

      const { rows, totals } = buildPartnerBalances(sums);
      return { from, to, rows, totals };
    });
  }

  private async subtreeIds(tx: Tx, companyId: string, rootId: string): Promise<string[]> {
    const all = await tx
      .select({ id: accounts.id, parentId: accounts.parentId })
      .from(accounts)
      .where(eq(accounts.companyId, companyId));
    const children = new Map<string, string[]>();
    for (const a of all) {
      if (!a.parentId) continue;
      children.set(a.parentId, [...(children.get(a.parentId) ?? []), a.id]);
    }
    const out: string[] = [];
    const seen = new Set<string>();
    const stack = [rootId];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(id);
      stack.push(...(children.get(id) ?? []));
    }
    return out;
  }
}
