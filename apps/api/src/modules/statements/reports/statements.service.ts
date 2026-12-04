import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  type AccountMappingReport,
  type AccountMappingRow,
  AccountTypeLabel,
  type CashFlowReport,
  type EquityChangesReport,
  type FinancialPositionReport,
  type IncomeStatementReport,
  StatementSectionLabel,
} from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, asc, eq, inArray, or, type SQL, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { accounts, companies, journalEntries, journalLines } from '../../../db/schema';
import { assertDate, assertDateRange, BOOKED_STATUSES, OPENING_SOURCE } from '../../ledger/ledger.common';
import { buildCashFlow, CASH_STATEMENT_LINE, type CounterFlow } from '../domain/cash-flow';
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

  /**
   * Iteration 12: МГТ (шууд арга). Мөнгөн (BS_CASH) дансанд хүрсэн бичилтийн мөнгөн бус мөрүүдийг харьцсан дансны
   * мөрөөр ангилна; эхний үлдэгдлийн бичилт → эхний үлдэгдэл, жилийн хаалт мөнгөнд хүрэхгүй.
   */
  cashFlow(companyId: string, from: string, to: string): Promise<CashFlowReport> {
    assertDateRange(from, to);
    const prev = previousPeriod(from, to);
    const cols = [
      { from, to },
      { from: prev.from, to: prev.to },
    ];
    return this.dbs.withTenant(companyId, async (tx) => {
      const { rows, mapping } = await this.loadAccounts(tx, companyId);
      const cashIds = rows.filter((a) => mapping.get(a.id)?.lineCode === CASH_STATEMENT_LINE).map((a) => a.id);
      const lineOf = (id: string) => mapping.get(id)?.lineCode;
      const meta = { from, to, comparativeFrom: prev.from, comparativeTo: prev.to };
      if (!cashIds.length) return { ...meta, ...buildCashFlow([], lineOf, [0, 0], [0, 0]) };

      const cashIn = sql.join(
        cashIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      );
      const booked = inArray(journalEntries.status, [...BOOKED_STATUSES]);
      const flowRows = await tx
        .select({
          source: journalEntries.source,
          accountId: journalLines.accountId,
          c0: sql<string>`coalesce(sum(${journalLines.debit} - ${journalLines.credit}) filter (where ${within(cols[0].from, cols[0].to)}), 0)`,
          c1: sql<string>`coalesce(sum(${journalLines.debit} - ${journalLines.credit}) filter (where ${within(cols[1].from, cols[1].to)}), 0)`,
        })
        .from(journalLines)
        .innerJoin(journalEntries, and(eq(journalEntries.id, journalLines.entryId), eq(journalEntries.companyId, companyId)))
        .where(
          and(
            eq(journalLines.companyId, companyId),
            booked,
            sql`${journalLines.accountId} not in (${cashIn})`,
            sql`${journalEntries.source} not in ('opening', 'closing')`,
            sql`exists (select 1 from ledger.journal_lines x where x.company_id = ${journalLines.companyId} and x.entry_id = ${journalLines.entryId} and x.account_id in (${cashIn}))`,
          ),
        )
        .groupBy(journalEntries.source, journalLines.accountId);
      const flows: CounterFlow[] = flowRows.flatMap((r) => [
        { column: 0, source: r.source, accountId: r.accountId, net: r.c0 },
        { column: 1, source: r.source, accountId: r.accountId, net: r.c1 },
      ]);

      const net = sql`${journalLines.debit} - ${journalLines.credit}`;
      const [b] = await tx
        .select({
          open0: sql<string>`coalesce(sum(${net}) filter (where ${asOfEnd(addDays(cols[0].from, -1))}), 0)`,
          adj0: sql<string>`coalesce(sum(${net}) filter (where ${journalEntries.source} = ${OPENING_SOURCE} and ${within(cols[0].from, cols[0].to)}), 0)`,
          close0: sql<string>`coalesce(sum(${net}) filter (where ${asOfEnd(cols[0].to)}), 0)`,
          open1: sql<string>`coalesce(sum(${net}) filter (where ${asOfEnd(addDays(cols[1].from, -1))}), 0)`,
          adj1: sql<string>`coalesce(sum(${net}) filter (where ${journalEntries.source} = ${OPENING_SOURCE} and ${within(cols[1].from, cols[1].to)}), 0)`,
          close1: sql<string>`coalesce(sum(${net}) filter (where ${asOfEnd(cols[1].to)}), 0)`,
        })
        .from(journalLines)
        .innerJoin(journalEntries, and(eq(journalEntries.id, journalLines.entryId), eq(journalEntries.companyId, companyId)))
        .where(and(eq(journalLines.companyId, companyId), booked, sql`${journalLines.accountId} in (${cashIn})`));
      const opening = [new Decimal(b.open0).plus(b.adj0), new Decimal(b.open1).plus(b.adj1)];
      return { ...meta, ...buildCashFlow(flows, lineOf, opening, [b.close0, b.close1]) };
    });
  }

  /**
   * Iteration 12: ӨӨТ. СБТ-ийн өмчийн мөрүүдийг (хуримтлагдсан ашигт хаагдаагүй ашгийг оруулан) from−1 ба to-гийн
   * эцэст бодож, цэвэр ашгийг ОДТ-оор (хаалтгүй) тусад нь, үлдсэнийг «бусад өөрчлөлт»-өөр харуулна.
   */
  equityChanges(companyId: string, from: string, to: string): Promise<EquityChangesReport> {
    assertDateRange(from, to);
    return this.dbs.withTenant(companyId, async (tx) => {
      const def = getStatementDefinition();
      const { rows, mapping } = await this.loadAccounts(tx, companyId);
      // багана 0 = эцсийн (to), 1 = эхний (from−1)
      const bs = buildFinancialPosition(def, rows, mapping, await this.columnSums(tx, companyId, asOfEnd(to), asOfEnd(addDays(from, -1))));
      const is = buildIncomeStatement(def, rows, mapping, await this.columnSums(tx, companyId, withinNoClosing(from, to), sql`false`));
      const lines = def.financialPosition.lines.filter((l) => l.kind === 'line' && l.section === 'equity');
      const byCode = new Map(bs.rows.map((r) => [r.code, r]));
      // хасагдах (Дт шинжтэй) өмчийн мөрийг сөрөг болгож нийлбэрт шууд нэмэгдэхүйц болгоно
      const signed = (code: string, v: string | null) => {
        const d = new Decimal(v ?? 0);
        return lines.find((l) => l.code === code)?.nature === 'debit' ? d.neg() : d;
      };
      const closing = lines.map((l) => signed(l.code, byCode.get(l.code)?.current ?? null));
      const opening = lines.map((l) => signed(l.code, byCode.get(l.code)?.comparative ?? null));
      const profit = lines.map((l) => (l.code === def.financialPosition.retainedEarningsLine ? new Decimal(is.netProfit.current) : new Decimal(0)));
      const other = closing.map((c, i) => c.minus(opening[i]).minus(profit[i]));
      const row = (key: EquityChangesReport['rows'][number]['key'], label: string, v: Decimal[]) => ({
        key,
        label,
        amounts: v.map((x) => x.toFixed(2)),
        total: v.reduce((a, x) => a.plus(x), new Decimal(0)).toFixed(2),
      });
      return {
        from,
        to,
        columns: lines.map((l) => ({ code: l.code, name: l.name })),
        rows: [
          row('opening', 'Эхний үлдэгдэл', opening),
          row('profit', 'Тайлант үеийн цэвэр ашиг (алдагдал)', profit),
          row('other', 'Өмчид гарсан бусад өөрчлөлт (оруулсан капитал, ногдол ашиг г.м.)', other),
          row('closing', 'Эцсийн үлдэгдэл', closing),
        ],
      };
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
