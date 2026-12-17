import { z } from 'zod';
import { isoDate, moneyString, uuid } from './common';
import { SettingsAccount } from './invoicing';

/**
 * Цалин (Payroll) — эзэмшигч: payroll агентууд. Бүх endpoint: Bearer + X-Company-Id.
 * Бичих эрх: owner, chief_accountant, accountant (тохиргоо: owner, chief_accountant). Унших: бүх гишүүн.
 *
 * Хуулийн үзүүлэлт (глобал, огноотой; ТАМААГЛАЛ — НДЕГ/ТЕГ-ын албан ёсны утгаар баталгаажуулна)
 *   GET /api/payroll/parameters?date -> PayrollParameters (тухайн огноонд хүчинтэй мөр; date өгөөгүй бол өнөөдөр)
 *   Утгыг кодын seed-ээр (payroll.statutory_parameters, effective_from) удирдана — хууль өөрчлөгдөхөд шинэ мөр нэмнэ.
 *
 * Тохиргоо
 *   GET /api/payroll/settings -> PayrollSettings (байхгүй бол стандарт кодоор: 7301, 7302, 3201, 3202, 3303, 1701)
 *   PUT /api/payroll/settings  PayrollSettingsInput -> PayrollSettings (owner, chief_accountant)
 *
 * Ажилтан
 *   GET  /api/payroll/employees?search&isActive&page&pageSize -> Paginated<Employee>
 *   POST /api/payroll/employees  EmployeeInput -> Employee (201); код эсвэл РД давхардвал 409
 *   GET  /api/payroll/employees/:id -> Employee
 *   PUT  /api/payroll/employees/:id  EmployeeInput -> Employee
 *
 * Цалингийн тооцоо (сар бүр нэг) — draft → posted (→ cancelled)
 *   GET    /api/payroll/runs -> PayrollRunSummary[] (шинэ нь эхэндээ)
 *   POST   /api/payroll/runs  CreatePayrollRunInput -> PayrollRun (201, draft)
 *          Тухайн сард draft эсвэл posted run байвал 409. Мөрүүд: сарын эцэст ажиллаж байгаа (hireDate <= сарын
 *          эцэс, terminationDate хоосон эсвэл >= сарын эхэн) идэвхтэй ажилтан бүр; workedDays анхдагч = scheduledDays
 *          (ажилд орсон/гарсан сард ажлын өдрөөр пропорциональ — Да-Ба өдрийг тоолно).
 *   GET    /api/payroll/runs/:id -> PayrollRun
 *   PUT    /api/payroll/runs/:id/lines/:lineId  PayrollLineInput -> PayrollRun (зөвхөн draft; дахин тооцно)
 *   POST   /api/payroll/runs/:id/refresh -> PayrollRun (draft: ажилтны жагсаалт, үндсэн цалин, үзүүлэлтийг шинэчилнэ;
 *          гараар оруулсан нэмэгдэл/суутгал/ажилласан өдрийг хадгална)
 *   DELETE /api/payroll/runs/:id -> 204 (зөвхөн draft)
 *   POST   /api/payroll/runs/:id/post -> PayrollRun
 *          Журнал (source='payroll'), огноо = сарын сүүлийн өдөр:
 *          Дт 7301 нийт олговор (gross); Дт 7302 ажил олгогчийн НДШ;
 *          Кт 3201 гарт олгох (net); Кт 3202 НДШ (ажилтан + ажил олгогч); Кт 3303 ХХОАТ;
 *          Кт advanceAccount (3201) урьдчилгаа; Кт deductionAccount (1701) бусад суутгал. Ижил данс бол нэг мөр болгож нэгтгэнэ.
 *          Тэг мөрүүдийг алгасна. Үе хаалттай бол 409.
 *   POST   /api/payroll/runs/:id/cancel -> PayrollRun (posted → cancelled; журнал сторно, огноо = run-ийн огноо)
 *   GET    /api/payroll/runs/:id/payslips/:employeeId -> Payslip
 *
 * Тайлан
 *   GET /api/payroll/reports/annual?year -> AnnualPayrollReport (ажилтан бүрийн жилийн нийлбэр — ХХОАТ-ын жилийн тайланд)
 *
 * Ээлжийн амралтын олговор (Iteration 18; ДҮРЭМ ТААМАГЛАЛ — Хөдөлмөрийн тухай хууль / дундаж цалин тооцох журмаар
 *   нягтлан баталгаажуулна)
 *   GET /api/payroll/employees/:id/average-wage?year&month -> AverageWage
 *       Тухайн сарын ӨМНӨХ хамгийн сүүлийн VACATION_AVERAGE_MONTHS (12) БАТЛАГДСАН (posted) run дахь тухайн ажилтны мөрүүд:
 *       totalWage = Σ (gross − vacationPay), totalDays = Σ workedDays (амралтын өдөр ажилласан өдөрт орохгүй тул
 *       амралтын мөнгийг дунджид оруулахгүй). dailyAverage = round2(totalWage / totalDays).
 *       Түүхгүй (totalDays = 0) бол fallback: dailyAverage = round2(baseSalary / тухайн сарын scheduledDays) — тухайн
 *       сарын run байвал түүний scheduledDays, үгүй бол Да-Ба өдрийн тоо; isFallback=true.
 *   Цалингийн мөрөнд vacationDays (ажлын өдөр) оруулахад серверт:
 *       averageDailyWage = (дээрх дүрмээр, run-ийн сараар) ; vacationPay = round2(averageDailyWage × vacationDays)
 *       vacationDays = 0 бол averageDailyWage = '0.00', vacationPay = '0.00'.
 *       workedDays + vacationDays <= scheduledDays байх (үгүй бол 400).
 *   refresh: vacationDays-ийг хадгалж averageDailyWage/vacationPay-г дахин тооцно. Батлагдсан run-д snapshot хэвээр.
 *   Журнал: vacationPay нь gross-д орох тул Дт 7301-д багтана (тусдаа данс/нөөц байхгүй).
 *
 * Даатгуулагчийн төрөл (глобал, огноотой; эх сурвалж: НДЕГ «Ажил олгогчийн НДШ төлөлтийн тайланд бүртгэх
 *   даатгуулагчийн төрлийн код», 2025-10-13 баримт). Одоогоор цалин хөлс (ЦХТАО)-өөс тооцдог кодууд seed-лэгдэнэ.
 *   GET /api/payroll/insured-types?date -> InsuredType[] (тухайн огноонд хүчинтэй, код бүрт сүүлийн мөр)
 *
 * Салбар / хэлтэс (компанийн жагсаалт)
 *   GET  /api/payroll/org-units?kind=branch|department&includeInactive -> OrgUnit[]
 *   POST /api/payroll/org-units  OrgUnitInput -> OrgUnit (201); kind+нэр давхардвал 409
 *   PUT  /api/payroll/org-units/:id  OrgUnitInput -> OrgUnit (kind өөрчлөхгүй)
 *
 * Тооцоо (мөр бүрт; бүх дүн round2 ROUND_HALF_UP):
 *   earned  = round2(baseSalary × workedDays / scheduledDays)
 *   gross   = earned + overtime + bonus + otherAdditions + vacationPay
 *   ndshBase = ndshInsured ? min(gross, minimumWage × ndshCeilingMultiplier) : 0
 *   НДШ-ийг ажилтны ДААТГУУЛАГЧИЙН ТӨРЛИЙН КОДООР (InsuredType, сарын эцэст хүчинтэй) бүрэлдэхүүн тус бүрт:
 *     component ∈ {pension, benefit, unemployment, health}: employer_c = round2(ndshBase × rate.employer / 100),
 *                                                            employee_c = round2(ndshBase × rate.employee / 100)
 *     accident (ҮОМШӨ, зөвхөн ажил олгогч, type.accident=true үед): round2(ndshBase × accidentRate / 100),
 *       accidentRate = employee.accidentRate ?? settings.accidentRate (0.5–2.5, ажил мэргэжил/салбарын эрсдэлээр)
 *     employeeNdsh = Σ employee_c;  employerNdsh = Σ employer_c + accident
 *   (parameters.employeeNdshRate/employerNdshRate — зөвхөн мэдээлэл, тооцоонд ХЭРЭГЛЭХГҮЙ.)
 *   taxable = gross − employeeNdsh
 *   pitBeforeCredit = Σ шатлал (pitBrackets: сарын taxable-ийн хэсэг бүрт тухайн хувь) — round2
 *   pitCredit = pitCreditEligible ? pitCredits-аас gross-ийн шатлалд харгалзах дүн : 0  (хэтрэхгүй: <= pitBeforeCredit)
 *   pit = pitBeforeCredit − pitCredit
 *   net = gross − employeeNdsh − pit − advance − otherDeductions  (сөрөг бол 400 — мөрийг засна)
 */

