import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type {
  InventoryDocument,
  InventoryOpeningInput,
  InventoryOpeningOverview,
  InventoryOpeningReconRow,
} from '@sanhuu/shared';
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { DbService } from '../../../db/db.service';
import {
  accounts,
  fiscalPeriods,
  inventoryDocumentLines,
  inventoryDocuments,
  items,
  journalEntries,
  journalLines,
  stockMovements,
} from '../../../db/schema';
import { assertDate, OPENING_SOURCE } from '../../ledger/ledger.common';
import { d, fmtMoney, fmtQty, fmtUnitCost, receiptAmount } from '../domain/costing';
import { InventoryDocumentsService } from '../documents/inventory-documents.service';
import { InventoryPostingService } from '../posting/inventory-posting.service';
import { InventorySettingsService } from '../settings/inventory-settings.service';

/**
 * Бараа материалын эхний үлдэгдэл: журналгүй орлогын баримт (isOpening=true), нэг transaction-д шууд батлагдана.
 * Мөнгөн дүн нь санхүүгийн эхний үлдэгдэлд (statements, source='opening') аль хэдийн бүртгэгдсэн байх ёстой.
 */
@Injectable()
export class InventoryOpeningService {
  constructor(
    private readonly dbs: DbService,
    private readonly docs: InventoryDocumentsService,
    private readonly posting: InventoryPostingService,
    private readonly settingsSvc: InventorySettingsService,
  ) {}

