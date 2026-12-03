import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AccountStatementLineKind,
  AgingQuery,
  AgingReport,
  StatementLine,
  StatementOfAccount,
  StatementQuery,
  VatRegister,
  VatRegisterQuery,
  VatRegisterRow,
  VatRegisterSection,
} from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, asc, eq, gt, inArray, lte, not, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { DbService } from '../../../db/db.service';
import { accounts, cashDocuments, invoiceLines, invoices, journalEntries, journalLines, partners } from '../../../db/schema';
import { netToSides } from '../../ledger/domain/money';
import { assertDate, assertDateRange, BOOKED_STATUSES, OPENING_SOURCE } from '../../ledger/ledger.common';
import { openingAt } from '../../ledger/reports/reports.service';
import { buildAging, monthRange, vatResult } from '../domain/rules';
import { paidSql } from '../invoicing.common';

const invPosted = alias(invoices, 'inv_posted');
const invCancelled = alias(invoices, 'inv_cancelled');
const docPosted = alias(cashDocuments, 'doc_posted');
const docCancelled = alias(cashDocuments, 'doc_cancelled');

@Injectable()
export class InvoicingReportsService {
  constructor(private readonly dbs: DbService) {}

  /**
   * Насжилт `asOf` огнооны байдлаар: тэр өдөр хүчинтэй байсан (батлагдсан, эсвэл asOf-оос хойш цуцалсан) нэхэмжлэх,
   * үлдэгдэл = нийт − (цуцлагдаагүй, огноо ≤ asOf мөнгөн баримтын тулгалт). Хугацаа хэтэрсэн хоног = asOf − dueDate.
   */
  aging(companyId: string, q: AgingQuery): Promise<AgingReport> {
    assertDate(q.asOf, 'Огноо');
    return this.dbs.withTenant(companyId, async (tx) => {
      const rows = await tx
        .select({
          invoiceId: invoices.id,
          number: invoices.number,
          date: invoices.date,
          dueDate: invoices.dueDate,
          totalAmount: invoices.totalAmount,
          partnerId: partners.id,
          partnerName: partners.name,
          registrationNumber: partners.registrationNumber,
          paidAmount: paidSql(q.asOf),
        })
        .from(invoices)
        .innerJoin(partners, and(eq(partners.companyId, invoices.companyId), eq(partners.id, invoices.partnerId)))
        .where(
          and(
            eq(invoices.companyId, companyId),
            eq(invoices.kind, q.kind),
            lte(invoices.date, q.asOf),
            or(eq(invoices.status, 'posted'), and(eq(invoices.status, 'cancelled'), gt(invoices.cancelDate, q.asOf))),
            q.partnerId ? eq(invoices.partnerId, q.partnerId) : undefined,
          ),
        );
      const { rows: out, totals } = buildAging(
        rows.map((r) => ({ ...r, number: r.number ?? '' })),
        q.asOf,
      );
      return { kind: q.kind, asOf: q.asOf, rows: out, totals };
    });
  }

