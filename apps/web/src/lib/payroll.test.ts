import { describe, expect, it } from 'vitest';
import { emptyEmployeeDraft, employeeToDraft, isLineDirty, lineToDraft, parseEmployeeDraft, parseLineDraft, toEmployeeInput, toLineInput, validateLineDays, hasVacation, averageHint, previewVacationPay, isEmployeeEligible, percentOfSalary, fillAmountsByPercent, advanceTotal, parseAdvanceDraft } from './payroll';

const valid = () => ({ ...emptyEmployeeDraft('2026-12-01'), code: 'А-9', lastName: 'Бат', firstName: 'Болд', registrationNumber: 'уй85010112', baseSalary: '1,200,000.5' });

describe('employee form mapping', () => {
  it('uppercases regno, normalizes salary and nulls blanks', () => {
    const i = toEmployeeInput({ ...valid(), position: '  ', terminationDate: '' });
    expect(i).toMatchObject({ registrationNumber: 'УЙ85010112', baseSalary: '1200000.50', position: null, terminationDate: null, ndshInsured: true });
    expect(parseEmployeeDraft(valid()).ok).toBe(true);
  });

  it('reports field errors (regno, termination before hire)', () => {
    const bad = parseEmployeeDraft({ ...valid(), registrationNumber: 'AB123', terminationDate: '2026-11-01', code: '' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(Object.keys(bad.errors)).toEqual(expect.arrayContaining(['registrationNumber', 'terminationDate', 'code']));
    }
  });

  it('maps insured type, residency, accident override and org refs', () => {
    const i = toEmployeeInput({ ...valid(), insuredTypeCode: ' 22011 ', accidentRate: '1.5', residency: 'non_resident', branchId: 'b1', departmentId: '', taxpayerNumber: ' ' });
    expect(i).toMatchObject({ insuredTypeCode: '22011', accidentRate: '1.5', residency: 'non_resident', branchId: 'b1', departmentId: null, taxpayerNumber: null });
    expect(toEmployeeInput(valid())).toMatchObject({ insuredTypeCode: '01001', accidentRate: null, residency: 'resident' });
    const bad = parseEmployeeDraft({ ...valid(), insuredTypeCode: '12', accidentRate: '3' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.errors)).toEqual(expect.arrayContaining(['insuredTypeCode', 'accidentRate']));
  });

  it('round-trips an employee', () => {
    const e = { id: '3f2504e0-4f89-41d3-9a0c-0305e82c3301', ...(parseEmployeeDraft(valid()) as { data: object }).data } as Parameters<typeof employeeToDraft>[0];
    expect(toEmployeeInput(employeeToDraft(e)).baseSalary).toBe('1200000.50');
  });
});

describe('line draft mapping', () => {
  const line = { workedDays: '22', vacationDays: '0.00', overtime: '0.00', bonus: '50000.00', otherAdditions: '0.00', otherDeductions: '0.00' } as Parameters<typeof lineToDraft>[0];

  it('blanks zeros and maps back to contract input', () => {
    const d = lineToDraft(line);
    expect(d).toMatchObject({ overtime: '', bonus: '50000.00' });
    expect(toLineInput(d, null)).toMatchObject({ workedDays: '22', overtime: '0.00', bonus: '50000.00', note: null });
  });

  it('detects dirtiness and validates worked days', () => {
    const d = lineToDraft(line);
    expect(isLineDirty(d, line)).toBe(false);
    expect(isLineDirty({ ...d, bonus: '50000' }, line)).toBe(false);
    expect(isLineDirty({ ...d, otherDeductions: '1' }, line)).toBe(true);
    expect(parseLineDraft({ ...d, workedDays: 'abc' }, null).ok).toBe(false);
    expect(parseLineDraft({ ...d, workedDays: '21.5' }, null).ok).toBe(true);
  });
});

describe('vacation helpers', () => {
  it('validates worked + vacation <= scheduled', () => {
    expect(validateLineDays('15', '6', 21)).toBeNull();
    expect(validateLineDays('16', '6', 21)).toMatch(/хэтэрч болохгүй/);
    expect(validateLineDays('21', '', 21)).toBeNull();
    expect(validateLineDays('20.5', '0.75', 21)).not.toBeNull();
  });
  it('parseLineDraft enforces the day limit and sends vacationDays', () => {
    const d = { workedDays: '18', vacationDays: '4', overtime: '', bonus: '', otherAdditions: '', otherDeductions: '' };
    expect(parseLineDraft(d, null, 21).ok).toBe(false);
    const ok = parseLineDraft({ ...d, vacationDays: '3' }, null, 21);
    expect(ok.ok && ok.data.vacationDays).toBe('3');
    expect(toLineInput({ ...d, vacationDays: '' }, null).vacationDays).toBe('0');
  });
  it('display helpers', () => {
    expect(hasVacation('')).toBe(false);
    expect(hasVacation('.')).toBe(false);
    expect(hasVacation('0.00')).toBe(false);
    expect(hasVacation('2')).toBe(true);
    expect(averageHint('52380.95')).toBe('дундаж: 52,380.95₮/өдөр');
    expect(previewVacationPay('52380.95', '3')).toBe('157142.85');
    expect(previewVacationPay('0.125', '1')).toBe('0.13');
  });
  it('vacationDays edit marks the line dirty', () => {
    const line = { workedDays: '22', vacationDays: '0.00', overtime: '0.00', bonus: '0.00', otherAdditions: '0.00', otherDeductions: '0.00' } as Parameters<typeof lineToDraft>[0];
    const d = lineToDraft(line);
    expect(d.vacationDays).toBe('');
    expect(isLineDirty({ ...d, vacationDays: '2' }, line)).toBe(true);
    expect(isLineDirty({ ...d, vacationDays: '0' }, line)).toBe(false);
  });
});

describe('salary advance form helpers', () => {
  const emps = [
    { id: '3f2504e0-4f89-41d3-9a0c-0305e82c3301', baseSalary: '1200000.00' },
    { id: '3f2504e0-4f89-41d3-9a0c-0305e82c3302', baseSalary: '650001.00' },
    { id: '3f2504e0-4f89-41d3-9a0c-0305e82c3303', baseSalary: '9000000.00' },
  ];

  it('eligibility: hired by month end, not terminated before month start', () => {
    expect(isEmployeeEligible({ hireDate: '2026-12-31', terminationDate: null }, 2026, 12)).toBe(true);
    expect(isEmployeeEligible({ hireDate: '2027-01-01', terminationDate: null }, 2026, 12)).toBe(false);
    expect(isEmployeeEligible({ hireDate: '2020-01-01', terminationDate: '2026-11-30' }, 2026, 12)).toBe(false);
    expect(isEmployeeEligible({ hireDate: '2020-01-01', terminationDate: '2026-12-01' }, 2026, 12)).toBe(true);
  });

  it('fills checked employees by percent, rounded to whole tugrug, and totals live', () => {
    expect(percentOfSalary('650001.00', 40).toFixed(0)).toBe('260000'); // 260000.4
    expect(percentOfSalary('650002.50', 40).toFixed(0)).toBe('260001'); // 260001.0
    const selected = { [emps[0].id]: true, [emps[1].id]: true, [emps[2].id]: false };
    const amounts = fillAmountsByPercent(emps, selected, { [emps[2].id]: '5' }, '40');
    expect(amounts).toEqual({ [emps[0].id]: '480000', [emps[1].id]: '260000', [emps[2].id]: '5' });
    expect(advanceTotal(selected, amounts).toFixed(2)).toBe('740000.00');
  });

  it('builds the submit payload from checked rows only', () => {
    const selected = { [emps[0].id]: true, [emps[1].id]: false };
    const r = parseAdvanceDraft({ date: '2026-12-15', year: 2026, month: 12, cashBankAccountId: emps[2].id, description: ' ', selected, amounts: { [emps[0].id]: '480,000', [emps[1].id]: '1' } });
    expect(r).toEqual({
      ok: true,
      data: { date: '2026-12-15', year: 2026, month: 12, cashBankAccountId: emps[2].id, description: null, lines: [{ employeeId: emps[0].id, amount: '480000.00' }] },
    });
    expect(parseAdvanceDraft({ date: '2026-12-15', year: 2026, month: 12, cashBankAccountId: emps[2].id, description: '', selected: { [emps[0].id]: true }, amounts: {} }).ok).toBe(false);
    expect(parseAdvanceDraft({ date: '2026-12-15', year: 2026, month: 12, cashBankAccountId: emps[2].id, description: '', selected: {}, amounts: {} }).ok).toBe(false);
  });
});
