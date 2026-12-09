import { ItemImportRow, OpeningBalanceImportRow } from '@sanhuu/shared';
import { z } from 'zod';
import {
  blankToNull,
  checkDuplicate,
  dec,
  exceptionText,
  ImportDecimal,
  ImportErrors,
  money,
  normKey,
  parseRow,
  UniqueTracker,
} from './import-rows';

describe('import-rows helpers', () => {
  it('blankToNull / normKey', () => {
    expect(blankToNull('  ')).toBeNull();
    expect(blankToNull(null)).toBeNull();
    expect(blankToNull(' а ')).toBe('а');
    expect(normKey('  АБВ ')).toBe('абв');
  });

  it('money: ROUND_HALF_UP, no float drift, large sums keep precision', () => {
    expect(money(dec('0.125'))).toBe('0.13');
    expect(money(dec('-0.125'))).toBe('-0.13');
    expect(money(dec('0.1').plus(dec('0.2')))).toBe('0.30');
    let sum = new ImportDecimal(0);
    for (let i = 0; i < 5000; i++) sum = sum.plus(dec('99999999999999999.99'));
    expect(money(sum)).toBe('499999999999999999950.00');
  });

  it('parseRow: row errors with field, deduped; non-object rows', () => {
    const errors = new ImportErrors();
    expect(parseRow(ItemImportRow, { code: '', name: 'x', unit: 'ш' }, 3, errors)).toBeNull();
    expect(errors.list.length).toBeGreaterThan(0);
    expect(errors.list.every((e) => e.row === 3)).toBe(true);
    expect(errors.list.some((e) => e.field === 'code')).toBe(true);
    expect(parseRow(ItemImportRow, 'x', 4, errors)).toBeNull();
    expect(errors.list.at(-1)).toEqual({ row: 4, field: null, message: 'Мөр буруу бүтэцтэй байна' });
    const ok = parseRow(ItemImportRow, { code: 'A', name: 'B', unit: 'ш' }, 5, errors);
    expect(ok).toMatchObject({ code: 'A', type: 'goods', barcode: null, salesPrice: null });
  });

  it('parseRow: fieldMap renames internal keys', () => {
    const errors = new ImportErrors();
    parseRow(z.object({ categoryId: z.string().min(2) }), { categoryId: 'x' }, 1, errors, { categoryId: 'categoryCode' });
    expect(errors.list[0].field).toBe('categoryCode');
  });

  it('parseRow: bad money rejected', () => {
    const errors = new ImportErrors();
    expect(parseRow(OpeningBalanceImportRow, { accountCode: '1', debit: '1.234' }, 1, errors)).toBeNull();
    expect(errors.list[0].field).toBe('debit');
  });

  it('checkDuplicate: in-file and existing', () => {
    const errors = new ImportErrors();
    const tracker = new UniqueTracker();
    const existing = new Set(['b']);
    const spec = (k: string | null) => ({ field: 'code', label: 'Код', key: k, display: String(k) });
    checkDuplicate(spec('a'), 1, tracker, existing, errors);
    checkDuplicate(spec('a'), 2, tracker, existing, errors);
    checkDuplicate(spec('b'), 3, tracker, existing, errors);
    checkDuplicate(spec(null), 4, tracker, existing, errors);
    checkDuplicate(spec(null), 5, tracker, existing, errors);
    expect(errors.list.map((e) => e.row)).toEqual([2, 3]);
    expect(errors.list[0].message).toContain('мөр 1');
    expect(errors.list[1].message).toContain('бүртгэлтэй');
  });

  it('exceptionText', () => {
    expect(exceptionText('a')).toBe('a');
    expect(exceptionText({ message: ['a', 'b'] })).toBe('a; b');
    expect(exceptionText({ message: 'c' })).toBe('c');
    expect(exceptionText(null)).toBe('Алдаа гарлаа');
  });
});