const pct = z.string().regex(/^\d{1,3}(\.\d{1,4})?$/, 'Хувь буруу');

/** ҮОМШӨ (үйлдвэрлэлийн осол, мэргэжлээс шалтгаалах өвчний даатгал) — ажил олгогчийн хувь 0.5–2.5 */
export const accidentRate = pct.refine((v) => Number(v) >= 0.5 && Number(v) <= 2.5, 'ҮОМШӨ-ийн хувь 0.5–2.5 байна');

export const NdshComponent = z.enum(['pension', 'benefit', 'unemployment', 'health']);
export type NdshComponent = z.infer<typeof NdshComponent>;
export const NdshComponentLabel: Record<NdshComponent | 'accident', string> = {
  pension: 'Тэтгэврийн даатгал',
  benefit: 'Тэтгэмжийн даатгал',
  unemployment: 'Ажилгүйдлийн даатгал',
  health: 'Эрүүл мэндийн даатгал',
  accident: 'ҮОМШӨ-ний даатгал',
};

const RatePair = z.object({ employer: pct, employee: pct });

export const InsuredType = z.object({
  code: z.string(),
  name: z.string(),
  /** wage = цалин хөлс, түүнтэй адилтгах орлого (ЦХТАО); minimum_wage = хөдөлмөрийн хөлсний доод хэмжээ (ХХД) */
  base: z.enum(['wage', 'minimum_wage']),
  rates: z.object({ pension: RatePair, benefit: RatePair, unemployment: RatePair, health: RatePair }),
  /** ҮОМШӨ ажил олгогч төлөх эсэх (хувь нь accidentRate-аар) */
  accident: z.boolean(),
  effectiveFrom: isoDate,
});
export type InsuredType = z.infer<typeof InsuredType>;

