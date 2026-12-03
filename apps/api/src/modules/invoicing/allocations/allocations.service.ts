import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AllocationInput, AllocationQuery, PaymentAllocation, UnallocatedPayment, UnallocatedPaymentsQuery } from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, asc, eq, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import { cashBankAccounts, cashDocuments, invoices, journalLines } from '../../../db/schema';
import { SettlementService } from '../../arap/settlement.service';
import { checkAllocation } from '../domain/rules';
import { paidSql } from '../invoicing.common';
import { InvoicingSettingsService } from '../settings/settings.service';
import { selectAllocations } from './allocation-queries';

const DOC_DIRECTION = { sales: 'receipt', purchase: 'payment' } as const;

/** Журналын бичилтийн тухайн данс × харилцагчийн эхний мөр (нэхэмжлэхийн / мөнгөн баримтын тооцооны мөр) */
async function partyLine(tx: Tx, companyId: string, entryId: string | null, accountId: string, partnerId: string | null) {
  if (!entryId || !partnerId) return undefined;
  const [l] = await tx
    .select({ id: journalLines.id })
    .from(journalLines)
    .where(
      and(
        eq(journalLines.companyId, companyId),
        eq(journalLines.entryId, entryId),
        eq(journalLines.accountId, accountId),
        eq(journalLines.partnerId, partnerId),
      ),
    )
    .orderBy(asc(journalLines.lineNo))
    .limit(1);
  return l;
}

@Injectable()
export class AllocationsService {
  constructor(
    private readonly dbs: DbService,
    private readonly settings: InvoicingSettingsService,
    private readonly settlements: SettlementService,
  ) {}

  list(companyId: string, q: AllocationQuery): Promise<PaymentAllocation[]> {
    return this.dbs.withTenant(companyId, (tx) =>
      selectAllocations(tx, companyId, { invoiceId: q.invoiceId, cashDocumentId: q.cashDocumentId }),
    );
  }

