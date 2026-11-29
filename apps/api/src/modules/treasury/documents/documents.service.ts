import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  type CancelCashDocumentInput,
  type CashDocument,
  type CashDocumentInput,
  type CashDocumentQuery,
  type CashDocType,
  type Paginated,
} from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, count, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import {
  accounts,
  cashBankAccounts,
  cashDocuments,
  cashDocumentSequences,
  journalEntries,
  partners,
  transactionTemplates,
} from '../../../db/schema';
import { JournalService } from '../../ledger/journal/journal.service';
import { assertDate } from '../../ledger/ledger.common';
import { buildDocumentLines } from '../domain/cash-rules';
import { formatCashDocNumber, seriesFor } from '../domain/numbering';
import { assertCashSufficient, assertCounterAccount, type CashBankAccountRow } from '../treasury.common';

type DocRow = typeof cashDocuments.$inferSelect;
type DocFields = Pick<DocRow, 'type' | 'cashBankAccountId' | 'templateId' | 'counterAccountId' | 'partnerId'>;

const DESCRIPTION_MAX = 500;
const TYPE_GENITIVE: Record<CashDocType, string> = { receipt: 'орлогын', payment: 'зарлагын' };

@Injectable()
export class DocumentsService {
  constructor(
    private readonly dbs: DbService,
    private readonly journal: JournalService,
  ) {}

  // ---------------------------------------------------------------- queries

  list(companyId: string, q: CashDocumentQuery): Promise<Paginated<CashDocument>> {
    if (q.from) assertDate(q.from, 'Эхлэх огноо');
    if (q.to) assertDate(q.to, 'Дуусах огноо');
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 50;
    return this.dbs.withTenant(companyId, async (tx) => {
      const where = and(
        eq(cashDocuments.companyId, companyId),
        q.cashBankAccountId ? eq(cashDocuments.cashBankAccountId, q.cashBankAccountId) : undefined,
        q.type ? eq(cashDocuments.type, q.type) : undefined,
        q.status ? eq(cashDocuments.status, q.status) : undefined,
        q.from ? gte(cashDocuments.date, q.from) : undefined,
        q.to ? lte(cashDocuments.date, q.to) : undefined,
      );
      const [{ total }] = await tx.select({ total: count() }).from(cashDocuments).where(where);
      const rows = await this.selectDocs(tx, companyId)
        .where(where)
        .orderBy(desc(cashDocuments.date), sql`${cashDocuments.number} desc nulls first`, desc(cashDocuments.createdAt))
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      return { items: rows.map(toDto), total, page, pageSize };
    });
  }

  get(companyId: string, id: string): Promise<CashDocument> {
    return this.dbs.withTenant(companyId, (tx) => this.load(tx, companyId, id));
  }

  // ---------------------------------------------------------------- drafts

  create(companyId: string, userId: string, input: CashDocumentInput): Promise<CashDocument> {
    assertDate(input.date);
    return this.dbs.withTenant(companyId, async (tx) => {
      const fields = this.fieldsOf(input);
      await this.validate(tx, companyId, fields);
      const [row] = await tx
        .insert(cashDocuments)
        .values({
          companyId,
          ...fields,
          date: input.date,
          amount: new Decimal(input.amount).toFixed(2),
          description: input.description.trim(),
          personName: input.personName?.trim() || null,
          status: 'draft',
          createdBy: userId,
        })
        .returning({ id: cashDocuments.id });
      return this.load(tx, companyId, row.id);
    });
  }

  update(companyId: string, id: string, input: CashDocumentInput): Promise<CashDocument> {
    assertDate(input.date);
    return this.dbs.withTenant(companyId, async (tx) => {
      const doc = await this.lock(tx, companyId, id);
      if (doc.status !== 'draft') throw new ConflictException('Зөвхөн ноорог баримтыг засах боломжтой');
      const fields = this.fieldsOf(input);
      await this.validate(tx, companyId, fields);
      await tx
        .update(cashDocuments)
        .set({
          ...fields,
          date: input.date,
          amount: new Decimal(input.amount).toFixed(2),
          description: input.description.trim(),
          personName: input.personName?.trim() || null,
          updatedAt: new Date(),
        })
        .where(and(eq(cashDocuments.companyId, companyId), eq(cashDocuments.id, id)));
      return this.load(tx, companyId, id);
    });
  }

