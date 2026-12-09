import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  type CancelInvoiceInput,
  type Invoice,
  type InvoiceKind,
  InvoiceKindLabel,
  type InvoiceLine,
  type InvoiceQuery,
  type InvoiceSummary,
  type Paginated,
  type PurchaseInvoiceInput,
  type SalesInvoiceInput,
  VatTreatment,
  VatTreatmentLabel,
} from '@sanhuu/shared';
import Decimal from 'decimal.js';
import { and, asc, count, desc, eq, gte, ilike, inArray, lte, or, type SQL, sql } from 'drizzle-orm';
import { DbService, type Tx } from '../../../db/db.service';
import {
  accounts,
  inventoryDocuments,
  invoiceLines,
  invoiceNumberSequences,
  invoices,
  items,
  journalEntries,
  partners,
  warehouses,
} from '../../../db/schema';
import { EntitlementService } from '../../billing/entitlement.service';
import { InventoryDocumentsService } from '../../inventory/documents/inventory-documents.service';
import { InventoryPostingService } from '../../inventory/posting/inventory-posting.service';
import { InventorySettingsService } from '../../inventory/settings/inventory-settings.service';
import { SALES_INVOICE_CANCELLED, SALES_INVOICE_POSTED } from '../../ebarimt/ebarimt.constants';
import { JournalService } from '../../ledger/journal/journal.service';
import { assertDate } from '../../ledger/ledger.common';
import { PartnersService } from '../../partners/partners.service';
import { selectAllocations } from '../allocations/allocation-queries';
import { allowedTreatments, buildPostingLines, computeLine, type LineAmounts, sumLines } from '../domain/amounts';
import { formatInvoiceNumber, INVOICE_SERIES, paymentStatusOf } from '../domain/rules';
import { assertAccounts, companyIsVatPayer, paidSql } from '../invoicing.common';
import { InvoicingSettingsService } from '../settings/settings.service';
import { TaxRatesService } from '../settings/tax-rates.service';

type InvoiceRow = typeof invoices.$inferSelect;
type InvoiceInput = SalesInvoiceInput & Partial<Pick<PurchaseInvoiceInput, 'supplierInvoiceNumber'>>;
interface LineSource {
  description: string;
  accountId: string;
  quantity: string;
  unitPrice: string;
  vatTreatment: VatTreatment;
  itemId: string | null;
}
interface Prepared {
  header: Pick<
    InvoiceRow,
    'partnerId' | 'warehouseId' | 'date' | 'dueDate' | 'reference' | 'supplierInvoiceNumber' | 'description' | 'netAmount' | 'vatAmount' | 'totalAmount'
  >;
  lines: (LineSource & LineAmounts)[];
  partnerName: string;
  vatPayer: boolean;
}

const DESCRIPTION_MAX = 500;
const NOT_FOUND = 'Нэхэмжлэх олдсонгүй';

@Injectable()
export class InvoicesService {
  constructor(
    private readonly dbs: DbService,
    private readonly journal: JournalService,
    private readonly partnersService: PartnersService,
    private readonly settings: InvoicingSettingsService,
    private readonly rates: TaxRatesService,
    private readonly events: EventEmitter2,
    private readonly inventoryDocs: InventoryDocumentsService,
    private readonly inventoryPosting: InventoryPostingService,
    private readonly inventorySettings: InventorySettingsService,
    // BillingModule-гүй орчинд (тест) байхгүй — модулийн эрх шалгахгүй
    @Optional() private readonly entitlements?: EntitlementService,
  ) {}

  // ---------------------------------------------------------------- queries