  /**
   * Тулгалт (нэг transaction): мөнгөн баримтаар advisory lock + баримтыг FOR SHARE (treasury-ийн зэрэг цуцлалтыг хүлээлгэнэ),
   * нэхэмжлэхийг FOR UPDATE түгжиж шалгана. Дараа нь нэхэмжлэхийн авлага/өглөгийн мөр ↔ мөнгөн баримтын мөрийг
   * arap тулгалтаар (kind='allocation') хаана.
   */
  create(companyId: string, userId: string, input: AllocationInput): Promise<PaymentAllocation> {
    return this.dbs.withTenant(companyId, async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`invoicing.alloc-doc:${input.cashDocumentId}`}))`);
      const [doc] = await tx
        .select({ doc: cashDocuments })
        .from(cashDocuments)
        .where(and(eq(cashDocuments.companyId, companyId), eq(cashDocuments.id, input.cashDocumentId)))
        .for('share');
      if (!doc) throw new NotFoundException('Мөнгөн баримт олдсонгүй');
      const [inv] = await tx
        .select({ inv: invoices })
        .from(invoices)
        .where(and(eq(invoices.companyId, companyId), eq(invoices.id, input.invoiceId)))
        .for('update');
      if (!inv) throw new NotFoundException('Нэхэмжлэх олдсонгүй');
      const d = doc.doc;
      const i = inv.inv;

      if (d.status === 'draft') throw new BadRequestException('Мөнгөн баримт батлагдаагүй байна');
      if (d.status === 'cancelled') throw new BadRequestException('Мөнгөн баримт цуцлагдсан байна');
      if (i.status !== 'posted') {
        throw new BadRequestException(i.status === 'draft' ? 'Нэхэмжлэх батлагдаагүй байна' : 'Нэхэмжлэх цуцлагдсан байна');
      }
      if (d.type !== DOC_DIRECTION[i.kind]) {
        throw new BadRequestException(
          i.kind === 'sales'
            ? 'Борлуулалтын нэхэмжлэхэд зөвхөн орлогын мөнгөн баримт тулгана'
            : 'Худалдан авалтын нэхэмжлэхэд зөвхөн зарлагын мөнгөн баримт тулгана',
        );
      }
      if (d.partnerId !== i.partnerId) throw new BadRequestException('Мөнгөн баримт болон нэхэмжлэхийн харилцагч өөр байна');
      if (d.counterAccountId !== i.partyAccountId) {
        throw new BadRequestException(
          `Мөнгөн баримтын харьцсан данс нэхэмжлэхийн ${i.kind === 'sales' ? 'авлагын' : 'өглөгийн'} данстай таарахгүй байна`,
        );
      }
      const invLine = await partyLine(tx, companyId, i.journalEntryId, i.partyAccountId!, i.partnerId);
      const docLine = await partyLine(tx, companyId, d.journalEntryId, d.counterAccountId, d.partnerId);
      if (!invLine || !docLine) throw new BadRequestException('Тулгах журналын мөр олдсонгүй');
      const sales = i.kind === 'sales';
      const debitLineId = sales ? invLine.id : docLine.id;
      const creditLineId = sales ? docLine.id : invLine.id;

      const dup = await tx.execute<{ id: string }>(
        sql`select id from arap.settlements where company_id = ${companyId} and kind <> 'reversal'
             and debit_line_id = ${debitLineId} and credit_line_id = ${creditLineId} limit 1`,
      );
      if (dup.rows.length) {
        throw new ConflictException('Энэ баримт энэ нэхэмжлэхэд аль хэдийн тулгагдсан — тулгалтыг устгаад дахин оруулна уу');
      }

      // Хоёр мөрийг түгжээд үлдэгдлийг шалгана (SettlementService.create дахин шалгана)
      const rem = await this.settlements.remaining(tx, companyId, [invLine.id, docLine.id]);
      const dr = rem.get(docLine.id)!;
      const ir = rem.get(invLine.id)!;
      const errors = checkAllocation({
        amount: input.amount,
        docAmount: dr.amount,
        docAllocated: dr.settled,
        invoiceTotal: ir.amount,
        invoicePaid: ir.settled,
      });
      if (errors.length) throw new BadRequestException(errors);

      const created = await this.settlements.create(tx, companyId, userId, {
        debitLineId,
        creditLineId,
        amount: new Decimal(input.amount).toFixed(2),
        kind: 'allocation',
      });
      const [out] = await selectAllocations(tx, companyId, { id: created.id });
      return out;
    });
  }

  remove(companyId: string, id: string): Promise<void> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const found = await selectAllocations(tx, companyId, { id });
      if (!found.length) throw new NotFoundException('Тулгалт олдсонгүй');
      await this.settlements.remove(tx, companyId, id);
    });
  }

  /**
   * Харилцагчийн тулгагдаагүй үлдэгдэлтэй батлагдсан мөнгөн баримтууд: sales → орлого, харьцсан данс = авлагын данс;
   * purchase → зарлага, харьцсан данс = өглөгийн данс (тохиргооноос). Үлдэгдэл = мөнгөн баримтын тооцооны мөрийн
   * нээлттэй үлдэгдэл (arap).
   */
  unallocated(companyId: string, q: UnallocatedPaymentsQuery): Promise<UnallocatedPayment[]> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const { partyAccountId } = await this.settings.postingAccounts(tx, companyId, q.kind);
      const rows = await tx
        .select({ doc: cashDocuments, cashBankAccountName: cashBankAccounts.name, lineId: journalLines.id })
        .from(cashDocuments)
        .innerJoin(
          cashBankAccounts,
          and(eq(cashBankAccounts.companyId, cashDocuments.companyId), eq(cashBankAccounts.id, cashDocuments.cashBankAccountId)),
        )
        .innerJoin(
          journalLines,
          and(
            eq(journalLines.companyId, cashDocuments.companyId),
            eq(journalLines.entryId, cashDocuments.journalEntryId),
            eq(journalLines.accountId, cashDocuments.counterAccountId),
            eq(journalLines.partnerId, cashDocuments.partnerId),
          ),
        )
        .where(
          and(
            eq(cashDocuments.companyId, companyId),
            eq(cashDocuments.partnerId, q.partnerId),
            eq(cashDocuments.status, 'posted'),
            eq(cashDocuments.type, DOC_DIRECTION[q.kind]),
            eq(cashDocuments.counterAccountId, partyAccountId),
          ),
        )
        .orderBy(asc(cashDocuments.date), asc(cashDocuments.number));
      const rem = await this.settlements.remaining(
        tx,
        companyId,
        rows.map((r) => r.lineId),
      );
      return rows
        .map((r) => {
          const amount = new Decimal(r.doc.amount);
          const allocated = new Decimal(rem.get(r.lineId)?.settled ?? 0);
          return {
            cashDocumentId: r.doc.id,
            number: r.doc.number ?? '',
            date: r.doc.date,
            type: r.doc.type,
            cashBankAccountName: r.cashBankAccountName,
            counterAccountId: r.doc.counterAccountId,
            description: r.doc.description,
            amount: amount.toFixed(2),
            allocatedAmount: allocated.toFixed(2),
            unallocatedAmount: amount.minus(allocated).toFixed(2),
          };
        })
        .filter((r) => new Decimal(r.unallocatedAmount).gt(0));
    });
  }
}
