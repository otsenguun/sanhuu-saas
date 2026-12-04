import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  type AccountMappingReport,
  type AccountMappingRow,
  AccountTypeLabel,
  type FinancialPositionReport,
  type IncomeStatementReport,
  StatementSectionLabel,
} from '@sanhuu/shared';
import { and, asc, eq, inArray, or, type SQL, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { accounts, companies, journalEntries, journalLines } from '../../../db/schema';
import { assertDate, assertDateRange, BOOKED_STATUSES, OPENING_SOURCE } from '../../ledger/ledger.common';
import { type AccountColumnSums, buildFinancialPosition, buildIncomeStatement } from '../domain/compute';
import { addDays, previousFiscalYearEnd, previousPeriod } from '../domain/dates';
import { getStatementDefinition, sectionAccepts } from '../domain/definition';
import { type MappingAccount, type ResolvedMapping, resolveAccountLines } from '../domain/mapping';
import { standardLineByCode, toLineDefDto } from '../statements.common';

/**
 * `x` өдрийн эцсийн үлдэгдэлд орох бичилт: огноо ≤ x, эсвэл x+1-нд огноолсон эхний үлдэгдлийн бичилт
 * (эхний үлдэгдэл нь огнооныхоо өмнөх өдрийн эцсийн үлдэгдэл — ledger-ийн гүйлгээ балансын дүрэмтэй ижил).
 */
const asOfEnd = (x: string): SQL =>
  sql`(${journalEntries.date} <= ${x} or (${journalEntries.source} = ${OPENING_SOURCE} and ${journalEntries.date} = ${addDays(x, 1)}))`;

/** [from, to] хугацааны гүйлгээ = to-гийн эцсийн үлдэгдэл − (from−1)-ийн эцсийн үлдэгдэл */
const within = (from: string, to: string): SQL => sql`(${asOfEnd(to)} and not ${asOfEnd(addDays(from, -1))})`;

/** ОДТ-ийн гүйлгээ: жилийн хаалтын бичилтгүй */
const withinNoClosing = (from: string, to: string): SQL => sql`(${within(from, to)} and ${journalEntries.source} <> 'closing')`;

type AccountRow = MappingAccount & { name: string; type: (typeof accounts.$inferSelect)['type']; isGroup: boolean };

/**
 * СБТ, ОДТ (батлагдсан + буцаагдсан бичилтээр; буцаагдсан эх бичилт ба сторно нь бие биеэ тэглэнэ, ноорог орохгүй)
 * болон дансны тайлангийн мөрийн холбоос.
 */
@Injectable()
export class StatementsService {
  constructor(private readonly dbs: DbService) {}

  financialPosition(companyId: string, date: string): Promise<FinancialPositionReport> {
    assertDate(date);
    return this.dbs.withTenant(companyId, async (tx) => {
      const comparativeDate = previousFiscalYearEnd(date, await this.fiscalYearStartMonth(tx, companyId));
      const { rows, mapping } = await this.loadAccounts(tx, companyId);
      const sums = await this.columnSums(tx, companyId, asOfEnd(date), asOfEnd(comparativeDate));
      const r = buildFinancialPosition(getStatementDefinition(), rows, mapping, sums);
      return { date, comparativeDate, ...r };
    });
  }

  income(companyId: string, from: string, to: string): Promise<IncomeStatementReport> {
    assertDateRange(from, to);
    const prev = previousPeriod(from, to);
    return this.dbs.withTenant(companyId, async (tx) => {
      const { rows, mapping } = await this.loadAccounts(tx, companyId);
      // Жилийн хаалтын бичилт (source='closing') ОДТ-д орохгүй — хаасан жилийн орлого/зардал хэвээр харагдана
      const sums = await this.columnSums(tx, companyId, withinNoClosing(from, to), withinNoClosing(prev.from, prev.to));
      const r = buildIncomeStatement(getStatementDefinition(), rows, mapping, sums);
      return { from, to, comparativeFrom: prev.from, comparativeTo: prev.to, ...r };
    });
  }

  accountMapping(companyId: string): Promise<AccountMappingReport> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const { rows, mapping } = await this.loadAccounts(tx, companyId);
      const def = getStatementDefinition();
      return {
        lines: [...def.financialPosition.lines, ...def.income.lines].map(toLineDefDto),
        accounts: rows.map((a) => toMappingRow(a, mapping.get(a.id))),
      };
    });
  }

  /**
   * Дансны тайлангийн мөрийг тохируулна (null — өвлөнө). Бүлэг дансанд тохируулбал өөрийн тохиргоогүй
   * дэд дансууд өвлөнө. Мөр нь kind=line, дансны төрөлтэй нийцсэн байх ёстой.
   */
  updateAccountMapping(companyId: string, accountId: string, lineCode: string | null): Promise<AccountMappingRow> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const [account] = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.companyId, companyId), eq(accounts.id, accountId)))
        .for('update');
      if (!account) throw new NotFoundException('Данс олдсонгүй');

      if (lineCode !== null) {
        const line = getStatementDefinition().byCode.get(lineCode);
        if (!line) throw new BadRequestException(`Тайлангийн мөр олдсонгүй: ${lineCode}`);
        if (line.kind !== 'line' || !line.section) {
          throw new BadRequestException(`«${line.name}» нь гарчиг/дүнгийн мөр тул данс холбох боломжгүй`);
        }
        if (!sectionAccepts(line.section, account.type)) {
          throw new BadRequestException(
            `${account.code} ${account.name} (${AccountTypeLabel[account.type]}) дансыг «${line.name}» ` +
              `(${StatementSectionLabel[line.section]}) мөрд холбох боломжгүй`,
          );
        }
      }
      await tx
        .update(accounts)
        .set({ statementLine: lineCode, updatedAt: new Date() })
        .where(and(eq(accounts.companyId, companyId), eq(accounts.id, accountId)));

      const { rows, mapping } = await this.loadAccounts(tx, companyId);
      return toMappingRow(rows.find((r) => r.id === accountId)!, mapping.get(accountId));
    });
  }

  // ---------------------------------------------------------------- helpers

  private async fiscalYearStartMonth(tx: Tx, companyId: string): Promise<number> {
    const [c] = await tx
      .select({ m: companies.fiscalYearStartMonth })
      .from(companies)
      .where(eq(companies.id, companyId));
    if (!c) throw new NotFoundException('Компани олдсонгүй');
    return c.m;
  }

  private async loadAccounts(
    tx: Tx,
    companyId: string,
  ): Promise<{ rows: AccountRow[]; mapping: Map<string, ResolvedMapping> }> {
    const rows = await tx
      .select({
        id: accounts.id,
        code: accounts.code,
        name: accounts.name,
        type: accounts.type,
        parentId: accounts.parentId,
        isGroup: accounts.isGroup,
        statementLine: accounts.statementLine,
      })
      .from(accounts)
      .where(eq(accounts.companyId, companyId))
      .orderBy(asc(accounts.code));
    return { rows, mapping: resolveAccountLines(rows, standardLineByCode()) };
  }

  /** Данс бүрийн хоёр баганын (current, comparative) Дт/Кт нийлбэр — нэг query-ээр */
  private async columnSums(tx: Tx, companyId: string, current: SQL, comparative: SQL): Promise<AccountColumnSums> {
    const rows = await tx
      .select({
        accountId: journalLines.accountId,
        d0: sql<string>`coalesce(sum(${journalLines.debit}) filter (where ${current}), 0)`,
        c0: sql<string>`coalesce(sum(${journalLines.credit}) filter (where ${current}), 0)`,
        d1: sql<string>`coalesce(sum(${journalLines.debit}) filter (where ${comparative}), 0)`,
        c1: sql<string>`coalesce(sum(${journalLines.credit}) filter (where ${comparative}), 0)`,
      })
      .from(journalLines)
      .innerJoin(journalEntries, and(eq(journalEntries.id, journalLines.entryId), eq(journalEntries.companyId, companyId)))
      .where(
        and(
          eq(journalLines.companyId, companyId),
          inArray(journalEntries.status, [...BOOKED_STATUSES]),
          or(current, comparative),
        ),
      )
      .groupBy(journalLines.accountId);
    return new Map(
      rows.map((r) => [
        r.accountId,
        [
          { debit: r.d0, credit: r.c0 },
          { debit: r.d1, credit: r.c1 },
        ],
      ]),
    );
  }
}

function toMappingRow(a: AccountRow, m: ResolvedMapping | undefined): AccountMappingRow {
  const line = m?.lineCode ? getStatementDefinition().byCode.get(m.lineCode) : undefined;
  return {
    accountId: a.id,
    code: a.code,
    name: a.name,
    type: a.type,
    isGroup: a.isGroup,
    ownLineCode: a.statementLine,
    lineCode: m?.lineCode ?? null,
    lineName: line?.name ?? null,
    statement: line?.statement ?? null,
    origin: m?.origin ?? null,
  };
}
