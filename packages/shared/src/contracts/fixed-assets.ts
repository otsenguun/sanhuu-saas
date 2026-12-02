import { z } from 'zod';
import { isoDate, moneyString, uuid } from './common';
import { SettingsAccount } from './invoicing';

/**
 * Үндсэн хөрөнгө (Fixed assets) — эзэмшигч: fixed-assets агентууд. Бүх endpoint: Bearer + X-Company-Id.
 * Бичих эрх: owner, chief_accountant, accountant (тохиргоо, ангилал: owner, chief_accountant). Унших: бүх гишүүн.
 *
 * Тохиргоо
 *   GET /api/fixed-assets/settings -> FixedAssetSettings (байхгүй бол стандарт кодоор + стандарт ангиллуудыг үүсгэнэ:
 *       олз 6302, гарз 8302; ангилал: 2101/2201 … 2106/2206, биет бус 2301/2309; зардал 7304)
 *   PUT /api/fixed-assets/settings  FixedAssetSettingsInput -> FixedAssetSettings
 *
 * Ангилал
 *   GET  /api/fixed-assets/categories?includeInactive -> AssetCategory[]
 *   POST /api/fixed-assets/categories  AssetCategoryInput -> AssetCategory (201); код давхардвал 409
 *   PUT  /api/fixed-assets/categories/:id  AssetCategoryInput -> AssetCategory
 *        Идэвхтэй хөрөнгөтэй ангиллын дансыг өөрчлөх → 409.
 *
 * Хөрөнгө
 *   GET    /api/fixed-assets/assets?search&categoryId&status&page&pageSize -> Paginated<AssetSummary>
 *   POST   /api/fixed-assets/assets  AssetInput -> Asset (201, draft); код давхардвал 409
 *   GET    /api/fixed-assets/assets/:id            -> Asset
 *   PUT    /api/fixed-assets/assets/:id  AssetInput -> Asset
 *          draft: бүх талбар. active: зөвхөн name, location, responsiblePerson, description (бусдыг өөрчилбөл 409).
 *   DELETE /api/fixed-assets/assets/:id            -> 204 (зөвхөн draft)
 *   POST   /api/fixed-assets/assets/:id/activate  ActivateAssetInput -> Asset (draft → active)
 *          acquisitionPosting='journal': Дт ангиллын хөрөнгийн данс / Кт counterAccount (partnerId-тай), огноо =
 *          acquisitionDate, дүн = cost. 'none': ЕД-д аль хэдийн бүртгэгдсэн (нэхэмжлэх, эхний үлдэгдэл).
 *   POST   /api/fixed-assets/assets/:id/dispose  DisposeAssetInput -> Asset (active → disposed)
 *          Огнооны сарын ӨМНӨХ сар хүртэл элэгдэл бодогдсон байх ёстой (хөрөнгө тэр үед элэгдэх ёстой байсан бол) → эс бөгөөс 409.
 *          Журнал: Дт хуримтлагдсан элэгдэл (нийт), Дт proceedsAccount (sale, proceeds), Кт хөрөнгийн данс (cost);
 *          зөрүү: олз → Кт settings.gainAccount, гарз → Дт settings.lossAccount. НӨАТ-ыг энэ хувилбарт тооцохгүй.
 *   POST   /api/fixed-assets/assets/:id/cancel-disposal  { date } -> Asset (disposed → active)
 *          Данснаас хассан сараас хойш элэгдлийн run байвал 409. Журналыг сторно.
 *   GET    /api/fixed-assets/assets/:id/schedule  -> AssetSchedule (төлөвлөгөөт сар бүрийн элэгдэл, бодогдсон сар тэмдэглэгдэнэ)
 *
 * Элэгдэл (сар бүр, компани даяар нэг run)
 *   GET  /api/fixed-assets/depreciation-runs                 -> DepreciationRun[] (шинэ нь эхэндээ)
 *   POST /api/fixed-assets/depreciation-runs/preview  { year, month } -> DepreciationRunPreview (хадгалахгүй)
 *   POST /api/fixed-assets/depreciation-runs          { year, month } -> DepreciationRun (posted)
 *        Дараалал: компанийн эхний run-аас бусад нь сүүлийн posted run-ийн ДАРААГИЙН сар байх ёстой → эс бөгөөс 409.
 *        Журнал (source='fixed_assets'), огноо = сарын сүүлийн өдөр, (зардлын данс, хуримтлагдсан элэгдлийн данс) хосоор
 *        бүлэглэнэ: Дт зардал / Кт хуримтлагдсан элэгдэл. Нийт 0 бол журналгүй run хадгална. Үе хаалттай бол 409.
 *   GET  /api/fixed-assets/depreciation-runs/:id     -> DepreciationRunDetail
 *   POST /api/fixed-assets/depreciation-runs/:id/cancel -> DepreciationRun (зөвхөн хамгийн сүүлийн posted run; журнал сторно,
 *        сторно огноо = run-ийн огноо). Энэ сараас хойш данснаас хассан хөрөнгө байвал 409.
 *
 * Элэгдлийн тооцоо (хөрөнгө бүр, сар M-д):
 *   Эхлэх сар = inServiceDate-ийн ДАРААГИЙН сар; S(M)-ийн n-ийг ЗӨВХӨН энэ сараас тоолно (эхний үлдэгдэл n-ийг шилжүүлэхгүй).
 *   openingPeriod өгсөн бол openingPeriod хүртэлх (түүнийг оруулаад) сард элэгдэл бодохгүй — хуримтлал opening-оос
 *   үргэлжилнэ (бодолт эхлэх сар = max(эхлэх сар, openingPeriod + 1)).
 *   Суурь = cost − salvageValue. Төлөвлөгөөт хуримтлал S(M) (санхүүгийн):
 *     straight_line:       S(M) = min(суурь, round2(суурь × n / usefulLifeMonths)), n = эхлэх сараас M хүртэлх сарын тоо (эхлэх сар = 1)
 *     declining_balance:   сар бүр: цэвэр дүн NBV = cost − хуримтлал; DB = NBV × decliningFactor / usefulLifeMonths;
 *                          SL = (NBV − salvage) / үлдсэн сар; тухайн сарын дүн = round2(max(DB, SL)), хэзээ ч NBV < salvage болгохгүй;
 *                          ашиглах хугацааны сүүлийн сард үлдэгдлийг бүрэн бодно.
 *   Тухайн сарын элэгдэл = S(M) − (openingAccumulatedDepreciation + өмнөх posted run-уудын нийлбэр); ≤ 0 бол 0.
 *   (Хоцорсон сар, эхний үлдэгдэл, бөөрөнхийлөлт энэ аргаар өөрөө тэнцэнэ.)
 *   Татварын элэгдэл (зөвхөн тэмдэглэл, ЕД-д бичихгүй): шулуун шугам, суурь = cost (үлдэх өртөггүй), taxUsefulLifeMonths,
 *   openingTaxAccumulatedDepreciation-аас үргэлжилнэ — ААНОАТ-ын зөрүүнд.
 *   Данснаас хассан (disposed) хөрөнгө хассан сараас эхлэн элэгдэхгүй.
 *
 * Тайлан
 *   GET /api/fixed-assets/reports/register?date&categoryId&status   -> AssetRegisterReport (огноогоор: өртөг, хуримтлал, цэвэр дүн)
 *   GET /api/fixed-assets/reports/depreciation?from&to&categoryId    -> DepreciationReport (YYYY-MM хооронд: санхүүгийн vs татварын)
 */