  remove(companyId: string, id: string): Promise<void> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const doc = await this.lock(tx, companyId, id);
      if (doc.status !== 'draft') {
        throw new ConflictException('Батлагдсан баримтыг устгах боломжгүй — цуцлах үйлдлийг ашиглана уу');
      }
      await tx.delete(cashDocuments).where(and(eq(cashDocuments.companyId, companyId), eq(cashDocuments.id, id)));
    });
  }

  // ---------------------------------------------------------------- post / cancel

  /**
   * Батлах (нэг transaction): бүх шалгалтыг дахин хийж, касс/харилцахыг түгжинэ; кассын зарлага бол үлдэгдэл
   * хасах болохгүйг шалгана; цувралын дараагийн дугаар + source=treasury батлагдсан журналын бичилт үүсгэнэ.
   * Аль нэг алхам (жишээ нь хаалттай үе) алдаа гарвал дугаар, бичилт бүгд буцна.
   */
  post(companyId: string, id: string, userId: string): Promise<CashDocument> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const doc = await this.lock(tx, companyId, id);
      if (doc.status !== 'draft') throw new ConflictException('Зөвхөн ноорог баримтыг батлах боломжтой');
      const cba = await this.validate(tx, companyId, doc, { lockAccount: true });
      if (doc.type === 'payment') await assertCashSufficient(tx, companyId, cba, doc.date, doc.amount);

      const number = await this.nextNumber(tx, companyId, seriesFor(cba.kind, doc.type), Number(doc.date.slice(0, 4)));
      const entry = await this.journal.createPostedEntry(tx, {
        companyId,
        userId,
        date: doc.date,
        description: doc.description,
        reference: number,
        source: 'treasury',
        lines: buildDocumentLines({
          type: doc.type,
          cashAccountId: cba.accountId,
          counterAccountId: doc.counterAccountId,
          amount: doc.amount,
          partnerId: doc.partnerId,
        }),
      });

      const now = new Date();
      await tx
        .update(cashDocuments)
        .set({ status: 'posted', number, journalEntryId: entry.id, postedBy: userId, postedAt: now, updatedAt: now })
        .where(and(eq(cashDocuments.companyId, companyId), eq(cashDocuments.id, id)));
      return this.load(tx, companyId, id);
    });
  }

  /**
   * Цуцлах (нэг transaction): журналын бичилтийг өгсөн огноонд сторнодож, баримтыг cancelled болгоно.
   * Кассын орлогыг цуцлахад кассын үлдэгдэл хасах болох бол 400.
   */
  cancel(companyId: string, id: string, userId: string, input: CancelCashDocumentInput): Promise<CashDocument> {
    assertDate(input.date);
    return this.dbs.withTenant(companyId, async (tx) => {
      const doc = await this.lock(tx, companyId, id);
      if (doc.status === 'draft') throw new ConflictException('Ноорог баримтыг цуцлах шаардлагагүй — устгана уу');
      if (doc.status === 'cancelled') throw new ConflictException('Баримт аль хэдийн цуцлагдсан байна');
      if (input.date < doc.date) {
        throw new BadRequestException(`Цуцлах огноо баримтын огнооноос (${doc.date}) өмнө байж болохгүй`);
      }
      const cba = await this.lockAccount(tx, companyId, doc.cashBankAccountId);
      if (doc.type === 'receipt') await assertCashSufficient(tx, companyId, cba, input.date, doc.amount);

      const reason = input.reason?.trim();
      const description = `Цуцлав: ${doc.number} ${doc.description}${reason ? ` (${reason})` : ''}`.slice(0, DESCRIPTION_MAX);
      const reversal = await this.journal.reverseEntry(tx, {
        companyId,
        userId,
        entryId: doc.journalEntryId!,
        date: input.date,
        description,
        source: 'treasury',
      });

      const now = new Date();
      await tx
        .update(cashDocuments)
        .set({
          status: 'cancelled',
          reversalEntryId: reversal.id,
          cancelReason: reason || null,
          cancelledBy: userId,
          cancelledAt: now,
          updatedAt: now,
        })
        .where(and(eq(cashDocuments.companyId, companyId), eq(cashDocuments.id, id)));
      return this.load(tx, companyId, id);
    });
  }

  // ---------------------------------------------------------------- helpers

  private fieldsOf(input: CashDocumentInput): DocFields {
    return {
      type: input.type,
      cashBankAccountId: input.cashBankAccountId,
      templateId: input.templateId ?? null,
      counterAccountId: input.counterAccountId,
      partnerId: input.partnerId ?? null,
    };
  }

  /**
   * Баримтын бүх холбоосыг шалгана: касс/харилцах идэвхтэй; загвар (байвал) идэвхтэй, чиглэл нь төрөлтэй таарна,
   * requiresPartner бол харилцагч заавал; харьцсан данс бүлэг биш, идэвхтэй, касс/харилцахын данс биш;
   * харилцагч энэ компанийнх, идэвхтэй.
   */
  private async validate(
    tx: Tx,
    companyId: string,
    doc: DocFields,
    opts: { lockAccount?: boolean } = {},
  ): Promise<CashBankAccountRow> {
    const cba = opts.lockAccount
      ? await this.lockAccount(tx, companyId, doc.cashBankAccountId)
      : await this.findAccount(tx, companyId, doc.cashBankAccountId);
    if (!cba.isActive) throw new BadRequestException(`${cba.name} идэвхгүй байна`);

    if (doc.templateId) {
      const [t] = await tx
        .select()
        .from(transactionTemplates)
        .where(and(eq(transactionTemplates.companyId, companyId), eq(transactionTemplates.id, doc.templateId)));
      if (!t) throw new BadRequestException('Гүйлгээний загвар олдсонгүй');
      if (!t.isActive) throw new BadRequestException(`"${t.name}" гүйлгээний загвар идэвхгүй байна`);
      if (t.direction !== doc.type) {
        throw new BadRequestException(
          `"${t.name}" загвар нь ${TYPE_GENITIVE[t.direction]} загвар тул ${TYPE_GENITIVE[doc.type]} баримтад ашиглах боломжгүй`,
        );
      }
      if (t.requiresPartner && !doc.partnerId) {
        throw new BadRequestException(`"${t.name}" загварт харилцагч заавал сонгоно`);
      }
    }

    await assertCounterAccount(tx, companyId, doc.counterAccountId);

    if (doc.partnerId) {
      const [p] = await tx
        .select({ name: partners.name, isActive: partners.isActive })
        .from(partners)
        .where(and(eq(partners.companyId, companyId), eq(partners.id, doc.partnerId)));
      if (!p) throw new BadRequestException('Харилцагч олдсонгүй');
      if (!p.isActive) throw new BadRequestException(`${p.name} харилцагч идэвхгүй байна`);
    }
    return cba;
  }

  private async findAccount(tx: Tx, companyId: string, id: string): Promise<CashBankAccountRow> {
    const [cba] = await tx
      .select()
      .from(cashBankAccounts)
      .where(and(eq(cashBankAccounts.companyId, companyId), eq(cashBankAccounts.id, id)));
    if (!cba) throw new BadRequestException('Касс/харилцах данс олдсонгүй');
    return cba;
  }

  /** Касс/харилцахын мөрийг FOR UPDATE түгжинэ — нэг дансны батлалт/цуцлалт/шилжүүлэг дараалан явна */
  private async lockAccount(tx: Tx, companyId: string, id: string): Promise<CashBankAccountRow> {
    const [cba] = await tx
      .select()
      .from(cashBankAccounts)
      .where(and(eq(cashBankAccounts.companyId, companyId), eq(cashBankAccounts.id, id)))
      .for('update');
    if (!cba) throw new BadRequestException('Касс/харилцах данс олдсонгүй');
    return cba;
  }

  private async lock(tx: Tx, companyId: string, id: string): Promise<DocRow> {
    const [doc] = await tx
      .select()
      .from(cashDocuments)
      .where(and(eq(cashDocuments.companyId, companyId), eq(cashDocuments.id, id)))
      .for('update');
    if (!doc) throw new NotFoundException('Мөнгөн баримт олдсонгүй');
    return doc;
  }

  /** Завсаргүй дугаар (компани × цуврал × он), тоолуурын мөрийг FOR UPDATE түгжинэ */
  private async nextNumber(tx: Tx, companyId: string, series: string, year: number): Promise<string> {
    const key = and(
      eq(cashDocumentSequences.companyId, companyId),
      eq(cashDocumentSequences.series, series),
      eq(cashDocumentSequences.year, year),
    );
    await tx.insert(cashDocumentSequences).values({ companyId, series, year, lastNumber: 0 }).onConflictDoNothing();
    const [seq] = await tx
      .select({ lastNumber: cashDocumentSequences.lastNumber })
      .from(cashDocumentSequences)
      .where(key)
      .for('update');
    const next = seq.lastNumber + 1;
    await tx.update(cashDocumentSequences).set({ lastNumber: next }).where(key);
    return formatCashDocNumber(series, year, next);
  }

  private selectDocs(tx: Tx, companyId: string) {
    return tx
      .select({
        doc: cashDocuments,
        kind: cashBankAccounts.kind,
        cashBankAccountName: cashBankAccounts.name,
        counterAccountCode: accounts.code,
        counterAccountName: accounts.name,
        partnerName: partners.name,
        journalEntryNumber: journalEntries.number,
      })
      .from(cashDocuments)
      .innerJoin(
        cashBankAccounts,
        and(eq(cashBankAccounts.id, cashDocuments.cashBankAccountId), eq(cashBankAccounts.companyId, companyId)),
      )
      .innerJoin(accounts, and(eq(accounts.id, cashDocuments.counterAccountId), eq(accounts.companyId, companyId)))
      .leftJoin(partners, and(eq(partners.id, cashDocuments.partnerId), eq(partners.companyId, companyId)))
      .leftJoin(
        journalEntries,
        and(eq(journalEntries.id, cashDocuments.journalEntryId), eq(journalEntries.companyId, companyId)),
      )
      .$dynamic();
  }

  private async load(tx: Tx, companyId: string, id: string): Promise<CashDocument> {
    const [row] = await this.selectDocs(tx, companyId).where(
      and(eq(cashDocuments.companyId, companyId), eq(cashDocuments.id, id)),
    );
    if (!row) throw new NotFoundException('Мөнгөн баримт олдсонгүй');
    return toDto(row);
  }
}

function toDto(r: {
  doc: DocRow;
  kind: CashDocument['kind'];
  cashBankAccountName: string;
  counterAccountCode: string;
  counterAccountName: string;
  partnerName: string | null;
  journalEntryNumber: string | null;
}): CashDocument {
  const d = r.doc;
  return {
    id: d.id,
    number: d.number,
    type: d.type,
    kind: r.kind,
    cashBankAccountId: d.cashBankAccountId,
    cashBankAccountName: r.cashBankAccountName,
    date: d.date,
    templateId: d.templateId,
    counterAccountId: d.counterAccountId,
    counterAccountCode: r.counterAccountCode,
    counterAccountName: r.counterAccountName,
    partnerId: d.partnerId,
    partnerName: r.partnerName ?? null,
    amount: new Decimal(d.amount).toFixed(2),
    description: d.description,
    personName: d.personName,
    status: d.status,
    journalEntryId: d.journalEntryId,
    journalEntryNumber: r.journalEntryNumber ?? null,
    createdAt: d.createdAt.toISOString(),
  };
}
