import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { OpeningBalances, OpeningBalancesInput } from '@sanhuu/shared';
import { and, asc, count, desc, eq, gte, inArray, isNull, lt, lte, ne, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { fiscalPeriods, journalEntries } from '../../../db/schema';
import { JournalService } from '../../ledger/journal/journal.service';
import { assertDate, BOOKED_STATUSES, OPENING_SOURCE, type PeriodRow } from '../../ledger/ledger.common';
import { normalizeOpeningLines, openingImbalanceMessage } from '../domain/opening';
import { OPENING_ENTRY_DESCRIPTION } from '../statements.common';

type EntryRow = typeof journalEntries.$inferSelect;

const periodLabel = (p: { year: number; month: number }) => `${p.year} оны ${p.month}-р сарын тайлант үе`;

/**
 * Эхний үлдэгдэл: компанид идэвхтэй ЯГ НЭГ журналын бичилт (source='opening', status='posted', сторно биш).
 *
 * Солих арга — СТОРНО + ШИНЭ (нэг transaction-д): хуучин бичилтийг өөрийн огноогоор нь сторнодож
 * (JournalService.reverseEntry), шинийг батална (createPostedEntry). Яагаад устгаж дахин үүсгэхгүй вэ:
 *  - "батлагдсан бичилтийг засахгүй, устгахгүй, засварыг сторногоор" (PLAN §2.3.2) зарчим хэвээр, түүх үлдэнэ;
 *  - журналын завсаргүй дугаарлалт эвдрэхгүй; ledger-ийн дотоод API-аас өөр зүйл хэрэггүй.
 * Сторно ба хуучин бичилт хоёулаа source='opening', ижил огноотой тул тайланд бие биеэ тэглэнэ.
 * Зэрэг хүсэлтийг компанийн advisory lock-оор дараалуулна.
 */
@Injectable()
export class OpeningBalancesService {
  constructor(
    private readonly dbs: DbService,
    private readonly journal: JournalService,
  ) {}

  get(companyId: string): Promise<OpeningBalances> {
    return this.dbs.withTenant(companyId, (tx) => this.load(tx, companyId));
  }

  replace(companyId: string, userId: string, input: OpeningBalancesInput): Promise<OpeningBalances> {
    return this.dbs.withTenant(companyId, (tx) => this.replaceInTx(tx, companyId, userId, input));
  }

  /** `replace`-ийн логик — дуудагчийн transaction дотор (data-import). `tx` нь `withTenant(companyId, ...)`-аас. */
  async replaceInTx(tx: Tx, companyId: string, userId: string, input: OpeningBalancesInput): Promise<OpeningBalances> {
    if (input.date) assertDate(input.date, 'Эхний үлдэгдлийн огноо');
    const opening = normalizeOpeningLines(input.lines);
    if (!opening.difference.isZero()) throw new BadRequestException(openingImbalanceMessage(opening));

    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`statements.opening:${companyId}`}))`);
    const current = await this.findActive(tx, companyId, true);
    const date = input.date ?? current?.date ?? (await this.firstOpenPeriod(tx, companyId))?.startDate;
    if (!date) {
      throw new BadRequestException('Нээлттэй тайлант үе байхгүй тул эхний үлдэгдлийн огноог тодорхойлох боломжгүй');
    }

    if (current) {
      const p = await this.periodOf(tx, companyId, current.date);
      if (!p || p.status !== 'open') {
        throw new ConflictException(
          `Эхний үлдэгдлийн бичилтийн (${current.number}, ${current.date}) ` +
            `${p ? periodLabel(p) : 'тайлант үе'} хаагдсан тул эхний үлдэгдлийг солих боломжгүй`,
        );
      }
    }

    if (opening.lines.length) {
      const p = await this.periodOf(tx, companyId, date);
      if (!p) throw new BadRequestException(`${date} огноонд тохирох тайлант үе бүртгэгдээгүй байна`);
      if (p.status !== 'open') {
        throw new ConflictException(`${periodLabel(p)} хаагдсан тул ${date} огноогоор эхний үлдэгдэл оруулах боломжгүй`);
      }
      // Эхний үлдэгдэл = тухайн огнооны өмнөх бүх түүх. Өмнө нь бичилт байвал давхар тооцогдоно.
      const [{ n: earlier }] = await tx
        .select({ n: count() })
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.companyId, companyId),
            ne(journalEntries.source, OPENING_SOURCE),
            inArray(journalEntries.status, [...BOOKED_STATUSES]),
            lt(journalEntries.date, date),
          ),
        );
      if (earlier > 0) {
        throw new ConflictException(
          `Эхний үлдэгдлийн огнооноос (${date}) өмнө ${earlier} батлагдсан бичилт байна — ` +
            'эхний үлдэгдлийн огноо хамгийн эхний бичилтээс өмнө байх ёстой',
        );
      }
    }

    if (current) {
      await this.journal.reverseEntry(tx, {
        companyId,
        userId,
        entryId: current.id,
        date: current.date,
        source: OPENING_SOURCE,
        description: `Эхний үлдэгдэл солигдсон: ${current.number} бичилтийн сторно`,
      });
    }
    if (opening.lines.length) {
      await this.journal.createPostedEntry(tx, {
        companyId,
        userId,
        date,
        description: OPENING_ENTRY_DESCRIPTION,
        source: OPENING_SOURCE,
        lines: opening.lines,
      });
    }
    return this.load(tx, companyId);
  }

  // ---------------------------------------------------------------- helpers

  private async load(tx: Tx, companyId: string): Promise<OpeningBalances> {
    const current = await this.findActive(tx, companyId, false);
    const firstOpen = await this.firstOpenPeriod(tx, companyId);
    if (!current) {
      return {
        entry: null,
        defaultDate: firstOpen?.startDate ?? null,
        editable: !!firstOpen,
        lines: [],
        totalDebit: '0.00',
        totalCredit: '0.00',
      };
    }
    const entry = await this.journal.getInTx(tx, companyId, current.id);
    const period = await this.periodOf(tx, companyId, current.date);
    return {
      entry: { id: entry.id, number: entry.number!, date: entry.date, postedAt: entry.postedAt },
      defaultDate: firstOpen?.startDate ?? null,
      editable: period?.status === 'open',
      lines: entry.lines.map((l) => ({
        accountId: l.accountId,
        accountCode: l.accountCode,
        accountName: l.accountName,
        partnerId: l.partnerId ?? null,
        partnerName: l.partnerName ?? null,
        debit: l.debit,
        credit: l.credit,
      })),
      totalDebit: entry.totalDebit,
      totalCredit: entry.totalCredit,
    };
  }

  /** Идэвхтэй эхний үлдэгдлийн бичилт: source='opening', батлагдсан, өөрөө сторно биш */
  private async findActive(tx: Tx, companyId: string, lock: boolean): Promise<EntryRow | undefined> {
    const q = tx
      .select()
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.companyId, companyId),
          eq(journalEntries.source, OPENING_SOURCE),
          eq(journalEntries.status, 'posted'),
          isNull(journalEntries.reversalOfId),
        ),
      )
      .orderBy(desc(journalEntries.createdAt))
      .limit(1);
    const [row] = lock ? await q.for('update') : await q;
    return row;
  }

  private async firstOpenPeriod(tx: Tx, companyId: string): Promise<PeriodRow | undefined> {
    const [p] = await tx
      .select()
      .from(fiscalPeriods)
      .where(and(eq(fiscalPeriods.companyId, companyId), eq(fiscalPeriods.status, 'open')))
      .orderBy(asc(fiscalPeriods.startDate))
      .limit(1);
    return p;
  }

  private async periodOf(tx: Tx, companyId: string, date: string): Promise<PeriodRow | undefined> {
    const [p] = await tx
      .select()
      .from(fiscalPeriods)
      .where(
        and(eq(fiscalPeriods.companyId, companyId), lte(fiscalPeriods.startDate, date), gte(fiscalPeriods.endDate, date)),
      );
    return p;
  }
}