/** YYYY-MM */
export const yearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Сар YYYY-MM форматтай байна');

export const DepreciationMethod = z.enum(['straight_line', 'declining_balance']);
export type DepreciationMethod = z.infer<typeof DepreciationMethod>;
export const DepreciationMethodLabel: Record<DepreciationMethod, string> = {
  straight_line: 'Шулуун шугамын арга',
  declining_balance: 'Бууруулах үлдэгдлийн арга',
};

export const AssetStatus = z.enum(['draft', 'active', 'disposed']);
export type AssetStatus = z.infer<typeof AssetStatus>;
export const AssetStatusLabel: Record<AssetStatus, string> = {
  draft: 'Ноорог',
  active: 'Ашиглалтад',
  disposed: 'Данснаас хассан',
};

export const DisposalType = z.enum(['sale', 'write_off']);
export type DisposalType = z.infer<typeof DisposalType>;
export const DisposalTypeLabel: Record<DisposalType, string> = { sale: 'Борлуулсан', write_off: 'Актласан' };

// ───────────── Тохиргоо, ангилал ─────────────

export const FixedAssetSettings = z.object({
  /** Данснаас хассаны олз (6302) */
  gainAccount: SettingsAccount.nullable(),
  /** Данснаас хассаны гарз (8302) */
  lossAccount: SettingsAccount.nullable(),
});
export type FixedAssetSettings = z.infer<typeof FixedAssetSettings>;

