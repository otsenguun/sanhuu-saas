import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '@/api/errors';
import {
  autoMapColumns,
  canImportKind,
  convertRows,
  excelRowNumber,
  importFields,
  importResultFromError,
  mergeImportErrors,
  missingRequiredFields,
  openingTotals,
  serialToIso,
  templateRows,
  toBoolCell,
  toEnumCell,
  toIsoDateCell,
  toMoneyCell,
} from './data-import';

describe('cell converters', () => {
  it('converts Excel serials and Date objects to ISO dates', () => {
    expect(serialToIso(45292)).toBe('2024-01-01');
    expect(toIsoDateCell(45292)).toEqual({ value: '2024-01-01' });
    expect(toIsoDateCell(new Date(2026, 2, 5))).toEqual({ value: '2026-03-05' });
    expect(toIsoDateCell('2026.03.05')).toEqual({ value: '2026-03-05' });
    expect(toIsoDateCell('2026-02-30').error).toBeTruthy();
    expect(toIsoDateCell('abc').error).toBeTruthy();
  });

  it('formats money without float artifacts', () => {
    expect(toMoneyCell(0.1 + 0.2)).toBe('0.30');
    expect(toMoneyCell(1500000)).toBe('1500000.00');
    expect(toMoneyCell(12.5)).toBe('12.50');
    expect(toMoneyCell('1 234,50')).toBe('123450.00');
    expect(toMoneyCell('1,234.5')).toBe('1234.50');
    expect(toMoneyCell('abc')).toBe('abc');
  });

  it('parses booleans and enums', () => {
    expect(['Тийм', 'ТИЙМ', '1', 'true', 'Yes', true].map(toBoolCell)).toEqual([true, true, true, true, true, true]);
    expect(['үгүй', '0', 'FALSE', 'no', false].map(toBoolCell)).toEqual([false, false, false, false, false]);
    expect(toBoolCell('магадгүй')).toBeNull();
    expect(toEnumCell(' байгууллага ', { organization: 'Байгууллага', individual: 'Хувь хүн' })).toBe('organization');
    expect(toEnumCell('individual', { organization: 'Байгууллага', individual: 'Хувь хүн' })).toBe('individual');
    expect(toEnumCell('x', { organization: 'Байгууллага' })).toBeNull();
  });
});

describe('templates and column mapping', () => {
  it('derives required fields from the row schemas', () => {
    const req = (k: Parameters<typeof importFields>[0]) => importFields(k).filter((x) => x.required).map((x) => x.key);
    expect(req('partners')).toEqual(['name']);
    expect(req('items')).toEqual(['code', 'name', 'unit']);
    expect(req('opening_balances')).toEqual(['accountCode']);
    expect(req('employees')).toEqual(expect.arrayContaining(['code', 'lastName', 'firstName', 'registrationNumber', 'hireDate', 'baseSalary']));
  });

  it('template has header + one example row of equal width', () => {
    for (const k of ['partners', 'items', 'employees', 'fixed_assets', 'opening_balances'] as const) {
      const t = templateRows(k);
      expect(t).toHaveLength(2);
      expect(t[0]).toHaveLength(t[1]!.length);
    }
  });

  it('every template example converts cleanly (except intentionally empty optional cells)', () => {
    for (const k of ['partners', 'items', 'employees', 'fixed_assets', 'opening_balances'] as const) {
      const t = templateRows(k);
      const r = convertRows(k, t, autoMapColumns(k, t[0]!));
      expect(r.errors).toEqual([]);
      expect(r.rows).toHaveLength(1);
    }
  });

  it('auto-maps case/whitespace-insensitively and by key', () => {
    const m = autoMapColumns('items', ['  КОД ', 'нэр', 'Хэмжих  нэгж', 'salesPrice', 'Тодорхойгүй']);
    expect(m.code).toBe(0);
    expect(m.name).toBe(1);
    expect(m.unit).toBe(2);
    expect(m.salesPrice).toBe(3);
    expect(m.type).toBeNull();
    expect(missingRequiredFields('items', { code: 0, name: 1, unit: null }).map((x) => x.key)).toEqual(['unit']);
  });
});

