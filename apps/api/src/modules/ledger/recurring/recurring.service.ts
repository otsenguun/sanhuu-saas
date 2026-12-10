import { ConflictException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import {
  RECURRING_MAX_DUE_PER_ENTRY,
  type RecurringDueItem,
  type RecurringEntry,
  type RecurringEntryDetail,
  type RecurringEntryInput,
  type RecurringFrequency,
  type RecurringGenerateInput,
  type RecurringGenerateResult,
} from '@sanhuu/shared';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import {
  accounts,
  journalEntries,
  partners,
  recurringEntries,
  recurringEntryLines,
  recurringEntryRuns,
} from '../../../db/schema';
import { today } from '../../arap/arap.domain';
import { dec, fmt, ZERO } from '../domain/money';
import { nextOccurrence, occurrences, type RecurrenceRule, substitutePlaceholders } from '../domain/recurring';
import { assertDate, PG_UNIQUE_VIOLATION, pgErrorCode } from '../ledger.common';
import { JournalService } from '../journal/journal.service';

type TemplateRow = typeof recurringEntries.$inferSelect;
type LineRow = typeof recurringEntryLines.$inferSelect;

/** Нэг generate дуудлагад нэг загварт үүсгэх давталтын дээд хэмжээ (хамгаалалт) */
const GENERATE_MAX_PER_ENTRY = 600;

const ruleOf = (t: Pick<TemplateRow, 'frequency' | 'dayOfMonth' | 'startDate' | 'endDate'>): RecurrenceRule => ({
  frequency: t.frequency as RecurringFrequency,
  dayOfMonth: t.dayOfMonth,
  startDate: t.startDate,
  endDate: t.endDate,
});

const totalDebit = (lines: Pick<LineRow, 'debit'>[]) => lines.reduce((a, l) => a.plus(l.debit), ZERO);

function errorMessage(err: unknown): string {
  if (err instanceof HttpException) {
    const r = err.getResponse();
    const m = typeof r === 'string' ? r : (r as { message?: string | string[] }).message;
    if (Array.isArray(m)) return m.join('; ');
    if (m) return m;
    return err.message;
  }
  return 'Бичилт үүсгэх үед алдаа гарлаа';
}

@Injectable()
export class RecurringService {
  constructor(
    private readonly dbs: DbService,
    private readonly journal: JournalService,
  ) {}

  // ---------------------------------------------------------------- CRUD

  list(companyId: string, includeInactive: boolean): Promise<RecurringEntry[]> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const rows = await tx
        .select()
        .from(recurringEntries)
        .where(and(eq(recurringEntries.companyId, companyId), includeInactive ? undefined : eq(recurringEntries.isActive, true)))
        .orderBy(asc(recurringEntries.name), asc(recurringEntries.createdAt));
      return this.toDtos(tx, companyId, rows);
    });
  }

  get(companyId: string, id: string): Promise<RecurringEntryDetail> {
    return this.dbs.withTenant(companyId, (tx) => this.loadDetail(tx, companyId, id));
  }

  create(companyId: string, userId: string, input: RecurringEntryInput): Promise<RecurringEntry> {
    this.assertDates(input);
    return this.dbs.withTenant(companyId, async (tx) => {
      await this.journal.assertLinesValid(tx, companyId, input.lines);
      const [row] = await tx
        .insert(recurringEntries)
        .values({
          companyId,
          name: input.name.trim(),
          description: input.description.trim(),
          reference: input.reference?.trim() || null,
          frequency: input.frequency,
          dayOfMonth: input.dayOfMonth,
          startDate: input.startDate,
          endDate: input.endDate,
          autoPost: input.autoPost,
          isActive: input.isActive,
          nextDate: nextOccurrence(input, null),
          createdBy: userId,
        })
        .returning();
      await this.insertLines(tx, companyId, row.id, input.lines);
      return (await this.toDtos(tx, companyId, [row]))[0];
    });
  }

  update(companyId: string, id: string, input: RecurringEntryInput): Promise<RecurringEntry> {
    this.assertDates(input);
    return this.dbs.withTenant(companyId, async (tx) => {
      const cur = await this.lockTemplate(tx, companyId, id);
      await this.journal.assertLinesValid(tx, companyId, input.lines);
      // lastGeneratedDate-ийн САРААС хойшхи эхний давталт — нэг сард хоёр бичилт үүсэхгүй
      const nextDate = nextOccurrence(input, cur.lastGeneratedDate);
      const [row] = await tx
        .update(recurringEntries)
        .set({
          name: input.name.trim(),
          description: input.description.trim(),
          reference: input.reference?.trim() || null,
          frequency: input.frequency,
          dayOfMonth: input.dayOfMonth,
          startDate: input.startDate,
          endDate: input.endDate,
          autoPost: input.autoPost,
          isActive: input.isActive,
          nextDate,
          updatedAt: new Date(),
        })
        .where(and(eq(recurringEntries.companyId, companyId), eq(recurringEntries.id, id)))
        .returning();
      await tx
        .delete(recurringEntryLines)
        .where(and(eq(recurringEntryLines.companyId, companyId), eq(recurringEntryLines.recurringEntryId, id)));
      await this.insertLines(tx, companyId, id, input.lines);
      return (await this.toDtos(tx, companyId, [row]))[0];
    });
  }

  remove(companyId: string, id: string): Promise<void> {
    return this.dbs.withTenant(companyId, async (tx) => {
      await this.lockTemplate(tx, companyId, id);
      const [{ n }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(recurringEntryRuns)
        .where(and(eq(recurringEntryRuns.companyId, companyId), eq(recurringEntryRuns.recurringEntryId, id)));
      if (n > 0) {
        throw new ConflictException('Энэ загвараас бичилт үүссэн тул устгах боломжгүй — идэвхгүй болгоно уу');
      }
      await tx.delete(recurringEntries).where(and(eq(recurringEntries.companyId, companyId), eq(recurringEntries.id, id)));
    });
  }

  // ---------------------------------------------------------------- due / generate

  due(companyId: string, asOfInput?: string): Promise<RecurringDueItem[]> {
    const asOf = asOfInput ?? today();
    assertDate(asOf, 'asOf');
    return this.dbs.withTenant(companyId, async (tx) => {
      const templates = await this.activeTemplates(tx, companyId);
      const linesBy = await this.linesByTemplate(tx, companyId, templates.map((t) => t.id));
      const items: RecurringDueItem[] = [];
      for (const t of templates) {
        const amount = fmt(totalDebit(linesBy.get(t.id) ?? []));
        for (const occurrenceDate of occurrences(ruleOf(t), t.lastGeneratedDate, asOf, RECURRING_MAX_DUE_PER_ENTRY)) {
          items.push({
            recurringEntryId: t.id,
            name: t.name,
            occurrenceDate,
            amount,
            autoPost: t.autoPost,
            description: substitutePlaceholders(t.description, occurrenceDate),
          });
        }
      }
      return items.sort(
        (a, b) => a.occurrenceDate.localeCompare(b.occurrenceDate) || a.name.localeCompare(b.name) || a.recurringEntryId.localeCompare(b.recurringEntryId),
      );
    });
  }

  async generate(companyId: string, userId: string, input: RecurringGenerateInput): Promise<RecurringGenerateResult> {
    assertDate(input.asOf, 'asOf');
    const templates = await this.dbs.withTenant(companyId, async (tx) => {
      const rows = await this.activeTemplates(tx, companyId, input.ids);
      return rows;
    });
    const result: RecurringGenerateResult = { created: [], errors: [] };
    for (const t of templates) {
      const dates = occurrences(ruleOf(t), t.lastGeneratedDate, input.asOf, GENERATE_MAX_PER_ENTRY);
      for (const occurrenceDate of dates) {
        try {
          const created = await this.dbs.withTenant(companyId, (tx) => this.generateOne(tx, companyId, userId, t.id, occurrenceDate));
          if (created) result.created.push({ recurringEntryId: t.id, occurrenceDate, ...created });
        } catch (err) {
          if (pgErrorCode(err) === PG_UNIQUE_VIOLATION) continue; // зэрэг дуудлага аль хэдийн үүсгэсэн
          // Дараалал алдагдахгүйн тулд тухайн загварын үлдсэн давталтыг алгасна
          result.errors.push({ recurringEntryId: t.id, occurrenceDate, message: errorMessage(err) });
          break;
        }
      }
    }
    return result;
  }

  /**
   * Нэг давталтыг нэг transaction-д үүсгэнэ. Загварыг түгжиж, run мөрийг эхэлж оруулна (unique зөрчил = аль хэдийн үүссэн),
   * дараа нь журналын бичилтийг үндсэн JournalService-ээр үүсгэнэ. Аль хэдийн үүссэн бол null.
   */
  private async generateOne(
    tx: Tx,
    companyId: string,
    userId: string,
    templateId: string,
    occurrenceDate: string,
  ): Promise<{ journalEntryId: string; number: string | null; status: 'draft' | 'posted' } | null> {
    const t = await this.lockTemplate(tx, companyId, templateId);
    if (!t.isActive) return null;
    if (t.lastGeneratedDate && occurrenceDate <= t.lastGeneratedDate) return null;
    const [existing] = await tx
      .select({ id: recurringEntryRuns.id })
      .from(recurringEntryRuns)
      .where(
        and(
          eq(recurringEntryRuns.companyId, companyId),
          eq(recurringEntryRuns.recurringEntryId, templateId),
          eq(recurringEntryRuns.occurrenceDate, occurrenceDate),
        ),
      );
    if (existing) return null;

    const [run] = await tx
      .insert(recurringEntryRuns)
      .values({ companyId, recurringEntryId: templateId, occurrenceDate })
      .returning({ id: recurringEntryRuns.id });

    const lines = await this.templateLines(tx, companyId, templateId);
    const entryInput = {
      date: occurrenceDate,
      description: substitutePlaceholders(t.description, occurrenceDate),
      reference: t.reference ?? undefined,
      lines: lines.map((l) => ({
        accountId: l.accountId,
        debit: l.debit,
        credit: l.credit,
        description: l.description ? substitutePlaceholders(l.description, occurrenceDate) : undefined,
        partnerId: l.partnerId,
      })),
    };
    const entry = t.autoPost
      ? await this.journal.createPostedEntry(tx, { companyId, userId, source: 'manual', ...entryInput })
      : await this.journal.createDraftInTx(tx, companyId, userId, entryInput);

    await tx.update(recurringEntryRuns).set({ journalEntryId: entry.id }).where(eq(recurringEntryRuns.id, run.id));
    await tx
      .update(recurringEntries)
      .set({
        lastGeneratedDate: occurrenceDate,
        nextDate: nextOccurrence(ruleOf(t), occurrenceDate),
        updatedAt: new Date(),
      })
      .where(and(eq(recurringEntries.companyId, companyId), eq(recurringEntries.id, templateId)));
    return { journalEntryId: entry.id, number: entry.number, status: t.autoPost ? 'posted' : 'draft' };
  }

  // ---------------------------------------------------------------- helpers

  private assertDates(input: { startDate: string; endDate: string | null }): void {
    assertDate(input.startDate, 'Эхлэх огноо');
    if (input.endDate) assertDate(input.endDate, 'Дуусах огноо');
  }

  private async lockTemplate(tx: Tx, companyId: string, id: string): Promise<TemplateRow> {
    const [row] = await tx
      .select()
      .from(recurringEntries)
      .where(and(eq(recurringEntries.companyId, companyId), eq(recurringEntries.id, id)))
      .for('update');
    if (!row) throw new NotFoundException('Давтагдах бичилт олдсонгүй');
    return row;
  }

  private activeTemplates(tx: Tx, companyId: string, ids?: string[]): Promise<TemplateRow[]> {
    return tx
      .select()
      .from(recurringEntries)
      .where(
        and(
          eq(recurringEntries.companyId, companyId),
          eq(recurringEntries.isActive, true),
          ids ? inArray(recurringEntries.id, ids) : undefined,
        ),
      )
      .orderBy(asc(recurringEntries.name), asc(recurringEntries.id));
  }

  private templateLines(tx: Tx, companyId: string, id: string): Promise<LineRow[]> {
    return tx
      .select()
      .from(recurringEntryLines)
      .where(and(eq(recurringEntryLines.companyId, companyId), eq(recurringEntryLines.recurringEntryId, id)))
      .orderBy(asc(recurringEntryLines.lineNo));
  }

  private async linesByTemplate(tx: Tx, companyId: string, ids: string[]): Promise<Map<string, LineRow[]>> {
    const map = new Map<string, LineRow[]>();
    if (!ids.length) return map;
    const rows = await tx
      .select()
      .from(recurringEntryLines)
      .where(and(eq(recurringEntryLines.companyId, companyId), inArray(recurringEntryLines.recurringEntryId, ids)))
      .orderBy(asc(recurringEntryLines.lineNo));
    for (const r of rows) {
      const arr = map.get(r.recurringEntryId) ?? [];
      arr.push(r);
      map.set(r.recurringEntryId, arr);
    }
    return map;
  }

  private async insertLines(tx: Tx, companyId: string, id: string, lines: RecurringEntryInput['lines']): Promise<void> {
    await tx.insert(recurringEntryLines).values(
      lines.map((l, i) => ({
        companyId,
        recurringEntryId: id,
        lineNo: i + 1,
        accountId: l.accountId,
        debit: fmt(dec(l.debit)),
        credit: fmt(dec(l.credit)),
        description: l.description?.trim() || null,
        partnerId: l.partnerId ?? null,
      })),
    );
  }

  private async toDtos(tx: Tx, companyId: string, rows: TemplateRow[]): Promise<RecurringEntry[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const lineRows = await tx
      .select({
        recurringEntryId: recurringEntryLines.recurringEntryId,
        lineNo: recurringEntryLines.lineNo,
        accountId: recurringEntryLines.accountId,
        accountCode: accounts.code,
        accountName: accounts.name,
        debit: recurringEntryLines.debit,
        credit: recurringEntryLines.credit,
        description: recurringEntryLines.description,
        partnerId: recurringEntryLines.partnerId,
        partnerName: partners.name,
      })
      .from(recurringEntryLines)
      .innerJoin(accounts, and(eq(accounts.id, recurringEntryLines.accountId), eq(accounts.companyId, companyId)))
      .leftJoin(partners, and(eq(partners.id, recurringEntryLines.partnerId), eq(partners.companyId, companyId)))
      .where(and(eq(recurringEntryLines.companyId, companyId), inArray(recurringEntryLines.recurringEntryId, ids)))
      .orderBy(asc(recurringEntryLines.lineNo));
    const counts = await tx
      .select({ id: recurringEntryRuns.recurringEntryId, n: sql<number>`count(*)::int` })
      .from(recurringEntryRuns)
      .where(and(eq(recurringEntryRuns.companyId, companyId), inArray(recurringEntryRuns.recurringEntryId, ids)))
      .groupBy(recurringEntryRuns.recurringEntryId);
    const countBy = new Map(counts.map((c) => [c.id, c.n]));

    return rows.map((r) => {
      const lines = lineRows
        .filter((l) => l.recurringEntryId === r.id)
        .map(({ recurringEntryId: _ignored, ...l }) => ({
          ...l,
          debit: fmt(dec(l.debit)),
          credit: fmt(dec(l.credit)),
          partnerName: l.partnerName ?? null,
        }));
      return {
        id: r.id,
        name: r.name,
        description: r.description,
        reference: r.reference,
        frequency: r.frequency as RecurringFrequency,
        dayOfMonth: r.dayOfMonth,
        startDate: r.startDate,
        endDate: r.endDate,
        autoPost: r.autoPost,
        isActive: r.isActive,
        amount: fmt(totalDebit(lines)),
        lines,
        nextDate: r.nextDate,
        lastGeneratedDate: r.lastGeneratedDate,
        generatedCount: countBy.get(r.id) ?? 0,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  private async loadDetail(tx: Tx, companyId: string, id: string): Promise<RecurringEntryDetail> {
    const [row] = await tx
      .select()
      .from(recurringEntries)
      .where(and(eq(recurringEntries.companyId, companyId), eq(recurringEntries.id, id)));
    if (!row) throw new NotFoundException('Давтагдах бичилт олдсонгүй');
    const [dto] = await this.toDtos(tx, companyId, [row]);
    const runs = await tx
      .select({
        occurrenceDate: recurringEntryRuns.occurrenceDate,
        journalEntryId: recurringEntryRuns.journalEntryId,
        createdAt: recurringEntryRuns.createdAt,
        number: journalEntries.number,
        status: journalEntries.status,
      })
      .from(recurringEntryRuns)
      .leftJoin(journalEntries, and(eq(journalEntries.id, recurringEntryRuns.journalEntryId), eq(journalEntries.companyId, companyId)))
      .where(and(eq(recurringEntryRuns.companyId, companyId), eq(recurringEntryRuns.recurringEntryId, id)))
      .orderBy(desc(recurringEntryRuns.occurrenceDate));
    return {
      ...dto,
      generated: runs.map((r) => ({
        occurrenceDate: r.occurrenceDate,
        journalEntryId: r.journalEntryId,
        number: r.number ?? null,
        status: r.status ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }
}
