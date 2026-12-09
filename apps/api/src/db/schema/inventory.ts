import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  bigserial,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { accounts, journalEntries } from './ledger';
import { partners } from './partners';
import { companies, users } from './platform';

/**
 * Inventory schema (бараа материал) — эзэмшигч: inventory агентууд (Iteration 7).
 * Дүрэм: хүснэгт бүр `company_id` (RLS), хүснэгт хоорондын холбоос (company_id, id) composite FK.
 * Тоо numeric(19,4), нэгж өртөг numeric(21,6), мөнгө numeric(19,2), огноо date.
 * Өртөг бараа × агуулахаар тусдаа. `stock_balances` мөр нь одоогийн үлдэгдэл + батлахад түгжих цэг.
 */
export const inventory = pgSchema('inventory');

export const costingMethod = inventory.enum('costing_method', ['weighted_average', 'fifo']);
export const itemType = inventory.enum('item_type', ['goods', 'material', 'finished']);
export const invDocType = inventory.enum('document_type', ['receipt', 'issue', 'transfer', 'adjustment']);
export const invDocStatus = inventory.enum('document_status', ['draft', 'posted', 'cancelled']);

const qty = (name: string) => numeric(name, { precision: 19, scale: 4 });
const unitCost = (name: string) => numeric(name, { precision: 21, scale: 6 });
const money = (name: string) => numeric(name, { precision: 19, scale: 2 });
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();
const companyId = () =>
  uuid('company_id')
    .notNull()
    .references(() => companies.id);
/** (company_id, account_id) → ledger.accounts composite FK */
const accountFk = (name: string, company: AnyPgColumn, account: AnyPgColumn) =>
  foreignKey({ name, columns: [company, account], foreignColumns: [accounts.companyId, accounts.id] });

export const warehouses = inventory.table(
  'warehouses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: companyId(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('warehouses_company_code_uq').on(t.companyId, t.code),
    unique('warehouses_company_id_uq').on(t.companyId, t.id),
  ],
);

/** Компани бүрт нэг мөр (GET үед байхгүй бол стандарт кодоор үүсгэнэ) */
export const inventorySettings = inventory.table(
  'settings',
  {
    companyId: uuid('company_id')
      .primaryKey()
      .references(() => companies.id),
    costingMethod: costingMethod('costing_method').notNull().default('weighted_average'),
    inventoryAccountId: uuid('inventory_account_id'),
    cogsAccountId: uuid('cogs_account_id'),
    shortageAccountId: uuid('shortage_account_id'),
    surplusAccountId: uuid('surplus_account_id'),
    defaultWarehouseId: uuid('default_warehouse_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    accountFk('inv_settings_inventory_account_fk', t.companyId, t.inventoryAccountId),
    accountFk('inv_settings_cogs_account_fk', t.companyId, t.cogsAccountId),
    accountFk('inv_settings_shortage_account_fk', t.companyId, t.shortageAccountId),
    accountFk('inv_settings_surplus_account_fk', t.companyId, t.surplusAccountId),
    foreignKey({
      name: 'inv_settings_default_warehouse_fk',
      columns: [t.companyId, t.defaultWarehouseId],
      foreignColumns: [warehouses.companyId, warehouses.id],
    }),
  ],
);

export const items = inventory.table(
  'items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: companyId(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    type: itemType('type').notNull().default('goods'),
    unit: text('unit').notNull(),
    barcode: text('barcode'),
    /** null = тохиргооны анхдагч данс */
    inventoryAccountId: uuid('inventory_account_id'),
    salesPrice: money('sales_price'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('items_company_code_uq').on(t.companyId, t.code),
    unique('items_company_id_uq').on(t.companyId, t.id),
    accountFk('items_inventory_account_fk', t.companyId, t.inventoryAccountId),
    check('items_sales_price_chk', sql`sales_price is null or sales_price >= 0`),
  ],
);

/** Баримтын дугаарын тоолуур: компани × төрөл × он */
export const inventoryDocumentSequences = inventory.table(
  'document_sequences',
  {
    companyId: companyId(),
    type: invDocType('type').notNull(),
    year: integer('year').notNull(),
    lastNumber: integer('last_number').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.type, t.year] })],
);

