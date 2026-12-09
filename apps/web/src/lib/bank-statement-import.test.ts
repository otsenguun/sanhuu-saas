import { describe, expect, it } from 'vitest';
import type { BankStatementImportProfile } from '@sanhuu/shared';
import { DEFAULT_IMPORT_PROFILE, excelSerialToIso, normalizeRows, parseCsv, parseDateCell, type RawRow } from './bank-statement-import';

const profile = (p: Partial<BankStatementImportProfile> = {}): BankStatementImportProfile => ({ ...DEFAULT_IMPORT_PROFILE, ...p });

describe('parseCsv', () => {
  it('detects comma, semicolon and tab', () => {
    expect(parseCsv('a,b,c\n1,2,3')).toEqual([['a', 'b', 'c'], ['1', '2', '3']]);
    expect(parseCsv('a;b;c\r\n1;2;3\r\n')).toEqual([['a', 'b', 'c'], ['1', '2', '3']]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('strips BOM', () => {
    expect(parseCsv('﻿Дата,Дүн\n1,2')[0]).toEqual(['Дата', 'Дүн']);
  });
  it('handles quotes, escaped quotes and embedded delimiters/newlines', () => {
    const rows = parseCsv('a,"x, y","say ""hi""","l1\nl2"\n1,2,3,4');
    expect(rows[0]).toEqual(['a', 'x, y', 'say "hi"', 'l1\nl2']);
    expect(rows[1]).toHaveLength(4);
  });
  it('ignores delimiters inside quotes when detecting', () => {
    expect(parseCsv('"a,b,c,d";x\n1;2')).toEqual([['a,b,c,d', 'x'], ['1', '2']]);
  });
});

describe('date parsing', () => {
  it('parses text formats', () => {
    expect(parseDateCell('05.03.2026', 'dd.MM.yyyy')).toBe('2026-03-05');
    expect(parseDateCell('2026-03-05 14:22:10', 'yyyy-MM-dd')).toBe('2026-03-05');
    expect(parseDateCell('03/05/2026', 'MM/dd/yyyy')).toBe('2026-03-05');
    expect(parseDateCell('05/03/2026', 'dd/MM/yyyy')).toBe('2026-03-05');
    expect(parseDateCell('2026.03.05', 'yyyy.MM.dd')).toBe('2026-03-05');
    expect(parseDateCell('31.02.2026', 'dd.MM.yyyy')).toBeNull();
    expect(parseDateCell('abc', 'dd.MM.yyyy')).toBeNull();
  });
  it('parses Excel serials and Date objects', () => {
    expect(excelSerialToIso(46086)).toBe('2026-03-05');
    expect(parseDateCell(46086, 'excel')).toBe('2026-03-05');
    expect(parseDateCell('46086', 'excel')).toBe('2026-03-05');
    expect(parseDateCell(new Date(Date.UTC(2026, 2, 5)), 'excel')).toBe('2026-03-05');
  });
});

describe('normalizeRows', () => {
  it('signed amounts with thousands separators', () => {
    const rows: RawRow[] = [['Огноо', 'Утга', 'Дүн'], ['2026-03-05', 'Төлбөр', '1,250,000.50'], ['2026-03-06', 'Зарлага', '-300.00'], ['', '', '']];
    const r = normalizeRows(rows, profile());
    expect(r.lines.map((l) => l.line.amount)).toEqual(['1250000.50', '-300.00']);
    expect(r.errors).toEqual([]);
    expect(r.blank).toBe(1);
  });
  it('split credit/debit columns', () => {
    const rows: RawRow[] = [['d', 'x', 'in', 'out'], ['05.03.2026', 'a', '1000', ''], ['06.03.2026', 'b', '', '250.5']];
    const r = normalizeRows(rows, profile({ dateFormat: 'dd.MM.yyyy', amountMode: 'split', amountColumn: null, creditColumn: 2, debitColumn: 3 }));
    expect(r.lines.map((l) => l.line.amount)).toEqual(['1000.00', '-250.50']);
  });
  it('decimal comma and spaces', () => {
    const rows: RawRow[] = [['h'], ['2026-03-05', 'a', '1 234,56'], ['2026-03-05', 'b', '1.234.567,89']];
    const r = normalizeRows(rows, profile({ decimalSeparator: ',', firstDataRow: 2 }));
    expect(r.lines.map((l) => l.line.amount)).toEqual(['1234.56', '1234567.89']);
  });
  it('excel serial dates and numeric cells', () => {
    const r = normalizeRows([['h'], [46086, 'a', 150000]], profile({ dateFormat: 'excel' }));
    expect(r.lines[0]!.line).toMatchObject({ date: '2026-03-05', amount: '150000.00' });
  });
  it('reports invalid rows and skips them', () => {
    const rows: RawRow[] = [['h'], ['bad', 'a', '10'], ['2026-03-05', 'b', 'xx'], ['2026-03-05', 'c', '0'], ['2026-03-05', 'ok', '5']];
    const r = normalizeRows(rows, profile());
    expect(r.lines).toHaveLength(1);
    expect(r.errors.map((e) => e.row)).toEqual([2, 3, 4]);
  });
  it('maps optional columns', () => {
    const rows: RawRow[] = [['h'], ['2026-03-05', 'd', '10', 'REF1', 'Нэр', '5012345678']];
    const r = normalizeRows(rows, profile({ referenceColumn: 3, counterpartyNameColumn: 4, counterpartyAccountColumn: 5 }));
    expect(r.lines[0]!.line).toMatchObject({ reference: 'REF1', counterpartyName: 'Нэр', counterpartyAccount: '5012345678' });
  });
});

describe('parseWorkbookRows (.xlsx / .xls)', () => {
  for (const bookType of ['xlsx', 'biff8'] as const) {
    it(`${bookType}: огноо серial хэвээр, дүн тоо, огноо зөв`, async () => {
      const XLSX = await import('xlsx');
      const ws = XLSX.utils.aoa_to_sheet([
        ['Огноо', 'Дүн', 'Утга'],
        [{ t: 'n', v: 46086, z: 'yyyy-mm-dd' }, 1500.5, 'Орлого'],
        ['05.03.2026', -20, 'Зарлага'],
      ] as never);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'S');
      const buf = XLSX.write(wb, { type: 'array', bookType });
      const { parseWorkbookRows, parseDateCell } = await import('./bank-statement-import');
      const rows = await parseWorkbookRows(buf);
      expect(rows).toHaveLength(3);
      expect(rows[1]![1]).toBe(1500.5);
      expect(parseDateCell(rows[1]![0], 'excel')).toBe('2026-03-05');
      expect(parseDateCell(rows[2]![0], 'dd.MM.yyyy')).toBe('2026-03-05');
    });
  }
});
