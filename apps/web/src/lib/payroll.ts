import Decimal from 'decimal.js';
import { DEFAULT_INSURED_TYPE_CODE, EmployeeInput, PayrollAdvanceInput, PayrollLineInput, type Employee, type PayrollLine, type Residency } from '@sanhuu/shared';
import { parseMoneyInput } from './money-input';

/** Ажилтны маягтын төлөв (бүх талбар string) */
export type EmployeeDraft = {
  code: string;
  lastName: string;
  firstName: string;
  registrationNumber: string;
  position: string;
  branchId: string;
  departmentId: string;
  insuredTypeCode: string;
  accidentRate: string;
  residency: Residency;
  taxpayerNumber: string;
  hireDate: string;
  terminationDate: string;
  baseSalary: string;
  ndshInsured: boolean;
  pitCreditEligible: boolean;
  bankName: string;
  bankAccount: string;
  phone: string;
  isActive: boolean;
};

export const emptyEmployeeDraft = (date: string): EmployeeDraft => ({
  code: '',
  lastName: '',
  firstName: '',
  registrationNumber: '',
  position: '',
  branchId: '',
  departmentId: '',
  insuredTypeCode: DEFAULT_INSURED_TYPE_CODE,
  accidentRate: '',
  residency: 'resident',
  taxpayerNumber: '',
  hireDate: date,
  terminationDate: '',
  baseSalary: '',
  ndshInsured: true,
  pitCreditEligible: true,
  bankName: '',
  bankAccount: '',
  phone: '',
  isActive: true,
});

export const employeeToDraft = (e: Employee): EmployeeDraft => ({
  code: e.code,
  lastName: e.lastName,
  firstName: e.firstName,
  registrationNumber: e.registrationNumber,
  position: e.position ?? '',
  branchId: e.branch?.id ?? '',
  departmentId: e.department?.id ?? '',
  insuredTypeCode: e.insuredTypeCode,
  accidentRate: e.accidentRate ?? '',
  residency: e.residency,
  taxpayerNumber: e.taxpayerNumber ?? '',
  hireDate: e.hireDate,
  terminationDate: e.terminationDate ?? '',
  baseSalary: e.baseSalary,
  ndshInsured: e.ndshInsured,
  pitCreditEligible: e.pitCreditEligible,
  bankName: e.bankName ?? '',
  bankAccount: e.bankAccount ?? '',
  phone: e.phone ?? '',
  isActive: e.isActive,
});

const orNull = (v: string): string | null => v.trim() || null;

/** Маягтын төлөвөөс гэрээний оролт (хоосон -> null, РД том үсгээр, цалин 2 орон) */
export function toEmployeeInput(d: EmployeeDraft): EmployeeInput {
  return {
    code: d.code.trim(),
    lastName: d.lastName.trim(),
    firstName: d.firstName.trim(),
    registrationNumber: d.registrationNumber.trim().toUpperCase(),
    position: orNull(d.position),
    branchId: orNull(d.branchId),
    departmentId: orNull(d.departmentId),
    insuredTypeCode: d.insuredTypeCode.trim(),
    accidentRate: orNull(d.accidentRate),
    residency: d.residency,
    taxpayerNumber: orNull(d.taxpayerNumber),
    hireDate: d.hireDate,
    terminationDate: orNull(d.terminationDate),
    baseSalary: parseMoneyInput(d.baseSalary).toFixed(2),
    ndshInsured: d.ndshInsured,
    pitCreditEligible: d.pitCreditEligible,
    bankName: orNull(d.bankName),
    bankAccount: orNull(d.bankAccount),
    phone: orNull(d.phone),
    isActive: d.isActive,
  };
}

export type EmployeeParseResult =
  | { ok: true; data: EmployeeInput }
  | { ok: false; errors: Partial<Record<keyof EmployeeDraft, string>> };