export const inventoryDocuments = inventory.table(
  'documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: companyId(),
    type: invDocType('type').notNull(),
    /** Батлахад олгоно: ОР-2026-00001 */
    number: text('number'),
    date: date('date', { mode: 'string' }).notNull(),
    status: invDocStatus('status').notNull().default('draft'),
    warehouseId: uuid('warehouse_id').notNull(),
    toWarehouseId: uuid('to_warehouse_id'),
    partnerId: uuid('partner_id'),
    counterAccountId: uuid('counter_account_id'),
    description: text('description').notNull().default(''),
    journalEntryId: uuid('journal_entry_id'),
    reversalEntryId: uuid('reversal_entry_id'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by').references(() => users.id),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by').references(() => users.id),
    cancelReason: text('cancel_reason'),
    /**
     * Нэхэмжлэхээс автоматаар үүссэн бол (invoicing.invoices.id). FK-гүй (schema хоорондын circular import-оос
     * зайлсхийнэ) — апп удирдана. Ийм баримтыг inventory-оос засах/устгах/цуцлахгүй, нэхэмжлэхээр цуцална.
     */
    sourceInvoiceId: uuid('source_invoice_id'),
    /** Эхний үлдэгдлийн (журналгүй) орлогын баримт */
    isOpening: boolean('is_opening').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('inv_documents_company_number_uq').on(t.companyId, t.number),
    unique('inv_documents_company_id_uq').on(t.companyId, t.id),
    index('inv_documents_company_date_idx').on(t.companyId, t.date),
    uniqueIndex('inv_documents_source_invoice_uq')
      .on(t.companyId, t.sourceInvoiceId)
      .where(sql`source_invoice_id is not null`),
    foreignKey({
      name: 'inv_documents_warehouse_fk',
      columns: [t.companyId, t.warehouseId],
      foreignColumns: [warehouses.companyId, warehouses.id],
    }),
    foreignKey({
      name: 'inv_documents_to_warehouse_fk',
      columns: [t.companyId, t.toWarehouseId],
      foreignColumns: [warehouses.companyId, warehouses.id],
    }),
    foreignKey({
      name: 'inv_documents_partner_fk',
      columns: [t.companyId, t.partnerId],
      foreignColumns: [partners.companyId, partners.id],
    }),
    accountFk('inv_documents_counter_account_fk', t.companyId, t.counterAccountId),
    foreignKey({
      name: 'inv_documents_journal_entry_fk',
      columns: [t.companyId, t.journalEntryId],
      foreignColumns: [journalEntries.companyId, journalEntries.id],
    }),
    foreignKey({
      name: 'inv_documents_reversal_entry_fk',
      columns: [t.companyId, t.reversalEntryId],
      foreignColumns: [journalEntries.companyId, journalEntries.id],
    }),
    check('inv_documents_number_chk', sql`(status = 'draft') = (number is null)`),
  ],
);

export const inventoryDocumentLines = inventory.table(
  'document_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: companyId(),
    documentId: uuid('document_id').notNull(),
    lineNo: integer('line_no').notNull(),
    itemId: uuid('item_id').notNull(),
    /** receipt/issue/transfer: оруулсан тоо (> 0); adjustment: батлахад зөрүү (+/−), draft-д 0 */
    quantity: qty('quantity').notNull(),
    countedQuantity: qty('counted_quantity'),
    systemQuantity: qty('system_quantity'),
    unitCost: unitCost('unit_cost'),
    amount: money('amount'),
    description: text('description'),
  },
  (t) => [
    unique('inv_document_lines_doc_line_uq').on(t.documentId, t.lineNo),
    unique('inv_document_lines_company_id_uq').on(t.companyId, t.id),
    foreignKey({
      name: 'inv_document_lines_document_fk',
      columns: [t.companyId, t.documentId],
      foreignColumns: [inventoryDocuments.companyId, inventoryDocuments.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'inv_document_lines_item_fk',
      columns: [t.companyId, t.itemId],
      foreignColumns: [items.companyId, items.id],
    }),
  ],
);

/**
 * Одоогийн үлдэгдэл (бараа × агуулах). Батлах/цуцлахад эдгээр мөрийг тогтвортой дарааллаар (item_id, warehouse_id)
 * `for update` түгжинэ. last_date: хамгийн сүүлийн хөдөлгөөний огноо (өмнөх огноогоор батлахыг хориглоход).
 */
export const stockBalances = inventory.table(
  'stock_balances',
  {
    companyId: companyId(),
    itemId: uuid('item_id').notNull(),
    warehouseId: uuid('warehouse_id').notNull(),
    quantity: qty('quantity').notNull().default('0'),
    amount: money('amount').notNull().default('0'),
    lastDate: date('last_date', { mode: 'string' }),
    lastMovementSeq: bigint('last_movement_seq', { mode: 'number' }),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.companyId, t.itemId, t.warehouseId] }),
    foreignKey({
      name: 'stock_balances_item_fk',
      columns: [t.companyId, t.itemId],
      foreignColumns: [items.companyId, items.id],
    }),
    foreignKey({
      name: 'stock_balances_warehouse_fk',
      columns: [t.companyId, t.warehouseId],
      foreignColumns: [warehouses.companyId, warehouses.id],
    }),
    check('stock_balances_nonneg_chk', sql`quantity >= 0`),
  ],
);

