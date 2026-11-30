import type { PaymentAllocation } from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, asc, eq, type SQL } from 'drizzle-orm';
import type { Tx } from '../../../db/db.service';
import { cashDocuments, invoices, paymentAllocations } from '../../../db/schema';

/** Тулгалтуудыг мөнгөн баримт, нэхэмжлэхийн мэдээлэлтэй уншина (`where` нь payment_allocations дээр) */
export async function selectAllocations(tx: Tx, companyId: string, where: SQL | undefined): Promise<PaymentAllocation[]> {
  const rows = await tx
    .select({
      a: paymentAllocations,
      docNumber: cashDocuments.number,
      docDate: cashDocuments.date,
      docType: cashDocuments.type,
      docStatus: cashDocuments.status,
      invKind: invoices.kind,
      invNumber: invoices.number,
      invDate: invoices.date,
      partnerId: invoices.partnerId,
    })
    .from(paymentAllocations)
    .innerJoin(
      cashDocuments,
      and(eq(cashDocuments.companyId, paymentAllocations.companyId), eq(cashDocuments.id, paymentAllocations.cashDocumentId)),
    )
    .innerJoin(invoices, and(eq(invoices.companyId, paymentAllocations.companyId), eq(invoices.id, paymentAllocations.invoiceId)))
    .where(and(eq(paymentAllocations.companyId, companyId), where))
    .orderBy(asc(cashDocuments.date), asc(cashDocuments.number), asc(paymentAllocations.createdAt));
  return rows.map((r) => ({
    id: r.a.id,
    cashDocumentId: r.a.cashDocumentId,
    cashDocumentNumber: r.docNumber,
    cashDocumentDate: r.docDate,
    cashDocumentType: r.docType,
    cashDocumentStatus: r.docStatus,
    invoiceId: r.a.invoiceId,
    invoiceKind: r.invKind,
    invoiceNumber: r.invNumber,
    invoiceDate: r.invDate,
    partnerId: r.partnerId,
    amount: new Decimal(r.a.amount).toFixed(2),
    isActive: r.docStatus === 'posted',
    createdAt: r.a.createdAt.toISOString(),
  }));
}