  create(companyId: string, userId: string, input: InventoryOpeningInput): Promise<InventoryDocument> {
    assertDate(input.date);
    return this.dbs.withTenant(companyId, async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`inv-opening:${companyId}`}))`);
      const [period] = await tx
        .select({ id: fiscalPeriods.id })
        .from(fiscalPeriods)
        .where(and(eq(fiscalPeriods.companyId, companyId), lte(fiscalPeriods.startDate, input.date), gte(fiscalPeriods.endDate, input.date)));
      if (!period) throw new BadRequestException(`${input.date} огноонд тохирох тайлант үе бүртгэгдээгүй байна`);
      const itemIds = input.lines.map((l) => l.itemId);
      await this.docs.validate(tx, companyId, { type: 'receipt', warehouseId: input.warehouseId, itemIds });

      // Тухайн агуулахад бараа бүрийн хөдөлгөөн (цуцлагдаагүй баримтын) байх ёсгүй
      const used = await tx
        .selectDistinct({ code: items.code, name: items.name })
        .from(stockMovements)
        .innerJoin(
          inventoryDocuments,
          and(eq(inventoryDocuments.companyId, companyId), eq(inventoryDocuments.id, stockMovements.documentId)),
        )
        .innerJoin(items, and(eq(items.companyId, companyId), eq(items.id, stockMovements.itemId)))
        .where(
          and(
            eq(stockMovements.companyId, companyId),
            eq(stockMovements.warehouseId, input.warehouseId),
            inArray(stockMovements.itemId, itemIds),
            sql`${inventoryDocuments.status} <> 'cancelled'`,
          ),
        )
        .orderBy(asc(items.code));
      if (used.length) {
        throw new ConflictException(
          `${used.map((u) => `${u.code} ${u.name}`).join(', ')}: энэ агуулахад хөдөлгөөн аль хэдийн бүртгэгдсэн тул эхний үлдэгдэл оруулах боломжгүй`,
        );
      }

      const [row] = await tx
        .insert(inventoryDocuments)
        .values({
          companyId,
          type: 'receipt',
          date: input.date,
          warehouseId: input.warehouseId,
          description: input.description.trim() || 'Эхний үлдэгдэл',
          status: 'draft',
          isOpening: true,
          createdBy: userId,
        })
        .returning({ id: inventoryDocuments.id });
      await tx.insert(inventoryDocumentLines).values(
        input.lines.map((l, i) => ({
          companyId,
          documentId: row.id,
          lineNo: i + 1,
          itemId: l.itemId,
          quantity: fmtQty(l.quantity),
          unitCost: fmtUnitCost(l.unitCost),
          amount: fmtMoney(receiptAmount(l.quantity, d(l.unitCost))),
        })),
      );
      return this.posting.postForInvoice(tx, companyId, row.id, userId, { withJournal: false });
    });
  }

  overview(companyId: string): Promise<InventoryOpeningOverview> {
    return this.dbs.withTenant(companyId, async (tx) => {
      const settings = await this.settingsSvc.ensure(tx, companyId);
      const ids = await tx
        .select({ id: inventoryDocuments.id })
        .from(inventoryDocuments)
        .where(and(eq(inventoryDocuments.companyId, companyId), eq(inventoryDocuments.isOpening, true)))
        .orderBy(desc(inventoryDocuments.date), desc(inventoryDocuments.createdAt));
      const order = new Map(ids.map((r, i) => [r.id, i]));
      const documents = (await this.docs.summaries(tx, companyId, ids.map((r) => r.id))).sort(
        (a, b) => order.get(a.id)! - order.get(b.id)!,
      );

      const stock = await tx
        .select({
          accountId: items.inventoryAccountId,
          total: sql<string>`sum(${inventoryDocumentLines.amount})`,
        })
        .from(inventoryDocumentLines)
        .innerJoin(
          inventoryDocuments,
          and(eq(inventoryDocuments.companyId, companyId), eq(inventoryDocuments.id, inventoryDocumentLines.documentId)),
        )
        .innerJoin(items, and(eq(items.companyId, companyId), eq(items.id, inventoryDocumentLines.itemId)))
        .where(
          and(
            eq(inventoryDocumentLines.companyId, companyId),
            eq(inventoryDocuments.isOpening, true),
            sql`${inventoryDocuments.status} <> 'cancelled'`,
          ),
        )
        .groupBy(items.inventoryAccountId);

      const [entry] = await tx
        .select({ id: journalEntries.id, date: journalEntries.date })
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
      const ledger = entry
        ? await tx
            .select({ accountId: journalLines.accountId, net: sql<string>`sum(${journalLines.debit} - ${journalLines.credit})` })
            .from(journalLines)
            .where(and(eq(journalLines.companyId, companyId), eq(journalLines.entryId, entry.id)))
            .groupBy(journalLines.accountId)
        : [];

      const stockBy = new Map<string, ReturnType<typeof d>>();
      for (const s of stock) {
        const id = s.accountId ?? settings.inventoryAccountId;
        if (id) stockBy.set(id, (stockBy.get(id) ?? d(0)).plus(s.total));
      }
      // Ledger талд зөвхөн бараа материалын данс (stock талд байгаа эсвэл тохиргооны данс) тулгагдана
      const invAccIds = new Set<string>(stockBy.keys());
      if (settings.inventoryAccountId) invAccIds.add(settings.inventoryAccountId);
      const itemAccs = await tx
        .selectDistinct({ id: items.inventoryAccountId })
        .from(items)
        .where(eq(items.companyId, companyId));
      for (const r of itemAccs) if (r.id) invAccIds.add(r.id);
      const ledgerBy = new Map(ledger.filter((l) => invAccIds.has(l.accountId) && !d(l.net).isZero()).map((l) => [l.accountId, d(l.net)]));

      const accIds = [...new Set([...stockBy.keys(), ...ledgerBy.keys()])];
      const accs = accIds.length
        ? await tx
            .select({ id: accounts.id, code: accounts.code, name: accounts.name })
            .from(accounts)
            .where(and(eq(accounts.companyId, companyId), inArray(accounts.id, accIds)))
        : [];
      const reconciliation: InventoryOpeningReconRow[] = accs
        .map((a) => {
          const s = stockBy.get(a.id) ?? d(0);
          const l = ledgerBy.get(a.id) ?? d(0);
          return {
            account: { id: a.id, code: a.code, name: a.name },
            stockAmount: fmtMoney(s),
            ledgerAmount: fmtMoney(l),
            difference: fmtMoney(s.minus(l)),
          };
        })
        .sort((a, b) => a.account.code.localeCompare(b.account.code));
      return { documents, reconciliation, ledgerOpeningDate: entry?.date ?? null };
    });
  }
}