export const DEFAULT_INSURED_TYPE_CODE = '01001';

export const OrgUnitKind = z.enum(['branch', 'department']);
export type OrgUnitKind = z.infer<typeof OrgUnitKind>;
export const OrgUnitKindLabel: Record<OrgUnitKind, string> = { branch: 'Салбар', department: 'Хэлтэс' };

export const OrgUnit = z.object({ id: uuid, kind: OrgUnitKind, name: z.string(), isActive: z.boolean() });
export type OrgUnit = z.infer<typeof OrgUnit>;

export const OrgUnitInput = z.object({
  kind: OrgUnitKind,
  name: z.string().trim().min(1).max(100),
  isActive: z.boolean().default(true),
});
export type OrgUnitInput = z.infer<typeof OrgUnitInput>;

export const Residency = z.enum(['resident', 'non_resident']);
export type Residency = z.infer<typeof Residency>;
export const ResidencyLabel: Record<Residency, string> = {
  resident: 'Байнга оршин суугч',
  non_resident: 'Оршин суугч бус',
};

/** Мөрийн НДШ-ийн задаргаа (НД-7/8 тайланд) — дүнгүүд */
export const NdshBreakdown = z.object({
  pension: z.object({ employer: moneyString, employee: moneyString }),
  benefit: z.object({ employer: moneyString, employee: moneyString }),
  unemployment: z.object({ employer: moneyString, employee: moneyString }),
  health: z.object({ employer: moneyString, employee: moneyString }),
  accident: moneyString,
});
export type NdshBreakdown = z.infer<typeof NdshBreakdown>;

