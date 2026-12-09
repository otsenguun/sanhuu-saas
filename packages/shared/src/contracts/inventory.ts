import { z } from 'zod';
import { isoDate, moneyString, uuid } from './common';
import { InvoiceKind, SettingsAccount } from './invoicing';

/**
 * Бараа материал (Inventory) — эзэмшигч: inventory агентууд. Бүх endpoint: Bearer + X-Company-Id.
 * Бичих эрх: owner, chief_accountant, accountant (тохиргоо: owner, chief_accountant). Унших: бүх гишүүн.
 *
 * Тохиргоо
 *   GET  /api/inventory/settings                       -> InventorySettings (байхгүй бол стандарт кодоор үүсгэнэ:
 *        бараа 1504, өртөг 7101, тооллогын дутагдал 8209, илүүдэл 6209, арга weighted_average)
 *   PUT  /api/inventory/settings  InventorySettingsInput -> InventorySettings (owner, chief_accountant)
 *        costingMethod-ийг компанид хөдөлгөөн (movement) гарсны дараа өөрчлөх → 409.
 *
 * Агуулах
 *   GET    /api/inventory/warehouses?includeInactive     -> Warehouse[]
 *   POST   /api/inventory/warehouses  WarehouseInput     -> Warehouse (201). Код давхардвал 409.
 *   PUT    /api/inventory/warehouses/:id  WarehouseInput -> Warehouse
 *   Компанид хамгийн багадаа нэг агуулах автоматаар (тохиргоо анх үүсэхэд "01 Үндсэн агуулах") үүснэ. Устгахгүй — идэвхгүй болгоно.
 *
 * Бараа
 *   GET    /api/inventory/items?search&type&isActive&page&pageSize -> Paginated<Item>
 *   POST   /api/inventory/items  ItemInput    -> Item (201). Код давхардвал 409.
 *   GET    /api/inventory/items/:id           -> Item
 *   PUT    /api/inventory/items/:id  ItemInput -> Item. Хөдөлгөөнтэй бараанд unit-ийг өөрчлөх → 409.
 *
 * Баримт — type: receipt (Орлого, ОР) | issue (Зарлага, ЗР) | transfer (Шилжүүлэг, ШЛ) | adjustment (Тооллого, ТЛ)
 *   GET    /api/inventory/documents?type&status&warehouseId&itemId&from&to&search&page&pageSize -> Paginated<InventoryDocumentSummary>
 *   POST   /api/inventory/documents  InventoryDocumentInput -> InventoryDocument (201, draft, дугааргүй)
 *   GET    /api/inventory/documents/:id               -> InventoryDocument
 *   PUT    /api/inventory/documents/:id  (input)      -> InventoryDocument (зөвхөн draft)
 *   DELETE /api/inventory/documents/:id               -> 204 (зөвхөн draft)
 *   POST   /api/inventory/documents/:id/post          -> InventoryDocument
 *   POST   /api/inventory/documents/:id/cancel  CancelInventoryDocumentInput -> InventoryDocument
 *
 * Батлах (post) — нэг transaction-д:
 *   1. Дугаар: {ОР|ЗР|ШЛ|ТЛ}-{он}-{00001} (компани × төрөл × он завсаргүй).
 *   2. Огноо: тайлант үе нээлттэй байх; мөн мөр бүрийн (бараа × агуулах)-ын хамгийн сүүлийн хөдөлгөөний огнооноос
 *      ӨМНӨ байж болохгүй (өмнөх огноогоор өртөг дахин тооцохгүй) → 409.
 *   3. Хөдөлгөөн (movements) ба өртөг (бараа × агуулах тус бүр тусдаа):
 *      receipt:    +тоо, нэгж өртөг = мөрийн unitCost (оролт), дүн = round2(тоо × unitCost).
 *      issue:      −тоо. Үлдэгдлээс их бол 409 (хасах үлдэгдэл хориотой).
 *                  weighted_average: дүн = round2(тоо × (үлдэгдлийн дүн / үлдэгдлийн тоо)); бүх үлдэгдлийг гаргавал
 *                  дүн = үлдэгдлийн дүн яг (үлдэгдэл 0/0 болно).
 *                  fifo: хамгийн хуучин давхаргаас (cost layer) хэрэглэнэ; дүн = давхарга бүрийн round2(тоо × өртөг)-ийн нийлбэр.
 *      transfer:   эх агуулахаас issue-тэй ижил өртгөөр гаргаж, хүлээн авах агуулахад тэр өртгөөр орлогод авна.
 *      adjustment: мөр бүрт countedQuantity (тоолсон) ба systemQuantity (батлах үеийн үлдэгдэл) → зөрүү;
 *                  дутагдал = issue шиг өртгөөр; илүүдэл = receipt шиг (unitCost оруулаагүй бол одоогийн дундаж өртөг,
 *                  үлдэгдэлгүй бол 400).
 *   4. Ерөнхий журнал (source='inventory'), бараа тус бүрийн бараа материалын дансаар (item.inventoryAccount ??
 *      settings.inventoryAccount) бүлэглэнэ:
 *      receipt:    Дт бараа материал / Кт counterAccount (харилцагчтай бол partnerId-тай)
 *      issue:      Дт counterAccount (зардал, өртөг г.м.) / Кт бараа материал
 *      transfer:   бичилтгүй (бараа материалын данс ижил тул) — journalEntryId = null
 *      adjustment: дутагдал Дт settings.shortageAccount / Кт бараа; илүүдэл Дт бараа / Кт settings.surplusAccount
 *      Нийт дүн 0 бол бичилт үүсгэхгүй.
 * Цуцлах (cancel) — тухайн баримтын хөдөлгөөнөөс ХОЙШ (бараа × агуулахад) өөр хөдөлгөөн байвал 409 ("сүүлийн баримтыг
 *   эхэлж цуцална уу"). Үгүй бол урвуу хөдөлгөөн (ижил өртгөөр, FIFO давхаргыг сэргээнэ) + журналын сторно, өгсөн огноонд.
 * Нэхэмжлэхээс үүссэн баримт (sourceInvoice != null): PUT/DELETE/post/cancel → 409 — нэхэмжлэхийг цуцлахад хамт цуцлагдана.
 *
 * Эхний үлдэгдэл (Iteration 13) — журналгүй орлогын баримт (isOpening=true): мөнгөн дүн нь санхүүгийн эхний үлдэгдлээр
 *   (statements opening balances, бараа материалын данс 1504 г.м.) аль хэдийн бүртгэгдсэн тул давхар журнал үүсгэхгүй.
 *   GET  /api/inventory/opening-balances                       -> InventoryOpeningOverview (баримтууд + тулгалт)
 *   POST /api/inventory/opening-balances  InventoryOpeningInput -> InventoryDocument (201, шууд posted, дугаар ОР-…)
 *        Огноо: тухайн агуулахад бараа бүрийн хамгийн эхний хөдөлгөөн байх ёстой (өмнө нь хөдөлгөөнтэй бараа × агуулах → 409);
 *        тайлант үе бүртгэгдсэн байх (хаалттай үе байж болно — эхний үлдэгдэл ихэвчлэн өмнөх оны эцэст). Мөр бүрт тоо > 0,
 *        нэгж өртөг ≥ 0; дүн = round2(тоо × нэгж өртөг). Нэг бараа нэг баримтад нэг л удаа.
 *        Цуцлах: энгийн баримтын дүрмээр (POST /documents/:id/cancel) — дараагийн хөдөлгөөнгүй бол; журнал сторно байхгүй.
 *   Тулгалт: бараа материалын данс тус бүрээр (item.inventoryAccount ?? settings) эхний үлдэгдлийн баримтуудын нийт дүн ↔
 *        санхүүгийн эхний үлдэгдлийн бичилт (source='opening') дэх тухайн дансны Дт−Кт. Зөрүү ≠ 0 бол анхааруулна.
 *
 * Тайлан
 *   GET /api/inventory/reports/balance?date&warehouseId&itemId&search  -> StockBalanceReport (огноо хүртэлх үлдэгдэл)
 *   GET /api/inventory/reports/summary?from&to&warehouseId&itemId       -> StockSummaryReport (товчоо: эхний, орлого, зарлага, эцсийн)
 *   GET /api/inventory/reports/item-card?itemId&warehouseId&from&to     -> ItemCardReport (барааны карт)
 *
 * Тоо хэмжээ: string, 4 хүртэл орон (SIGNED_QUANTITY_REGEX). Нэгж өртөг: string, 6 хүртэл орон. Дүн: moneyString (2 орон).
 */