  list(companyId: string, kind: InvoiceKind, q: InvoiceQuery): Promise<Paginated<InvoiceSummary>> {
    if (q.from) assertDate(q.from, 'Эхлэх огноо');
    if (q.to) assertDate(q.to, 'Дуусах огноо');
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 50;
    const paid = paidSql();
    const pattern = q.search ? `%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : undefined;
    const statusFilter: Record<string, SQL> = {
      paid: sql`${invoices.status} = 'posted' and ${paid} >= ${invoices.totalAmount}`,
      partial: sql`${invoices.status} = 'posted' and ${paid} > 0 and ${paid} < ${invoices.totalAmount}`,
      unpaid: sql`${invoices.status} = 'posted' and ${paid} = 0`,
    };
    return this.dbs.withTenant(companyId, async (tx) => {
      const where = and(
        eq(invoices.companyId, companyId),
        eq(invoices.kind, kind),
        q.partnerId ? eq(invoices.partnerId, q.partnerId) : undefined,
        q.status ? eq(invoices.status, q.status) : undefined,
        q.from ? gte(invoices.date, q.from) : undefined,
        q.to ? lte(invoices.date, q.to) : undefined,
        pattern
          ? or(
              ilike(invoices.number, pattern),
              ilike(invoices.reference, pattern),
              ilike(invoices.supplierInvoiceNumber, pattern),
              ilike(partners.name, pattern),
            )
          : undefined,
        q.paymentStatus ? statusFilter[q.paymentStatus] : undefined,
      );
      const [{ total }] = await tx
        .select({ total: count() })
        .from(invoices)
        .innerJoin(partners, and(eq(partners.companyId, invoices.companyId), eq(partners.id, invoices.partnerId)))
        .where(where);
      const rows = await this.selectHeaders(tx)
        .where(where)
        .orderBy(desc(invoices.date), sql`${invoices.number} desc nulls first`, desc(invoices.createdAt))
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      return { items: rows.map(toSummary), total, page, pageSize };
    });
  }

  get(companyId: string, kind: InvoiceKind, id: string): Promise<Invoice> {
    return this.dbs.withTenant(companyId, (tx) => this.load(tx, companyId, kind, id));
  }

  // ---------------------------------------------------------------- drafts

  create(companyId: string, userId: string, kind: InvoiceKind, input: InvoiceInput): Promise<Invoice> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const p = await this.prepare(tx, companyId, kind, input);
      const [row] = await tx
        .insert(invoices)
        .values({ companyId, kind, status: 'draft', ...p.header, createdBy: userId })
        .returning({ id: invoices.id });
      await this.insertLines(tx, companyId, row.id, p.lines);
      return this.load(tx, companyId, kind, row.id);
    });
  }

  update(companyId: string, kind: InvoiceKind, id: string, input: InvoiceInput): Promise<Invoice> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const inv = await this.lock(tx, companyId, kind, id);
      if (inv.status !== 'draft') throw new ConflictException('Зөвхөн ноорог нэхэмжлэхийг засах боломжтой');
      const p = await this.prepare(tx, companyId, kind, input);
      await this.replace(tx, companyId, id, p);
      return this.load(tx, companyId, kind, id);
    });
  }

  remove(companyId: string, kind: InvoiceKind, id: string): Promise<void> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const inv = await this.lock(tx, companyId, kind, id);
      if (inv.status !== 'draft') {
        throw new ConflictException('Батлагдсан нэхэмжлэхийг устгах боломжгүй — цуцлах үйлдлийг ашиглана уу');
      }
      await tx.delete(invoices).where(and(eq(invoices.companyId, companyId), eq(invoices.id, id)));
    });
  }

  // ---------------------------------------------------------------- post / cancel

  /**
   * Батлах (нэг transaction): харилцагч, данс, НӨАТ-ын ангилал, хувийг дахин шалгаж дүнг дахин тооцно; цувралын
   * завсаргүй дугаар + source='invoicing' батлагдсан журналын бичилт. Алдаа гарвал (жишээ нь хаалттай үе) бүгд буцна.
   */
  async post(companyId: string, kind: InvoiceKind, id: string, userId: string): Promise<Invoice> {
    const result = await this.postTx(companyId, kind, id, userId);
    // e-barimt (ebarimt модуль) — commit-ийн дараа; listener алдааг өөрөө барина
    if (kind === 'sales') await this.events.emitAsync(SALES_INVOICE_POSTED, { companyId, invoiceId: id, userId });
    return result;
  }

  private postTx(companyId: string, kind: InvoiceKind, id: string, userId: string): Promise<Invoice> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const inv = await this.lock(tx, companyId, kind, id);
      if (inv.status !== 'draft') throw new ConflictException('Зөвхөн ноорог нэхэмжлэхийг батлах боломжтой');
      const lines = await tx
        .select()
        .from(invoiceLines)
        .where(and(eq(invoiceLines.companyId, companyId), eq(invoiceLines.invoiceId, id)))
        .orderBy(asc(invoiceLines.lineNo));
      const p = await this.prepare(tx, companyId, kind, {
        partnerId: inv.partnerId,
        warehouseId: inv.warehouseId,
        date: inv.date,
        dueDate: inv.dueDate,
        reference: inv.reference,
        description: inv.description,
        supplierInvoiceNumber: inv.supplierInvoiceNumber,
        lines: lines.map((l) => ({
          description: l.description,
          accountId: l.accountId,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          vatTreatment: l.vatTreatment,
          itemId: l.itemId,
        })),
      });
      await this.replace(tx, companyId, id, p);

      const { partyAccountId, vatAccountId } = await this.settings.postingAccounts(tx, companyId, kind);
      const vatDeductible = kind === 'sales' ? true : p.vatPayer;
      if (vatDeductible && new Decimal(p.header.vatAmount).gt(0) && !vatAccountId) {
        throw new BadRequestException(
          `Нэхэмжлэхийн тохиргоонд НӨАТ-ын ${kind === 'sales' ? 'өглөгийн' : 'авлагын'} данс тохируулаагүй байна`,
        );
      }

      const year = Number(inv.date.slice(0, 4));
      const number = await this.nextNumber(tx, companyId, kind, year);
      const itemLines = p.lines.map((l, i) => ({ l, lineNo: i + 1 })).filter((x) => x.l.itemId);
      const invSettings = itemLines.length ? await this.inventorySettings.ensure(tx, companyId) : null;
      // purchase: бараатай мөрийн Дт данс = барааны бараа материалын данс (оролтын accountId-г үл тооно)
      let journalLines = p.lines;
      if (kind === 'purchase' && itemLines.length) {
        const itemAcc = await this.itemAccounts(tx, companyId, itemLines.map((x) => x.l.itemId!));
        journalLines = p.lines.map((l) => {
          if (!l.itemId) return l;
          const a = itemAcc.get(l.itemId) ?? invSettings!.inventoryAccountId;
          if (!a) throw new BadRequestException('Бараа материалын данс тохируулаагүй байна (бараа материалын тохиргоо)');
          return { ...l, accountId: a };
        });
      }
      const extra = inv.supplierInvoiceNumber ? ` (№ ${inv.supplierInvoiceNumber})` : '';
      const entry = await this.journal.createPostedEntry(tx, {
        companyId,
        userId,
        date: inv.date,
        description: `${InvoiceKindLabel[kind]} ${number}${extra}: ${p.partnerName}`.slice(0, DESCRIPTION_MAX),
        reference: number,
        source: 'invoicing',
        lines: buildPostingLines({
          kind,
          partyAccountId,
          vatAccountId,
          partnerId: inv.partnerId,
          partyDescription: `${number} ${p.partnerName}`.slice(0, DESCRIPTION_MAX),
          vatDeductible,
          lines: journalLines,
        }),
      });
      if (itemLines.length) {
        await this.postInventory(tx, { companyId, userId, kind, inv, number, p, itemLines, vatDeductible, cogsAccountId: invSettings!.cogsAccountId });
      }

      const now = new Date();
      await tx
        .update(invoices)
        .set({ status: 'posted', number, journalEntryId: entry.id, partyAccountId, vatDeductible, postedBy: userId, postedAt: now, updatedAt: now })
        .where(and(eq(invoices.companyId, companyId), eq(invoices.id, id)));
      return this.load(tx, companyId, kind, id);
    });
  }

  /** Цуцлах: өгсөн огноонд сторно. Хүчинтэй (цуцлагдаагүй мөнгөн баримтын) тулгалттай бол 409. */
  async cancel(companyId: string, kind: InvoiceKind, id: string, userId: string, input: CancelInvoiceInput): Promise<Invoice> {
    const result = await this.cancelTx(companyId, kind, id, userId, input);
    if (kind === 'sales') await this.events.emitAsync(SALES_INVOICE_CANCELLED, { companyId, invoiceId: id, userId });
    return result;
  }

  private cancelTx(companyId: string, kind: InvoiceKind, id: string, userId: string, input: CancelInvoiceInput): Promise<Invoice> {
    assertDate(input.date);
    return this.dbs.withTenant(companyId, async (tx) => {
      const inv = await this.lock(tx, companyId, kind, id);
      if (inv.status === 'draft') throw new ConflictException('Ноорог нэхэмжлэхийг цуцлах шаардлагагүй — устгана уу');
      if (inv.status === 'cancelled') throw new ConflictException('Нэхэмжлэх аль хэдийн цуцлагдсан байна');
      if (input.date < inv.date) {
        throw new BadRequestException(`Цуцлах огноо нэхэмжлэхийн огнооноос (${inv.date}) өмнө байж болохгүй`);
      }
      const [{ paid }] = await tx
        .select({ paid: paidSql() })
        .from(invoices)
        .where(and(eq(invoices.companyId, companyId), eq(invoices.id, id)));
      if (new Decimal(paid).gt(0)) {
        throw new ConflictException(
          `Нэхэмжлэхэд ${new Decimal(paid).toFixed(2)} төгрөгийн төлбөр тулгагдсан тул цуцлах боломжгүй — эхлээд тулгалтыг устгана уу`,
        );
      }
      const reason = input.reason?.trim();
      const [invDoc] = await tx
        .select({ id: inventoryDocuments.id, status: inventoryDocuments.status })
        .from(inventoryDocuments)
        .where(and(eq(inventoryDocuments.companyId, companyId), eq(inventoryDocuments.sourceInvoiceId, id)));
      if (invDoc && invDoc.status === 'posted') {
        // Хойшхи хөдөлгөөн байвал 409 — нэхэмжлэх цуцлагдахгүй (бүгд буцна)
        await this.inventoryPosting.cancelForInvoice(tx, companyId, invDoc.id, userId, {
          date: input.date,
          reason: `Нэхэмжлэх ${inv.number} цуцлагдлаа`,
        });
      }
      const reversal = await this.journal.reverseEntry(tx, {
        companyId,
        userId,
        entryId: inv.journalEntryId!,
        date: input.date,
        description: `Цуцлав: ${inv.number}${reason ? ` (${reason})` : ''}`.slice(0, DESCRIPTION_MAX),
        source: 'invoicing',
      });
      const now = new Date();
      await tx
        .update(invoices)
        .set({
          status: 'cancelled',
          reversalEntryId: reversal.id,
          cancelDate: input.date,
          cancelReason: reason || null,
          cancelledBy: userId,
          cancelledAt: now,
          updatedAt: now,
        })
        .where(and(eq(invoices.companyId, companyId), eq(invoices.id, id)));
      return this.load(tx, companyId, kind, id);
    });
  }

  // ---------------------------------------------------------------- helpers

  /**
   * Оролтыг шалгаж дүнг тооцно: огноо, төлөх хугацаа ≥ огноо; харилцагч идэвхтэй + худалдан авагч/нийлүүлэгч;
   * мөрийн данс (sales: орлого; purchase: зардал/хөрөнгө, касс/харилцах биш); НӨАТ-ын ангилал компанид зөвшөөрөгдсөн;
   * standard мөр байвал огноонд хүчинтэй НӨАТ-ын хувь.
   */
  private async prepare(tx: Tx, companyId: string, kind: InvoiceKind, input: InvoiceInput): Promise<Prepared> {
    // Бараатай мөр (itemId) → багцад `inventory` модуль шаардлагатай (үүсгэх/засах/батлах)
    if (input.lines.some((l) => l.itemId)) await this.entitlements?.assertModule(companyId, 'inventory');
    assertDate(input.date);
    const dueDate = input.dueDate ?? input.date;
    assertDate(dueDate, 'Төлөх хугацаа');
    if (dueDate < input.date) throw new BadRequestException('Төлөх хугацаа нэхэмжлэхийн огнооноос өмнө байж болохгүй');
    if (!input.lines.length) throw new BadRequestException('Нэхэмжлэх хамгийн багадаа 1 мөртэй');

    await this.assertInventoryRefs(tx, companyId, input);
    const partner = await this.partnersService.assertUsablePartner(tx, companyId, input.partnerId);
    if (kind === 'sales' && !partner.isCustomer) {
      throw new BadRequestException(`${partner.name} нь худалдан авагч биш байна — харилцагчийн тохиргоонд «Худалдан авагч» сонгоно уу`);
    }
    if (kind === 'purchase' && !partner.isSupplier) {
      throw new BadRequestException(`${partner.name} нь нийлүүлэгч биш байна — харилцагчийн тохиргоонд «Нийлүүлэгч» сонгоно уу`);
    }

    const vatPayer = await companyIsVatPayer(tx, companyId);
    // Борлуулалт: НӨАТ төлөгч биш бол зөвхөн none. Худалдан авалт: нийлүүлэгч НӨАТ нэхэмжилж болно (хасагдахгүй → өртөгт)
    const allowed = kind === 'sales' ? allowedTreatments(vatPayer) : VatTreatment.options;
    const errors: string[] = [];
    input.lines.forEach((l, i) => {
      if (!allowed.includes(l.vatTreatment)) {
        errors.push(`${i + 1}-р мөр: компани НӨАТ төлөгч биш тул «${VatTreatmentLabel[l.vatTreatment]}» ангилал ашиглах боломжгүй`);
      }
    });
    if (errors.length) throw new BadRequestException(errors);

    await assertAccounts(
      tx,
      companyId,
      input.lines
        .map((l, i) => ({ l, i }))
        .filter(({ l }) => !(kind === 'purchase' && l.itemId)) // бараатай худалдан авалтын мөр: accountId үл тооно
        .map(({ l, i }) => ({
          accountId: l.accountId,
          label: `${i + 1}-р мөр`,
          types: kind === 'sales' ? ['revenue' as const] : ['expense' as const, 'asset' as const],
          noCashBank: kind === 'purchase',
        })),
    );

    const rate = input.lines.some((l) => l.vatTreatment === 'standard') ? await this.rates.vatRateOn(tx, input.date) : null;
    const lines = input.lines.map((l, i) => {
      try {
        return { ...l, description: l.description.trim(), ...computeLine(l, rate) };
      } catch (e) {
        throw new BadRequestException(`${i + 1}-р мөр: ${(e as Error).message}`);
      }
    });
    const totals = sumLines(lines);
    return {
      header: {
        partnerId: input.partnerId,
        warehouseId: input.warehouseId ?? null,
        date: input.date,
        dueDate,
        reference: input.reference?.trim() || null,
        supplierInvoiceNumber: kind === 'purchase' ? input.supplierInvoiceNumber?.trim() || null : null,
        description: input.description?.trim() || null,
        ...totals,
      },
      lines,
      partnerName: partner.name,
      vatPayer,
    };
  }

  private async itemAccounts(tx: Tx, companyId: string, ids: string[]): Promise<Map<string, string | null>> {
    const rows = await tx
      .select({ id: items.id, a: items.inventoryAccountId })
      .from(items)
      .where(and(eq(items.companyId, companyId), inArray(items.id, [...new Set(ids)])));
    return new Map(rows.map((r) => [r.id, r.a]));
  }

  /** Бараа (идэвхтэй), агуулах (идэвхтэй), тоо хэмжээ ≤ 4 орон */
  private async assertInventoryRefs(tx: Tx, companyId: string, input: InvoiceInput): Promise<void> {
    const itemIds = [...new Set(input.lines.map((l) => l.itemId).filter((x): x is string => !!x))];
    if (input.warehouseId) {
      const [w] = await tx
        .select({ name: warehouses.name, isActive: warehouses.isActive })
        .from(warehouses)
        .where(and(eq(warehouses.companyId, companyId), eq(warehouses.id, input.warehouseId)));
      if (!w) throw new BadRequestException('Агуулах олдсонгүй');
      if (!w.isActive) throw new BadRequestException(`"${w.name}" агуулах идэвхгүй байна`);
    }
    if (!itemIds.length) return;
    if (!input.warehouseId) throw new BadRequestException('Бараатай мөр байгаа тул агуулах сонгоно уу');
    const rows = await tx
      .select({ id: items.id, code: items.code, name: items.name, isActive: items.isActive })
      .from(items)
      .where(and(eq(items.companyId, companyId), inArray(items.id, itemIds)));
    const errors: string[] = [];
    input.lines.forEach((l, i) => {
      if (!l.itemId) return;
      const it = rows.find((r) => r.id === l.itemId);
      if (!it) errors.push(`${i + 1}-р мөр: бараа олдсонгүй`);
      else if (!it.isActive) errors.push(`${i + 1}-р мөр: ${it.code} ${it.name} бараа идэвхгүй байна`);
      if (new Decimal(l.quantity).decimalPlaces() > 4) errors.push(`${i + 1}-р мөр: барааны тоо хэмжээ 4 орноос ихгүй байна`);
    });
    if (errors.length) throw new BadRequestException(errors);
  }

  /**
   * Батлахад бараа материалын баримт үүсгэж батлана. purchase: receipt (өөрийн журналгүй, мөрийн дүн = нэхэмжлэхийн Дт дүн);
   * sales: issue (өөрийн COGS журналтай; үлдэгдэл хүрэлцэхгүй бол 409 → нэхэмжлэх буцна).
   */
  private async postInventory(
    tx: Tx,
    a: {
      companyId: string;
      userId: string;
      kind: InvoiceKind;
      inv: InvoiceRow;
      number: string;
      p: Prepared;
      itemLines: { l: Prepared['lines'][number]; lineNo: number }[];
      vatDeductible: boolean;
      cogsAccountId: string | null;
    },
  ): Promise<void> {
    const purchase = a.kind === 'purchase';
    if (!purchase && !a.cogsAccountId) {
      throw new BadRequestException('Борлуулсан барааны өртгийн данс тохируулаагүй байна (бараа материалын тохиргоо)');
    }
    const docId = await this.inventoryDocs.createFromInvoice(tx, a.companyId, a.userId, {
      type: purchase ? 'receipt' : 'issue',
      date: a.inv.date,
      warehouseId: a.inv.warehouseId!,
      partnerId: a.inv.partnerId,
      counterAccountId: purchase ? null : a.cogsAccountId,
      description: `${InvoiceKindLabel[a.kind]} ${a.number}`,
      sourceInvoiceId: a.inv.id,
      lines: a.itemLines.map(({ l }) => ({ itemId: l.itemId!, quantity: l.quantity, description: l.description })),
    });
    const lineAmounts = new Map<number, string>();
    if (purchase) {
      // Мөрийн Дт дүнтэй яг ижил (buildPostingLines-ийн дүрэм)
      a.itemLines.forEach(({ l }, i) => {
        const amt = a.vatDeductible ? new Decimal(l.netAmount) : new Decimal(l.netAmount).plus(l.vatAmount);
        lineAmounts.set(i + 1, amt.toFixed(2));
      });
    }
    await this.inventoryPosting.postForInvoice(tx, a.companyId, docId, a.userId, {
      lineAmounts: purchase ? lineAmounts : undefined,
      withJournal: !purchase,
    });
  }

  private async replace(tx: Tx, companyId: string, id: string, p: Prepared): Promise<void> {
    await tx
      .update(invoices)
      .set({ ...p.header, updatedAt: new Date() })
      .where(and(eq(invoices.companyId, companyId), eq(invoices.id, id)));
    await tx.delete(invoiceLines).where(and(eq(invoiceLines.companyId, companyId), eq(invoiceLines.invoiceId, id)));
    await this.insertLines(tx, companyId, id, p.lines);
  }

  private async insertLines(tx: Tx, companyId: string, invoiceId: string, lines: Prepared['lines']): Promise<void> {
    await tx.insert(invoiceLines).values(
      lines.map((l, i) => ({
        companyId,
        invoiceId,
        lineNo: i + 1,
        description: l.description,
        accountId: l.accountId,
        itemId: l.itemId ?? null,
        quantity: l.quantity,
        unitPrice: new Decimal(l.unitPrice).toFixed(2),
        vatTreatment: l.vatTreatment,
        vatRate: l.vatRate,
        netAmount: l.netAmount,
        vatAmount: l.vatAmount,
        totalAmount: l.totalAmount,
      })),
    );
  }

  /** Нэхэмжлэхийг FOR UPDATE түгжинэ; өөр компани/төрлийнх бол 404 */
  async lock(tx: Tx, companyId: string, kind: InvoiceKind, id: string): Promise<InvoiceRow> {
    const [inv] = await tx
      .select()
      .from(invoices)
      .where(and(eq(invoices.companyId, companyId), eq(invoices.id, id), eq(invoices.kind, kind)))
      .for('update');
    if (!inv) throw new NotFoundException(NOT_FOUND);
    return inv;
  }

  /** Завсаргүй дугаар (компани × цуврал × он), тоолуурын мөрийг FOR UPDATE түгжинэ */
  private async nextNumber(tx: Tx, companyId: string, kind: InvoiceKind, year: number): Promise<string> {
    const series = INVOICE_SERIES[kind];
    const key = and(
      eq(invoiceNumberSequences.companyId, companyId),
      eq(invoiceNumberSequences.series, series),
      eq(invoiceNumberSequences.year, year),
    );
    await tx.insert(invoiceNumberSequences).values({ companyId, series, year, lastNumber: 0 }).onConflictDoNothing();
    const [seq] = await tx.select({ lastNumber: invoiceNumberSequences.lastNumber }).from(invoiceNumberSequences).where(key).for('update');
    const next = seq.lastNumber + 1;
    await tx.update(invoiceNumberSequences).set({ lastNumber: next }).where(key);
    return formatInvoiceNumber(kind, year, next);
  }

  private selectHeaders(tx: Tx) {
    return tx
      .select({
        inv: invoices,
        partnerName: partners.name,
        partnerRegistrationNumber: partners.registrationNumber,
        journalEntryNumber: journalEntries.number,
        paid: paidSql(),
      })
      .from(invoices)
      .innerJoin(partners, and(eq(partners.companyId, invoices.companyId), eq(partners.id, invoices.partnerId)))
      .leftJoin(journalEntries, and(eq(journalEntries.companyId, invoices.companyId), eq(journalEntries.id, invoices.journalEntryId)))
      .$dynamic();
  }

  private async load(tx: Tx, companyId: string, kind: InvoiceKind, id: string): Promise<Invoice> {
    const [row] = await this.selectHeaders(tx).where(
      and(eq(invoices.companyId, companyId), eq(invoices.id, id), eq(invoices.kind, kind)),
    );
    if (!row) throw new NotFoundException(NOT_FOUND);
    const lineRows = await tx
      .select({ l: invoiceLines, accountCode: accounts.code, accountName: accounts.name, item: { id: items.id, code: items.code, name: items.name, unit: items.unit } })
      .from(invoiceLines)
      .innerJoin(accounts, and(eq(accounts.companyId, invoiceLines.companyId), eq(accounts.id, invoiceLines.accountId)))
      .leftJoin(items, and(eq(items.companyId, invoiceLines.companyId), eq(items.id, invoiceLines.itemId)))
      .where(and(eq(invoiceLines.companyId, companyId), eq(invoiceLines.invoiceId, id)))
      .orderBy(asc(invoiceLines.lineNo));
    const lines: InvoiceLine[] = lineRows.map(({ l, accountCode, accountName, item }) => ({
      item: item && item.id ? item : null,
      id: l.id,
      lineNo: l.lineNo,
      description: l.description,
      accountId: l.accountId,
      accountCode,
      accountName,
      quantity: new Decimal(l.quantity).toString(),
      unitPrice: new Decimal(l.unitPrice).toFixed(2),
      vatTreatment: l.vatTreatment,
      vatRate: new Decimal(l.vatRate).toFixed(2),
      netAmount: new Decimal(l.netAmount).toFixed(2),
      vatAmount: new Decimal(l.vatAmount).toFixed(2),
      totalAmount: new Decimal(l.totalAmount).toFixed(2),
    }));
    const inv = row.inv;
    const [wh] = inv.warehouseId
      ? await tx
          .select({ id: warehouses.id, code: warehouses.code, name: warehouses.name })
          .from(warehouses)
          .where(and(eq(warehouses.companyId, companyId), eq(warehouses.id, inv.warehouseId)))
      : [];
    const [doc] = await tx
      .select({ id: inventoryDocuments.id, number: inventoryDocuments.number, status: inventoryDocuments.status })
      .from(inventoryDocuments)
      .where(and(eq(inventoryDocuments.companyId, companyId), eq(inventoryDocuments.sourceInvoiceId, id)));
    return {
      warehouse: wh ?? null,
      inventoryDocument: doc ?? null,
      ...toSummary(row),
      description: inv.description,
      lines,
      partyAccountId: inv.partyAccountId,
      vatDeductible: inv.vatDeductible,
      reversalEntryId: inv.reversalEntryId,
      cancelDate: inv.cancelDate,
      cancelReason: inv.cancelReason,
      postedAt: inv.postedAt ? inv.postedAt.toISOString() : null,
      allocations: await selectAllocations(tx, companyId, { invoiceId: id }),
    };
  }
}

function toSummary(r: {
  inv: InvoiceRow;
  partnerName: string;
  partnerRegistrationNumber: string | null;
  journalEntryNumber: string | null;
  paid: string;
}): InvoiceSummary {
  const i = r.inv;
  const total = new Decimal(i.totalAmount);
  const paid = new Decimal(r.paid);
  const posted = i.status === 'posted';
  return {
    id: i.id,
    kind: i.kind,
    number: i.number,
    status: i.status,
    partnerId: i.partnerId,
    partnerName: r.partnerName,
    partnerRegistrationNumber: r.partnerRegistrationNumber,
    date: i.date,
    dueDate: i.dueDate,
    reference: i.reference,
    supplierInvoiceNumber: i.supplierInvoiceNumber,
    netAmount: new Decimal(i.netAmount).toFixed(2),
    vatAmount: new Decimal(i.vatAmount).toFixed(2),
    totalAmount: total.toFixed(2),
    paidAmount: paid.toFixed(2),
    outstanding: posted ? total.minus(paid).toFixed(2) : '0.00',
    paymentStatus: posted ? paymentStatusOf(total, paid) : 'unpaid',
    journalEntryId: i.journalEntryId,
    journalEntryNumber: r.journalEntryNumber ?? null,
    createdAt: i.createdAt.toISOString(),
  };
}

