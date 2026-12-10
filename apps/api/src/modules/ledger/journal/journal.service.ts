import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  JournalEntry,
  JournalEntryInput,
  JournalEntryQuery,
  JournalEntrySummary,
  JournalLine,
  Paginated,
  ReverseInput,
} from '@sanhuu/shared';
import { and, asc, count, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import {
  accounts,
  fiscalPeriods,
  journalEntries,
  journalLines,
  journalNumberSequences,
  partners,
} from '../../../db/schema';
import { checkBalance, dec, fmt, swapSides, ZERO } from '../domain/money';
import { formatEntryNumber, yearOfDate } from '../domain/numbering';
import { assertDate, type EntrySource, type PeriodRow } from '../ledger.common';

type EntryRow = typeof journalEntries.$inferSelect;

/** Журналын мөр (HTTP болон модуль хоорондын API-д нийтлэг) */
export interface LedgerLineInput {
  accountId: string;
  debit: string;
  credit: string;
  description?: string | null;
  partnerId?: string | null;
  /** Iteration 11: валютын дансны мөрөнд заавал (дансны валюттай ижил) */
  currency?: string | null;
  amountCurrency?: string | null;
}

/** Бусад модуль (treasury г.м.) өөрийн transaction дотроос батлагдсан бичилт үүсгэх оролт */
export interface PostedEntryInput {
  companyId: string;
  userId: string;
  date: string;
  description: string;
  reference?: string | null;
  source: EntrySource;
  lines: LedgerLineInput[];
}

/** Бусад модулийн бичилтийг сторнодох оролт. `source` нь эх бичилтийн эх үүсвэртэй таарах ёстой (өөр бол 409). */
export interface ReverseEntryInput {
  companyId: string;
  userId: string;
  entryId: string;
  date: string;
  description?: string | null;
  source: EntrySource;
}

const DESCRIPTION_MAX = 500;

/** manual-аас бусад эх үүсвэртэй бичилтийг журналаас өөрчлөх үеийн тайлбар */
const SOURCE_GUARD_MESSAGE: Record<Exclude<EntrySource, 'manual'>, string> = {
  treasury: 'Энэ бичилт мөнгөн баримтаас үүссэн тул журналаас өөрчлөх боломжгүй — мөнгөн баримтаар засна/цуцална',
  opening: 'Энэ бичилт эхний үлдэгдлээс үүссэн тул журналаас өөрчлөх боломжгүй — «Эхний үлдэгдэл» хэсгээс засна',
  invoicing: 'Энэ бичилт нэхэмжлэхээс үүссэн тул журналаас өөрчлөх боломжгүй — нэхэмжлэхээр цуцална',
  inventory: 'Энэ бичилт бараа материалын баримтаас үүссэн тул журналаас өөрчлөх боломжгүй — баримтаар цуцална',
  fixed_assets: 'Энэ бичилт үндсэн хөрөнгийн хэсгээс үүссэн тул журналаас өөрчлөх боломжгүй — үндсэн хөрөнгийн хэсгээс цуцална',
  payroll: 'Энэ бичилт цалингийн тооцооноос үүссэн тул журналаас өөрчлөх боломжгүй — цалингийн хэсгээс цуцална',
  fx_revaluation: 'Энэ бичилт ханшийн тэгшитгэлээс үүссэн тул журналаас өөрчлөх боломжгүй — «Ханшийн тэгшитгэл» хэсгээс цуцална',
  closing: 'Энэ бичилт жилийн хаалтаас үүссэн тул журналаас өөрчлөх боломжгүй — «Хаалт» хэсгээс цуцална',
};

/** Валютын дансны мөрөнд валютын дүн 0 байж болох эх үүсвэр (зөвхөн төгрөгийн зөрүү бичдэг) */
const ZERO_CURRENCY_SOURCES: ReadonlySet<EntrySource> = new Set(['fx_revaluation']);

type LineForCheck = { accountId: string; partnerId?: string | null; currency?: string | null; amountCurrency?: string | null };

@Injectable()
export class JournalService {
  constructor(private readonly dbs: DbService) {}

  // ---------------------------------------------------------------- queries

  list(companyId: string, q: JournalEntryQuery): Promise<Paginated<JournalEntrySummary>> {
    if (q.from) assertDate(q.from, 'Эхлэх огноо');
    if (q.to) assertDate(q.to, 'Дуусах огноо');
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 50;

    return this.dbs.withTenant(companyId, async (tx) => {
      const where = and(
        eq(journalEntries.companyId, companyId),
        q.from ? gte(journalEntries.date, q.from) : undefined,
        q.to ? lte(journalEntries.date, q.to) : undefined,
        q.status ? eq(journalEntries.status, q.status) : undefined,
      );
      const [{ total }] = await tx.select({ total: count() }).from(journalEntries).where(where);
      const rows = await tx
        .select({
          entry: journalEntries,
          totalDebit: sql<string>`coalesce(sum(${journalLines.debit}), 0)`,
          totalCredit: sql<string>`coalesce(sum(${journalLines.credit}), 0)`,
        })
        .from(journalEntries)
        .leftJoin(
          journalLines,
          and(eq(journalLines.entryId, journalEntries.id), eq(journalLines.companyId, companyId)),
        )
        .where(where)
        .groupBy(journalEntries.id)
        .orderBy(desc(journalEntries.date), sql`${journalEntries.number} desc nulls first`, desc(journalEntries.createdAt))
        .limit(pageSize)
        .offset((page - 1) * pageSize);

      return {
        items: rows.map((r) => toSummary(r.entry, fmt(dec(r.totalDebit)), fmt(dec(r.totalCredit)))),
        total,
        page,
        pageSize,
      };
    });
  }

  get(companyId: string, id: string): Promise<JournalEntry> {
    return this.dbs.withTenant(companyId, (tx) => this.loadEntry(tx, companyId, id));
  }

  // ---------------------------------------------------------------- drafts (зөвхөн manual)

  createDraft(companyId: string, userId: string, input: JournalEntryInput): Promise<JournalEntry> {
    assertDate(input.date);
    this.assertBalanced(input.lines);
    return this.dbs.withTenant(companyId, (tx) => this.createDraftInTx(tx, companyId, userId, input));
  }

  /** Ноорог (source='manual') бичилтийг caller-ийн transaction дотор үүсгэнэ — createDraft-тай ижил шалгалт */
  async createDraftInTx(tx: Tx, companyId: string, userId: string, input: JournalEntryInput): Promise<JournalEntry> {
    assertDate(input.date);
    this.assertBalanced(input.lines);
    await this.assertPostableAccounts(tx, companyId, input.lines);
    await this.assertActivePartners(tx, companyId, input.lines);
    const [entry] = await tx
      .insert(journalEntries)
      .values({
        companyId,
        date: input.date,
        description: input.description.trim(),
        reference: input.reference?.trim() || null,
        status: 'draft',
        source: 'manual',
        createdBy: userId,
      })
      .returning({ id: journalEntries.id });
    await this.insertLines(tx, companyId, entry.id, input.lines);
    return this.loadEntry(tx, companyId, entry.id);
  }

  /** Мөрүүдийн Дт=Кт, данс (идэвхтэй, бүлэг биш), харилцагчийг шалгана (давтагдах загварт ашиглана) */
  async assertLinesValid(tx: Tx, companyId: string, lines: LedgerLineInput[]): Promise<void> {
    this.assertBalanced(lines);
    await this.assertPostableAccounts(tx, companyId, lines);
    await this.assertActivePartners(tx, companyId, lines);
  }

  updateDraft(companyId: string, id: string, input: JournalEntryInput): Promise<JournalEntry> {
    assertDate(input.date);
    this.assertBalanced(input.lines);
    return this.dbs.withTenant(companyId, async (tx) => {
      const entry = await this.lockEntry(tx, companyId, id);
      this.assertManual(entry);
      if (entry.status !== 'draft') throw new ConflictException('Батлагдсан бичилтийг засах боломжгүй');
      await this.assertPostableAccounts(tx, companyId, input.lines);
      await this.assertActivePartners(tx, companyId, input.lines);
      await tx
        .update(journalEntries)
        .set({
          date: input.date,
          description: input.description.trim(),
          reference: input.reference?.trim() || null,
          updatedAt: new Date(),
        })
        .where(and(eq(journalEntries.companyId, companyId), eq(journalEntries.id, id)));
      await tx.delete(journalLines).where(and(eq(journalLines.companyId, companyId), eq(journalLines.entryId, id)));
      await this.insertLines(tx, companyId, id, input.lines);
      return this.loadEntry(tx, companyId, id);
    });
  }

  deleteDraft(companyId: string, id: string): Promise<void> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const entry = await this.lockEntry(tx, companyId, id);
      this.assertManual(entry);
      if (entry.status !== 'draft') throw new ConflictException('Батлагдсан бичилтийг устгах боломжгүй, сторно хийнэ үү');
      await tx.delete(journalEntries).where(and(eq(journalEntries.companyId, companyId), eq(journalEntries.id, id)));
    });
  }

  // ---------------------------------------------------------------- post / reverse (HTTP, manual)

  /**
   * Батлах: Дт=Кт-г decimal.js-ээр дахин шалгана, данс бүр leaf + идэвхтэй + энэ компанийнх, харилцагч идэвхтэй,
   * огноо нь нээлттэй тайлант үед байх ёстой, компани × он тутамд завсаргүй дугаар олгоно.
   */
  post(companyId: string, id: string, userId: string): Promise<JournalEntry> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const entry = await this.lockEntry(tx, companyId, id);
      this.assertManual(entry);
      if (entry.status !== 'draft') throw new ConflictException('Зөвхөн ноорог бичилтийг батлах боломжтой');

      const lines = await tx
        .select({
          accountId: journalLines.accountId,
          debit: journalLines.debit,
          credit: journalLines.credit,
          partnerId: journalLines.partnerId,
          currency: journalLines.currency,
          amountCurrency: journalLines.amountCurrency,
        })
        .from(journalLines)
        .where(and(eq(journalLines.companyId, companyId), eq(journalLines.entryId, id)))
        .orderBy(asc(journalLines.lineNo));
      const period = await this.validateForPosting(tx, companyId, entry.date, lines);
      const number = await this.nextNumber(tx, companyId, yearOfDate(entry.date));

      await tx
        .update(journalEntries)
        .set({ status: 'posted', number, periodId: period.id, postedBy: userId, postedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(journalEntries.companyId, companyId), eq(journalEntries.id, id)));
      return this.loadEntry(tx, companyId, id);
    });
  }

  /**
   * Сторно: зөвхөн батлагдсан, буцаагдаагүй, гараар оруулсан (manual) бичилт. Өгсөн огноонд (нээлттэй үе)
   * Дт/Кт-ийг сольсон шинэ батлагдсан бичилт үүсгэж, хоёуланг нь холбоно; эх бичилтийн төлөв → reversed.
   */
  reverse(companyId: string, id: string, userId: string, input: ReverseInput): Promise<JournalEntry> {
    assertDate(input.date);
    return this.dbs.withTenant(companyId, async (tx) => {
      const original = await this.lockEntry(tx, companyId, id);
      this.assertManual(original);
      return this.reverseLocked(tx, companyId, original, userId, input.date, input.description);
    });
  }

  // ---------------------------------------------------------------- модуль хоорондын API (caller-ийн transaction дотор)

  /**
   * Батлагдсан бичилтийг шууд үүсгэнэ — HTTP-ийн батлахтай яг ижил шалгалт (Дт=Кт, данс, харилцагч,
   * нээлттэй үе) ба дугаарлалт. `tx` нь `DbService.withTenant(companyId, ...)`-ийн transaction байх ёстой:
   * алдаа гарвал caller-ийн бүх өөрчлөлт (баримт, дугаар) хамт буцна.
   */
  async createPostedEntry(tx: Tx, input: PostedEntryInput): Promise<JournalEntry> {
    const { companyId, userId } = input;
    assertDate(input.date);
    const description = input.description.trim();
    if (!description) throw new BadRequestException('Бичилтийн тайлбар хоосон байна');
    if (description.length > DESCRIPTION_MAX) {
      throw new BadRequestException(`Бичилтийн тайлбар ${DESCRIPTION_MAX} тэмдэгтээс хэтэрсэн байна`);
    }

    const period = await this.validateForPosting(tx, companyId, input.date, input.lines, input.source);
    const number = await this.nextNumber(tx, companyId, yearOfDate(input.date));
    const now = new Date();
    const [entry] = await tx
      .insert(journalEntries)
      .values({
        companyId,
        number,
        date: input.date,
        description,
        reference: input.reference?.trim() || null,
        status: 'posted',
        source: input.source,
        periodId: period.id,
        createdBy: userId,
        postedBy: userId,
        postedAt: now,
      })
      .returning({ id: journalEntries.id });
    await this.insertLines(tx, companyId, entry.id, input.lines);
    return this.loadEntry(tx, companyId, entry.id);
  }

  /** Өөр модулийн үүсгэсэн бичилтийг сторнодоно (caller-ийн transaction дотор). Эх үүсвэр таарахгүй бол 409. */
  async reverseEntry(tx: Tx, input: ReverseEntryInput): Promise<JournalEntry> {
    assertDate(input.date);
    const original = await this.lockEntry(tx, input.companyId, input.entryId);
    if (original.source !== input.source) {
      throw new ConflictException('Бичилтийн эх үүсвэр таарахгүй байна');
    }
    return this.reverseLocked(tx, input.companyId, original, input.userId, input.date, input.description);
  }

  /** Бичилтийг caller-ийн transaction дотор уншина (өөр компанийнх бол 404) */
  getInTx(tx: Tx, companyId: string, id: string): Promise<JournalEntry> {
    return this.loadEntry(tx, companyId, id);
  }

  // ---------------------------------------------------------------- helpers

  private assertManual(entry: EntryRow): void {
    if (entry.source !== 'manual') throw new ConflictException(SOURCE_GUARD_MESSAGE[entry.source]);
  }

  private async reverseLocked(
    tx: Tx,
    companyId: string,
    original: EntryRow,
    userId: string,
    date: string,
    descriptionInput?: string | null,
  ): Promise<JournalEntry> {
    if (original.status === 'draft') {
      throw new ConflictException('Ноорог бичилтийг буцаах боломжгүй — засах эсвэл устгана уу');
    }
    if (original.status === 'reversed' || original.reversedById) {
      throw new ConflictException('Энэ бичилт аль хэдийн буцаагдсан байна');
    }
    if (date < original.date) {
      throw new BadRequestException(`Сторногийн огноо эх бичилтийн огнооноос (${original.date}) өмнө байж болохгүй`);
    }

    const lines = await tx
      .select({
        accountId: journalLines.accountId,
        debit: journalLines.debit,
        credit: journalLines.credit,
        description: journalLines.description,
        partnerId: journalLines.partnerId,
        currency: journalLines.currency,
        amountCurrency: journalLines.amountCurrency,
      })
      .from(journalLines)
      .where(and(eq(journalLines.companyId, companyId), eq(journalLines.entryId, original.id)))
      .orderBy(asc(journalLines.lineNo));
    const reversedLines = lines.map(swapSides);
    this.assertBalanced(reversedLines);

    const period = await this.lockOpenPeriod(tx, companyId, date);
    const number = await this.nextNumber(tx, companyId, yearOfDate(date));
    const now = new Date();
    const description = (descriptionInput?.trim() || `Сторно: ${original.number} ${original.description}`).slice(
      0,
      DESCRIPTION_MAX,
    );

    const [reversal] = await tx
      .insert(journalEntries)
      .values({
        companyId,
        number,
        date,
        description,
        reference: original.number,
        status: 'posted',
        source: original.source,
        periodId: period.id,
        reversalOfId: original.id,
        createdBy: userId,
        postedBy: userId,
        postedAt: now,
      })
      .returning({ id: journalEntries.id });
    await this.insertLines(tx, companyId, reversal.id, reversedLines);
    await this.settleReversal(tx, companyId, original.id, reversal.id, date);
    await tx
      .update(journalEntries)
      .set({ status: 'reversed', reversedById: reversal.id, updatedAt: now })
      .where(and(eq(journalEntries.companyId, companyId), eq(journalEntries.id, original.id)));

    return this.loadEntry(tx, companyId, reversal.id);
  }

  /**
   * Сторно үед тооцооны (arap) дансны харилцагчтай мөрүүд: эх мөрийн хүчинтэй тулгалтыг устгана (бусад мөрүүд дахин
   * нээгдэнэ), дараа нь эх мөр ↔ сторно мөрийг (ижил данс, харилцагч, бүтэн дүн) kind='reversal'-аар хаана.
   */
  private async settleReversal(tx: Tx, companyId: string, originalId: string, reversalId: string, date: string): Promise<void> {
    // Зэрэг тулгалтыг хүлээлгэхийн тулд эх мөрүүдийг түгжинэ
    await tx.execute(
      sql`select id from ledger.journal_lines where company_id = ${companyId} and entry_id = ${originalId} order by id for update`,
    );
    await tx.execute(sql`
      delete from arap.settlements s
       where s.company_id = ${companyId} and s.kind <> 'reversal'
         and (s.debit_line_id in (select id from ledger.journal_lines where company_id = ${companyId} and entry_id = ${originalId})
           or s.credit_line_id in (select id from ledger.journal_lines where company_id = ${companyId} and entry_id = ${originalId}))`);
    await tx.execute(sql`
      insert into arap.settlements (company_id, partner_id, account_id, debit_line_id, credit_line_id, amount, date, kind, created_by)
      select o.company_id, o.partner_id, o.account_id,
             case when o.debit > 0 then o.id else r.id end, case when o.debit > 0 then r.id else o.id end,
             greatest(o.debit, o.credit), ${date}::date, 'reversal', null
        from ledger.journal_lines o
        join ledger.accounts a on a.company_id = o.company_id and a.id = o.account_id and a.partner_ledger is not null
        join ledger.journal_lines r on r.company_id = o.company_id and r.entry_id = ${reversalId} and r.line_no = o.line_no
       where o.company_id = ${companyId} and o.entry_id = ${originalId} and o.partner_id is not null`);
  }

  /** Батлахын өмнөх нийтлэг шалгалт; огнооны нээлттэй үеийг (FOR SHARE түгжсэн) буцаана */
  private async validateForPosting(
    tx: Tx,
    companyId: string,
    date: string,
    lines: (LineForCheck & { debit: string; credit: string })[],
    source: EntrySource = 'manual',
  ): Promise<PeriodRow> {
    this.assertBalanced(lines);
    await this.assertPostableAccounts(tx, companyId, lines, source);
    await this.assertActivePartners(tx, companyId, lines);
    return this.lockOpenPeriod(tx, companyId, date);
  }

  private assertBalanced(lines: { debit: string; credit: string }[]): void {
    const r = checkBalance(lines);
    if (!r.ok) throw new BadRequestException(r.errors);
  }

  /** Бичилтийн мөрийг түгжиж уншина (company_id-аар шүүнэ — өөр компанийнх бол 404) */
  private async lockEntry(tx: Tx, companyId: string, id: string): Promise<EntryRow> {
    const [entry] = await tx
      .select()
      .from(journalEntries)
      .where(and(eq(journalEntries.companyId, companyId), eq(journalEntries.id, id)))
      .for('update');
    if (!entry) throw new NotFoundException('Журналын бичилт олдсонгүй');
    return entry;
  }

  /**
   * Бүх данс энэ компанийнх, бүлэг биш, идэвхтэй эсэх. Iteration 11: валютын дансны мөр дансны валюттай ижил
   * валют, эерэг валютын дүнтэй (ханшийн тэгшитгэлд 0 байж болно); төгрөгийн дансны мөрөнд валют байхгүй.
   */
  private async assertPostableAccounts(tx: Tx, companyId: string, lines: LineForCheck[], source: EntrySource = 'manual'): Promise<void> {
    const ids = [...new Set(lines.map((l) => l.accountId))];
    if (!ids.length) return;
    const rows = await tx
      .select({
        id: accounts.id,
        code: accounts.code,
        name: accounts.name,
        isGroup: accounts.isGroup,
        isActive: accounts.isActive,
        currency: accounts.currency,
      })
      .from(accounts)
      .where(and(eq(accounts.companyId, companyId), inArray(accounts.id, ids)));
    const byId = new Map(rows.map((r) => [r.id, r]));
    const errors: string[] = [];
    for (const accountId of ids) {
      const a = byId.get(accountId);
      if (!a) errors.push(`Данс олдсонгүй: ${accountId}`);
      else if (a.isGroup) errors.push(`${a.code} ${a.name} нь бүлэг данс тул гүйлгээ бичих боломжгүй`);
      else if (!a.isActive) errors.push(`${a.code} ${a.name} данс идэвхгүй байна`);
    }
    lines.forEach((l, i) => {
      const a = byId.get(l.accountId);
      if (!a) return;
      const n = i + 1;
      if (!a.currency) {
        if (l.currency) errors.push(`${n}-р мөр: ${a.code} нь төгрөгийн данс тул валют заахгүй`);
        return;
      }
      if (!l.currency || l.amountCurrency == null) {
        errors.push(`${n}-р мөр: ${a.code} нь ${a.currency} валютын данс — валютын дүнг оруулна уу`);
      } else if (l.currency !== a.currency) {
        errors.push(`${n}-р мөр: ${a.code} дансны валют ${a.currency}, мөрөнд ${l.currency} байна`);
      } else if (dec(l.amountCurrency).lte(0) && !ZERO_CURRENCY_SOURCES.has(source)) {
        errors.push(`${n}-р мөр: валютын дүн 0-ээс их байна`);
      }
    });
    if (errors.length) throw new BadRequestException(errors);
  }

  /** Мөрөнд заасан харилцагч энэ компанийнх, идэвхтэй эсэх */
  private async assertActivePartners(tx: Tx, companyId: string, lines: { partnerId?: string | null }[]): Promise<void> {
    const ids = [...new Set(lines.map((l) => l.partnerId).filter((p): p is string => !!p))];
    if (!ids.length) return;
    const rows = await tx
      .select({ id: partners.id, name: partners.name, isActive: partners.isActive })
      .from(partners)
      .where(and(eq(partners.companyId, companyId), inArray(partners.id, ids)));
    const byId = new Map(rows.map((r) => [r.id, r]));
    const errors: string[] = [];
    for (const partnerId of ids) {
      const p = byId.get(partnerId);
      if (!p) errors.push(`Харилцагч олдсонгүй: ${partnerId}`);
      else if (!p.isActive) errors.push(`${p.name} харилцагч идэвхгүй байна`);
    }
    if (errors.length) throw new BadRequestException(errors);
  }

  /** Огноонд хамаарах тайлант үеийг FOR SHARE түгжиж авна (зэрэг хаахаас сэргийлнэ); нээлттэй байх ёстой */
  private async lockOpenPeriod(tx: Tx, companyId: string, date: string): Promise<PeriodRow> {
    const [period] = await tx
      .select()
      .from(fiscalPeriods)
      .where(
        and(eq(fiscalPeriods.companyId, companyId), lte(fiscalPeriods.startDate, date), gte(fiscalPeriods.endDate, date)),
      )
      .for('share');
    if (!period) throw new BadRequestException(`${date} огноонд тохирох тайлант үе бүртгэгдээгүй байна`);
    if (period.status !== 'open') {
      throw new BadRequestException(`${period.year} оны ${period.month}-р сарын тайлант үе хаагдсан байна`);
    }
    return period;
  }

  /** Завсаргүй дугаар: тоолуурын мөрийг SELECT ... FOR UPDATE-ээр түгжинэ; transaction буцвал дугаар ч буцна */
  private async nextNumber(tx: Tx, companyId: string, year: number): Promise<string> {
    await tx.insert(journalNumberSequences).values({ companyId, year, lastNumber: 0 }).onConflictDoNothing();
    const [seq] = await tx
      .select({ lastNumber: journalNumberSequences.lastNumber })
      .from(journalNumberSequences)
      .where(and(eq(journalNumberSequences.companyId, companyId), eq(journalNumberSequences.year, year)))
      .for('update');
    const next = seq.lastNumber + 1;
    await tx
      .update(journalNumberSequences)
      .set({ lastNumber: next })
      .where(and(eq(journalNumberSequences.companyId, companyId), eq(journalNumberSequences.year, year)));
    return formatEntryNumber(year, next);
  }

  private async insertLines(tx: Tx, companyId: string, entryId: string, lines: LedgerLineInput[]): Promise<void> {
    await tx.insert(journalLines).values(
      lines.map((l, i) => ({
        companyId,
        entryId,
        lineNo: i + 1,
        accountId: l.accountId,
        debit: fmt(dec(l.debit)),
        credit: fmt(dec(l.credit)),
        description: l.description?.trim() || null,
        partnerId: l.partnerId ?? null,
        currency: l.currency ?? null,
        amountCurrency: l.currency && l.amountCurrency != null ? fmt(dec(l.amountCurrency)) : null,
      })),
    );
  }

  private async loadEntry(tx: Tx, companyId: string, id: string): Promise<JournalEntry> {
    const [entry] = await tx
      .select()
      .from(journalEntries)
      .where(and(eq(journalEntries.companyId, companyId), eq(journalEntries.id, id)));
    if (!entry) throw new NotFoundException('Журналын бичилт олдсонгүй');

    const rows = await tx
      .select({
        id: journalLines.id,
        lineNo: journalLines.lineNo,
        accountId: journalLines.accountId,
        accountCode: accounts.code,
        accountName: accounts.name,
        debit: journalLines.debit,
        credit: journalLines.credit,
        description: journalLines.description,
        partnerId: journalLines.partnerId,
        partnerName: partners.name,
        currency: journalLines.currency,
        amountCurrency: journalLines.amountCurrency,
      })
      .from(journalLines)
      .innerJoin(accounts, and(eq(accounts.id, journalLines.accountId), eq(accounts.companyId, companyId)))
      .leftJoin(partners, and(eq(partners.id, journalLines.partnerId), eq(partners.companyId, companyId)))
      .where(and(eq(journalLines.companyId, companyId), eq(journalLines.entryId, id)))
      .orderBy(asc(journalLines.lineNo));

    const lines: JournalLine[] = rows.map((r) => ({
      ...r,
      debit: fmt(dec(r.debit)),
      credit: fmt(dec(r.credit)),
      partnerName: r.partnerName ?? null,
      currency: (r.currency as JournalLine['currency']) ?? null,
      amountCurrency: r.amountCurrency != null ? fmt(dec(r.amountCurrency)) : null,
    }));
    const totalDebit = lines.reduce((a, l) => a.plus(l.debit), ZERO);
    const totalCredit = lines.reduce((a, l) => a.plus(l.credit), ZERO);
    return {
      ...toSummary(entry, fmt(totalDebit), fmt(totalCredit)),
      lines,
      reversalOfId: entry.reversalOfId,
      reversedById: entry.reversedById,
      postedAt: entry.postedAt ? entry.postedAt.toISOString() : null,
    };
  }
}

function toSummary(e: EntryRow, totalDebit: string, totalCredit: string): JournalEntrySummary {
  return {
    id: e.id,
    number: e.number,
    date: e.date,
    description: e.description,
    reference: e.reference,
    status: e.status,
    totalDebit,
    totalCredit,
    createdAt: e.createdAt.toISOString(),
    source: e.source,
  };
}