export const PitBracket = z.object({
  /** Сарын татвар ногдох орлогын дээд хязгаар (энэ хүртэл); null = хязгааргүй */
  upTo: moneyString.nullable(),
  rate: pct,
});
export type PitBracket = z.infer<typeof PitBracket>;

export const PitCreditBracket = z.object({
  /** Сарын (gross) цалингийн дээд хязгаар (энэ хүртэл, оруулаад); null = хязгааргүй */
  upTo: moneyString.nullable(),
  credit: moneyString,
});
export type PitCreditBracket = z.infer<typeof PitCreditBracket>;

export const PayrollParameters = z.object({
  effectiveFrom: isoDate,
  minimumWage: moneyString,
  /** НДШ ногдуулах дээд хэмжээ = minimumWage × энэ */
  ndshCeilingMultiplier: z.number().int(),
  employeeNdshRate: pct,
  /** Ажил олгогчийн анхдагч хувь (салбар/эрсдэлээр ялгаатай — компанийн тохиргоогоор дарж болно) */
  employerNdshRate: pct,
  pitBrackets: z.array(PitBracket),
  pitCredits: z.array(PitCreditBracket),
  /** Баталгаажаагүй (seed-ийн таамаг) эсэх — UI анхааруулга харуулна */
  unverified: z.boolean(),
  note: z.string().nullable(),
});
export type PayrollParameters = z.infer<typeof PayrollParameters>;

export const PayrollSettings = z.object({
  salaryExpenseAccount: SettingsAccount.nullable(),
  employerNdshExpenseAccount: SettingsAccount.nullable(),
  salaryPayableAccount: SettingsAccount.nullable(),
  ndshPayableAccount: SettingsAccount.nullable(),
  pitPayableAccount: SettingsAccount.nullable(),
  /** Бусад суутгалын Кт данс */
  deductionAccount: SettingsAccount.nullable(),
  /** Цалингийн урьдчилгааны данс: олголтод Дт, цалингийн бичилтэд Кт (анхдагч 3201) */
  advanceAccount: SettingsAccount.nullable(),
  /** ҮОМШӨ-ийн ажил олгогчийн анхдагч хувь (0.5–2.5; анхдагч 0.5). Ажилтнаар дарж болно. */
  accidentRate: pct,
});
export type PayrollSettings = z.infer<typeof PayrollSettings>;

export const PayrollSettingsInput = z.object({
  salaryExpenseAccountId: uuid,
  employerNdshExpenseAccountId: uuid,
  salaryPayableAccountId: uuid,
  ndshPayableAccountId: uuid,
  pitPayableAccountId: uuid,
  deductionAccountId: uuid,
  /** Өгөөгүй бол одоогийн утгаа хадгална */
  advanceAccountId: uuid.optional(),
  accidentRate: accidentRate,
});
export type PayrollSettingsInput = z.infer<typeof PayrollSettingsInput>;

/** Иргэний регистр: 2 кирилл үсэг + 8 оронтой тоо */
export const CITIZEN_REGNO_REGEX = /^[А-ЯЁӨҮ]{2}\d{8}$/;