/** Тэмдэгтэй тоо хэмжээ (тооллогын зөрүү, тайлан). invoicing-ийн QUANTITY_REGEX нь зөвхөн эерэг. */
export const SIGNED_QUANTITY_REGEX = /^-?\d{1,15}(\.\d{1,4})?$/;
export const signedQuantityString = z.string().regex(SIGNED_QUANTITY_REGEX, 'Тоо хэмжээ буруу (4 хүртэл орон)');
export const UNIT_COST_REGEX = /^\d{1,15}(\.\d{1,6})?$/;
export const unitCostString = z.string().regex(UNIT_COST_REGEX, 'Нэгж өртөг буруу (6 хүртэл орон)');

/** Тэгээс их тоо хэмжээ */
const positiveQuantity = signedQuantityString.refine((v) => Number(v) > 0, 'Тоо хэмжээ 0-ээс их байна');
/** 0 ба түүнээс их (тооллогын тоолсон тоо) */
const nonNegativeQuantity = signedQuantityString.refine((v) => Number(v) >= 0, 'Тоо хэмжээ сөрөг байж болохгүй');

// ───────────── Тохиргоо ─────────────

export const CostingMethod = z.enum(['weighted_average', 'fifo']);
export type CostingMethod = z.infer<typeof CostingMethod>;
export const CostingMethodLabel: Record<CostingMethod, string> = {
  weighted_average: 'Жигнэсэн дундаж',
  fifo: 'FIFO (эхэлж орсон нь эхэлж гарна)',
};