export const FixedAssetSettingsInput = z.object({ gainAccountId: uuid, lossAccountId: uuid });
export type FixedAssetSettingsInput = z.infer<typeof FixedAssetSettingsInput>;

export const AssetCategory = z.object({
  id: uuid,
  code: z.string(),
  name: z.string(),
  isIntangible: z.boolean(),
  assetAccount: SettingsAccount,
  accumulatedAccount: SettingsAccount,
  expenseAccount: SettingsAccount,
  defaultMethod: DepreciationMethod,
  /** Санхүүгийн ашиглах хугацаа (сар) — хөрөнгө үүсгэхэд санал болгоно */
  defaultUsefulLifeMonths: z.number().int(),
  /** Татварын элэгдүүлэх хугацаа (сар) — ААНОАТ-ын хуулиар (ТАМААГЛАЛ: хуулийн заалтаар баталгаажуулна) */
  taxUsefulLifeMonths: z.number().int(),
  isActive: z.boolean(),
  activeAssetCount: z.number().int(),
});
export type AssetCategory = z.infer<typeof AssetCategory>;

export const AssetCategoryInput = z.object({
  code: z.string().trim().min(1).max(20),
  name: z.string().trim().min(1).max(200),
  isIntangible: z.boolean().default(false),
  assetAccountId: uuid,
  accumulatedAccountId: uuid,
  expenseAccountId: uuid,
  defaultMethod: DepreciationMethod.default('straight_line'),
  defaultUsefulLifeMonths: z.number().int().min(1).max(1200),
  taxUsefulLifeMonths: z.number().int().min(1).max(1200),
  isActive: z.boolean().default(true),
});
export type AssetCategoryInput = z.infer<typeof AssetCategoryInput>;

// ───────────── Хөрөнгө ─────────────

const positiveMoney = moneyString.refine((v) => Number(v) > 0, 'Дүн 0-ээс их байна');
const nonNegativeMoney = moneyString.refine((v) => Number(v) >= 0, 'Дүн сөрөг байж болохгүй');

export const AssetInput = z
  .object({
    /** Инвентарийн дугаар */
    code: z.string().trim().min(1).max(40),
    name: z.string().trim().min(1).max(300),
    categoryId: uuid,
    acquisitionDate: isoDate,
    /** Ашиглалтад орсон огноо (>= acquisitionDate). Элэгдэл дараа сараас эхэлнэ. */
    inServiceDate: isoDate,
    cost: positiveMoney,
    salvageValue: nonNegativeMoney.default('0.00'),
    method: DepreciationMethod,
    /** declining_balance-ийн коэффициент (жишээ нь 2 = давхар бууруулах) */
    decliningFactor: z.string().regex(/^\d{1,2}(\.\d{1,2})?$/).default('2'),
    usefulLifeMonths: z.number().int().min(1).max(1200),
    taxUsefulLifeMonths: z.number().int().min(1).max(1200),
    /** Өмнөх системээс шилжүүлэх: openingPeriod сарын эцсийн хуримтлагдсан элэгдэл */
    openingAccumulatedDepreciation: nonNegativeMoney.default('0.00'),
    openingTaxAccumulatedDepreciation: nonNegativeMoney.default('0.00'),
    /** YYYY-MM; эхний үлдэгдэл өгсөн бол заавал */
    openingPeriod: yearMonth.nullable().default(null),
    location: z.string().trim().max(200).nullable().default(null),
    responsiblePerson: z.string().trim().max(200).nullable().default(null),
    description: z.string().trim().max(500).nullable().default(null),
  })
  .superRefine((a, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (a.inServiceDate < a.acquisitionDate) issue('inServiceDate', 'Ашиглалтад орсон огноо олж авсан огнооноос өмнө байж болохгүй');
    if (Number(a.salvageValue) >= Number(a.cost)) issue('salvageValue', 'Үлдэх өртөг анхны өртгөөс бага байна');
    const hasOpening = Number(a.openingAccumulatedDepreciation) > 0 || Number(a.openingTaxAccumulatedDepreciation) > 0;
    if (hasOpening && !a.openingPeriod) issue('openingPeriod', 'Эхний үлдэгдлийн сарыг оруулна уу');
    if (Number(a.openingAccumulatedDepreciation) > Number(a.cost) - Number(a.salvageValue)) {
      issue('openingAccumulatedDepreciation', 'Хуримтлагдсан элэгдэл элэгдүүлэх дүнгээс их байж болохгүй');
    }
    if (Number(a.openingTaxAccumulatedDepreciation) > Number(a.cost)) {
      issue('openingTaxAccumulatedDepreciation', 'Татварын хуримтлагдсан элэгдэл өртгөөс их байж болохгүй');
    }
  });