export function parseEmployeeDraft(d: EmployeeDraft): EmployeeParseResult {
  const r = EmployeeInput.safeParse(toEmployeeInput(d));
  if (r.success) return { ok: true, data: r.data };
  const errors: Partial<Record<keyof EmployeeDraft, string>> = {};
  for (const issue of r.error.issues) {
    const key = issue.path[0] as keyof EmployeeDraft | undefined;
    if (key && !errors[key]) errors[key] = issue.message;
  }
  if (Object.keys(errors).length === 0) errors.code = 'Маягтыг дахин шалгана уу';
  return { ok: false, errors };
}

/** Цалингийн мөрийн засах талбарууд (string) */
export type LineDraft = {
  workedDays: string;
  vacationDays: string;
  overtime: string;
  bonus: string;
  otherAdditions: string;
  otherDeductions: string;
};

export const LINE_DRAFT_KEYS: (keyof LineDraft)[] = ['workedDays', 'vacationDays', 'overtime', 'bonus', 'otherAdditions', 'otherDeductions'];

const safeDec = (v: string): Decimal => (/^\d+(\.\d+)?$/.test(v.trim()) ? new Decimal(v.trim()) : new Decimal(0));

const zeroBlank = (v: string): string => (new Decimal(v || 0).isZero() ? '' : v);

export const lineToDraft = (l: PayrollLine): LineDraft => ({
  workedDays: l.workedDays,
  vacationDays: zeroBlank(l.vacationDays),
  overtime: zeroBlank(l.overtime),
  bonus: zeroBlank(l.bonus),
  otherAdditions: zeroBlank(l.otherAdditions),
  otherDeductions: zeroBlank(l.otherDeductions),
});

/** Мөрийн хадгалах оролт; тэмдэглэлийг хэвээр хадгална */
export function toLineInput(d: LineDraft, note: string | null): PayrollLineInput {
  return {
    workedDays: d.workedDays.trim(),
    vacationDays: d.vacationDays.trim() || '0',
    overtime: parseMoneyInput(d.overtime).toFixed(2),
    bonus: parseMoneyInput(d.bonus).toFixed(2),
    otherAdditions: parseMoneyInput(d.otherAdditions).toFixed(2),
    otherDeductions: parseMoneyInput(d.otherDeductions).toFixed(2),
    note,
  };
}

/** Ажилласан + амралтын өдөр <= сарын ажлын өдөр; зөрчилтэй бол Монгол алдааны мессеж, үгүй бол null */
export function validateLineDays(workedDays: string, vacationDays: string, scheduledDays: number): string | null {
  const w = safeDec(workedDays);
  const v = safeDec(vacationDays);
  if (w.plus(v).gt(scheduledDays)) return `Ажилласан (${w}) + амралтын (${v}) өдөр ажлын өдрөөс (${scheduledDays}) хэтэрч болохгүй`;
  return null;
}

export const hasVacation = (vacationDays: string): boolean => {
  return safeDec(vacationDays).gt(0);
};

/** Дундаж цалингийн мөрийн тайлбар: "дундаж: 52,000.00₮/өдөр" */
export const averageHint = (dailyAverage: string): string => `дундаж: ${new Decimal(dailyAverage).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}₮/өдөр`;