export const Employee = z.object({
  id: uuid,
  code: z.string(),
  lastName: z.string(),
  firstName: z.string(),
  registrationNumber: z.string(),
  position: z.string().nullable(),
  branch: z.object({ id: uuid, name: z.string() }).nullable(),
  department: z.object({ id: uuid, name: z.string() }).nullable(),
  hireDate: isoDate,
  terminationDate: isoDate.nullable(),
  /** Сарын үндсэн цалин */
  baseSalary: moneyString,
  /** Даатгуулагчийн төрлийн код (InsuredType.code) */
  insuredTypeCode: z.string(),
  insuredTypeName: z.string().nullable(),
  /** ҮОМШӨ-ийн хувь (null = компанийн тохиргоо) */
  accidentRate: pct.nullable(),
  residency: Residency,
  /** Татвар төлөгчийн дугаар (ТТД) */
  taxpayerNumber: z.string().nullable(),
  ndshInsured: z.boolean(),
  /** ХХОАТ-ын хөнгөлөлт эдлэх (үндсэн ажлын байранд л) */
  pitCreditEligible: z.boolean(),
  bankName: z.string().nullable(),
  bankAccount: z.string().nullable(),
  phone: z.string().nullable(),
  isActive: z.boolean(),
});
export type Employee = z.infer<typeof Employee>;

export const EmployeeInput = z
  .object({
    code: z.string().trim().min(1).max(20),
    lastName: z.string().trim().min(1).max(100),
    firstName: z.string().trim().min(1).max(100),
    registrationNumber: z.string().trim().toUpperCase().regex(CITIZEN_REGNO_REGEX, 'Регистрийн дугаар буруу (АА12345678)'),
    position: z.string().trim().max(100).nullable().default(null),
    branchId: uuid.nullable().default(null),
    departmentId: uuid.nullable().default(null),
    hireDate: isoDate,
    terminationDate: isoDate.nullable().default(null),
    baseSalary: moneyString.refine((v) => Number(v) >= 0, 'Цалин сөрөг байж болохгүй'),
    insuredTypeCode: z.string().trim().regex(/^\d{5}$/, 'Даатгуулагчийн төрлийн код 5 оронтой').default(DEFAULT_INSURED_TYPE_CODE),
    accidentRate: accidentRate.nullable().default(null),
    residency: Residency.default('resident'),
    taxpayerNumber: z.string().trim().max(20).nullable().default(null),
    ndshInsured: z.boolean().default(true),
    pitCreditEligible: z.boolean().default(true),
    bankName: z.string().trim().max(100).nullable().default(null),
    bankAccount: z.string().trim().max(50).nullable().default(null),
    phone: z.string().trim().max(30).nullable().default(null),
    isActive: z.boolean().default(true),
  })
  .refine((e) => !e.terminationDate || e.terminationDate >= e.hireDate, {
    path: ['terminationDate'],
    message: 'Ажлаас гарсан огноо ажилд орсон огнооноос өмнө байж болохгүй',
  });
export type EmployeeInput = z.infer<typeof EmployeeInput>;