export const InventorySettings = z.object({
  costingMethod: CostingMethod,
  /** Компанид хөдөлгөөн гарсан эсэх (тийм бол costingMethod-ийг өөрчлөх боломжгүй) */
  hasMovements: z.boolean(),
  /** Анхдагч бараа материалын данс (1504) */
  inventoryAccount: SettingsAccount.nullable(),
  /** Борлуулсан барааны өртөг (7101) — зарлагын баримтын анхдагч counterAccount */
  cogsAccount: SettingsAccount.nullable(),
  /** Тооллогын дутагдал (8209) */
  shortageAccount: SettingsAccount.nullable(),
  /** Тооллогын илүүдэл (6209) */
  surplusAccount: SettingsAccount.nullable(),
  defaultWarehouseId: uuid.nullable(),
});
export type InventorySettings = z.infer<typeof InventorySettings>;

export const InventorySettingsInput = z.object({
  costingMethod: CostingMethod,
  inventoryAccountId: uuid,
  cogsAccountId: uuid,
  shortageAccountId: uuid,
  surplusAccountId: uuid,
  defaultWarehouseId: uuid.nullable(),
});
export type InventorySettingsInput = z.infer<typeof InventorySettingsInput>;

// ───────────── Агуулах ─────────────

export const Warehouse = z.object({
  id: uuid,
  code: z.string(),
  name: z.string(),
  isActive: z.boolean(),
});
export type Warehouse = z.infer<typeof Warehouse>;

export const WarehouseInput = z.object({
  code: z.string().trim().min(1).max(20),
  name: z.string().trim().min(1).max(200),
  isActive: z.boolean().default(true),
});
export type WarehouseInput = z.infer<typeof WarehouseInput>;

// ───────────── Бараа ─────────────

export const ItemType = z.enum(['goods', 'material', 'finished']);
export type ItemType = z.infer<typeof ItemType>;
export const ItemTypeLabel: Record<ItemType, string> = {
  goods: 'Худалдааны бараа',
  material: 'Түүхий эд, материал',
  finished: 'Бэлэн бүтээгдэхүүн',
};

export const Item = z.object({
  id: uuid,
  code: z.string(),
  name: z.string(),
  type: ItemType,
  /** Хэмжих нэгж: ш, кг, л, м г.м. */
  unit: z.string(),
  barcode: z.string().nullable(),
  /** null = тохиргооны анхдагч данс */
  inventoryAccount: SettingsAccount.nullable(),
  /** Борлуулалтын үнэ (НӨАТ-гүй), заавал биш — нэхэмжлэхэд санал болгоно */
  salesPrice: moneyString.nullable(),
  isActive: z.boolean(),
  /** Бүх агуулахын нийт үлдэгдэл (одоогийн) */
  quantityOnHand: signedQuantityString,
  /** Хөдөлгөөнтэй эсэх (тийм бол unit-ийг өөрчлөхгүй) */
  hasMovements: z.boolean(),
});
export type Item = z.infer<typeof Item>;

export const ItemInput = z.object({
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(300),
  type: ItemType.default('goods'),
  unit: z.string().trim().min(1).max(20),
  barcode: z.string().trim().max(64).nullable().default(null),
  inventoryAccountId: uuid.nullable().default(null),
  salesPrice: moneyString.nullable().default(null),
  isActive: z.boolean().default(true),
});
export type ItemInput = z.infer<typeof ItemInput>;

