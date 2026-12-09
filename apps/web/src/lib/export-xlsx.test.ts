import { describe, expect, it } from 'vitest';
import { buildSheet, exportFileName, isoToSerial, toCell } from './export-xlsx';

describe('export-xlsx', () => {
  it('огноо → serial, цагийн бүсгүй', () => {
    expect(isoToSerial('2026-01-01')).toBe(46023);
    expect(isoToSerial('1900-03-01')).toBe(61);
    expect(toCell('2026-01-01', 'date')).toEqual({ t: 'n', v: 46023, z: 'yyyy-mm-dd' });
  });
  it('төрөл ба формат', () => {
    expect(toCell('1234.5', 'money')).toEqual({ t: 'n', v: 1234.5, z: '#,##0.00' });
    expect(toCell('2.1234', 'quantity')?.z).toBe('#,##0.####');
    expect(toCell('', 'money')).toBeNull();
    expect(toCell('abc', 'money')?.t).toBe('s');
  });
  it('sheet бүтэц: толгой блок, мөр, нийт, догол', () => {
    const { sheet, headerRow } = buildSheet({
      title: 'Гүйлгээ баланс',
      companyName: 'ABC ХХК',
      period: '2026-01-01 – 2026-12-31',
      exportedAt: new Date(2026, 11, 10, 9, 5),
      columns: [
        { header: 'Код', key: 'code' },
        { header: 'Дүн', key: 'amt', type: 'money', width: 18 },
        { header: 'Огноо', key: 'd', type: 'date' },
      ],
      rows: [{ values: { code: '1100', amt: '10.5', d: '2026-02-03' }, level: 2 }],
      totals: [{ code: 'Нийт', amt: 10.5 }],
    });
    expect(headerRow).toBe(5);
    expect(sheet.A1?.v).toBe('ABC ХХК');
    expect(sheet.A4?.v).toBe('Экспортолсон: 2026-12-10 09:05');
    expect(sheet.B6?.v).toBe('Дүн');
    expect(sheet.A7?.v).toBe('1100');
    expect(sheet.B7).toMatchObject({ t: 'n', v: 10.5, z: '#,##0.00' });
    expect(sheet.C7?.z).toBe('yyyy-mm-dd');
    expect(sheet.B8?.v).toBe(10.5);
    expect(sheet['!ref']).toBe('A1:C8');
    expect(sheet['!cols']?.[1]?.wch).toBe(18);
  });
  it('файлын нэр', () => {
    expect(exportFileName({ title: 'Гүйлгээ баланс', fileSuffix: ['2026-01-01', '2026-12-31'] })).toBe('Гүйлгээ_баланс_2026-01-01_2026-12-31.xlsx');
  });
});