  /**
   * Тооцоо нийлсэн акт: харилцагч × данс дээрх ЕД-ийн бүх (posted/reversed) мөр — нэхэмжлэх, төлбөр, тэдгээрийн
   * цуцлалт, эхний үлдэгдэл, гар бичилт. Эхний үлдэгдлийн дүрэм ledger-ийн partner-balances-тэй ижил (openingAt).
   */
  statement(companyId: string, q: StatementQuery): Promise<StatementOfAccount> {
    assertDateRange(q.from, q.to);
    return this.dbs.withTenant(companyId, async (tx) => {
      const [partner] = await tx
        .select({ id: partners.id, name: partners.name, registrationNumber: partners.registrationNumber })
        .from(partners)
        .where(and(eq(partners.companyId, companyId), eq(partners.id, q.partnerId)));
      if (!partner) throw new NotFoundException('Харилцагч олдсонгүй');
      const [account] = await tx
        .select({ id: accounts.id, code: accounts.code, name: accounts.name, isGroup: accounts.isGroup })
        .from(accounts)
        .where(and(eq(accounts.companyId, companyId), eq(accounts.id, q.accountId)));
      if (!account) throw new NotFoundException('Данс олдсонгүй');
      if (account.isGroup) throw new BadRequestException(`${account.code} ${account.name} нь бүлэг данс — дэд дансаа сонгоно уу`);

      const entryJoin = and(eq(journalEntries.companyId, journalLines.companyId), eq(journalEntries.id, journalLines.entryId));
      const scope = and(
        eq(journalLines.companyId, companyId),
        eq(journalLines.accountId, q.accountId),
        eq(journalLines.partnerId, q.partnerId),
        inArray(journalEntries.status, [...BOOKED_STATUSES]),
      );
      const [opening] = await tx
        .select({
          debit: sql<string>`coalesce(sum(${journalLines.debit}), 0)`,
          credit: sql<string>`coalesce(sum(${journalLines.credit}), 0)`,
        })
        .from(journalLines)
        .innerJoin(journalEntries, entryJoin)
        .where(and(scope, openingAt(q.from)));

      const movements = await tx
        .select({
          entryId: journalEntries.id,
          entryNumber: journalEntries.number,
          date: journalEntries.date,
          source: journalEntries.source,
          description: sql<string>`coalesce(${journalLines.description}, ${journalEntries.description})`,
          debit: journalLines.debit,
          credit: journalLines.credit,
          invPostedId: invPosted.id,
          invPostedNumber: invPosted.number,
          invCancelledId: invCancelled.id,
          invCancelledNumber: invCancelled.number,
          docPostedId: docPosted.id,
          docPostedNumber: docPosted.number,
          docPostedStatus: docPosted.status,
          docCancelledId: docCancelled.id,
          docCancelledNumber: docCancelled.number,
        })
        .from(journalLines)
        .innerJoin(journalEntries, entryJoin)
        .leftJoin(invPosted, and(eq(invPosted.companyId, journalEntries.companyId), eq(invPosted.journalEntryId, journalEntries.id)))
        .leftJoin(
          invCancelled,
          and(eq(invCancelled.companyId, journalEntries.companyId), eq(invCancelled.reversalEntryId, journalEntries.id)),
        )
        .leftJoin(docPosted, and(eq(docPosted.companyId, journalEntries.companyId), eq(docPosted.journalEntryId, journalEntries.id)))
        .leftJoin(
          docCancelled,
          and(eq(docCancelled.companyId, journalEntries.companyId), eq(docCancelled.reversalEntryId, journalEntries.id)),
        )
        .where(and(scope, not(openingAt(q.from)), lte(journalEntries.date, q.to)))
        .orderBy(asc(journalEntries.date), asc(journalEntries.number), asc(journalLines.lineNo));

      const activeDocIds = [...new Set(movements.filter((m) => m.docPostedId && m.docPostedStatus === 'posted').map((m) => m.docPostedId!))];
      // Мөнгөн баримтын тооцооны мөр хаасан нэхэмжлэхүүд (arap тулгалтаар)
      const allocs = activeDocIds.length
        ? (
            await tx.execute<{ doc_id: string; number: string | null }>(sql`
              select distinct cd.id as doc_id, i.number
                from treasury.cash_documents cd
                join ledger.journal_lines cl on cl.company_id = cd.company_id and cl.entry_id = cd.journal_entry_id
                join arap.settlements s on s.company_id = cd.company_id and s.kind <> 'reversal'
                 and cl.id in (s.debit_line_id, s.credit_line_id)
                join ledger.journal_lines ol on ol.company_id = s.company_id and ol.id = case when s.debit_line_id = cl.id then s.credit_line_id else s.debit_line_id end
                join invoicing.invoices i on i.company_id = cd.company_id and i.journal_entry_id = ol.entry_id
                 and i.partner_id = s.partner_id and i.party_account_id = s.account_id
               where cd.company_id = ${companyId} and cd.id in (${sql.join(activeDocIds.map((id) => sql`${id}`), sql`, `)})
               order by i.number`)
          ).rows.map((r) => ({ docId: r.doc_id, number: r.number }))
        : [];
      const allocByDoc = new Map<string, string[]>();
      for (const a of allocs) allocByDoc.set(a.docId, [...(allocByDoc.get(a.docId) ?? []), a.number ?? '']);

      let balance = new Decimal(opening.debit).minus(opening.credit);
      let totalDebit = new Decimal(0);
      let totalCredit = new Decimal(0);
      const lines: StatementLine[] = movements.map((m) => {
        let kind: AccountStatementLineKind = 'journal';
        let documentId: string | null = null;
        let documentNumber: string | null = null;
        if (m.invPostedId) [kind, documentId, documentNumber] = ['invoice', m.invPostedId, m.invPostedNumber];
        else if (m.invCancelledId) [kind, documentId, documentNumber] = ['invoice_cancel', m.invCancelledId, m.invCancelledNumber];
        else if (m.docPostedId) [kind, documentId, documentNumber] = ['payment', m.docPostedId, m.docPostedNumber];
        else if (m.docCancelledId) [kind, documentId, documentNumber] = ['payment_cancel', m.docCancelledId, m.docCancelledNumber];
        else if (m.source === OPENING_SOURCE) kind = 'opening';
        totalDebit = totalDebit.plus(m.debit);
        totalCredit = totalCredit.plus(m.credit);
        balance = balance.plus(m.debit).minus(m.credit);
        return {
          date: m.date,
          entryId: m.entryId,
          entryNumber: m.entryNumber ?? '',
          kind,
          documentId,
          documentNumber,
          description: m.description,
          debit: new Decimal(m.debit).toFixed(2),
          credit: new Decimal(m.credit).toFixed(2),
          balance: balance.toFixed(2),
          allocatedInvoices: kind === 'payment' && documentId ? (allocByDoc.get(documentId) ?? []) : [],
        };
      });

      const openingSides = netToSides(opening.debit, opening.credit);
      const closingSides = netToSides(totalDebit.plus(opening.debit), totalCredit.plus(opening.credit));
      return {
        partner,
        account: { id: account.id, code: account.code, name: account.name },
        from: q.from,
        to: q.to,
        openingDebit: openingSides.debit,
        openingCredit: openingSides.credit,
        lines,
        totalDebit: totalDebit.toFixed(2),
        totalCredit: totalCredit.toFixed(2),
        closingDebit: closingSides.debit,
        closingCredit: closingSides.credit,
      };
    });
  }