describe('convertRows', () => {
  const header = ['Код', 'Нэр', 'Төрөл', 'Хэмжих нэгж', 'Борлуулах үнэ'];

  it('converts typed rows, applies defaults and skips blank rows keeping Excel row numbers', () => {
    const raw = [header, ['A1', 'Цемент', 'Бэлэн бүтээгдэхүүн', 'ш', 1250.5], [null, null, null, null, null], ['A2', 'Тоосго', null, 'ш', null]];
    const r = convertRows('items', raw, autoMapColumns('items', header));
    expect(r.errors).toEqual([]);
    expect(r.sourceRows).toEqual([2, 4]);
    expect(r.rows[0]).toMatchObject({ code: 'A1', type: 'finished', unit: 'ш', salesPrice: '1250.50' });
    expect(r.rows[1]).toMatchObject({ code: 'A2', type: 'goods', salesPrice: null, barcode: null });
  });

  it('reports required, enum and money errors with contract row indexes', () => {
    const raw = [header, ['', 'Нэр', 'Хачин', 'ш', 'abc'], ['A2', 'Нэр', null, 'ш', 5]];
    const r = convertRows('items', raw, autoMapColumns('items', header));
    const byField = Object.fromEntries(r.errors.map((e) => [e.field, e]));
    expect(byField.code).toMatchObject({ row: 1, message: 'Заавал бөглөнө' });
    expect(byField.type?.row).toBe(1);
    expect(byField.salesPrice?.row).toBe(1);
    expect(r.errors.every((e) => e.row === 1)).toBe(true);
    expect(r.rows).toHaveLength(2);
  });

  it('converts dates and numbers for employees', () => {
    const h = ['Код', 'Овог', 'Нэр', 'Регистр', 'Ажилд орсон огноо', 'Үндсэн цалин', 'Оршин суух статус'];
    const r = convertRows('employees', [h, ['E1', 'Бат', 'Болд', 'уб90010112', 45292, 1500000, 'Оршин суугч бус']], autoMapColumns('employees', h));
    expect(r.errors).toEqual([]);
    expect(r.rows[0]).toMatchObject({ hireDate: '2024-01-01', baseSalary: '1500000.00', registrationNumber: 'УБ90010112', residency: 'non_resident' });
  });

  it('opening balances: defaults, text account codes from numbers, totals', () => {
    const h = ['Дансны код', 'Харилцагч (регистр/код)', 'Дебит', 'Кредит'];
    const r = convertRows('opening_balances', [h, [1101, null, 100.1, null], [3101, '5123456', null, 100.1]], autoMapColumns('opening_balances', h));
    expect(r.errors).toEqual([]);
    expect(r.rows[0]).toMatchObject({ accountCode: '1101', partner: null, debit: '100.10', credit: '0.00' });
    expect(openingTotals(r.rows)).toEqual({ debit: '100.10', credit: '100.10' });
  });

  it('fixed assets: yearMonth and integers', () => {
    const t = templateRows('fixed_assets');
    const idx = autoMapColumns('fixed_assets', t[0]!);
    const row = [...t[1]!];
    row[t[0]!.indexOf('Эхний үе (YYYY-MM)')] = '2026.3';
    row[t[0]!.indexOf('Ашиглах хугацаа (сар)')] = 12.5;
    const r = convertRows('fixed_assets', [t[0]!, row], idx);
    expect(r.errors.map((e) => e.field)).toEqual(['usefulLifeMonths']);
    expect(r.rows[0]!.openingPeriod).toBe('2026-03');
  });
});

describe('errors', () => {
  it('maps contract rows to Excel rows', () => {
    expect(excelRowNumber(1, 1)).toBe(2);
    expect(excelRowNumber(3, 1, [2, 4, 7])).toBe(7);
    expect(excelRowNumber(0, 1)).toBeNull();
  });

  it('merges client and server errors without duplicates, sorted by Excel row', () => {
    const client = [{ row: 2, field: 'name', message: 'Заавал бөглөнө' }];
    const server = [
      { row: 2, field: 'name', message: 'Заавал бөглөнө' },
      { row: 1, field: 'code', message: 'Код бүртгэлтэй байна' },
      { row: 0, field: null, message: 'Тэнцэхгүй' },
    ];
    const out = mergeImportErrors('items', client, server);
    expect(out.map((e) => [e.excelRow, e.fieldLabel, e.source])).toEqual([
      [null, null, 'server'],
      [2, 'Код', 'server'],
      [3, 'Нэр', 'client'],
    ]);
  });

  it('recognises a 400 whose body is a DataImportResult, and nothing else', () => {
    const body = { kind: 'items', dryRun: false, total: 2, created: 0, errors: [{ row: 1, field: 'code', message: 'x' }], totals: null };
    const e = new ApiRequestError(400, 'bad');
    e.body = body;
    expect(importResultFromError(e)?.errors).toHaveLength(1);
    expect(importResultFromError(new ApiRequestError(400, 'bad'))).toBeNull();
    const e500 = new ApiRequestError(500, 'x');
    e500.body = body;
    expect(importResultFromError(e500)).toBeNull();
    expect(importResultFromError(new Error('x'))).toBeNull();
  });
});

describe('role access', () => {
  it('opening_balances only for owner/chief_accountant', () => {
    expect(canImportKind('owner', 'opening_balances')).toBe(true);
    expect(canImportKind('chief_accountant', 'opening_balances')).toBe(true);
    expect(canImportKind('accountant', 'opening_balances')).toBe(false);
    expect(canImportKind('accountant', 'items')).toBe(true);
    expect(canImportKind('cashier', 'partners')).toBe(false);
    expect(canImportKind(undefined, 'partners')).toBe(false);
  });
});
