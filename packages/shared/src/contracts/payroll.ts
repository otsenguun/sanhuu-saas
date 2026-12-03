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
 *          Кт 3201 гарт олгох (net); Кт 3202 НДШ (ажилтан + ажил олгогч); Кт 3303 ХХОАТ; Кт 1701 урьдчилгаа + бусад суутгал.
 *          Тэг мөрүүдийг алгасна. Үе хаалттай бол 409.
 *   POST   /api/payroll/runs/:id/cancel -> PayrollRun (posted → cancelled; журнал сторно, огноо = run-ийн огноо)
 *   GET    /api/payroll/runs/:id/payslips/:employeeId -> Payslip
 *
 * Тайлан
 *   GET /api/payroll/reports/annual?year -> AnnualPayrollReport (ажилтан бүрийн жилийн нийлбэр — ХХОАТ-ын жилийн тайланд)
 *
 * Тооцоо (мөр бүрт; бүх дүн round2 ROUND_HALF_UP):
 *   earned  = round2(baseSalary × workedDays / scheduledDays)
 *   gross   = earned + overtime + bonus + otherAdditions
 *   ndshBase = ndshInsured ? min(gross, minimumWage × ndshCeilingMultiplier) : 0
 *   employeeNdsh = round2(ndshBase × employeeNdshRate / 100)
 *   employerNdsh = round2(ndshBase × (settings.employerNdshRate ?? parameters.employerNdshRate) / 100)
 *   taxable = gross − employeeNdsh
 *   pitBeforeCredit = Σ шатлал (pitBrackets: сарын taxable-ийн хэсэг бүрт тухайн хувь) — round2
 *   pitCredit = pitCreditEligible ? pitCredits-аас gross-ийн шатлалд харгалзах дүн : 0  (хэтрэхгүй: <= pitBeforeCredit)
 *   pit = pitBeforeCredit − pitCredit
 *   net = gross − employeeNdsh − pit − advance − otherDeductions  (сөрөг бол 400 — мөрийг засна)
 */

const pct = z.string().regex(/^\d{1,3}(\.\d{1,4})?$/, 'Хувь буруу');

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
  /** Урьдчилгаа, бусад суутгалын Кт данс */
  deductionAccount: SettingsAccount.nullable(),
  /** null = хуулийн анхдагч employerNdshRate */
  employerNdshRate: pct.nullable(),
});
export type PayrollSettings = z.infer<typeof PayrollSettings>;

export const PayrollSettingsInput = z.object({
  salaryExpenseAccountId: uuid,
  employerNdshExpenseAccountId: uuid,
  salaryPayableAccountId: uuid,
  ndshPayableAccountId: uuid,
  pitPayableAccountId: uuid,
  deductionAccountId: uuid,
  employerNdshRate: pct.nullable(),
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
  department: z.string().nullable(),
  hireDate: isoDate,
  terminationDate: isoDate.nullable(),
  /** Сарын үндсэн цалин */
  baseSalary: moneyString,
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
    department: z.string().trim().max(100).nullable().default(null),
    hireDate: isoDate,
    terminationDate: isoDate.nullable().default(null),
    baseSalary: moneyString.refine((v) => Number(v) >= 0, 'Цалин сөрөг байж болохгүй'),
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
  overtime: nonNeg.default('0.00'),
  bonus: nonNeg.default('0.00'),
  otherAdditions: nonNeg.default('0.00'),
  advance: nonNeg.default('0.00'),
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
  gross: moneyString,
  ndshBase: moneyString,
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
  employerNdshRate: pct,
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