export type AssetInput = z.infer<typeof AssetInput>;

export const AssetSummary = z.object({
  id: uuid,
  code: z.string(),
  name: z.string(),
  category: z.object({ id: uuid, code: z.string(), name: z.string() }),
  status: AssetStatus,
  inServiceDate: isoDate,
  cost: moneyString,
  /** opening + posted run-ууд (одоогийн) */
  accumulatedDepreciation: moneyString,
  netBookValue: moneyString,
  location: z.string().nullable(),
  responsiblePerson: z.string().nullable(),
});
export type AssetSummary = z.infer<typeof AssetSummary>;

export const Asset = AssetSummary.extend({
  acquisitionDate: isoDate,
  salvageValue: moneyString,
  method: DepreciationMethod,
  decliningFactor: z.string(),
  usefulLifeMonths: z.number().int(),
  taxUsefulLifeMonths: z.number().int(),
  openingAccumulatedDepreciation: moneyString,
  openingTaxAccumulatedDepreciation: moneyString,
  openingPeriod: yearMonth.nullable(),
  taxAccumulatedDepreciation: moneyString,
  description: z.string().nullable(),
  acquisitionEntryId: uuid.nullable(),
  activatedAt: z.string().nullable(),
  disposal: z
    .object({
      date: isoDate,
      type: DisposalType,
      proceeds: moneyString,
      proceedsAccount: SettingsAccount.nullable(),
      /** + олз / − гарз */
      gainLoss: moneyString,
      reason: z.string(),
      entryId: uuid,
    })
    .nullable(),
});
export type Asset = z.infer<typeof Asset>;