/**
 * Хөдөлгөөн (барааны карт, тайлангийн эх сурвалж) — зөвхөн нэмэгдэнэ. quantity/amount тэмдэгтэй (+орлого/−зарлага).
 * balance_* = энэ хөдөлгөөний дараах (бараа × агуулах)-ын үлдэгдэл. seq — дараалал (огноо + seq).
 * Цуцлалт: урвуу хөдөлгөөн (reverses_movement_id).
 */
export const stockMovements = inventory.table(
  'movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    seq: bigserial('seq', { mode: 'number' }).notNull(),
    companyId: companyId(),
    itemId: uuid('item_id').notNull(),
    warehouseId: uuid('warehouse_id').notNull(),
    documentId: uuid('document_id').notNull(),
    documentLineId: uuid('document_line_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    quantity: qty('quantity').notNull(),
    unitCost: unitCost('unit_cost').notNull(),
    amount: money('amount').notNull(),
    balanceQuantity: qty('balance_quantity').notNull(),
    balanceAmount: money('balance_amount').notNull(),
    reversesMovementId: uuid('reverses_movement_id'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('inv_movements_company_id_uq').on(t.companyId, t.id),
    index('inv_movements_item_wh_seq_idx').on(t.companyId, t.itemId, t.warehouseId, t.seq),
    index('inv_movements_company_date_idx').on(t.companyId, t.date),
    index('inv_movements_document_idx').on(t.companyId, t.documentId),
    foreignKey({
      name: 'inv_movements_item_fk',
      columns: [t.companyId, t.itemId],
      foreignColumns: [items.companyId, items.id],
    }),
    foreignKey({
      name: 'inv_movements_warehouse_fk',
      columns: [t.companyId, t.warehouseId],
      foreignColumns: [warehouses.companyId, warehouses.id],
    }),
    foreignKey({
      name: 'inv_movements_document_fk',
      columns: [t.companyId, t.documentId],
      foreignColumns: [inventoryDocuments.companyId, inventoryDocuments.id],
    }),
    foreignKey({
      name: 'inv_movements_line_fk',
      columns: [t.companyId, t.documentLineId],
      foreignColumns: [inventoryDocumentLines.companyId, inventoryDocumentLines.id],
    }),
    check('inv_movements_balance_chk', sql`balance_quantity >= 0`),
  ],
);

/** FIFO давхарга: орлогын хөдөлгөөн бүр нэг давхарга. remaining_quantity-г зарлага хэрэглэнэ. */
export const costLayers = inventory.table(
  'cost_layers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: companyId(),
    itemId: uuid('item_id').notNull(),
    warehouseId: uuid('warehouse_id').notNull(),
    movementId: uuid('movement_id').notNull(),
    /** Үүссэн дараалал (movement.seq) — хуучнаас нь хэрэглэнэ */
    seq: bigint('seq', { mode: 'number' }).notNull(),
    originalQuantity: qty('original_quantity').notNull(),
    remainingQuantity: qty('remaining_quantity').notNull(),
    unitCost: unitCost('unit_cost').notNull(),
  },
  (t) => [
    unique('inv_cost_layers_company_id_uq').on(t.companyId, t.id),
    index('inv_cost_layers_open_idx')
      .on(t.companyId, t.itemId, t.warehouseId, t.seq)
      .where(sql`remaining_quantity > 0`),
    foreignKey({
      name: 'inv_cost_layers_movement_fk',
      columns: [t.companyId, t.movementId],
      foreignColumns: [stockMovements.companyId, stockMovements.id],
    }),
    check('inv_cost_layers_qty_chk', sql`remaining_quantity >= 0 and remaining_quantity <= original_quantity`),
  ],
);

/** FIFO: зарлагын хөдөлгөөн аль давхаргаас хэдийг хэрэглэсэн (цуцлахад сэргээнэ) */
export const layerConsumptions = inventory.table(
  'layer_consumptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: companyId(),
    movementId: uuid('movement_id').notNull(),
    layerId: uuid('layer_id').notNull(),
    quantity: qty('quantity').notNull(),
    amount: money('amount').notNull(),
  },
  (t) => [
    index('inv_layer_consumptions_movement_idx').on(t.companyId, t.movementId),
    foreignKey({
      name: 'inv_layer_consumptions_movement_fk',
      columns: [t.companyId, t.movementId],
      foreignColumns: [stockMovements.companyId, stockMovements.id],
    }),
    foreignKey({
      name: 'inv_layer_consumptions_layer_fk',
      columns: [t.companyId, t.layerId],
      foreignColumns: [costLayers.companyId, costLayers.id],
    }),
  ],
);