  /**
   * НӨАТ-ын бүртгэл (сараар): нэхэмжлэхийн огноо тухайн сард бол эерэг мөр; тухайн сард цуцалсан (сторно) бол
   * сөрөг мөр — ЕД-ийн НӨАТ-ын дансны гүйлгээтэй тэнцэнэ. Борлуулалт: бүх НӨАТ-тай/0%/чөлөөлөгдөх мөр;
   * худалдан авалт: зөвхөн хасагдах (vat_deductible) нэхэмжлэх. Зөвхөн 'none' мөртэй нэхэмжлэх орохгүй.
   */
  vatRegister(companyId: string, q: VatRegisterQuery): Promise<VatRegister> {
    const { from, to } = monthRange(q.year, q.month);
    return this.dbs.withTenant(companyId, async (tx) => {
      const net = (t: string) => sql<string>`coalesce(sum(${invoiceLines.netAmount}) filter (where ${invoiceLines.vatTreatment} = ${t}), 0)`;
      const rows = await tx
        .select({
          invoiceId: invoices.id,
          kind: invoices.kind,
          number: invoices.number,
          date: invoices.date,
          status: invoices.status,
          cancelDate: invoices.cancelDate,
          vatDeductible: invoices.vatDeductible,
          supplierInvoiceNumber: invoices.supplierInvoiceNumber,
          partnerName: partners.name,
          partnerRegistrationNumber: partners.registrationNumber,
          taxableNet: net('standard'),
          zeroRatedNet: net('zero'),
          exemptNet: net('exempt'),
          vat: sql<string>`coalesce(sum(${invoiceLines.vatAmount}), 0)`,
        })
        .from(invoices)
        .innerJoin(partners, and(eq(partners.companyId, invoices.companyId), eq(partners.id, invoices.partnerId)))
        .innerJoin(invoiceLines, and(eq(invoiceLines.companyId, invoices.companyId), eq(invoiceLines.invoiceId, invoices.id)))
        .where(
          and(
            eq(invoices.companyId, companyId),
            inArray(invoices.status, ['posted', 'cancelled']),
            or(
              and(sql`${invoices.date} >= ${from}`, lte(invoices.date, to)),
              and(sql`${invoices.cancelDate} >= ${from}`, lte(invoices.cancelDate, to)),
            ),
          ),
        )
        .groupBy(invoices.id, partners.name, partners.registrationNumber);

      const output: VatRegisterRow[] = [];
      const input: VatRegisterRow[] = [];
      for (const r of rows) {
        if (r.kind === 'purchase' && !r.vatDeductible) continue;
        const amounts = { taxableNet: r.taxableNet, zeroRatedNet: r.zeroRatedNet, exemptNet: r.exemptNet, vat: r.vat };
        if (Object.values(amounts).every((v) => new Decimal(v).isZero())) continue;
        const base = {
          invoiceId: r.invoiceId,
          kind: r.kind,
          number: r.number ?? '',
          partnerName: r.partnerName,
          partnerRegistrationNumber: r.partnerRegistrationNumber,
          supplierInvoiceNumber: r.supplierInvoiceNumber,
        };
        const target = r.kind === 'sales' ? output : input;
        if (r.date >= from && r.date <= to) target.push({ ...base, date: r.date, isCancellation: false, ...fmtAmounts(amounts, 1) });
        if (r.status === 'cancelled' && r.cancelDate && r.cancelDate >= from && r.cancelDate <= to) {
          target.push({ ...base, date: r.cancelDate, isCancellation: true, ...fmtAmounts(amounts, -1) });
        }
      }
      const outSection = section(output);
      const inSection = section(input);
      return {
        year: q.year,
        month: q.month,
        from,
        to,
        output: outSection,
        input: inSection,
        outputVat: outSection.totals.vat,
        inputVat: inSection.totals.vat,
        ...vatResult(outSection.totals.vat, inSection.totals.vat),
      };
    });
  }
}

type VatAmounts = Pick<VatRegisterRow, 'taxableNet' | 'zeroRatedNet' | 'exemptNet' | 'vat'>;
const VAT_KEYS = ['taxableNet', 'zeroRatedNet', 'exemptNet', 'vat'] as const;

function fmtAmounts(a: VatAmounts, sign: 1 | -1): VatAmounts {
  return Object.fromEntries(VAT_KEYS.map((k) => [k, new Decimal(a[k]).times(sign).toFixed(2)])) as VatAmounts;
}

function section(rows: VatRegisterRow[]): VatRegisterSection {
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.number < b.number ? -1 : a.number > b.number ? 1 : Number(a.isCancellation) - Number(b.isCancellation)));
  const totals = Object.fromEntries(
    VAT_KEYS.map((k) => [k, rows.reduce((acc, r) => acc.plus(r[k]), new Decimal(0)).toFixed(2)]),
  ) as VatAmounts;
  return { rows, totals };
}
