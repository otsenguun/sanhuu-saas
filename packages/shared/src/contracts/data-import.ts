import { z } from 'zod';
import { isoDate, moneyString } from './common';
import { PartnerType } from './partners';
import { ItemType } from './inventory';
import { DepreciationMethod, yearMonth } from './fixed-assets';
import { Residency } from './payroll';

/**
 * Excel-ээс өгөгдөл импорт (Iteration 17) — эзэмшигч: data-import агент. Bearer + X-Company-Id.
 * Эрх: owner, chief_accountant, accountant (opening_balances: owner, chief_accountant). Модулийн эрх (багц) хамаарна:
 *   items → inventory, employees → payroll, fixed_assets → fixed_assets (бичих хүсэлт тул 403 MODULE_NOT_IN_PLAN).
 *
 * Файлыг хөтөч дээр уншиж (SheetJS), баганыг тааруулаад мөрүүдийг JSON-оор илгээнэ. Холбоосыг КОДООР:
 *   дансны код, ангиллын код, харилцагчийн регистр эсвэл код, салбар/хэлтсийн нэр.
 *
 *   POST /api/import/{kind}?dryRun=true|false   body: { rows: Row[] } (kind бүрийн Row доор)
 *        -> DataImportResult. dryRun=true: шалгаад юу ч хадгалахгүй. dryRun=false: БҮГД ЭСВЭЛ ЮУ Ч ҮГҮЙ —
 *        нэг ч мөр алдаатай бол 400 (body = DataImportResult, errors-той), амжилттай бол нэг transaction-д үүсгэнэ.
 *   kind: partners | items | employees | fixed_assets | opening_balances
 *
 * Дүрэм:
 *   - Мөрийн дугаар (row) = илгээсэн массивын индекс + 1 (вэб Excel-ийн мөрийн дугаарыг өөрөө харуулна).
 *   - Давхардал: файл дотор (код/регистр) болон одоо байгаатай → алдаа (шинэчлэхгүй; одоогоор зөвхөн шинээр үүсгэнэ).
 *   - partners: code-ийг систем олгоно; regno оруулбал төрөлд нь тохирох формат.
 *   - fixed_assets: draft-аар үүсгэнэ (activate-ийг хэрэглэгч хийнэ — ихэвчлэн 'none' буюу эхний үлдэгдлээр бүртгэгдсэн).
 *   - opening_balances: санхүүгийн эхний үлдэгдлийг БҮХЭЛД НЬ солино (statements PUT-тай ижил дүрэм: Дт = Кт, бүлэг биш
 *     идэвхтэй данс, харилцагч регистр/кодоор); date өгөхгүй бол одоогийнх / эхний нээлттэй үе.
 */

export const DataImportKind = z.enum(['partners', 'items', 'employees', 'fixed_assets', 'opening_balances']);
export type DataImportKind = z.infer<typeof DataImportKind>;
export const DataImportKindLabel: Record<DataImportKind, string> = {
  partners: 'Харилцагч',
  items: 'Бараа',
  employees: 'Ажилтан',
  fixed_assets: 'Үндсэн хөрөнгө',
  opening_balances: 'Санхүүгийн эхний үлдэгдэл',
};

const opt = (max: number) => z.string().trim().max(max).nullable().default(null);

export const PartnerImportRow = z.object({
  type: PartnerType.default('organization'),
  name: z.string().trim().min(2).max(200),
  registrationNumber: opt(20),
  isVatPayer: z.boolean().default(false),
  isCustomer: z.boolean().default(true),
  isSupplier: z.boolean().default(false),
  phone: opt(50),
  email: opt(200),
  address: opt(500),
  bankAccount: opt(64),
});
export type PartnerImportRow = z.infer<typeof PartnerImportRow>;

export const ItemImportRow = z.object({
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(300),
  type: ItemType.default('goods'),
  unit: z.string().trim().min(1).max(20),
  barcode: opt(64),
  salesPrice: moneyString.nullable().default(null),
  /** Бараа материалын дансны код (хоосон бол тохиргооны анхдагч) */
  inventoryAccountCode: opt(20),
});
export type ItemImportRow = z.infer<typeof ItemImportRow>;

export const EmployeeImportRow = z.object({
  code: z.string().trim().min(1).max(20),
  lastName: z.string().trim().min(1).max(100),
  firstName: z.string().trim().min(1).max(100),
  registrationNumber: z.string().trim().toUpperCase(),
  position: opt(100),
  /** Салбар/хэлтсийн НЭР — байхгүй бол шинээр үүсгэнэ */
  branchName: opt(100),
  departmentName: opt(100),
  hireDate: isoDate,
  baseSalary: moneyString,
  insuredTypeCode: z.string().trim().default('01001'),
  residency: Residency.default('resident'),
  taxpayerNumber: opt(20),
  bankName: opt(100),
  bankAccount: opt(50),
  phone: opt(30),
});
export type EmployeeImportRow = z.infer<typeof EmployeeImportRow>;

export const FixedAssetImportRow = z.object({
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(300),
  /** Ангиллын код */
  categoryCode: z.string().trim().min(1).max(20),
  acquisitionDate: isoDate,
  inServiceDate: isoDate,
  cost: moneyString,
  salvageValue: moneyString.default('0.00'),
  /** Хоосон бол ангиллын анхдагч */
  method: DepreciationMethod.nullable().default(null),
  usefulLifeMonths: z.number().int().min(1).max(1200).nullable().default(null),
  taxUsefulLifeMonths: z.number().int().min(1).max(1200).nullable().default(null),
  openingAccumulatedDepreciation: moneyString.default('0.00'),
  openingTaxAccumulatedDepreciation: moneyString.default('0.00'),
  openingPeriod: yearMonth.nullable().default(null),
  location: opt(200),
  responsiblePerson: opt(200),
});
export type FixedAssetImportRow = z.infer<typeof FixedAssetImportRow>;

export const OpeningBalanceImportRow = z.object({
  accountCode: z.string().trim().min(1).max(20),
  /** Харилцагчийн регистр эсвэл код (тооцооны дансанд) */
  partner: opt(40),
  debit: moneyString.default('0.00'),
  credit: moneyString.default('0.00'),
});
export type OpeningBalanceImportRow = z.infer<typeof OpeningBalanceImportRow>;

/** opening_balances-д body.date (заавал биш) */
export const OpeningBalanceImportBody = z.object({ date: isoDate.optional(), rows: z.array(OpeningBalanceImportRow).min(1).max(5000) });

export const DataImportError = z.object({
  row: z.number().int(),
  /** Талбарын нэр (Row-ийн key) эсвэл null (мөр бүхэлдээ) */
  field: z.string().nullable(),
  message: z.string(),
});
export type DataImportError = z.infer<typeof DataImportError>;

export const DataImportResult = z.object({
  kind: DataImportKind,
  dryRun: z.boolean(),
  total: z.number().int(),
  /** dryRun=false амжилттай үед үүссэн тоо; dryRun үед 0 */
  created: z.number().int(),
  errors: z.array(DataImportError),
  /** opening_balances: Дт/Кт нийлбэр (шалгахад) */
  totals: z.object({ debit: moneyString, credit: moneyString }).nullable(),
});
export type DataImportResult = z.infer<typeof DataImportResult>;