export const EmployeeListQuery = z.object({
  search: z.string().trim().max(100).optional(),
  isActive: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type EmployeeListQuery = z.infer<typeof EmployeeListQuery>;

export const PayrollRunStatus = z.enum(['draft', 'posted', 'cancelled']);
export type PayrollRunStatus = z.infer<typeof PayrollRunStatus>;
export const PayrollRunStatusLabel: Record<PayrollRunStatus, string> = {
  draft: 'Ноорог',
  posted: 'Батлагдсан',
  cancelled: 'Цуцлагдсан',
};

export const CreatePayrollRunInput = z.object({
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
  /** Сарын ажлын өдөр; өгөөгүй бол Да-Ба өдрийн тоо (баярын өдрийг хасаагүй — шаардлагатай бол засна) */
  scheduledDays: z.number().int().min(1).max(31).optional(),
});
export type CreatePayrollRunInput = z.infer<typeof CreatePayrollRunInput>;

const nonNeg = moneyString.refine((v) => Number(v) >= 0, 'Дүн сөрөг байж болохгүй');

export const PayrollLineInput = z.object({
  workedDays: z.string().regex(/^\d{1,2}(\.\d{1,2})?$/, 'Ажилласан өдөр буруу'),
  /** Энэ сард олгох ээлжийн амралтын ажлын өдөр (0 = амралтгүй) */
  vacationDays: z.string().regex(/^\d{1,2}(\.\d{1,2})?$/, 'Амралтын өдөр буруу').default('0'),
  overtime: nonNeg.default('0.00'),
  bonus: nonNeg.default('0.00'),
  otherAdditions: nonNeg.default('0.00'),
  // advance — Iteration 21-ээс гараар оруулахгүй: бүртгэгдсэн урьдчилгаанаас (PayrollAdvance) серверт тооцно
  otherDeductions: nonNeg.default('0.00'),
  note: z.string().trim().max(300).nullable().default(null),
});
export type PayrollLineInput = z.infer<typeof PayrollLineInput>;

export const PayrollLine = z.object({
  id: uuid,
  employeeId: uuid,
  employeeCode: z.string(),
  employeeName: z.string(),
  registrationNumber: z.string(),
  position: z.string().nullable(),
  baseSalary: moneyString,
  workedDays: z.string(),
  earned: moneyString,
  overtime: moneyString,
  bonus: moneyString,
  otherAdditions: moneyString,
  /** Ээлжийн амралт: өдөр, хэрэглэсэн өдрийн дундаж цалин (snapshot), олговор */
  vacationDays: z.string(),
  averageDailyWage: moneyString,
  vacationPay: moneyString,
  gross: moneyString,
  ndshBase: moneyString,
  /** Тооцоонд хэрэглэсэн даатгуулагчийн төрлийн код ба ҮОМШӨ-ийн хувь (snapshot) */
  insuredTypeCode: z.string(),
  accidentRate: pct,
  ndshBreakdown: NdshBreakdown,
  employeeNdsh: moneyString,
  employerNdsh: moneyString,
  pitBeforeCredit: moneyString,
  pitCredit: moneyString,
  pit: moneyString,
  advance: moneyString,
  otherDeductions: moneyString,
  net: moneyString,
  note: z.string().nullable(),
});
export type PayrollLine = z.infer<typeof PayrollLine>;

export const PayrollTotals = z.object({
  gross: moneyString,
  employeeNdsh: moneyString,
  employerNdsh: moneyString,
  pit: moneyString,
  advance: moneyString,
  otherDeductions: moneyString,
  net: moneyString,
});
export type PayrollTotals = z.infer<typeof PayrollTotals>;

export const PayrollRunSummary = z.object({
  id: uuid,
  year: z.number().int(),
  month: z.number().int(),
  status: PayrollRunStatus,
  scheduledDays: z.number().int(),
  employeeCount: z.number().int(),
  totals: PayrollTotals,
  journalEntryId: uuid.nullable(),
  reversalEntryId: uuid.nullable(),
  postedAt: z.string().nullable(),
});
export type PayrollRunSummary = z.infer<typeof PayrollRunSummary>;

export const PayrollRun = PayrollRunSummary.extend({
  /** Тооцоонд хэрэглэсэн үзүүлэлт (батлагдсан run-д хадгалсан snapshot) */
  parameters: PayrollParameters,
  /** Тооцоонд хэрэглэсэн даатгуулагчийн төрлүүд (snapshot) */
  insuredTypes: z.array(InsuredType),
  lines: z.array(PayrollLine),
});
export type PayrollRun = z.infer<typeof PayrollRun>;

export const Payslip = z.object({
  companyName: z.string(),
  year: z.number().int(),
  month: z.number().int(),
  status: PayrollRunStatus,
  scheduledDays: z.number().int(),
  line: PayrollLine,
});
export type Payslip = z.infer<typeof Payslip>;

export const AnnualPayrollRow = z.object({
  employeeId: uuid,
  employeeCode: z.string(),
  employeeName: z.string(),
  registrationNumber: z.string(),
  months: z.number().int(),
  gross: moneyString,
  employeeNdsh: moneyString,
  employerNdsh: moneyString,
  pitBeforeCredit: moneyString,
  pitCredit: moneyString,
  pit: moneyString,
  net: moneyString,
});
export type AnnualPayrollRow = z.infer<typeof AnnualPayrollRow>;

export const AnnualPayrollReport = z.object({
  year: z.number().int(),
  rows: z.array(AnnualPayrollRow),
  totals: PayrollTotals.omit({ advance: true, otherDeductions: true }).extend({
    pitBeforeCredit: moneyString,
    pitCredit: moneyString,
  }),
});
export type AnnualPayrollReport = z.infer<typeof AnnualPayrollReport>;

// ───────────── Ээлжийн амралт (Iteration 18) ─────────────

/** Дундаж цалинд хэрэглэх өмнөх батлагдсан сарын тоо (ТААМАГЛАЛ — журмаар баталгаажуулна) */
export const VACATION_AVERAGE_MONTHS = 12;

export const AverageWageQuery = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  month: z.coerce.number().int().min(1).max(12),
});
export type AverageWageQuery = z.infer<typeof AverageWageQuery>;

