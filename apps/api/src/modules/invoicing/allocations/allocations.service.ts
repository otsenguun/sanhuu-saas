import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AllocationInput, AllocationQuery, PaymentAllocation, UnallocatedPayment, UnallocatedPaymentsQuery } from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, asc, eq, sql } from 'drizzle-orm';
import { DbService } from '../../../db/db.service';
import { cashBankAccounts, cashDocuments, invoices, paymentAllocations } from '../../../db/schema';
import { checkAllocation } from '../domain/rules';
import { paidSql } from '../invoicing.common';
import { InvoicingSettingsService } from '../settings/settings.service';
import { selectAllocations } from './allocation-queries';

const DOC_DIRECTION = { sales: 'receipt', purchase: 'payment' } as const;

/** Мөнгөн баримтын хүчинтэй тулгалтын нийлбэр (баримт өөрөө батлагдсан үед бүгд хүчинтэй) */
const docAllocatedSql = sql<string>`coalesce((
  select sum(pa.amount) from ${paymentAllocations} pa
   where pa.company_id = "cash_documents"."company_id" and pa.cash_document_id = "cash_documents"."id"), 0)`;

@Injectable()
export class AllocationsService {
  constructor(
    private readonly dbs: DbService,
    private readonly settings: InvoicingSettingsService,
  ) {}

  list(companyId: string, q: AllocationQuery): Promise<PaymentAllocation[]> {
    return this.dbs.withTenant(companyId, (tx) =>
      selectAllocations(
        tx,
        companyId,
        and(
          q.invoiceId ? eq(paymentAllocations.invoiceId, q.invoiceId) : undefined,
          q.cashDocumentId ? eq(paymentAllocations.cashDocumentId, q.cashDocumentId) : undefined,
        ),
      ),
    );
  }

  /**
   * Тулгалт (нэг transaction): мөнгөн баримтаар advisory lock (нэг баримтын тулгалтууд дараалан) + баримтыг FOR SHARE
   * (treasury-ийн зэрэг цуцлалтыг хүлээлгэнэ), нэхэмжлэхийг FOR UPDATE (зэрэг цуцлалт/тулгалт) түгжиж шалгана.
   */
  create(companyId: string, userId: string, input: AllocationInput): Promise<PaymentAllocation> {
    return this.dbs.withTenant(companyId, async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`invoicing.alloc-doc:${input.cashDocumentId}`}))`);
      const [doc] = await tx
        .select({ doc: cashDocuments, allocated: docAllocatedSql })
        .from(cashDocuments)
        .where(and(eq(cashDocuments.companyId, companyId), eq(cashDocuments.id, input.cashDocumentId)))
        .for('share');
      if (!doc) throw new NotFoundException('Мөнгөн баримт олдсонгүй');
      const [inv] = await tx
        .select({ inv: invoices, paid: paidSql() })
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
      const [dup] = await tx
        .select({ id: paymentAllocations.id })
        .from(paymentAllocations)
        .where(
          and(
            eq(paymentAllocations.companyId, companyId),
            eq(paymentAllocations.cashDocumentId, d.id),
            eq(paymentAllocations.invoiceId, i.id),
          ),
        );
      if (dup) throw new ConflictException('Энэ баримт энэ нэхэмжлэхэд аль хэдийн тулгагдсан — тулгалтыг устгаад дахин оруулна уу');

      const errors = checkAllocation({
        amount: input.amount,
        docAmount: d.amount,
        docAllocated: doc.allocated,
        invoiceTotal: i.totalAmount,
        invoicePaid: inv.paid,
      });
      if (errors.length) throw new BadRequestException(errors);

      const [row] = await tx
        .insert(paymentAllocations)
        .values({ companyId, cashDocumentId: d.id, invoiceId: i.id, amount: new Decimal(input.amount).toFixed(2), createdBy: userId })
        .returning({ id: paymentAllocations.id });
      const [out] = await selectAllocations(tx, companyId, eq(paymentAllocations.id, row.id));
      return out;
    });
  }

  remove(companyId: string, id: string): Promise<void> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const deleted = await tx
        .delete(paymentAllocations)
        .where(and(eq(paymentAllocations.companyId, companyId), eq(paymentAllocations.id, id)))
        .returning({ id: paymentAllocations.id });
      if (!deleted.length) throw new NotFoundException('Тулгалт олдсонгүй');
    });
  }

  /**
   * Харилцагчийн тулгагдаагүй үлдэгдэлтэй батлагдсан мөнгөн баримтууд: sales → орлого, харьцсан данс = авлагын данс;
   * purchase → зарлага, харьцсан данс = өглөгийн данс (тохиргооноос).
   */
  unallocated(companyId: string, q: UnallocatedPaymentsQuery): Promise<UnallocatedPayment[]> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const { partyAccountId } = await this.settings.postingAccounts(tx, companyId, q.kind);
      const rows = await tx
        .select({ doc: cashDocuments, cashBankAccountName: cashBankAccounts.name, allocated: docAllocatedSql })
        .from(cashDocuments)
        .innerJoin(
          cashBankAccounts,
          and(eq(cashBankAccounts.companyId, cashDocuments.companyId), eq(cashBankAccounts.id, cashDocuments.cashBankAccountId)),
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
      return rows
        .map((r) => {
          const amount = new Decimal(r.doc.amount);
          const allocated = new Decimal(r.allocated);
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