export const ItemListQuery = z.object({
  search: z.string().trim().max(100).optional(),
  type: ItemType.optional(),
  isActive: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type ItemListQuery = z.infer<typeof ItemListQuery>;

// ───────────── Баримт ─────────────

export const InventoryDocumentType = z.enum(['receipt', 'issue', 'transfer', 'adjustment']);
export type InventoryDocumentType = z.infer<typeof InventoryDocumentType>;
export const InventoryDocumentTypeLabel: Record<InventoryDocumentType, string> = {
  receipt: 'Орлогын баримт',
  issue: 'Зарлагын баримт',
  transfer: 'Шилжүүлэг',
  adjustment: 'Тооллого',
};
export const InventoryDocumentPrefix: Record<InventoryDocumentType, string> = {
  receipt: 'ОР',
  issue: 'ЗР',
  transfer: 'ШЛ',
  adjustment: 'ТЛ',
};

export const InventoryDocumentStatus = z.enum(['draft', 'posted', 'cancelled']);
export type InventoryDocumentStatus = z.infer<typeof InventoryDocumentStatus>;
export const InventoryDocumentStatusLabel: Record<InventoryDocumentStatus, string> = {
  draft: 'Ноорог',
  posted: 'Батлагдсан',
  cancelled: 'Цуцлагдсан',
};

export const InventoryDocumentLineInput = z.object({
  itemId: uuid,
  /** receipt/issue/transfer: тоо (> 0). adjustment-д ашиглахгүй (0 гэж илгээнэ). */
  quantity: signedQuantityString.default('0'),
  /** receipt: заавал (≥ 0). adjustment: илүүдлийн өртөг (заавал биш). issue/transfer: ашиглахгүй. */
  unitCost: unitCostString.nullable().default(null),
  /** adjustment: тоолсон тоо (≥ 0). Бусад төрөлд null. */
  countedQuantity: nonNegativeQuantity.nullable().default(null),
  description: z.string().trim().max(300).nullable().default(null),
});
export type InventoryDocumentLineInput = z.infer<typeof InventoryDocumentLineInput>;

export const InventoryDocumentInput = z
  .object({
    type: InventoryDocumentType,
    date: isoDate,
    warehouseId: uuid,
    /** transfer: хүлээн авах агуулах (warehouseId-аас өөр) */
    toWarehouseId: uuid.nullable().default(null),
    /** receipt: нийлүүлэгч (заавал биш; counterAccount харилцагчтай данс бол журналд partnerId болно) */
    partnerId: uuid.nullable().default(null),
    /**
     * receipt: Кт данс (өглөг 3101, касс г.м.) — заавал.
     * issue: Дт данс (зардал / борлуулсан барааны өртөг) — заавал.
     * transfer, adjustment: null.
     */
    counterAccountId: uuid.nullable().default(null),
    description: z.string().trim().max(500).default(''),
    lines: z.array(InventoryDocumentLineInput).min(1, 'Хамгийн багадаа нэг мөр').max(500),
  })
  .superRefine((d, ctx) => {
    const need = (cond: boolean, path: (string | number)[], message: string) => {
      if (!cond) ctx.addIssue({ code: 'custom', path, message });
    };
    if (d.type === 'transfer') {
      need(!!d.toWarehouseId && d.toWarehouseId !== d.warehouseId, ['toWarehouseId'], 'Хүлээн авах өөр агуулах сонгоно уу');
    }
    if (d.type === 'receipt' || d.type === 'issue') {
      need(!!d.counterAccountId, ['counterAccountId'], 'Харьцсан данс сонгоно уу');
    }
    d.lines.forEach((l, i) => {
      if (d.type === 'adjustment') {
        need(l.countedQuantity !== null, ['lines', i, 'countedQuantity'], 'Тоолсон тоо оруулна уу');
      } else {
        need(positiveQuantity.safeParse(l.quantity).success, ['lines', i, 'quantity'], 'Тоо хэмжээ 0-ээс их байна');
      }
      if (d.type === 'receipt') need(l.unitCost !== null, ['lines', i, 'unitCost'], 'Нэгж өртөг оруулна уу');
    });
  });
export type InventoryDocumentInput = z.infer<typeof InventoryDocumentInput>;

export const InventoryDocumentLine = z.object({
  id: uuid,
  lineNo: z.number().int(),
  itemId: uuid,
  itemCode: z.string(),
  itemName: z.string(),
  unit: z.string(),
  /** receipt/issue/transfer: оруулсан тоо. adjustment: зөрүү (+илүүдэл / −дутагдал), батлахаас өмнө null-тэй адил '0' */
  quantity: signedQuantityString,
  /** adjustment: тоолсон тоо */
  countedQuantity: signedQuantityString.nullable(),
  /** adjustment: батлах үеийн системийн үлдэгдэл (draft-д null) */
  systemQuantity: signedQuantityString.nullable(),
  /** receipt: оролт; бусад: батлах үед тооцоолсон дундаж нэгж өртөг (draft-д null) */
  unitCost: unitCostString.nullable(),
  /** Батлах үед тооцоолсон дүн (draft-д receipt бол round2(тоо × өртөг), бусад null) */
  amount: moneyString.nullable(),
  description: z.string().nullable(),
});
export type InventoryDocumentLine = z.infer<typeof InventoryDocumentLine>;

export const InventoryDocumentSummary = z.object({
  id: uuid,
  type: InventoryDocumentType,
  /** Батлахаас өмнө null */
  number: z.string().nullable(),
  date: isoDate,
  status: InventoryDocumentStatus,
  warehouse: Warehouse.pick({ id: true, code: true, name: true }),
  toWarehouse: Warehouse.pick({ id: true, code: true, name: true }).nullable(),
  partner: z.object({ id: uuid, name: z.string() }).nullable(),
  description: z.string(),
  /** Мөрүүдийн дүнгийн нийлбэр (draft-д receipt-ээс бусад нь null) */
  totalAmount: moneyString.nullable(),
  lineCount: z.number().int(),
  /** Нэхэмжлэхээс автоматаар үүссэн бол — засах/устгах/батлах/цуцлахыг inventory-оос хориглоно (409), нэхэмжлэхээр удирдана */
  sourceInvoice: z.object({ id: uuid, kind: InvoiceKind, number: z.string().nullable() }).nullable(),
  /** Эхний үлдэгдлийн баримт (журналгүй орлого) — засах боломжгүй, цуцалж болно */
  isOpening: z.boolean(),
});
export type InventoryDocumentSummary = z.infer<typeof InventoryDocumentSummary>;

export const InventoryDocument = InventoryDocumentSummary.extend({
  counterAccount: SettingsAccount.nullable(),
  lines: z.array(InventoryDocumentLine),
  journalEntryId: uuid.nullable(),
  reversalEntryId: uuid.nullable(),
  postedAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
});
export type InventoryDocument = z.infer<typeof InventoryDocument>;

export const CancelInventoryDocumentInput = z.object({
  date: isoDate,
  reason: z.string().trim().max(300).default(''),
});
export type CancelInventoryDocumentInput = z.infer<typeof CancelInventoryDocumentInput>;

export const InventoryDocumentListQuery = z.object({
  type: InventoryDocumentType.optional(),
  status: InventoryDocumentStatus.optional(),
  warehouseId: uuid.optional(),
  itemId: uuid.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type InventoryDocumentListQuery = z.infer<typeof InventoryDocumentListQuery>;

// ───────────── Тайлан ─────────────

const ItemRef = z.object({ itemId: uuid, itemCode: z.string(), itemName: z.string(), unit: z.string() });
const WarehouseRef = z.object({ warehouseId: uuid, warehouseCode: z.string(), warehouseName: z.string() });

export const StockBalanceQuery = z.object({
  date: isoDate,
  warehouseId: uuid.optional(),
  itemId: uuid.optional(),
  search: z.string().trim().max(100).optional(),
});
export type StockBalanceQuery = z.infer<typeof StockBalanceQuery>;

export const StockBalanceRow = ItemRef.merge(WarehouseRef).extend({
  quantity: signedQuantityString,
  amount: moneyString,
  /** amount / quantity (6 орон), тоо 0 бол null */
  averageCost: unitCostString.nullable(),
});
export type StockBalanceRow = z.infer<typeof StockBalanceRow>;

export const StockBalanceReport = z.object({
  date: isoDate,
  rows: z.array(StockBalanceRow),
  totalAmount: moneyString,
});
export type StockBalanceReport = z.infer<typeof StockBalanceReport>;

export const StockSummaryQuery = z.object({
  from: isoDate,
  to: isoDate,
  warehouseId: uuid.optional(),
  itemId: uuid.optional(),
});
export type StockSummaryQuery = z.infer<typeof StockSummaryQuery>;

/** Агуулах сонгоогүй бол бүх агуулахыг нэгтгэнэ (transfer нь орлого/зарлагад хоёуланд нь орно) */
export const StockSummaryRow = ItemRef.extend({
  openingQuantity: signedQuantityString,
  openingAmount: moneyString,
  inQuantity: signedQuantityString,
  inAmount: moneyString,
  outQuantity: signedQuantityString,
  outAmount: moneyString,
  closingQuantity: signedQuantityString,
  closingAmount: moneyString,
});
export type StockSummaryRow = z.infer<typeof StockSummaryRow>;

export const StockSummaryReport = z.object({
  from: isoDate,
  to: isoDate,
  warehouseId: uuid.nullable(),
  rows: z.array(StockSummaryRow),
  totals: z.object({ openingAmount: moneyString, inAmount: moneyString, outAmount: moneyString, closingAmount: moneyString }),
});
export type StockSummaryReport = z.infer<typeof StockSummaryReport>;

export const ItemCardQuery = z.object({
  itemId: uuid,
  warehouseId: uuid.optional(),
  from: isoDate,
  to: isoDate,
});
export type ItemCardQuery = z.infer<typeof ItemCardQuery>;

export const ItemCardRow = z.object({
  date: isoDate,
  documentId: uuid,
  documentType: InventoryDocumentType,
  documentNumber: z.string(),
  warehouseCode: z.string(),
  description: z.string(),
  inQuantity: signedQuantityString.nullable(),
  outQuantity: signedQuantityString.nullable(),
  unitCost: unitCostString,
  /** Тэмдэгтэй: + орлого, − зарлага */
  amount: moneyString,
  balanceQuantity: signedQuantityString,
  balanceAmount: moneyString,
});
export type ItemCardRow = z.infer<typeof ItemCardRow>;

export const ItemCardReport = ItemRef.extend({
  from: isoDate,
  to: isoDate,
  warehouseId: uuid.nullable(),
  openingQuantity: signedQuantityString,
  openingAmount: moneyString,
  rows: z.array(ItemCardRow),
  closingQuantity: signedQuantityString,
  closingAmount: moneyString,
});
export type ItemCardReport = z.infer<typeof ItemCardReport>;

// ───────────── Эхний үлдэгдэл ─────────────

export const InventoryOpeningLineInput = z.object({
  itemId: uuid,
  quantity: signedQuantityString.refine((v) => Number(v) > 0, 'Тоо хэмжээ 0-ээс их байна'),
  unitCost: unitCostString,
});
export type InventoryOpeningLineInput = z.infer<typeof InventoryOpeningLineInput>;

export const InventoryOpeningInput = z
  .object({
    warehouseId: uuid,
    /** Ихэвчлэн өмнөх оны сүүлийн өдөр эсвэл санхүүгийн эхний үлдэгдлийн огноо */
    date: isoDate,
    description: z.string().trim().max(500).default('Эхний үлдэгдэл'),
    lines: z.array(InventoryOpeningLineInput).min(1, 'Хамгийн багадаа нэг мөр').max(2000),
  })
  .superRefine((d, ctx) => {
    const seen = new Set<string>();
    d.lines.forEach((l, i) => {
      if (seen.has(l.itemId)) ctx.addIssue({ code: 'custom', path: ['lines', i, 'itemId'], message: 'Бараа давхардсан байна' });
      seen.add(l.itemId);
    });
  });
export type InventoryOpeningInput = z.infer<typeof InventoryOpeningInput>;

export const InventoryOpeningReconRow = z.object({
  account: SettingsAccount,
  /** Эхний үлдэгдлийн баримтуудын (цуцлагдаагүй) нийт дүн */
  stockAmount: moneyString,
  /** Санхүүгийн эхний үлдэгдэл дэх тухайн дансны Дт − Кт */
  ledgerAmount: moneyString,
  /** stockAmount − ledgerAmount */
  difference: moneyString,
});
export type InventoryOpeningReconRow = z.infer<typeof InventoryOpeningReconRow>;

export const InventoryOpeningOverview = z.object({
  documents: z.array(InventoryDocumentSummary),
  reconciliation: z.array(InventoryOpeningReconRow),
  /** Санхүүгийн эхний үлдэгдлийн огноо (байхгүй бол null) */
  ledgerOpeningDate: isoDate.nullable(),
});
export type InventoryOpeningOverview = z.infer<typeof InventoryOpeningOverview>;