export const AverageWageMonth = z.object({
  year: z.number().int(),
  month: z.number().int(),
  /** gross − vacationPay */
  wage: moneyString,
  workedDays: z.string(),
});
export type AverageWageMonth = z.infer<typeof AverageWageMonth>;

export const AverageWage = z.object({
  employeeId: uuid,
  year: z.number().int(),
  month: z.number().int(),
  /** Хэрэглэсэн сарууд (шинэ нь эхэндээ, хамгийн ихдээ VACATION_AVERAGE_MONTHS) */
  months: z.array(AverageWageMonth),
  totalWage: moneyString,
  totalDays: z.string(),
  dailyAverage: moneyString,
  /** Түүхгүй тул үндсэн цалин / ажлын өдрөөр тооцсон */
  isFallback: z.boolean(),
});
export type AverageWage = z.infer<typeof AverageWage>;

// ───────────── Цалингийн урьдчилгаа (Iteration 21) ─────────────
/*
 * Олголт бүр = нэг журнал, нэг буюу олон ажилтан. Бичих эрх: owner, chief_accountant, accountant. Унших: бүх гишүүн.
 *   GET  /api/payroll/advances?year&month&employeeId -> PayrollAdvanceSummary[] (date буурахаар, дараа нь createdAt; max 500)
 *   POST /api/payroll/advances  PayrollAdvanceInput -> PayrollAdvance (201, шууд posted)
 *        Журнал (source='payroll', огноо = date, тайлбар = description ?? "{year} оны {month}-р сарын цалингийн урьдчилгаа"):
 *          ажилтан бүрт Дт settings.advanceAccount (мөрийн тайлбар "{код} {овог} {нэр}"),
 *          Кт cashBankAccount-ийн ЕД данс (нийт дүн).
 *        Шалгалт: date <= (year, month)-ын сүүлийн өдөр (400); ажилтан олдохгүй / тухайн сард ажиллаагүй
 *          (hireDate <= сарын эцэс, terminationDate хоосон эсвэл >= сарын эхэн) бол 400; ажилтан давхардвал 400;
 *          cashBankAccount олдохгүй/идэвхгүй бол 400; касс бөгөөд date-ийн үлдэгдэл хасах болохоор бол 400;
 *          settings.advanceAccount хоосон бол 409; тухайн сарын posted run байвал 409; date-ийн үе хаалттай бол 409.
 *        Тухайн сарын draft run байвал тухайн ажилтнуудын мөрийг ДАХИН ТООЦНО (advance, net); net сөрөг болбол 400 (бүгд буцна).
 *   GET  /api/payroll/advances/:id -> PayrollAdvance
 *   POST /api/payroll/advances/:id/cancel  CancelPayrollAdvanceInput -> PayrollAdvance (posted → cancelled)
 *        Журналыг сторно (огноо = date ?? олголтын огноо; үе хаалттай бол 409). Тухайн сарын posted run байвал 409.
 *        Draft run-ийн мөрүүдийг дахин тооцно.
 *
 * Цалингийн мөр: advance = Σ (тухайн ажилтны, тухайн сарын posted олголтын мөрүүд). create / refresh / мөр засах бүрт
 *   дахин уншина; батлагдсан run-д snapshot.
 */