export const AssetListQuery = z.object({
  search: z.string().trim().max(100).optional(),
  categoryId: uuid.optional(),
  status: AssetStatus.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type AssetListQuery = z.infer<typeof AssetListQuery>;

export const ActivateAssetInput = z
  .object({
    acquisitionPosting: z.enum(['journal', 'none']),
    /** journal: Кт данс (өглөг 3101, харилцах г.м.) */
    counterAccountId: uuid.nullable().default(null),
    partnerId: uuid.nullable().default(null),
  })
  .refine((v) => v.acquisitionPosting === 'none' || !!v.counterAccountId, {
    path: ['counterAccountId'],
    message: 'Харьцсан данс сонгоно уу',
  });
export type ActivateAssetInput = z.infer<typeof ActivateAssetInput>;

export const DisposeAssetInput = z
  .object({
    date: isoDate,
    type: DisposalType,
    /** sale: НӨАТ-гүй борлуулсан үнэ (> 0); write_off: '0.00' */
    proceeds: nonNegativeMoney.default('0.00'),
    /** sale: Дт данс (авлага/касс/харилцах) */
    proceedsAccountId: uuid.nullable().default(null),
    partnerId: uuid.nullable().default(null),
    reason: z.string().trim().max(300).default(''),
  })
  .superRefine((d, ctx) => {
    if (d.type === 'sale' && !(Number(d.proceeds) > 0)) {
      ctx.addIssue({ code: 'custom', path: ['proceeds'], message: 'Борлуулсан үнийг оруулна уу' });
    }
    if (d.type === 'sale' && !d.proceedsAccountId) {
      ctx.addIssue({ code: 'custom', path: ['proceedsAccountId'], message: 'Орлого орох данс сонгоно уу' });
    }
  });
export type DisposeAssetInput = z.infer<typeof DisposeAssetInput>;

export const CancelDisposalInput = z.object({ date: isoDate });
export type CancelDisposalInput = z.infer<typeof CancelDisposalInput>;

export const AssetScheduleRow = z.object({
  period: yearMonth,
  amount: moneyString,
  accumulated: moneyString,
  netBookValue: moneyString,
  taxAmount: moneyString,
  taxAccumulated: moneyString,
  /** posted run-д бодогдсон эсэх */
  posted: z.boolean(),
});
export type AssetScheduleRow = z.infer<typeof AssetScheduleRow>;

export const AssetSchedule = z.object({
  assetId: uuid,
  startPeriod: yearMonth,
  rows: z.array(AssetScheduleRow),
});
export type AssetSchedule = z.infer<typeof AssetSchedule>;

// ───────────── Элэгдлийн run ─────────────

export const DepreciationRunInput = z.object({
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
});
export type DepreciationRunInput = z.infer<typeof DepreciationRunInput>;

export const DepreciationRunLine = z.object({
  assetId: uuid,
  assetCode: z.string(),
  assetName: z.string(),
  categoryName: z.string(),
  amount: moneyString,
  taxAmount: moneyString,
  accumulatedAfter: moneyString,
  netBookValueAfter: moneyString,
});
export type DepreciationRunLine = z.infer<typeof DepreciationRunLine>;

export const DepreciationRunStatus = z.enum(['posted', 'cancelled']);
export type DepreciationRunStatus = z.infer<typeof DepreciationRunStatus>;

export const DepreciationRun = z.object({
  id: uuid,
  year: z.number().int(),
  month: z.number().int(),
  status: DepreciationRunStatus,
  totalAmount: moneyString,
  totalTaxAmount: moneyString,
  assetCount: z.number().int(),
  journalEntryId: uuid.nullable(),
  reversalEntryId: uuid.nullable(),
  postedAt: z.string(),
  cancelledAt: z.string().nullable(),
});
export type DepreciationRun = z.infer<typeof DepreciationRun>;

export const DepreciationRunDetail = DepreciationRun.extend({ lines: z.array(DepreciationRunLine) });
export type DepreciationRunDetail = z.infer<typeof DepreciationRunDetail>;

export const DepreciationRunPreview = z.object({
  year: z.number().int(),
  month: z.number().int(),
  totalAmount: moneyString,
  totalTaxAmount: moneyString,
  lines: z.array(DepreciationRunLine),
  /** Ажиллуулах боломжгүй бол шалтгаан (дараалал, хаалттай үе г.м.) */
  blockedReason: z.string().nullable(),
});
export type DepreciationRunPreview = z.infer<typeof DepreciationRunPreview>;

// ───────────── Тайлан ─────────────

export const AssetRegisterQuery = z.object({
  date: isoDate,
  categoryId: uuid.optional(),
  status: AssetStatus.optional(),
});
export type AssetRegisterQuery = z.infer<typeof AssetRegisterQuery>;

export const AssetRegisterRow = z.object({
  assetId: uuid,
  code: z.string(),
  name: z.string(),
  categoryName: z.string(),
  status: AssetStatus,
  inServiceDate: isoDate,
  cost: moneyString,
  accumulatedDepreciation: moneyString,
  netBookValue: moneyString,
  taxAccumulatedDepreciation: moneyString,
  taxNetBookValue: moneyString,
});
export type AssetRegisterRow = z.infer<typeof AssetRegisterRow>;

export const AssetRegisterReport = z.object({
  date: isoDate,
  rows: z.array(AssetRegisterRow),
  totals: z.object({
    cost: moneyString,
    accumulatedDepreciation: moneyString,
    netBookValue: moneyString,
    taxAccumulatedDepreciation: moneyString,
    taxNetBookValue: moneyString,
  }),
});
export type AssetRegisterReport = z.infer<typeof AssetRegisterReport>;

export const DepreciationReportQuery = z.object({
  from: yearMonth,
  to: yearMonth,
  categoryId: uuid.optional(),
});
export type DepreciationReportQuery = z.infer<typeof DepreciationReportQuery>;

export const DepreciationReportRow = z.object({
  assetId: uuid,
  code: z.string(),
  name: z.string(),
  categoryName: z.string(),
  amount: moneyString,
  taxAmount: moneyString,
  /** amount − taxAmount (ААНОАТ-ын түр зөрүү) */
  difference: moneyString,
});
export type DepreciationReportRow = z.infer<typeof DepreciationReportRow>;

export const DepreciationReport = z.object({
  from: yearMonth,
  to: yearMonth,
  rows: z.array(DepreciationReportRow),
  totals: z.object({ amount: moneyString, taxAmount: moneyString, difference: moneyString }),
});
export type DepreciationReport = z.infer<typeof DepreciationReport>;