/** Урьдчилсан олговор = round2(дундаж × амралтын өдөр), ROUND_HALF_UP */
export const previewVacationPay = (dailyAverage: string, vacationDays: string): string =>
  new Decimal(dailyAverage).times(safeDec(vacationDays)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

export function parseLineDraft(d: LineDraft, note: string | null, scheduledDays?: number): { ok: true; data: PayrollLineInput } | { ok: false; message: string } {
  if (scheduledDays !== undefined) {
    const m = validateLineDays(d.workedDays, d.vacationDays, scheduledDays);
    if (m) return { ok: false, message: m };
  }
  const r = PayrollLineInput.safeParse(toLineInput(d, note));
  return r.success ? { ok: true, data: r.data } : { ok: false, message: r.error.issues[0]?.message ?? 'Буруу утга' };
}

/** Серверээс ирсэн мөртэй харьцуулж өөрчлөгдсөн эсэх */
export function isLineDirty(d: LineDraft, l: PayrollLine): boolean {
  const base = lineToDraft(l);
  return LINE_DRAFT_KEYS.some((k) => (k === 'workedDays' ? d[k].trim() !== base[k] : k === 'vacationDays' ? !safeDec(d[k]).eq(safeDec(base[k])) : !parseMoneyInput(d[k]).eq(parseMoneyInput(base[k]))));
}

export const payrollPeriodLabel = (year: number, month: number): string => `${year}-${String(month).padStart(2, '0')}`;

/** Хувь: "11.5" -> "11.5%" */
export const pctLabel = (v: string | number): string => `${Number(v)}%`;

/* ---------------- Цалингийн урьдчилгаа (Iteration 21) ---------------- */

const pad2 = (n: number): string => String(n).padStart(2, '0');
export const monthStartIso = (year: number, month: number): string => `${year}-${pad2(month)}-01`;
export const monthEndIso = (year: number, month: number): string => `${year}-${pad2(month)}-${pad2(new Date(year, month, 0).getDate())}`;

/** Тухайн сард ажиллах эрхтэй: hireDate ≤ сарын эцэс, terminationDate хоосон эсвэл ≥ сарын эхэн */
export const isEmployeeEligible = (e: Pick<Employee, 'hireDate' | 'terminationDate'>, year: number, month: number): boolean =>
  e.hireDate <= monthEndIso(year, month) && (!e.terminationDate || e.terminationDate >= monthStartIso(year, month));

/** Үндсэн цалингийн pct хувь, бүхэл төгрөгт (ROUND_HALF_UP) */
export const percentOfSalary = (baseSalary: string, pct: string | number): Decimal => {
  const p = new Decimal(String(pct).trim() || 0);
  return new Decimal(baseSalary).times(p).div(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
};

/** Сонгогдсон ажилтнуудын дүнг үндсэн цалингийн хувиар бөглөнө; сонгоогүйг хэвээр үлдээнэ */
export function fillAmountsByPercent(
  employees: Pick<Employee, 'id' | 'baseSalary'>[],
  selected: Record<string, boolean>,
  amounts: Record<string, string>,
  pct: string | number,
): Record<string, string> {
  const next = { ...amounts };
  for (const e of employees) if (selected[e.id]) next[e.id] = percentOfSalary(e.baseSalary, pct).toFixed(0);
  return next;
}

/** Сонгосон мөрүүдийн нийлбэр (0-ээс их дүнтэйг л тооцно) */
export const advanceTotal = (selected: Record<string, boolean>, amounts: Record<string, string>): Decimal =>
  Object.keys(selected).reduce((s, id) => (selected[id] ? s.plus(parseMoneyInput(amounts[id])) : s), new Decimal(0));

export type AdvanceDraft = {
  date: string;
  year: number;
  month: number;
  cashBankAccountId: string;
  description: string;
  selected: Record<string, boolean>;
  amounts: Record<string, string>;
};

/** Маягтаас гэрээний оролт; зөрчилтэй бол Монгол алдаа */
export function parseAdvanceDraft(d: AdvanceDraft): { ok: true; data: PayrollAdvanceInput } | { ok: false; message: string } {
  const lines = Object.keys(d.selected)
    .filter((id) => d.selected[id])
    .map((employeeId) => ({ employeeId, amount: parseMoneyInput(d.amounts[employeeId]).toFixed(2) }));
  if (lines.some((l) => new Decimal(l.amount).lte(0))) return { ok: false, message: 'Сонгосон ажилтан бүрт 0-ээс их дүн оруулна уу' };
  const r = PayrollAdvanceInput.safeParse({
    date: d.date,
    year: d.year,
    month: d.month,
    cashBankAccountId: d.cashBankAccountId,
    description: d.description.trim() || null,
    lines,
  });
  return r.success ? { ok: true, data: r.data } : { ok: false, message: r.error.issues[0]?.message ?? 'Буруу утга' };
}