export const PayrollAdvanceStatus = z.enum(['posted', 'cancelled']);
export type PayrollAdvanceStatus = z.infer<typeof PayrollAdvanceStatus>;
export const PayrollAdvanceStatusLabel: Record<PayrollAdvanceStatus, string> = {
  posted: 'Олгосон',
  cancelled: 'Цуцалсан',
};

const positiveMoney = moneyString.refine((v) => Number(v) > 0, 'Дүн 0-ээс их байна');

export const PayrollAdvanceLineInput = z.object({
  employeeId: uuid,
  amount: positiveMoney,
});
export type PayrollAdvanceLineInput = z.infer<typeof PayrollAdvanceLineInput>;

export const PayrollAdvanceInput = z
  .object({
    date: isoDate,
    /** Аль сарын цалингаас суутгах */
    year: z.number().int().min(2000).max(2100),
    month: z.number().int().min(1).max(12),
    /** Олгосон касс/харилцах (treasury CashBankAccount.id) */
    cashBankAccountId: uuid,
    description: z.string().trim().max(300).nullable().default(null),
    lines: z.array(PayrollAdvanceLineInput).min(1, 'Ажилтан сонгоно уу').max(500),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    v.lines.forEach((l, i) => {
      if (seen.has(l.employeeId)) ctx.addIssue({ code: 'custom', path: ['lines', i, 'employeeId'], message: 'Ажилтан давхардсан байна' });
      seen.add(l.employeeId);
    });
  });
export type PayrollAdvanceInput = z.infer<typeof PayrollAdvanceInput>;

export const PayrollAdvancesQuery = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  employeeId: uuid.optional(),
});
export type PayrollAdvancesQuery = z.infer<typeof PayrollAdvancesQuery>;

export const CancelPayrollAdvanceInput = z.object({ date: isoDate.optional() });
export type CancelPayrollAdvanceInput = z.infer<typeof CancelPayrollAdvanceInput>;

export const PayrollAdvanceLine = z.object({
  id: uuid,
  employeeId: uuid,
  employeeCode: z.string(),
  employeeName: z.string(),
  amount: moneyString,
});
export type PayrollAdvanceLine = z.infer<typeof PayrollAdvanceLine>;

export const PayrollAdvanceSummary = z.object({
  id: uuid,
  date: isoDate,
  year: z.number().int(),
  month: z.number().int(),
  status: PayrollAdvanceStatus,
  cashBankAccount: z.object({ id: uuid, name: z.string(), kind: z.enum(['cash', 'bank']) }),
  description: z.string().nullable(),
  employeeCount: z.number().int(),
  total: moneyString,
  journalEntryId: uuid.nullable(),
  reversalEntryId: uuid.nullable(),
  createdAt: z.string(),
});
export type PayrollAdvanceSummary = z.infer<typeof PayrollAdvanceSummary>;

export const PayrollAdvance = PayrollAdvanceSummary.extend({
  lines: z.array(PayrollAdvanceLine),
});
export type PayrollAdvance = z.infer<typeof PayrollAdvance>;
